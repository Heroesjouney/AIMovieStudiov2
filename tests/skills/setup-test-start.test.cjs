const { test } = require('node:test');
const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');
const { startFakeStudio } = require('./helpers/fake-studio.cjs');
const rules = require('../../.agents/skills/aimovie-start/scripts/setup-rules.cjs');

const load = () => require('../../.agents/skills/aimovie-start/scripts/setup.cjs');

async function fixture(t, readStudio = {}) {
  const app = load();
  const studio = await startFakeStudio();
  t.after(studio.stop);
  const directory = studio.progressDir;
  const client = await app.readStudio({ origin: studio.url, ...readStudio });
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
  const { app, client, studio, directory, options } = await fixture(t);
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
  const testShots = () => client.request('/api/shots/' + before.testProject.id);
  const video = await app.testStart(options);
  assert.equal(video.model, 'video');
  const [shot] = await testShots();
  assert.ok(!shot.hidden, 'the director can find the test shot in the studio');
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

async function agreed(f, model) {
  const offer = await f.app.testOffer(model, f.options);
  await f.app.saveConsent({ offerId: offer.offerId, words: 'Run one test' }, f.directory);
}

const refuse = (status) => () => { throw Object.assign(new Error('refused'), { status }); };
const image = 'generate_image_api_generate_image_post';

test('a refusal before or at submission is a failed test, while a server error stays unknown', async (t) => {
  for (const [operation, status, state, calls] of [
    ['create_project_api_projects__post', 500, 'failed', 0],
    [image, 422, 'failed', 1],
    [image, 500, 'unknown', 1],
  ]) {
    const f = await fixture(t);
    f.studio.respond(operation, refuse(status));
    await agreed(f, 'image');
    const code = state === 'failed' ? 'test.failed' : 'test.unknown_result';
    await assert.rejects(f.app.testStart(f.options), (error) => {
      assert.equal(error.code, code, operation + ' ' + status);
      if (state === 'failed') assert.match(error.details.cause, /studio/i);
      return true;
    });
    assert.equal(rules.readRecord(f.directory).models.image.test.state, state);
    assert.equal(f.studio.count(image), calls);
  }
});

test('a taken project identity gets another name in the same start', async (t) => {
  const f = await fixture(t);
  f.studio.respond(image, () => ({ job_id: 'job', metadata: { prompt_id: 'engine' }, status: 'pending' }));
  // The studio turns this different name into the identity that setup would use.
  await f.client.request('/api/projects/', { method: 'POST', body: { name: 'AI Movie Studio: Setup Test' } });
  await agreed(f, 'image');
  const started = await f.app.testStart(f.options);
  assert.equal(started.state, 'running');
  assert.match(started.project.name, /^AI Movie Studio Setup Test [a-f\d]{8}$/);
  assert.equal(rules.readRecord(f.directory).testProject.id, started.project.id);
});

test('a refused image test leaves neither model confirmed', async (t) => {
  const f = await fixture(t);
  await rules.updateRecord((record) => {
    record.models.video.confirmation = { at: new Date().toISOString(), studioModelId: 'ltx_video_2_3', provenBy: 'tool',
      testId: 'test-00000000-0000-4000-8000-000000000001', result: { path: '/assets/setup/x.mp4', sha256: 'a'.repeat(64) } };
  }, f.directory);
  await agreed(f, 'image');
  f.studio.respond(image, () => ({ job_id: 'job', status: 'failed', error_message: 'node refused' }));
  await assert.rejects(f.app.testStart(f.options), { code: 'test.failed' });
  const { models } = rules.readRecord(f.directory);
  assert.equal(models.image.confirmation, undefined);
  assert.equal(models.video.confirmation, undefined);
});

const slowly = (ms, reply) => async () => {
  await delay(ms, undefined, { ref: false });
  return reply;
};
const accepted = { job_id: 'job', metadata: { prompt_id: 'engine' }, status: 'pending' };

test('a submission may take longer than one read and still gives a test to follow', async (t) => {
  const f = await fixture(t, { timeout: 400 });
  f.studio.respond(image, slowly(900, accepted));
  await agreed(f, 'image');
  const started = await f.app.testStart({ ...f.options, readLimit: 400, startLimit: 10_000 });
  assert.equal(started.state, 'running');
  assert.equal(rules.readRecord(f.directory).models.image.test.engineJobId, 'engine');
});

test('the whole start ends within its limit, whichever part is slow', async (t) => {
  const project = 'create_project_api_projects__post';
  for (const [operation, code, calls] of [[image, 'test.unknown_result', 1], [project, 'test.failed', 0]]) {
    const f = await fixture(t);
    f.studio.respond(operation, slowly(6000, accepted));
    await agreed(f, 'image');
    const begun = performance.now();
    await assert.rejects(f.app.testStart({ ...f.options, readLimit: 500, startLimit: 1500 }), { code });
    assert.ok(performance.now() - begun < 4000, operation);
    assert.equal(f.studio.count(image), calls);
    await assert.rejects(f.app.testStart(f.options), { code: 'consent.required' });
  }
});

test('nothing is sent when too little of the limit remains for an answer', async (t) => {
  const f = await fixture(t);
  f.studio.respond(image, () => accepted);
  await agreed(f, 'image');
  const inspect = async () => { await delay(700); return f.context; };
  await assert.rejects(f.app.testStart({ ...f.options, inspect, readLimit: 500, startLimit: 1000 }), { code: 'test.failed' });
  assert.equal(f.studio.count(image), 0);
});

test('an unused older agreement never repeats a failed test', async (t) => {
  const f = await fixture(t);
  await agreed(f, 'image');
  await agreed(f, 'image');
  f.studio.respond(image, () => ({ job_id: 'job', status: 'failed', error_message: 'node refused' }));
  await assert.rejects(f.app.testStart(f.options), { code: 'test.failed' });
  await assert.rejects(f.app.testStart(f.options), (error) => {
    assert.equal(error.code, 'consent.required');
    assert.deepEqual(error.details.reasons, ['used_up']);
    return true;
  });
  assert.equal(f.studio.count(image), 1);
  f.studio.respond(image, () => accepted);
  await agreed(f, 'image');
  assert.equal((await f.app.testStart(f.options)).state, 'running');
});

test('the next test is not announced when the agreement is older than the last video attempt', async (t) => {
  const f = await fixture(t);
  f.studio.respond(image, () => accepted);
  const offer = await f.app.testOffer(undefined, f.options);
  await f.app.saveConsent({ offerId: offer.offerId, words: 'Run both' }, f.directory);
  await f.app.testStart(f.options);
  const succeed = (videoAttempt) => rules.updateRecord((record) => {
    const { image: tested, video } = record.models;
    Object.assign(tested.test, { state: 'succeeded', endedAt: new Date().toISOString() });
    if (!videoAttempt) return;
    record.consents.push({ id: 'consent-00000000-0000-4000-8000-000000000009', kind: 'test', words: 'Yes',
      at: tested.test.startedAt, items: [{ model: 'video', studioModelId: 'ltx_video_2_3', usedAt: tested.test.startedAt }] });
    video.test = { id: 'test-00000000-0000-4000-8000-000000000009', state: 'failed',
      consentId: 'consent-00000000-0000-4000-8000-000000000009',
      startedAt: new Date(Date.parse(tested.test.startedAt) - 1).toISOString(), endedAt: tested.test.startedAt };
    record.consents[0].at = new Date(Date.parse(tested.test.startedAt) - 1).toISOString();
  }, f.directory);
  await succeed(false);
  assert.equal((await f.app.testStatus(f.options)).nextTest, 'video');
  await succeed(true);
  assert.equal((await f.app.testStatus(f.options)).nextTest, null);
});
