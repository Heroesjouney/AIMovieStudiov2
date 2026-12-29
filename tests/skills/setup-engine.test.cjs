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
