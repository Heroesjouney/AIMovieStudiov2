const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { createHash } = require('node:crypto');
const path = require('node:path');
const { tmpdir } = require('node:os');
const { startFakeEngine } = require('./helpers/fake-engine.cjs');
const { startFakeStudio } = require('./helpers/fake-studio.cjs');
const { startFileSource } = require('./helpers/file-source.cjs');
const { studioDrivers } = require('./helpers/models.cjs');
const { previousRecords } = require('./helpers/setup-records.cjs');
const rules = require('../../.agents/skills/aimovie-start/scripts/setup-rules.cjs');
const app = require('../../.agents/skills/aimovie-start/scripts/setup.cjs');
const { runDownload } = require('../../.agents/skills/aimovie-start/scripts/download.cjs');

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const models = rules.readSources().models;
const data = Buffer.alloc(4096, 7);
const roots = { unet: 'diffusion_models', clip: 'text_encoders', vae: 'vae', checkpoints: 'checkpoints',
  text_encoders: 'text_encoders' };

// A computer with every approved file except the first one of each starter model. The studio's setting may
// still name the folder of an older install.
async function computerWithoutModels(t, { stale = false, record } = {}) {
  const root = await fs.realpath(await fs.mkdtemp(path.join(tmpdir(), 'aimovie-whole-path-')));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const source = await startFileSource(Object.fromEntries(models.flatMap(({ files }) => files)
    .map(({ name }) => ['/' + name, { data }])));
  t.after(source.stop);
  const own = path.join(root, 'models');
  const configured = stale ? path.join(root, 'old/models') : own;
  const modelDirs = {};
  for (const folder of Object.values(roots)) {
    modelDirs[folder] = path.join(own, folder);
    for (const base of [own, configured]) await fs.mkdir(path.join(base, folder), { recursive: true });
  }
  const untouched = ['settings.json', 'custom-workflow.json', 'unrelated.safetensors'].map((name) => path.join(root, name));
  for (const file of untouched) await fs.writeFile(file, 'unchanged');
  const sources = { hosts: ['127.0.0.1'], models: models.map((model) => ({ ...model, files: model.files.map((entry) => ({ ...entry,
    size: data.length, sha256: digest(data), source: { url: source.url + '/' + entry.name, revision: 'fixture' } })) })) };
  for (const { files } of sources.models) {
    for (const entry of files.slice(1)) {
      const file = path.join(modelDirs[roots[entry.folder]], entry.name);
      await fs.writeFile(file, data);
      untouched.push(file);
    }
  }
  const before = await Promise.all(untouched.map((file) => fs.readFile(file)));
  const engine = await startFakeEngine({ modelDirs });
  t.after(engine.stop);
  const studio = await startFakeStudio({ drivers: studioDrivers, comfyConfig: {
    url: engine.url, is_remote: false, models_dir: configured, auth_token: 'fixture-private-key' } });
  t.after(studio.stop);
  const directory = studio.progressDir;
  if (record) await fs.writeFile(path.join(directory, 'setup.json'), JSON.stringify(record));
  let background;
  const options = {
    directory, sources, studio: { origin: studio.url },
    engine: { probe: async () => ({ folder: root, startedAt: Date.now() - 2000 }) },
    storage: async () => ({ path: '/', free: 1e12 }),
    processIdentity: async () => 'fixture',
    launch(id) {
      background = runDownload(id, { directory, sources, ca: source.ca, identity: 'fixture' });
      return { log: 'fixture.log', failure: background.then(() => null, (error) => error) };
    },
  };
  await fs.writeFile(path.join(root, 'main.py'), '');
  return {
    own, configured, modelDirs, source, studio, directory, options,
    finished: () => background,
    async verifyUntouched() {
      for (const [index, file] of untouched.entries()) assert.deepEqual(await fs.readFile(file), before[index], file);
      for (const [url, log] of [['studio', studio.requests],
        ['engine', (await fs.readFile(engine.log, 'utf8')).trim().split('\n').map(JSON.parse)]]) {
        assert.ok(log.length && log.every(({ method }) => method === 'GET'), url);
      }
      assert.doesNotMatch(await fs.readFile(path.join(directory, 'setup.json'), 'utf8'), /fixture-private-key/);
    },
  };
}

async function download(computer, model) {
  const { directory, options, own, finished } = computer;
  const offer = await app.downloadList(model, options);
  assert.deepEqual(offer.items.map((item) => item.model), [model]);
  assert.deepEqual([offer.withheld, offer.fit.verdict], [[], 'not_proven']);
  assert.ok(offer.items[0].destination.startsWith(own + path.sep), offer.items[0].destination);
  await app.saveConsent({ offerId: offer.offerId, words: 'Download the one listed model file' }, directory);
  await app.downloadStart(options);
  await finished();
  assert.equal((await app.downloadStatus(options)).state, 'finished');
  assert.equal((await app.status(directory)).download, 'finished');
  assert.equal((await app.downloadList(model, options)).offerId, null);
}

test('each starter model is downloaded on its own, the video model before the image model', async (t) => {
  const computer = await computerWithoutModels(t);
  const { directory, options, source } = computer;
  assert.equal((await app.check(options)).check, 'passed');
  await app.compare(undefined, { ...options, report: () => {} });
  await download(computer, 'video');
  assert.equal(source.requests.length, 1);
  assert.equal((await app.downloadList('image', options)).items.length, 1, 'the image model is still offered');
  await download(computer, 'image');
  assert.equal(source.requests.length, 2);
  const record = rules.readRecord(directory);
  assert.deepEqual([record.models, record.testProject], [{ image: {}, video: {} }, undefined]);
  await computer.verifyUntouched();
});

test('a file left in the folder of an older install is moved by the director, not downloaded again', async (t) => {
  const computer = await computerWithoutModels(t, { stale: true });
  const { own, configured, options } = computer;
  const inPlace = path.join(own, 'vae', 'ae.safetensors');
  const left = path.join(configured, 'vae', 'ae.safetensors');
  await fs.rename(inPlace, left);
  assert.deepEqual((await app.check(options)).settings.map(({ current, needed }) => [current, needed]), [[configured, own]]);
  const held = await app.downloadList('image', options);
  assert.equal(held.offerId, null);
  assert.deepEqual(held.withheld, [{ model: 'image', reason: 'not_seen', files: [{ name: 'ae.safetensors', blocked: null, path: left }] }]);
  await fs.rename(left, inPlace);
  assert.deepEqual((await app.check(options)).settings, []);
  await app.compare(undefined, { ...options, report: () => {} });
  await download(computer, 'image');
  await computer.verifyUntouched();
});

test('a record of the older setup keeps its tests and its test project through a check and a download', async (t) => {
  const record = previousRecords().finished;
  const computer = await computerWithoutModels(t, { record });
  const { directory, options } = computer;
  await app.check(options);
  await app.compare(undefined, { ...options, report: () => {} });
  await download(computer, 'video');
  const saved = rules.readRecord(directory);
  for (const field of ['startedAt', 'completedAt', 'models', 'testProject']) assert.deepEqual(saved[field], record[field], field);
  assert.deepEqual(saved.consents.slice(0, record.consents.length), record.consents);
  assert.equal(computer.studio.count('delete_project_api_projects__project_id__delete'), 0);
});
