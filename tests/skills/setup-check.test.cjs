const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { createHash } = require('node:crypto');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { startFakeEngine } = require('./helpers/fake-engine.cjs');
const { startFakeStudio } = require('./helpers/fake-studio.cjs');

const load = () => require('../../.agents/skills/aimovie-start/scripts/setup.cjs');
const { readRecord, readSources, updateRecord } = require('../../.agents/skills/aimovie-start/scripts/setup-rules.cjs');

for (const mode of ['running', 'silent', 'hang', 'remote']) {
  test('check reports ' + mode + ' and writes only the setup record', async (t) => {
    const { check } = load();
    const engine = await startFakeEngine({ mode,
      stats: { system: { comfyui_version: 'test' }, devices: [{ vram_total: 32_000_000_000 }] } });
    t.after(engine.stop);
    const models = join(engine.cwd, 'models');
    await fs.mkdir(join(models, 'diffusion_models'), { recursive: true });
    const studio = await startFakeStudio({ comfyConfig: {
      url: engine.url, is_remote: mode === 'remote', models_dir: models, auth_token: 'test-secret',
    } });
    t.after(studio.stop);
    const progress = studio.progressDir;
    const settingsFile = join(progress, 'settings.json');
    await fs.writeFile(settingsFile, '{"secret":"unchanged"}');
    const start = performance.now();
    const report = await check('image', {
      directory: progress, studio: { origin: studio.url }, engine: { timeout: 150,
        probe: async () => mode === 'running' ? { folder: engine.cwd, startedAt: Date.now() - 1000 } : null },
    });
    assert.ok(performance.now() - start < 60_000);
    if (mode === 'running') {
      assert.equal(report.scope, 'local');
      assert.equal(report.engine.state, 'running');
      assert.equal(report.models.image.files[0].state, 'missing');
      assert.ok(report.models.image.nodes.some(({ state }) => state === 'missing'));
      assert.ok(report.volumes.length);
      assert.equal(readRecord(progress).engine.folder, engine.cwd);
    } else {
      assert.equal(report.models.image.files[0].state, 'not_checked');
      assert.equal(report.engine.state, 'not_responding');
    }
    if (mode === 'remote') assert.equal(report.nextStep, 'stop');
    assert.equal(report.hasProject, false);
    assert.deepEqual(Object.keys(report.models), ['image']);
    assert.equal(JSON.stringify(report).includes('test-secret'), false);
    assert.ok(readRecord(progress).startedAt);
    assert.equal(await fs.readFile(settingsFile, 'utf8'), '{"secret":"unchanged"}');
    assert.ok(studio.requests.every((request) => request.method === 'GET'));
  });
}

test('a video-only check knows that images are confirmed', async (t) => {
  const { check, compare } = load();
  const spec = readSources().models.find(({ id }) => id === 'video');
  const workflow = join(__dirname, '../../backend/core/workflows', spec.workflow);
  const nodes = Object.fromEntries(Object.values(JSON.parse(await fs.readFile(workflow, 'utf8')))
    .filter(({ class_type }) => class_type).map(({ class_type }) => [class_type, {}]));
  const ready = await startFakeEngine({ nodes,
    files: Object.fromEntries(spec.files.map(({ folder }) => [folder, spec.files.map(({ name }) => name)])) });
  t.after(ready.stop);
  const models = join(ready.cwd, 'models');
  const data = Buffer.alloc(64, 3);
  const sha256 = createHash('sha256').update(data).digest('hex');
  const files = spec.files.map((file) => ({ ...file, size: data.length, sha256 }));
  for (const { folder, name } of files) {
    await fs.mkdir(join(models, folder), { recursive: true });
    await fs.writeFile(join(models, folder, name), data);
  }
  const studio = await startFakeStudio({ comfyConfig: { url: ready.url, is_remote: false, models_dir: models } });
  t.after(studio.stop);
  const sources = { ...readSources(), models: readSources().models.map((model) => model.id === 'video' ? { ...spec, files } : model) };
  const options = { directory: studio.progressDir, sources, studio: { origin: studio.url },
    engine: { probe: async () => ({ folder: ready.cwd, startedAt: Date.now() - 1000 }) } };
  await updateRecord((record) => {
    record.models.image.confirmation = { at: new Date().toISOString(), studioModelId: 'z_image', provenBy: 'tool',
      testId: 'test-00000000-0000-4000-8000-000000000001',
      result: { path: '/assets/generated/x.png', sha256: 'a'.repeat(64) } };
  }, studio.progressDir);
  await compare('video', { ...options, report: () => {} });
  const report = await check('video', options);
  assert.deepEqual(Object.keys(report.models), ['video']);
  assert.equal(report.models.video.ready, true);
  assert.equal(report.nextStep, 'test');
});

test('an engine without any known model folder leads to the setting that needs a value', async (t) => {
  const { check } = load();
  const engine = await startFakeEngine();
  t.after(engine.stop);
  const studio = await startFakeStudio({ comfyConfig: { url: engine.url, is_remote: false, models_dir: '/no/such/folder' } });
  t.after(studio.stop);
  const report = await check(undefined, { directory: studio.progressDir, studio: { origin: studio.url },
    engine: { probe: async () => ({ folder: engine.cwd, startedAt: Date.now() - 1000 }) } });
  assert.equal(report.nextStep, 'setting');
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

test('files left in the folder of an older install are named with the setting behind them', async (t) => {
  const { check, compare, downloadList, testOffer } = load();
  const { own, stale, files, options, move } = await oldInstall(t);
  await compare('image', options);
  const report = await check('image', options);
  assert.deepEqual(report.models.image.files.map(({ state }) => state), files.map(() => 'not_seen'));
  assert.ok(report.models.image.files.every((file) => file.path.startsWith(stale + '/')));
  assert.equal(report.nextStep, 'setting');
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
  assert.equal((await check('image', options)).nextStep, 'compare');
  await compare('image', options);
  const moved = await check('image', options);
  assert.equal(moved.nextStep, 'test');
  assert.deepEqual(moved.settings, [], 'another configured folder is legitimate while the engine sees every file');
});

test('a file list that the engine did not return proves nothing but is still named', async (t) => {
  const { check, compare, testOffer } = load();
  const { files, options, move } = await oldInstall(t, { unreadable: 'vae' });
  await move();
  await compare('image', options);
  const report = await check('image', options);
  const { name } = files.find(({ folder }) => folder === 'vae');
  assert.deepEqual(report.models.image.files.filter(({ state }) => state !== 'installed')
    .map((file) => [file.name, file.state]), [[name, 'not_checked']]);
  assert.deepEqual(report.settings, []);
  assert.equal(report.nextStep, 'attention');
  await assert.rejects(testOffer('image', options), (error) => {
    assert.equal(error.code, 'model.not_ready');
    assert.deepEqual(error.details.files.map((file) => file.name), [name]);
    return true;
  });
});

test('the video text encoder is found in the older clip folder', async (t) => {
  const { check } = load();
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
  const report = await check('video', { directory: studio.progressDir, studio: { origin: studio.url },
    sources: { ...all, models: all.models.map((model) => model === spec ? { ...spec, files } : model) },
    engine: { probe: async () => ({ folder: engine.cwd, startedAt: Date.now() - 1000 }) } });
  assert.equal(report.models.video.files.find(({ name }) => name === encoder.name).state, 'not_compared');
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
  const report = await check(undefined, options);
  assert.equal(report.scope, 'unconfirmed');
  assert.deepEqual(report.scopeReasons, ['address']);
  assert.equal(report.settings.length, 1);
  assert.equal(report.settings[0].current, engine.url);
  assert.equal(report.settings[0].needed, 'http://host.docker.internal:' + new URL(engine.url).port);
  assert.match(report.settings[0].where, /Settings/);
  assert.equal(report.engine.askInstalled, false);
  assert.equal(report.nextStep, 'setting');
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
