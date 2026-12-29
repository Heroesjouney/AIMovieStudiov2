const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { createHash } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const { startFakeEngine } = require('./helpers/fake-engine.cjs');
const { startFakeStudio } = require('./helpers/fake-studio.cjs');
const { startFileSource } = require('./helpers/file-source.cjs');
const rules = require('../../.agents/skills/aimovie-start/scripts/setup-rules.cjs');

const load = () => require('../../.agents/skills/aimovie-start/scripts/setup.cjs');

test('no request precedes consent, and stop resumes the same offer without a second consent', async (t) => {
  const { downloadList, saveConsent, downloadStart, downloadStatus, downloadStop } = load();
  const { runDownload } = require('../../.agents/skills/aimovie-start/scripts/download.cjs');
  const directory = await fs.realpath(await fs.mkdtemp(join(tmpdir(), 'aimovie-download-commands-')));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const data = Buffer.alloc(2048, 42);
  const route = { data, cutAt: 400 };
  const source = await startFileSource({ '/pinned': route });
  t.after(source.stop);
  const file = { name: 'image.safetensors', size: data.length, source: { url: source.url + '/pinned' },
    purpose: 'Draws', license: { name: 'Fixture', url: 'https://example.test' }, access: 'open',
    sha256: createHash('sha256').update(data).digest('hex') };
  const ctx = {
    directory, state: 'running', observed: { scope: 'local' },
    modelFacts: new Map([['image', { verdict: { verdict: 'not_proven' }, files: [
      { entry: file, directories: [directory], report: { state: 'missing', blocked: null } },
    ] }]]),
  };
  const sources = { hosts: ['127.0.0.1'], models: [{ id: 'image', incomplete: [], files: [file] }] };
  let worker;
  let controller;
  const options = {
    directory, inspect: async () => ctx, storage: async () => ({ path: directory, free: 100_000 }),
    processIdentity: async () => 'fixture',
    launch(id) {
      controller = new AbortController();
      worker = runDownload(id, { directory, sources, signal: controller.signal, ca: source.ca, identity: 'fixture' });
      return { log: 'fixture.log', failure: worker.then(() => null, (error) => error) };
    },
    signal() { controller.abort(); },
  };
  const lowSpace = { ...options, storage: async () => ({ path: directory, free: 0 }) };
  const withheld = await downloadList('image', lowSpace);
  assert.equal(withheld.offerId, null);
  assert.equal(withheld.volumes[0].missing, 2253);
  const offer = await downloadList('image', options);
  assert.equal(offer.items[0].destination, join(directory, file.name));
  await assert.rejects(downloadStart(options), { code: 'consent.required' });
  assert.deepEqual(source.requests, []);
  await saveConsent({ offerId: offer.offerId, words: 'Download the image weights' }, directory);
  await assert.rejects(downloadStart(lowSpace), { code: 'download.not_enough_space' });
  assert.deepEqual(source.requests, []);
  await downloadStart(options);
  await downloadStop(options);
  await worker;
  const stopped = await downloadStatus(options);
  assert.equal(stopped.state, 'stopped');
  await assert.rejects(fs.stat(join(directory, file.name)), { code: 'ENOENT' });

  delete route.cutAt;
  const secondOffer = await downloadList('image', options);
  assert.equal(secondOffer.consentCovers, true);
  assert.equal(secondOffer.offerId, null);
  await downloadStart(options);
  await worker;
  assert.equal((await downloadStatus(options)).state, 'finished');
  assert.deepEqual(await fs.readFile(join(directory, file.name)), data);
  assert.equal(rules.readRecord(directory).consents.length, 1);
});

test('too little free space refuses the start and a recycled PID is never signalled', async (t) => {
  const { downloadList, downloadStart, downloadStop } = load();
  const directory = await fs.mkdtemp(join(tmpdir(), 'aimovie-download-refusals-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const options = {
    directory, inspect: async () => ({ directory, state: 'not_responding', observed: { scope: 'unconfirmed' } }),
    launch: () => assert.fail('download unexpectedly launched'),
    signal: () => assert.fail('an unrelated process was signalled'),
  };
  await assert.rejects(downloadList(undefined, options), { code: 'engine.not_responding' });
  await assert.rejects(downloadStart({ ...options, inspect: async () => ({
    directory, state: 'running', observed: { scope: 'remote', scopeReasons: ['address'] },
  }) }), { code: 'engine.not_local' });
  assert.equal((await downloadStop(options)).state, 'none');

  const now = new Date().toISOString();
  await rules.updateRecord((record) => {
    const offer = rules.storeOffer(record, 'download', [{ name: 'fixture.safetensors', size: 1,
      source: 'https://example.test/fixture', destination: join(directory, 'fixture.safetensors') }], now);
    const { consentId } = rules.acceptOffer(record, offer.id, 'Yes', now);
    record.download = { id: 'download-38ce6ee0-b8b1-4fff-856e-fc23e33efe94', consentId, startedAt: now,
      process: { pid: process.pid, startedAt: 'earlier' }, files: [] };
  }, directory);
  await delay(1);
  assert.equal((await downloadStop({ ...options, processIdentity: async () => 'later' })).state, 'stopped');
});

test('old and new folder names side by side still give one exact destination per file', async (t) => {
  const { downloadList } = load();
  const engine = await startFakeEngine();
  t.after(engine.stop);
  const configured = join(await fs.realpath(engine.cwd), 'models');
  const extra = join(await fs.realpath(engine.cwd), 'more-models');
  const all = ['unet', 'diffusion_models', 'clip', 'text_encoders', 'vae'];
  for (const root of [configured, extra]) {
    for (const folder of all) await fs.mkdir(join(root, folder), { recursive: true });
  }
  const studio = await startFakeStudio({ comfyConfig: { url: engine.url, is_remote: false,
    models_dir: configured, extra_model_dirs: [extra] } });
  t.after(studio.stop);
  const options = { directory: studio.progressDir, studio: { origin: studio.url },
    engine: { probe: async () => ({ folder: engine.cwd, startedAt: Date.now() - 1000 }) },
    storage: async () => ({ path: '/', free: 1e12 }) };
  const destinations = async () => (await downloadList('image', options)).items
    .map(({ destination }) => destination.replace(configured, '')).sort();
  const names = Object.fromEntries(rules.readSources().models[0].files.map(({ folder, name }) => [folder, name]));
  assert.deepEqual(await destinations(), ['/diffusion_models/' + names.unet, '/text_encoders/' + names.clip,
    '/vae/' + names.vae].sort());
  await fs.rm(join(configured, 'text_encoders'), { recursive: true });
  assert.ok((await destinations()).includes('/clip/' + names.clip));
  for (const root of [configured, extra]) await fs.rm(join(root, 'vae'), { recursive: true });
  await assert.rejects(downloadList('image', options), { code: 'download.destination_unknown' });
});

test('a stale models setting never sends files past the folders of the running engine', async (t) => {
  const { downloadList, downloadStart, saveConsent } = load();
  const engine = await startFakeEngine();
  t.after(engine.stop);
  const own = join(await fs.realpath(engine.cwd), 'models');
  const stale = join(await fs.realpath(engine.cwd), '../OldComfyUI/models');
  const folders = ['diffusion_models', 'text_encoders', 'vae', 'checkpoints'];
  for (const folder of folders) await fs.mkdir(join(stale, folder), { recursive: true });
  const studio = await startFakeStudio({ comfyConfig: { url: engine.url, is_remote: false,
    models_dir: stale, checkpoints_dir: join(stale, 'checkpoints') } });
  t.after(studio.stop);
  const options = { directory: studio.progressDir, studio: { origin: studio.url },
    engine: { probe: async () => ({ folder: engine.cwd, startedAt: Date.now() - 1000 }) },
    storage: async () => ({ path: '/', free: 1e12 }), launch: () => assert.fail('download unexpectedly launched') };
  const inside = (offer, root) => offer.items.length > 0
    && offer.items.every(({ destination }) => destination.startsWith(root + '/'));

  const before = await downloadList('image', options);
  assert.ok(inside(before, stale), 'a folder that the engine root lacks is still found elsewhere');
  await saveConsent({ offerId: before.offerId, words: 'Download these files' }, studio.progressDir);

  for (const folder of folders) await fs.mkdir(join(own, folder), { recursive: true });
  const after = await downloadList('image', options);
  assert.ok(inside(after, own), after.items[0].destination);
  assert.equal(after.consentCovers, false);
  assert.ok(after.offerId);
  await assert.rejects(downloadStart(options), (error) => {
    assert.equal(error.code, 'consent.required');
    assert.deepEqual(error.details.reasons, ['changed']);
    assert.ok(error.details.changes.every(({ fields }) => fields.join() === 'destination'));
    return true;
  });

  await rules.updateRecord((record) => {
    record.models.image.confirmation = { at: new Date().toISOString(), studioModelId: 'z_image', provenBy: 'tool',
      testId: 'test-00000000-0000-4000-8000-000000000001',
      result: { path: '/assets/generated/x.png', sha256: 'a'.repeat(64) } };
  }, studio.progressDir);
  assert.ok(inside(await downloadList('video', options), own), 'a stale checkpoints folder comes later too');
});

test('the video text encoder goes to the older clip folder only when it is the one that exists', async (t) => {
  const { downloadList } = load();
  const engine = await startFakeEngine();
  t.after(engine.stop);
  const models = join(await fs.realpath(engine.cwd), 'models');
  for (const folder of ['clip', 'checkpoints']) await fs.mkdir(join(models, folder), { recursive: true });
  const studio = await startFakeStudio({ comfyConfig: { url: engine.url, is_remote: false, models_dir: models } });
  t.after(studio.stop);
  await rules.updateRecord((record) => {
    record.models.image.confirmation = { at: new Date().toISOString(), studioModelId: 'z_image', provenBy: 'tool',
      testId: 'test-00000000-0000-4000-8000-000000000001',
      result: { path: '/assets/generated/x.png', sha256: 'a'.repeat(64) } };
  }, studio.progressDir);
  const { name } = rules.readSources().models[1].files.find(({ folder }) => folder === 'text_encoders');
  const destination = async () => (await downloadList('video', { directory: studio.progressDir,
    studio: { origin: studio.url }, storage: async () => ({ path: '/', free: 1e12 }),
    engine: { probe: async () => ({ folder: engine.cwd, startedAt: Date.now() - 1000 }) },
  })).items.find((item) => item.name === name).destination;
  assert.equal(await destination(), join(models, 'clip', name));
  await fs.mkdir(join(models, 'text_encoders'));
  assert.equal(await destination(), join(models, 'text_encoders', name));
  await fs.rmdir(join(models, 'text_encoders'));
  await fs.symlink(join(models, 'clip'), join(models, 'text_encoders'), 'junction');
  assert.equal(await destination(), join(models, 'clip', name));
});
