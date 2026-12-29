const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { createHash } = require('node:crypto');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { createServer } = require('node:http');
const { computer } = require('./helpers/computers.cjs');
const { startFakeEngine } = require('./helpers/fake-engine.cjs');
const { startFakeStudio } = require('./helpers/fake-studio.cjs');
const { starterLoaders, studioDrivers } = require('./helpers/models.cjs');
const { timestamp } = require('./helpers/setup-records.cjs');

const load = () => require('../../.agents/skills/aimovie-start/scripts/setup.cjs');
const rules = require('../../.agents/skills/aimovie-start/scripts/setup-rules.cjs');
const { readRecord, readSources, updateRecord } = rules;

const stats = { system: { comfyui_version: 'test' }, devices: [{ vram_total: 32_000_000_000 }] };
const checkFields = ['check', 'passed', 'studio', 'engine', 'models', 'graphicsMemory', 'volumes', 'problems',
  'settings', 'restartNeeded', 'hasProject'];

async function together(t, facts = {}, config = {}) {
  const engine = await startFakeEngine({ stats, nodes: starterLoaders, ...facts });
  t.after(engine.stop);
  const studio = await startFakeStudio({ drivers: studioDrivers,
    comfyConfig: { url: engine.url, is_remote: false, models_dir: '', auth_token: 'test-secret', ...config } });
  t.after(studio.stop);
  const directory = studio.progressDir;
  const options = { directory, studio: { origin: studio.url },
    engine: { probe: async () => ({ folder: engine.cwd, startedAt: Date.now() - 1000 }) } };
  const onlyRead = async () => {
    assert.ok(studio.requests.every(({ method }) => method === 'GET'));
    const log = (await fs.readFile(engine.log, 'utf8')).trim();
    assert.ok(!log || log.split('\n').map(JSON.parse).every(({ method }) => method === 'GET'));
  };
  return { engine, studio, directory, options, onlyRead };
}

test('the first check with a working studio and engine passes and reports what it found', async (t) => {
  const { check, status } = load();
  const { engine, studio, directory, options, onlyRead } = await together(t);
  const settingsFile = join(directory, 'settings.json');
  await fs.writeFile(settingsFile, '{"secret":"unchanged"}');
  const report = await check(options);
  assert.deepEqual(Object.keys(report), checkFields);
  assert.deepEqual([report.check, report.passed, report.studio, report.problems], ['passed', true, { state: 'running' }, []]);
  assert.deepEqual(report.engine, { state: 'running', scope: 'local', folder: engine.cwd, ask: null });
  assert.deepEqual(report.graphicsMemory, { total: 32_000_000_000 });
  assert.ok(report.volumes.length && report.volumes.every(({ path, free }) => path && free > 0));
  assert.deepEqual(report.models.find(({ modelId }) => modelId === 'z_image'),
    { modelId: 'z_image', name: 'Z-Image', installed: 'yes', confirmed: false });
  assert.ok(report.models.every(({ modelId }) => !/^(fal|replicate)_/.test(modelId)), 'only local models');
  assert.equal(report.hasProject, false);
  assert.equal(JSON.stringify(report).includes('test-secret'), false);
  const record = readRecord(directory);
  assert.equal(record.engine.folder, engine.cwd);
  assert.deepEqual([record.confirmedModels, record.startedAt], [undefined, undefined]);
  assert.equal((await status(directory)).check, 'passed');
  assert.equal(await fs.readFile(settingsFile, 'utf8'), '{"secret":"unchanged"}');
  assert.equal(studio.projects.size, 0);
  await onlyRead();
});

test('a stopped or hanging engine is a problem with a way to fix it, and the check ends in time', async (t) => {
  const { check, status } = load();
  for (const mode of ['silent', 'hang']) {
    const { directory, options, onlyRead } = await together(t, { mode });
    const start = performance.now();
    const report = await check({ ...options, engine: { probe: async () => null } });
    assert.ok(performance.now() - start < 60_000, mode);
    assert.deepEqual(Object.keys(report), checkFields);
    assert.deepEqual([report.check, report.passed, report.engine.state, report.engine.ask],
      ['needed', false, 'not_responding', 'installed'], mode);
    assert.equal(report.problems[0].code, 'engine.not_responding');
    assert.match(report.problems[0].fix, /start ComfyUI/i);
    assert.equal(report.graphicsMemory, null);
    assert.ok(report.models.length && report.models.every(({ installed }) => installed === 'unknown'));
    assert.equal((await status(directory)).check, 'needed', 'the next launch repeats the check');
    await onlyRead();
  }
});

test('no slow part can hold the check past its limit', async (t) => {
  const { check, checkLimits } = load();
  assert.ok(Object.values(checkLimits).reduce((total, limit) => total + limit) + 10_000 < 60_000,
    'requests that are still open end within ten more seconds');
  const { options } = await together(t);
  const never = () => new Promise(() => {});
  const start = performance.now();
  const report = await check({ ...options, engine: { probe: never }, limits: { ...checkLimits, engine: 200 } });
  assert.equal(report.engine.state, 'not_responding');
  assert.ok(performance.now() - start < 5000);
});

test('without the studio nothing is known about the engine', async (t) => {
  const { check, status } = load();
  const { engine, directory } = await together(t);
  for (const [origin, code] of [['http://127.0.0.1:1', 'studio.unavailable'], [engine.url, 'studio.unexpected_service']]) {
    const report = await check({ directory, studio: { origin } });
    assert.deepEqual(Object.keys(report), checkFields);
    assert.deepEqual([report.check, report.passed, report.studio.state], ['needed', false, 'not_responding'], code);
    assert.deepEqual([report.engine.state, report.engine.ask, report.models], ['not_checked', null, null]);
    assert.deepEqual(report.problems.map((problem) => problem.code), [code]);
    assert.ok(report.problems[0].message && report.problems[0].fix);
  }
  assert.equal((await status(directory)).check, 'needed');
});

test('a repeated check reports a problem but never closes the flow again', async (t) => {
  const { check, skipCheck, status } = load();
  const { directory, options } = await together(t);
  await check(options);
  const before = readRecord(directory).studioCheck;
  const silent = { ...options, studio: { origin: 'http://127.0.0.1:1' } };
  const again = await check(silent);
  assert.deepEqual([again.check, again.passed], ['passed', false]);
  assert.deepEqual(await skipCheck({ words: 'Skip it' }, directory), { check: 'passed' });
  assert.deepEqual(readRecord(directory).studioCheck, before);

  const other = await together(t);
  assert.deepEqual(await skipCheck({ words: 'Skip it' }, other.directory), { check: 'skipped' });
  assert.deepEqual(await skipCheck({ words: 'Skip it again' }, other.directory), { check: 'skipped' });
  assert.equal(readRecord(other.directory).studioCheck.skip.words, 'Skip it');
  assert.equal((await check({ ...silent, directory: other.directory })).check, 'skipped');
  assert.equal((await check(other.options)).check, 'passed');
  const state = await status(other.directory);
  assert.ok(state.passedAt && state.skippedAt);
});

test('unknown memory and disk space do not prevent passing', async (t) => {
  const { check } = load();
  const { options } = await together(t, { stats: { ...stats, devices: [] } });
  const report = await check({ ...options, space: () => [] });
  assert.deepEqual([report.passed, report.graphicsMemory, report.volumes], [true, null, null]);
});

test('a model that made a result in any film is called confirmed, and an engine that is gone keeps it so', async (t) => {
  const { answer, check } = load();
  const { directory, options } = await together(t, { mode: 'silent' });
  await updateRecord((record) => { rules.confirmModel(record, 'flux2', 'generate_image', timestamp); }, directory);
  const quiet = { ...options, engine: { probe: async () => null },
    generations: () => [{ modelId: 'z_image', status: 'completed' }] };
  const confirmed = (report) => report.models.filter((model) => model.confirmed).map(({ modelId }) => modelId).sort();
  assert.deepEqual(confirmed(await check(quiet)), ['flux2', 'z_image']);
  assert.deepEqual(await answer({ answer: 'engine_installed', value: false, words: 'No' }, options), { saved: true });
  const missing = await check(quiet);
  assert.deepEqual([missing.engine.state, missing.engine.ask], ['missing', null]);
  assert.equal(missing.problems[0].code, 'engine.missing');
  assert.match(missing.problems[0].fix, /https:/);
  assert.deepEqual(confirmed(missing), ['flux2', 'z_image']);
});

test('an engine on another computer passes the check, but its token stays with the studio', async (t) => {
  const { check } = load();
  const headers = [];
  const server = createServer((request, response) => {
    headers.push(request.headers);
    const [, page, node] = request.url.split('/');
    response.end(JSON.stringify(page === 'system_stats' ? stats
      : node && starterLoaders[node] ? { [node]: starterLoaders[node] } : {}));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const url = 'http://127.0.0.1:' + server.address().port;
  const { directory, options } = await together(t, {}, { url, is_remote: true });
  const report = await check(options);
  assert.deepEqual([report.passed, report.check, report.engine], [true, 'passed',
    { state: 'running', scope: 'remote', folder: null, ask: null }]);
  assert.equal(report.models.find(({ modelId }) => modelId === 'z_image').installed, 'yes');
  assert.ok(headers.length && headers.every(({ authorization }) => !authorization));
  assert.equal(readRecord(directory).engine?.folder, undefined);
});

test('a folder that could not be found is asked for and saved only after it is verified', async (t) => {
  const { answer, check } = load();
  const { engine, directory, options } = await together(t);
  const asked = [];
  const hidden = { ...options, engine: { probe: async () => null, verify: async (folder) => {
    asked.push(folder);
    return folder === engine.cwd ? { folder, startedAt: Date.now() - 1000 } : { reason: 'other_folder' };
  } } };
  const folder = (path) => ({ answer: 'engine_folder', path, words: 'It is here' });
  const report = await check(hidden);
  assert.deepEqual([report.passed, report.engine], [true, { state: 'running', scope: 'unconfirmed', folder: null, ask: 'folder' }]);
  await assert.rejects(answer(folder('/another/ComfyUI'), hidden), (error) => {
    assert.deepEqual([error.code, error.details.reason], ['engine.folder_not_verified', 'other_folder']);
    return true;
  });
  assert.equal(readRecord(directory).engine?.folder, undefined);
  assert.deepEqual(await answer(folder(engine.cwd), hidden), { saved: true });
  assert.equal(readRecord(directory).engine.folder, engine.cwd);
  assert.deepEqual((await check(hidden)).engine, { state: 'running', scope: 'local', folder: engine.cwd, ask: null });
  assert.equal(asked.at(-1), engine.cwd, 'the saved folder is verified again');
  await assert.rejects(answer(folder(engine.cwd), hidden), { code: 'answer.not_asked' });
});

test('Windows, macOS, and Linux get the same kinds of answers', async (t) => {
  const { check } = load();
  for (const platform of ['win32', 'darwin', 'linux']) {
    const { options } = await together(t);
    const report = await check({ ...options, engine: { system: computer(platform, { commands: () => null }) } });
    assert.deepEqual(Object.keys(report), checkFields, platform);
    assert.deepEqual([report.passed, report.engine], [true,
      { state: 'running', scope: 'unconfirmed', folder: null, ask: 'folder' }], platform);
    assert.ok(report.models.length && report.volumes.length, platform);
  }
});

test('an engine without any known model folder leads to the setting that needs a value', async (t) => {
  const { check } = load();
  const engine = await startFakeEngine();
  t.after(engine.stop);
  const studio = await startFakeStudio({ comfyConfig: { url: engine.url, is_remote: false, models_dir: '/no/such/folder' } });
  t.after(studio.stop);
  const report = await check({ directory: studio.progressDir, studio: { origin: studio.url },
    engine: { probe: async () => ({ folder: engine.cwd, startedAt: Date.now() - 1000 }) } });
  assert.equal(report.settings[0].current, '/no/such/folder');
  assert.match(report.settings[0].where, /Settings/);
  assert.ok(studio.requests.every((request) => request.method === 'GET'));
});

// The image model lies in the folder of an older install, which the studio's settings still name.
async function oldInstall(t, { unreadable } = {}) {
  const root = await fs.realpath(await fs.mkdtemp(join(tmpdir(), 'aimovie-old-install-')));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const own = join(root, 'ComfyUI/models');
  const stale = join(root, 'OldComfyUI/models');
  const all = readSources();
  const [spec] = all.models;
  const data = Buffer.alloc(64, 5);
  const files = spec.files.map((file) => ({ ...file, size: data.length,
    sha256: createHash('sha256').update(data).digest('hex') }));
  const names = { unet: 'diffusion_models', clip: 'text_encoders', vae: 'vae' };
  const modelDirs = {};
  for (const folder of Object.values(names)) {
    for (const base of [own, stale]) await fs.mkdir(join(base, folder), { recursive: true });
    modelDirs[folder] = folder === unreadable ? join(root, 'nowhere') : join(own, folder);
  }
  for (const { folder, name } of files) await fs.writeFile(join(stale, names[folder], name), data);
  const workflow = join(__dirname, '../../backend/core/workflows', spec.workflow);
  const nodes = Object.fromEntries(Object.values(JSON.parse(await fs.readFile(workflow, 'utf8')))
    .filter(({ class_type }) => class_type).map(({ class_type }) => [class_type, {}]));
  const engine = await startFakeEngine({ nodes, modelDirs });
  t.after(engine.stop);
  const studio = await startFakeStudio({ comfyConfig: { url: engine.url, is_remote: false, models_dir: stale } });
  t.after(studio.stop);
  const options = { directory: studio.progressDir, studio: { origin: studio.url }, report: () => {},
    sources: { ...all, models: all.models.map((model) => model.id === 'image' ? { ...spec, files } : model) },
    engine: { probe: async () => ({ folder: join(root, 'ComfyUI'), startedAt: Date.now() - 1000 }) },
    async inspect(chosen) {
      const context = await load().collectCheck(chosen, options);
      context.studio.fresh = true; // The fake server runs in-process.
      return context;
    } };
  const move = async () => {
    for (const { folder, name } of files) {
      await fs.rename(join(stale, names[folder], name), join(own, names[folder], name));
    }
  };
  return { own, stale, files, options, move };
}

async function fileStates(options, model = 'image') {
  const context = await load().collectCheck(model, options);
  return context.modelFacts.get(model).files.map(({ report }) => report);
}

test('files left in the folder of an older install are named with the setting behind them', async (t) => {
  const { check, compare, downloadList, testOffer } = load();
  const { own, stale, files, options, move } = await oldInstall(t);
  await compare('image', options);
  const report = await check(options);
  const found = await fileStates(options);
  assert.deepEqual(found.map(({ state }) => state), files.map(() => 'not_seen'));
  assert.ok(found.every((file) => file.path.startsWith(stale + '/')));
  assert.equal(report.settings.length, 1);
  assert.equal(report.settings[0].current, stale);
  assert.equal(report.settings[0].needed, own);
  assert.match(report.settings[0].where, /Settings/);
  await assert.rejects(testOffer('image', options), (error) => {
    assert.equal(error.code, 'model.not_ready');
    assert.deepEqual(error.details.files.map(({ name, state }) => [name, state]).sort(),
      files.map(({ name }) => [name, 'not_seen']).sort());
    return true;
  });
  const list = await downloadList('image', options);
  assert.equal(list.offerId, null);
  assert.deepEqual(list.items, []);
  assert.equal(list.withheld[0].reason, 'not_seen');

  await move();
  assert.deepEqual((await fileStates(options)).map(({ state }) => state), files.map(() => 'not_compared'));
  await compare('image', options);
  assert.deepEqual((await fileStates(options)).map(({ state }) => state), files.map(() => 'installed'));
  const moved = await check(options);
  assert.deepEqual(moved.settings, [], 'another configured folder is legitimate while the engine sees every file');
});

test('a file list that the engine did not return proves nothing but is still named', async (t) => {
  const { check, compare, testOffer } = load();
  const { files, options, move } = await oldInstall(t, { unreadable: 'vae' });
  await move();
  await compare('image', options);
  const report = await check(options);
  const { name } = files.find(({ folder }) => folder === 'vae');
  assert.deepEqual(report.settings, []);
  await assert.rejects(testOffer('image', options), (error) => {
    assert.equal(error.code, 'model.not_ready');
    assert.deepEqual(error.details.files.map((file) => file.name), [name]);
    return true;
  });
});

test('the video text encoder is found in the older clip folder', async (t) => {
  const all = readSources();
  const spec = all.models.find(({ id }) => id === 'video');
  const encoder = spec.files.find(({ folder }) => folder === 'text_encoders');
  const engine = await startFakeEngine({ files: { text_encoders: [encoder.name] } });
  t.after(engine.stop);
  const models = join(engine.cwd, 'models');
  for (const folder of ['clip', 'text_encoders', 'checkpoints']) await fs.mkdir(join(models, folder), { recursive: true });
  await fs.writeFile(join(models, 'clip', encoder.name), 'small');
  const files = spec.files.map((file) => file === encoder ? { ...file, size: 5 } : file);
  const studio = await startFakeStudio({ comfyConfig: { url: engine.url, is_remote: false, models_dir: models } });
  t.after(studio.stop);
  const states = await fileStates({ directory: studio.progressDir, studio: { origin: studio.url },
    sources: { ...all, models: all.models.map((model) => model === spec ? { ...spec, files } : model) },
    engine: { probe: async () => ({ folder: engine.cwd, startedAt: Date.now() - 1000 }) } }, 'video');
  assert.equal(states.find(({ name }) => name === encoder.name).state, 'not_compared');
});

test('a studio in Docker is told which engine address it needs, and no agreement is spent', async (t) => {
  const { check, downloadList, testStart } = load();
  const engine = await startFakeEngine();
  t.after(engine.stop);
  const studio = await startFakeStudio({ comfyConfig: { url: engine.url, is_remote: false, models_dir: '' } });
  t.after(studio.stop);
  const options = { directory: studio.progressDir, studio: { origin: studio.url },
    engine: { docker: true, probe: async () => ({ folder: engine.cwd, startedAt: Date.now() - 1000 }) } };
  await updateRecord((record) => {
    record.consents.push({ id: 'consent-00000000-0000-4000-8000-000000000001', kind: 'test',
      at: new Date().toISOString(), words: 'Run the test', items: [{ model: 'image', studioModelId: 'z_image' }] });
  }, studio.progressDir);
  const report = await check(options);
  assert.equal(report.engine.scope, 'unconfirmed');
  assert.equal(report.settings.length, 1);
  assert.equal(report.settings[0].current, engine.url);
  assert.equal(report.settings[0].needed, 'http://host.docker.internal:' + new URL(engine.url).port);
  assert.match(report.settings[0].where, /Settings/);
  assert.equal(report.engine.ask, null);
  assert.match(report.problems[0].fix, /address/i);
  for (const command of [() => downloadList(undefined, options), () => testStart(options)]) {
    await assert.rejects(command, (error) => {
      assert.equal(error.code, 'engine.not_local');
      assert.deepEqual(error.details.facts, ['address']);
      return true;
    });
  }
  assert.equal(readRecord(studio.progressDir).consents[0].items[0].usedAt, undefined);
  assert.ok(studio.requests.every((request) => request.method === 'GET'));
});
