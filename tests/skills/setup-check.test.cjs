const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { join } = require('node:path');
const { startFakeEngine } = require('./helpers/fake-engine.cjs');
const { startFakeStudio } = require('./helpers/fake-studio.cjs');

const load = () => require('../../.agents/skills/aimovie-start/scripts/setup.cjs');
const { readRecord } = require('../../.agents/skills/aimovie-start/scripts/setup-rules.cjs');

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
