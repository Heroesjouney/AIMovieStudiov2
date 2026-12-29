const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { startFakeEngine } = require('./helpers/fake-engine.cjs');
const { startFakeStudio } = require('./helpers/fake-studio.cjs');
const { startSharedPort } = require('./helpers/shared-port.cjs');

const load = () => require('../../.agents/skills/aimovie-start/scripts/engine.cjs');

test('engine facts require a loopback address, a local setting and a known listener', async (t) => {
  const { readEngine } = load();
  const fake = await startFakeEngine();
  t.after(fake.stop);
  const settings = { url: fake.url, is_remote: false, auth_token: 'secret-fixture' };
  const proof = async () => ({ folder: fake.cwd, startedAt: Date.now() - 1000 });
  const local = await readEngine(settings, { probe: proof });
  assert.equal(local.state, 'running');
  assert.equal(local.scope, 'local');
  assert.equal(local.folder, fake.cwd);
  assert.equal(local.tokenSet, true);
  assert.equal(JSON.stringify(local).includes(settings.auth_token), false);
  const tunnel = await readEngine(settings, { probe: async () => null });
  assert.equal(tunnel.scope, 'unconfirmed');
  assert.deepEqual(tunnel.scopeReasons, ['program']);
  const marked = await readEngine({ ...settings, is_remote: true }, { probe: proof });
  assert.equal(marked.scope, 'remote');
  assert.ok(marked.scopeReasons.includes('marked_remote'));
  const remote = await readEngine({ ...settings, url: 'https://engine.example.test' }, {
    probe: () => assert.fail('Remote engine was probed'),
  });
  assert.equal(remote.scope, 'remote');
  assert.ok(remote.scopeReasons.includes('address'));
  const unknown = await readEngine({ ...settings, is_remote: undefined }, { probe: proof });
  assert.equal(unknown.scope, 'unconfirmed');
});

test('a foreign listener and a hanging engine never report a running local ComfyUI', async (t) => {
  const { readEngine } = load();
  for (const mode of ['foreign', 'hang']) {
    const fake = await startFakeEngine({ mode });
    t.after(fake.stop);
    const actual = await readEngine({ url: fake.url, is_remote: false }, {
      probe: async () => null, timeout: 150,
    });
    assert.equal(actual.state, 'not_responding');
    assert.equal(actual.scope, 'unconfirmed');
  }
});

test('the studio is identified before reading settings and remote studio addresses are refused', async (t) => {
  const { readStudio } = load();
  const studio = await startFakeStudio({ comfyConfig: { url: 'http://127.0.0.1:8188', is_remote: false } });
  t.after(studio.stop);
  const result = await readStudio({ origin: studio.url, timeout: 500 });
  assert.equal(result.engine.url, 'http://127.0.0.1:8188');
  await assert.rejects(readStudio({ origin: 'http://127.0.0.1:1', timeout: 500 }), { code: 'studio.unavailable' });
  await assert.rejects(readStudio({ origin: 'https://studio.example.test' }), { code: 'studio.unexpected_service' });
});

test('settings changed after the studio started require a restart', () => {
  const { settingsFreshness } = load();
  assert.deepEqual(settingsFreshness(1000, 2000), { fresh: false, restartNeeded: true });
  assert.deepEqual(settingsFreshness(3000, 2000), { fresh: true, restartNeeded: false });
  assert.deepEqual(settingsFreshness(null, 2000), { fresh: false, restartNeeded: false });
});

test('a reloading studio server has a readable start time, unlike two unrelated listeners', {
  skip: !['darwin', 'linux'].includes(process.platform),
}, async (t) => {
  const { readStudio } = load();
  const root = await fs.realpath(await fs.mkdtemp(join(tmpdir(), 'aimovie-reload-')));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await fs.mkdir(join(root, 'backend/assets'), { recursive: true });
  const settings = join(root, 'backend/assets/settings.json');
  await fs.writeFile(settings, '{}');
  await fs.utimes(settings, new Date(0), new Date(0));
  for (const [relation, fresh] of [['worker', true], ['stranger', false]]) {
    const server = await startSharedPort(join(root, 'backend'), relation);
    t.after(server.stop);
    const studio = await readStudio({ origin: 'http://127.0.0.1:' + server.port, root });
    assert.equal(studio.fresh, fresh, relation);
    assert.equal(studio.restartNeeded, false, relation);
  }
});

test('each kind of studio server reaches the engine on this computer through its own address', async (t) => {
  const { readEngine } = load();
  const fake = await startFakeEngine();
  t.after(fake.stop);
  const { port } = new URL(fake.url);
  const probe = async () => ({ folder: fake.cwd, startedAt: Date.now() - 1000 });
  const read = (host, docker, options) => readEngine({ url: 'http://' + host + ':' + port, is_remote: false },
    { docker, probe, ...options });
  for (const [host, docker] of [['127.0.0.1', false], ['localhost', false], ['host.docker.internal', true]]) {
    const report = await read(host, docker);
    assert.deepEqual([report.scope, report.state, report.scopeReasons], ['local', 'running', []], host);
    assert.equal(report.neededAddress, undefined);
  }
  const unused = { probe: () => assert.fail('An unusable address was probed') };
  for (const host of ['127.0.0.1', 'localhost', '[::1]']) {
    const report = await read(host, true, unused);
    assert.deepEqual([report.scope, report.state, report.scopeReasons], ['unconfirmed', 'not_responding', ['address']], host);
    assert.equal(report.neededAddress, 'http://host.docker.internal:' + port);
  }
  assert.equal((await read('host.docker.internal', false, unused)).scope, 'remote');
  const elsewhere = await read('engine.example.test', true, unused);
  assert.equal(elsewhere.scope, 'remote');
  assert.equal(elsewhere.neededAddress, undefined, 'another computer gets no suggested address');
});

// A computer with one ComfyUI folder, whose commands and files answer from plain data.
const comfyFiles = { 'main.py': 'import comfy.utils\n', 'server.py': 'class PromptServer:\n' };
function computer(platform, { folder, files = {}, links = {}, commands }) {
  const separator = platform === 'win32' ? '\\' : '/';
  const same = (file) => platform === 'win32' ? file.replaceAll('/', '\\').toLowerCase() : file;
  const contents = new Map(Object.entries({
    ...(folder ? Object.fromEntries(Object.entries(comfyFiles).map(([name, text]) => [folder + separator + name, text])) : {}),
    ...files,
  }).map(([name, text]) => [same(name), text]));
  const calls = [];
  return {
    platform, calls,
    run: async (program, args) => {
      calls.push([program, ...args]);
      return commands(program, args);
    },
    files: {
      async readFile(file) {
        if (!contents.has(same(file))) throw Object.assign(new Error('Missing'), { code: 'ENOENT' });
        return contents.get(same(file));
      },
      async realpath(file) {
        if (links[file]) return links[file];
        if (folder && same(file) === same(folder)) return folder;
        return file;
      },
    },
  };
}
const started = Date.parse('2026-12-29T08:00:00Z');
const windows = (rows, options = {}) => computer('win32', { ...options, commands: (program, args) => {
  assert.equal(program, 'powershell.exe');
  assert.ok(args.includes('-NoProfile') && args.includes('-NonInteractive'));
  return rows === null ? null : JSON.stringify([].concat(rows));
} });
const row = (command, exe, extra) => ({ pid: 42, parent: 7, exe, command, startedAt: started, listening: true, ...extra });

test('ComfyUI on Windows is found by its command line or by the place of its bundled Python', async () => {
  const { probeComfy } = load();
  const portable = 'D:\\ComfyUI_windows_portable';
  for (const [name, folder, process] of [
    ['absolute script', 'C:\\ComfyUI', row('"C:\\Python312\\python.exe" "C:\\ComfyUI\\main.py" --port 8188', 'C:\\Python312\\python.exe')],
    ['spaces, Cyrillic, another drive', 'E:\\Мої фільми\\Comfy UI', row('python -u "E:\\Мої фільми\\Comfy UI\\main.py"', 'C:\\Python312\\python.exe')],
    ['slashes', 'C:\\ComfyUI', row('python C:/ComfyUI/main.py', 'C:\\Python312\\pythonw.exe')],
    ['portable build', portable + '\\ComfyUI', row('.\\python_embeded\\python.exe -s ComfyUI\\main.py --windows-standalone-build',
      portable + '\\python_embeded\\python.exe')],
    ['portable build by its full path', portable + '\\ComfyUI', row(`"${portable}\\python_embeded\\python.exe" -s ComfyUI\\main.py`,
      portable + '\\python_embeded\\python.exe')],
    ['environment beside the script', 'C:\\ComfyUI', row('venv\\Scripts\\python.exe main.py', 'C:\\ComfyUI\\venv\\Scripts\\python.exe')],
  ]) {
    assert.deepEqual(await probeComfy(8188, windows(process, { folder })), { folder, startedAt: started, pid: 42 }, name);
  }
});

test('a folder on Windows is never guessed', async () => {
  const { probeComfy } = load();
  const folder = 'C:\\ComfyUI';
  const python = 'C:\\Python312\\python.exe';
  const good = row('python C:\\ComfyUI\\main.py', python);
  for (const [name, rows, options] of [
    ['relative path', row('python main.py', python), { folder }],
    ['script without a drive', row('python \\ComfyUI\\main.py', python), { folder }],
    ['another script', row('python C:\\ComfyUI\\other.py', python), { folder }],
    ['main.py as an argument', row('python C:\\tool.py C:\\ComfyUI\\main.py', python), { folder }],
    ['a module', row('python -m tool C:\\ComfyUI\\main.py', python), { folder }],
    ['not Python', row('C:\\Windows\\System32\\OpenSSH\\ssh.exe C:\\ComfyUI\\main.py', 'C:\\Windows\\System32\\OpenSSH\\ssh.exe'), { folder }],
    ['a main.py of another program', good, { files: { 'C:\\ComfyUI\\main.py': 'print()', 'C:\\ComfyUI\\server.py': '' } }],
    ['no files', good, {}],
    ['nobody listens', [], { folder }],
    ['two unrelated listeners', [good, { ...good, pid: 43 }], { folder }],
    ['details not readable', { ...good, command: null, exe: null }, { folder }],
    ['no answer from the system', null, { folder }],
  ]) assert.equal(await probeComfy(8188, windows(rows, options)), null, name);
  const garbled = computer('win32', { folder, commands: () => 'Access denied' });
  assert.equal(await probeComfy(8188, garbled), null);
});

test('macOS and Linux answer the same way from their own tools', async () => {
  const { probeComfy } = load();
  const folder = '/Users/test/ComfyUI';
  const mac = computer('darwin', { folder, commands: (program, args) => {
    if (program === 'lsof') return args.includes('cwd') ? 'p42\nfcwd\nn' + folder : 'p42\nf5';
    return { 'comm=': '/usr/bin/python3', 'lstart=': 'Tue Dec 29 08:00:00 2026', 'command=': 'python3 main.py' }[args.at(-1)];
  } });
  const local = Date.parse('Tue Dec 29 08:00:00 2026');
  assert.deepEqual(await probeComfy(8188, mac), { folder, startedAt: local, pid: 42 });
  const linux = computer('linux', { folder, links: { '/proc/42/cwd': folder }, files: { '/proc/42/cmdline': 'python3\0main.py\0' },
    commands: (program, args) => program === 'lsof' ? 'p42' : { 'comm=': 'python3', 'lstart=': 'Tue Dec 29 08:00:00 2026' }[args.at(-1)] });
  assert.deepEqual(await probeComfy(8188, linux), { folder, startedAt: local, pid: 42 });
});

test('a folder named by the director is accepted only if the answering program runs from it', async (t) => {
  const { readEngine, verifyFolder } = load();
  const folder = 'C:\\ComfyUI';
  const python = 'C:\\Python312\\python.exe';
  const relative = windows(row('python main.py', python), { folder,
    files: { 'D:\\Other\\main.py': comfyFiles['main.py'], 'D:\\Other\\server.py': comfyFiles['server.py'] } });
  const engine = await startFakeEngine();
  t.after(engine.stop);
  const settings = { url: engine.url, is_remote: false };
  const paths = (value) => async () => ({ custom_nodes: [value + '\\custom_nodes'] });
  const verify = (named, options) => verifyFolder(named, { port: 8188, system: relative, request: paths(folder), ...options });
  assert.deepEqual(await verify(folder), { folder, startedAt: started, pid: 42 });
  assert.equal((await verify('c:/comfyui/')).folder, folder);
  for (const [reason, named, options] of [
    ['not_comfyui', 'C:\\Films'], ['not_comfyui', 'ComfyUI'], ['other_folder', 'D:\\Other'],
    ['not_proven', folder, { request: async () => { throw new Error('No such page'); } }],
    ['not_proven', folder, { request: async () => ({}) }],
    ['not_proven', folder, { system: windows(row('ssh.exe', 'C:\\ssh.exe'), { folder }) }],
    ['other_folder', 'D:\\Other', { system: { ...relative, run: windows(row('python C:\\ComfyUI\\main.py', python)).run } }],
  ]) assert.deepEqual(await verify(named, options), { reason }, reason + ' ' + named);

  const unknown = await readEngine(settings, { system: relative });
  assert.deepEqual([unknown.state, unknown.scope, unknown.folder, unknown.scopeReasons], ['running', 'unconfirmed', null, ['program']]);
  const known = await readEngine(settings, { system: relative, folder, verify: async (named) => ({ folder: named, startedAt: started }) });
  assert.deepEqual([known.scope, known.folder], ['local', folder]);
  const wrong = await readEngine(settings, { system: relative, folder, verify: async () => ({ reason: 'other_folder' }) });
  assert.deepEqual([wrong.scope, wrong.folder], ['unconfirmed', null]);
});

test('process facts on Windows cover the studio server and a download', async () => {
  const { backendFacts, processStart } = load();
  const root = 'C:\\AI Movie Studio';
  const origin = 'http://127.0.0.1:8001';
  const python = 'C:\\Python312\\python.exe';
  const environment = root + '\\backend\\venv\\Scripts\\python.exe';
  const facts = (rows) => backendFacts(root, origin, { ...windows(rows),
    run: async (program, args) => program === 'docker' ? null : windows(rows).run(program, args) });
  for (const [name, rows, startedAt] of [
    ['environment of the studio', row(`"${environment}" main.py serve --port 8001`, environment), started],
    ['started through its environment', row(`"${python}" main.py serve`, python, { parentExe: environment }), started],
    ['full path', row(`python "${root}\\backend\\main.py" serve`, python), started],
    ['reloading server', [row('python main.py serve', environment, { pid: 7, parent: 1, startedAt: started - 5000 }),
      row('python worker', environment, { pid: 42, parent: 7 })], started],
    ['another folder', row('python "C:\\Other\\backend\\main.py" serve', python), null],
    ['a folder with a similar name', row(`python "${root} old\\backend\\main.py" serve`, python), null],
    ['relative path', row('python main.py serve', python), null],
  ]) assert.deepEqual(await facts(rows), { docker: false, startedAt }, name);
  assert.equal(await processStart(42, windows(row('node download.cjs', 'C:\\node.exe'))), started);
  assert.equal(await processStart(42, windows([])), null);
  assert.equal(await processStart('42; calc', windows(row('x', 'x'))), null);
});
