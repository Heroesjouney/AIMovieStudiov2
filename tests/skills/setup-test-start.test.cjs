const { test } = require('node:test');
const assert = require('node:assert/strict');
const { startFakeStudio } = require('./helpers/fake-studio.cjs');
const rules = require('../../.agents/skills/aimovie-start/scripts/setup-rules.cjs');

const load = () => require('../../.agents/skills/aimovie-start/scripts/setup.cjs');

async function fixture(t) {
  const app = load();
  const studio = await startFakeStudio();
  t.after(studio.stop);
  const directory = studio.progressDir;
  const client = await app.readStudio({ origin: studio.url });
  const context = {
    directory, state: 'running', observed: { scope: 'local', folder: '/fake/ComfyUI' },
    studio: { ...client, fresh: true }, projects: [],
    modelFacts: new Map([
      ['image', { spec: { studioModelId: 'z_image' }, files: [], nodes: [], ready: true, verdict: { verdict: 'fits' } }],
      ['video', { spec: { studioModelId: 'ltx_video_2_3' }, files: [], nodes: [], ready: true, verdict: { verdict: 'fits' } }],
    ]),
  };
  const options = { directory, inspect: async () => context, imageUsable: async () => true };
  return { app, client, studio, context, directory, options };
}

test('parallel starts use one consent once and a four-second video uses the confirmed image twice', async (t) => {
  const { app, studio, directory, options } = await fixture(t);
  studio.respond('generate_image_api_generate_image_post', () => ({
    job_id: 'image-studio-job', metadata: { prompt_id: 'image-engine-job' }, status: 'pending',
  }));
  studio.respond('generate_shot_video_api_shots_video_post', () => ({
    job_id: 'video-studio-job', metadata: { prompt_id: 'video-engine-job' }, status: 'pending',
  }));
  const offer = await app.testOffer(undefined, options);
  assert.deepEqual(offer.items.map((item) => item.model), ['image', 'video']);
  await app.saveConsent({ offerId: offer.offerId, words: 'Run both local tests' }, directory);

  const results = await Promise.allSettled([app.testStart(options), app.testStart(options)]);
  assert.equal(results.filter(({ status }) => status === 'fulfilled').length, 1);
  assert.equal(studio.count('generate_image_api_generate_image_post'), 1);
  assert.equal(studio.count('create_project_api_projects__post'), 1);
  const before = rules.readRecord(directory);
  assert.equal(before.models.image.test.engineJobId, 'image-engine-job');
  const image = '/assets/generated/setup-test.png';
  await rules.updateRecord((record) => {
    const at = new Date().toISOString();
    const previous = record.models.image.test;
    Object.assign(previous, { state: 'succeeded', endedAt: at });
    record.models.image.confirmation = { at, studioModelId: 'z_image', testId: previous.id, provenBy: 'tool',
      result: { path: image, sha256: 'a'.repeat(64) } };
  }, directory);
  const video = await app.testStart(options);
  assert.equal(video.model, 'video');
  const request = studio.requests.find(({ operationId }) => operationId === 'generate_shot_video_api_shots_video_post');
  assert.equal(request.body.duration_seconds, 4);
  assert.equal(request.body.first_frame_path, image);
  assert.equal(request.body.last_frame_path, image);
  assert.equal(request.body.skip_continuity, true);
  assert.equal(request.body.project_id, before.testProject.id);
  assert.equal(request.body.model_id, 'ltx_video_2_3');
});

test('a lost engine job identity consumes the consent and remote scope refuses before submitting', async (t) => {
  const { app, studio, context, directory, options } = await fixture(t);
  studio.respond('generate_image_api_generate_image_post', () => ({ job_id: 'received', status: 'pending' }));
  const offer = await app.testOffer('image', options);
  await app.saveConsent({ offerId: offer.offerId, words: 'Run one test' }, directory);
  context.observed.scope = 'remote';
  await assert.rejects(app.testStart(options), { code: 'engine.not_local' });
  assert.equal(studio.count('generate_image_api_generate_image_post'), 0);
  context.observed.scope = 'local';
  await assert.rejects(app.testStart(options), { code: 'test.unknown_result' });
  assert.equal(rules.readRecord(directory).models.image.test.state, 'unknown');
  await assert.rejects(app.testStart(options), { code: 'consent.required' });
  assert.equal(studio.count('generate_image_api_generate_image_post'), 1);
});

test('an unreadable studio start time blames the studio server, not the engine', async (t) => {
  const { app, context, options } = await fixture(t);
  context.studio.fresh = false;
  context.studio.restartNeeded = false;
  await assert.rejects(app.testOffer('image', options), (error) => {
    assert.equal(error.code, 'engine.not_local');
    assert.deepEqual(error.details, { facts: ['studio_start'] });
    return true;
  });
});
