const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { createHash } = require('node:crypto');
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
