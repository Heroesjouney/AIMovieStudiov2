const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { createHash } = require('node:crypto');
const path = require('node:path');
const { tmpdir } = require('node:os');
const { startFakeEngine } = require('./helpers/fake-engine.cjs');
const { startFakeStudio } = require('./helpers/fake-studio.cjs');
const { startFileSource } = require('./helpers/file-source.cjs');
const rules = require('../../.agents/skills/aimovie-start/scripts/setup-rules.cjs');
const app = require('../../.agents/skills/aimovie-start/scripts/setup.cjs');
const { runDownload } = require('../../.agents/skills/aimovie-start/scripts/download.cjs');

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const workflows = path.resolve(__dirname, '../../backend/core/workflows');
const file = (base, name) => path.join(base, name);
const write = (method, body) => ({ method, body });
const models = rules.readSources().models;
const data = Buffer.alloc(4096, 7);
const roots = { unet: 'diffusion_models', clip: 'text_encoders', vae: 'vae', checkpoints: 'checkpoints',
  text_encoders: 'text_encoders' };

async function trial(t, source, index, { failImage = false, repeats = 1, stale = false } = {}) {
  const root = await fs.realpath(await fs.mkdtemp(path.join(tmpdir(), 'aimovie-whole-path-')));
  const disposers = [() => fs.rm(root, { recursive: true, force: true })];
  const verify = ['settings.json', 'custom-workflow.json', 'unrelated.safetensors'];
  try {
    const modelRoot = file(root, 'models');
    const modelDirs = Object.fromEntries(Object.values(roots).map((folder) => [folder, file(modelRoot, folder)]));
    for (const folder of Object.values(modelDirs)) await fs.mkdir(folder, { recursive: true });
    // The studio's setting may still name the folder of an older install.
    const configured = stale ? file(root, 'old/models') : modelRoot;
    for (const folder of Object.values(roots)) await fs.mkdir(file(configured, folder), { recursive: true });
    const config = { settings: 'unchanged', accessToken: 'fixture-private-key' };
    for (const name of verify) await fs.writeFile(file(root, name), JSON.stringify(config));
    const nodes = {};
    const sources = { hosts: ['127.0.0.1'], models: [] };
    const existing = [];
    for (const model of models) {
      const workflow = JSON.parse(await fs.readFile(file(workflows, model.workflow), 'utf8'));
      for (const type of rules.workflowFacts(workflow).nodes) nodes[type] = {};
      const files = model.files.map((entry) => ({ ...entry, size: data.length, sha256: digest(data),
        source: { url: source.url + '/' + entry.name, revision: 'fixture' } }));
      sources.models.push({ ...model, files });
      for (const entry of files.slice(1)) {
        const destination = file(modelDirs[roots[entry.folder]], entry.name);
        await fs.writeFile(destination, data);
        existing.push(destination);
      }
    }
    const initial = await Promise.all([...verify.map((name) => file(root, name)), ...existing]
      .map(async (filename) => [filename, await fs.readFile(filename)]));
    const fake = await startFakeEngine({ nodes, modelDirs, jobs: {
      'engine-image': { status: failImage ? { status_str: 'error' } : { status_str: 'success', completed: true } },
      'engine-video': { status: { status_str: 'success', completed: true } },
    } });
    disposers.push(fake.stop);
    const install = stale ? root : fake.cwd;
    if (stale) await fs.copyFile(fake.main, file(root, 'main.py'));
    const studio = await startFakeStudio({ comfyConfig: {
      url: fake.url, is_remote: false, models_dir: configured, auth_token: config.accessToken,
    } });
    disposers.push(studio.stop);
    const directory = studio.progressDir;
    const client = await app.readStudio({ origin: studio.url });
    const original = await client.request('/api/projects/', write('POST', { name: 'Unrelated Film ' + index }));
    const requestOffset = studio.requests.length;
    studio.respond('generate_image_api_generate_image_post', () => ({
      status: 'pending', job_id: 'image-job', metadata: { prompt_id: 'engine-image' },
    }));
    studio.respond('generate_shot_video_api_shots_video_post', () => ({
      status: 'pending', job_id: 'video-job', metadata: { prompt_id: 'engine-video' },
    }));
    studio.respond('check_status_api_generate_status__job_id__get', () => ({
      status: 'completed', image_paths: ['/assets/generated/test.png'],
    }));
    studio.respond('check_video_status_api_shots_video_status__job_id__get', () => ({
      status: 'completed', video_url: '/assets/setup/test.mp4',
    }));
    let background;
    const options = {
      directory, sources, studio: { origin: studio.url },
      engine: { probe: async () => ({ folder: install, startedAt: Date.now() - 2000 }) },
      async inspect(chosen) {
        const answer = await app.collectCheck(chosen, options);
        answer.studio.fresh = true; // The fake server runs in-process.
        return answer;
      },
      projectFiles: async () => [],
      imageUsable: async () => true,
      prove: async (kind, resource) => ({ path: resource, sha256: digest(data), file: file(root, kind), opens: true }),
      processIdentity: async () => 'fixture',
      launch(id) {
        background = runDownload(id, { directory, sources, ca: source.ca, identity: 'fixture' });
        return { log: 'fixture.log', failure: background.then(() => null, (error) => error) };
      },
    };
    const agree = (offer, words) => app.saveConsent({ offerId: offer.offerId, words }, directory);
    const download = async (model) => {
      const offer = await app.downloadList(model, options);
      assert.equal(offer.items.length, 1);
      assert.ok(offer.items[0].destination.startsWith(modelRoot + path.sep), offer.items[0].destination);
      await agree(offer, 'Download the one listed model file');
      assert.equal((await app.check(model, options)).nextStep, 'download_resume');
      await app.downloadStart(options);
      await background;
      assert.equal((await app.downloadStatus(options)).state, 'finished');
      assert.equal((await app.status(directory)).download, 'finished');
      assert.equal((await app.downloadList(model, options)).offerId, null);
    };
    const testModel = async (model) => {
      const offer = await app.testOffer(model, options);
      assert.deepEqual(offer.items.map((item) => item.model), [model]);
      await agree(offer, 'Run the one listed local test');
      const started = await app.testStart(options);
      assert.equal(started.model, model);
      return app.testStatus(options);
    };

    assert.equal(rules.statusFromRecord(rules.readRecord(directory)).ask, 'first_launch');
    assert.equal((await app.check(undefined, options)).scope, 'local');
    if (stale) {
      const vae = existing.find((name) => name.endsWith('ae.safetensors'));
      const left = file(configured, path.relative(modelRoot, vae));
      await fs.rename(vae, left);
      const report = await app.check(undefined, options);
      assert.deepEqual(report.models.image.files.filter(({ state }) => state === 'not_seen').map((entry) => entry.path), [left]);
      assert.deepEqual(report.settings.map(({ current, needed }) => [current, needed]), [[configured, modelRoot]]);
      assert.equal(report.nextStep, 'setting');
      const held = await app.downloadList('image', options);
      assert.equal(held.offerId, null);
      assert.equal(held.withheld[0].reason, 'not_seen');
      await fs.rename(left, vae); // The director moves the file.
      assert.deepEqual((await app.check(undefined, options)).settings, []);
    }
    await app.compare(undefined, { ...options, report: () => {} });
    assert.equal((await app.check(undefined, options)).nextStep, 'download_list');
    const sourceOffset = source.requests.length;
    await download('image');
    assert.equal((await app.check('image', options)).nextStep, 'test');
    const image = await testModel('image');
    if (failImage) {
      assert.equal(image.state, 'failed');
      const video = await app.downloadList('video', options);
      assert.equal(video.offerId, null);
      assert.equal(video.withheld[0].reason, 'image_first');
      assert.equal(source.requests.length - sourceOffset, 1);
      assert.equal(studio.count('generate_shot_video_api_shots_video_post'), 0);
      return;
    }
    assert.equal(image.state, 'succeeded');
    await download('video');
    assert.equal((await testModel('video')).state, 'succeeded');
    const complete = await app.finish(options);
    assert.equal(complete.complete, true);
    const testId = complete.deletion.project.id;
    assert.notEqual(testId, original.id);
    await agree(complete.deletion, 'Delete only this test project and the listed contents');
    assert.equal((await app.removeTestProject(options)).deleted, true);
    assert.equal((await app.check(undefined, options)).nextStep, 'finish');
    assert.equal(source.requests.length - sourceOffset, 2);

    // Set the same studio up again from nothing. The files are already there, so only the tests run.
    for (let run = 1; run < repeats; run++) {
      await fs.rm(file(directory, 'setup.json'));
      await app.check(undefined, options);
      await app.compare(undefined, { ...options, report: () => {} });
      assert.equal((await app.check(undefined, options)).nextStep, 'test');
      assert.equal((await testModel('image')).state, 'succeeded');
      assert.equal((await testModel('video')).state, 'succeeded');
      const again = await app.finish(options);
      assert.equal(again.complete, true);
      await agree(again.deletion, 'Delete only this test project and the listed contents');
      assert.equal((await app.removeTestProject(options)).deleted, true);
      assert.deepEqual([...studio.projects.keys()], [original.id]);
    }
    assert.equal(source.requests.length - sourceOffset, 2, 'repeated setup downloads nothing');

    const allowed = new Set([
      'create_project_api_projects__post', 'generate_image_api_generate_image_post',
      'create_shot_api_shots__post', 'generate_shot_video_api_shots_video_post',
      'delete_project_api_projects__project_id__delete',
    ]);
    for (const request of studio.requests.slice(requestOffset)) {
      if (request.method === 'GET') continue;
      assert.ok(allowed.has(request.operationId), request.operationId);
      if (request.method === 'DELETE') assert.equal(request.params.project_id, testId);
      if (request.body?.project_id) assert.equal(request.body.project_id, testId);
    }
    assert.ok(studio.projects.has(original.id));
    for (const [filename, bytes] of initial) assert.deepEqual(await fs.readFile(filename), bytes, filename);
    assert.doesNotMatch(await fs.readFile(file(directory, 'setup.json'), 'utf8'), /fixture-private-key/);

    if (index === 9) {
      const recordPath = file(directory, 'setup.json');
      const originalRecord = await fs.readFile(recordPath);
      const movedFolder = file(root, 'Moved ComfyUI');
      await app.check(undefined, { ...options, engine: {
        probe: async () => ({ folder: movedFolder, startedAt: Date.now() - 2000 }),
      } });
      const moved = rules.readRecord(directory);
      assert.equal(moved.models.image.removal.reason, 'engine_moved');
      assert.equal(moved.models.video.removal.detail, movedFolder);
      await fs.writeFile(recordPath, originalRecord);
      await fs.unlink(existing.find((name) => name.endsWith('ae.safetensors')));
      assert.deepEqual((await app.status(directory)).changed, ['image']);
      await fs.appendFile(existing.find((name) => name.endsWith('gemma_3_12B_it_fp4_mixed.safetensors')), 'changed');
      assert.deepEqual((await app.status(directory)).changed, ['image', 'video']);
    }
  } finally {
    for (const dispose of disposers.reverse()) await dispose();
  }
}

test('ten full scripted setup sessions preserve unrelated project, settings, workflow, and model data', async (t) => {
  const source = await startFileSource(Object.fromEntries(models.flatMap(({ files }) => files)
    .map(({ name }) => ['/' + name, { data }])));
  t.after(source.stop);
  for (let index = 0; index < 10; index++) await trial(t, source, index);
  await trial(t, source, 10, { failImage: true });
  await trial(t, source, 11, { repeats: 10 });
});

test('setup with the models folder of an older install in the settings still confirms both models', async (t) => {
  const source = await startFileSource(Object.fromEntries(models.flatMap(({ files }) => files)
    .map(({ name }) => ['/' + name, { data }])));
  t.after(source.stop);
  await trial(t, source, 12, { stale: true });
});
