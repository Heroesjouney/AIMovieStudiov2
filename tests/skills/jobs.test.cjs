const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const { startFakeStudio } = require('./helpers/fake-studio.cjs');
const { localStudio, readyScene, saveFilm } = require('./helpers/film.cjs');
const { planStep, projectKey } = require('./helpers/journals.cjs');

const studio = path.join(__dirname, '../../.agents/skills/aimovie-cli/scripts/studio.cjs');
const progress = path.join(__dirname, '../../.agents/skills/aimovie-guide/scripts/progress.cjs');
const project = { id: 'forest', name: 'Forest', created_at: '2026-12-28T12:00:00Z' };
const key = projectKey(project.id);
const stepId = 'step-00000000-0000-4000-8000-000000000001';
const submit = 'generate_shot_video_api_shots_video_post';
const poll = 'check_video_status_api_shots_video_status__job_id__get';

async function fixture(t, { audio = false } = {}) {
  const model = audio ? 'fal_elevenlabs' : 'fal_seedance_2_5';
  const fake = await startFakeStudio(localStudio);
  t.after(() => fake.stop());
  fake.projects.set(project.id, project);
  if (audio) readyScene(fake);
  fake.shots.set(project.id, new Map([['opening', { id: 'opening', project_id: project.id, video_takes: [] }]]));
  const now = project.created_at;
  const operation = audio ? 'start_audio_job' : 'generate_shot_video';
  const criterion = audio ? 'sound_saved' : 'take_approved';
  await saveFilm(fake, {
    plan: { approval: { at: now, words: 'Yes' }, steps: [planStep(stepId, [], {
      status: 'todo', criterion: { text: 'Check the output', check: criterion },
      links: audio ? {} : { shotId: 'opening' },
    })] },
    consents: [{
      id: 'consent-00000000-0000-4000-8000-000000000002', kind: 'paid', operation, modelId: model,
      items: [{ object: audio ? { type: 'project', id: project.id } : { type: 'shot', id: 'opening' },
        agreed: 1, used: 0, loses: [] }],
      words: 'Make one', at: now,
    }],
  });
  const body = audio ? { generator: model, text: 'A voice' } : { model_id: model, shot_id: 'opening', prompt: 'Forest' };
  const run = (action, input, flags = []) => fake.run(studio, [...action, '--json',
    JSON.stringify({ project_id: project.id, ...input }), '--interval', '0.01', '--timeout', '2', ...flags]);
  return { fake, body, operation, run, read: async () =>
    JSON.parse((await fake.run(progress, ['read', key])).stdout) };
}

function error(result, code, exitCode) {
  assert.equal(result.code, exitCode, result.stderr);
  const failure = JSON.parse(result.stderr.trim().split('\n').at(-1));
  assert.equal(failure.code, code);
  return failure;
}

test('a lost paid job stays reserved and a different session never polls it', async (t) => {
  const { fake, body, operation, run, read } = await fixture(t);
  const started = await run(['job', operation], { body }, ['--session', 'one', '--submit-only']);
  assert.equal(started.code, 0, started.stderr);
  const task = JSON.parse(started.stdout);
  assert.equal(task.outcome, 'in_progress');
  const reservation_id = task.reservation.id;
  const observer = await run(['resume'], { reservation_id }, ['--session', 'two', '--once']);
  assert.equal(JSON.parse(observer.stdout).outcome, 'not_checked');
  assert.equal(fake.count(poll), 0);
  fake.restart();
  error(await run(['resume'], { reservation_id }, ['--session', 'one', '--once']), 'generation.unknown_result', 3);
  const data = await read();
  assert.equal(data.plan.steps[0].status, 'unknown_result');
  assert.equal(data.consents[0].items[0].used, 1);
  assert.equal(data.reservations.length, 1);
  error(await run(['job', operation], { body }, ['--session', 'one', '--submit-only']), 'consent.required', 2);
  assert.equal(fake.count(submit), 1);
});

test('a completed video releases the reservation but leaves the take awaiting approval', async (t) => {
  const { fake, body, operation, run, read } = await fixture(t);
  fake.scriptJob([{ status: 'completed' }]);
  const reply = await run(['job', operation], { body }, ['--session', 'one']);
  assert.equal(reply.code, 0, reply.stderr);
  const result = JSON.parse(reply.stdout);
  assert.equal(result.outcome, 'done');
  assert.equal(result.step.status, 'needs_recheck');
  const data = await read();
  assert.equal(data.reservations.length, 0);
  assert.equal(data.generations[0].status, 'completed');
  assert.equal(fake.count(submit), 1);
});

test('completed sound with no file is a known failure and does not close the step', async (t) => {
  const { fake, body, operation, run, read } = await fixture(t, { audio: true });
  fake.scriptJob([{ status: 'completed' }]);
  error(await run(['job', operation], { body }, ['--session', 'one', '--for', 'sound', '--kind', 'voice']), 'generation.no_file', 1);
  const data = await read();
  assert.equal(data.plan.steps[0].status, 'todo');
  assert.equal(data.reservations.length, 0);
  assert.equal(data.consents[0].items[0].used, 1);
});

const { localFilm, remoteStudio } = require('./helpers/film.cjs');

test('saving a generated image to the library never captions it on another computer', async (t) => {
  const film = await localFilm(t, { studio: remoteStudio });
  const stored = '/assets/forest/images/lamp.png';
  film.fake.respond('save_image_from_url_api_assets_images_save_from_url_post', () => {
    film.fake.media.set(stored, Buffer.from('lamp'));
    return { image_url: stored };
  });
  const request = { query: { prompt: 'A lamp' }, save: { name: 'Lamp', asset_type: 'prop' } };
  await film.consent(await film.fails('consent.required', ['job', 'generate_image'], request));
  film.fake.scriptJob([{ status: 'completed', image_urls: ['http://render.example/lamp.png'] }]);
  await film.ok(['job', 'generate_image'], request);
  assert.equal(film.fake.count('save_generated_image_api_assets_save_generated_post'), 0);
  const [asset] = film.fake.assets.get('forest').values();
  assert.equal(asset.name, 'Lamp');
  assert.equal(asset.primary_image, stored);
});

const { step } = require('./helpers/film.cjs');

test('a turnaround sheet is checked with the driver that makes it', async (t) => {
  const film = await localFilm(t);
  film.fake.assets.set('forest', new Map([['hero', { id: 'hero', name: 'Hero', type: 'character', primary_image: '/assets/hero.png' }]]));
  film.fake.respond('save_generated_image_api_assets_save_generated_post', ({ body }) => ({ id: 'sheet', primary_image: body.image_url }));
  film.fake.scriptJob([{ status: 'processing' }, { status: 'completed', image_urls: ['/assets/sheet.png'] }]);
  const done = await film.ok(['job', 'generate_turnaround_sheet'], { body: { asset_id: 'hero' } });
  assert.equal(done.outcome, 'done');
  assert.equal(film.fake.assets.get('forest').get('hero').character_sheet_path, '/assets/sheet.png');
  assert.equal(film.fake.count('generate_turnaround_sheet_api_generate_turnaround_sheet_post'), 1);
  assert.deepEqual((await film.read()).reservations, []);
});

for (const saved of [true, false]) {
  test('a sound that finishes at once ' + (saved ? 'is saved' : 'without a file is a known failure'), async (t) => {
    const film = await localFilm(t, { steps: [step(1, 'sound_saved')] });
    readyScene(film.fake);
    const file = '/assets/forest/audio/one/voice.wav';
    film.fake.respond('start_audio_job_api_audio_job_post', () => {
      if (saved) film.fake.media.set(file, Buffer.from('voice'));
      return { job_id: 'sound-1', status: 'completed', message: 'Completed' };
    });
    film.fake.respond('get_audio_job_status_api_audio_status__job_id__get', () =>
      ({ job_id: 'sound-1', status: 'completed', audio_url: saved ? file : null }));
    const request = [['job', 'start_audio_job'], { body: { text: 'Hello' } }, ['--for', 'sound', '--kind', 'voice']];
    if (saved) {
      const done = await film.ok(...request);
      assert.equal(done.result.path, file);
      assert.equal(done.step.status, 'done');
    } else {
      assert.equal((await film.fails('generation.no_file', ...request)).useReadySoundFile, true);
      assert.equal((await film.read()).plan.steps[0].status, 'todo');
    }
    assert.equal(film.fake.count('start_audio_job_api_audio_job_post'), 1);
    assert.equal(film.fake.count('get_audio_job_status_api_audio_status__job_id__get'), 1);
  });
}

test('a partly finished long take reports the take the studio kept', async (t) => {
  const film = await localFilm(t);
  const shot = { id: 'opening', project_id: 'forest', video_takes: [] };
  film.fake.shots.set('forest', new Map([['opening', shot]]));
  film.fake.respond('generate_long_take_api_shots_long_take_post', () => ({ job_id: 'long', take_id: 'part', status: 'generating' }));
  film.fake.respond('check_long_take_status_api_shots_long_take_status__job_id__get', () => {
    const take = { id: 'part', path: '/assets/forest/part.mp4', partial: true };
    shot.video_takes = [take];
    film.fake.media.set(take.path, Buffer.from('part'));
    return { status: 'partial_failure', take_id: 'part', video_url: take.path };
  });
  const failure = await film.fails('generation.failed', ['job', 'generate_long_take'], { body: { shot_id: 'opening', prompt: 'Fog' } });
  assert.equal(failure.saved.takeId, 'part');
  assert.equal((await film.read()).generations[0].saved.path, '/assets/forest/part.mp4');
});

const { date } = require('./helpers/film.cjs');
const { buildFingerprint } = require('../../.agents/skills/aimovie-guide/scripts/journal.cjs');
const { createHash } = require('node:crypto');
const sha = (text) => createHash('sha256').update(text).digest('hex');
const sid = (number) => step(number, 'x').id;

test('a regenerated frame reopens the finished work made from it and records what it replaced', async (t) => {
  const old = '/assets/forest/old.png';
  const fresh = '/assets/forest/new.png';
  const take = { id: 'take', path: '/assets/forest/take.mp4', selected: true };
  const shot = { id: 'opening', project_id: 'forest', description: 'Fog', frame_image_path: old, video_takes: [take] };
  const evidence = { shot, take, references: [], fileHashes: { [old]: sha('old'), [take.path]: sha('take') } };
  const done = (number, check, links, dependsOn) => {
    const entry = step(number, check, { status: 'done', links, dependsOn });
    return { ...entry, fingerprint: buildFingerprint(entry, evidence, date) };
  };
  const film = await localFilm(t, { steps: [
    done(1, 'frame_saved', { shotId: 'opening' }, []), done(2, 'take_approved', { shotId: 'opening', takeId: 'take' }, []),
    step(3, 'director_confirmed', { status: 'done', dependsOn: [sid(1)] }), step(4, 'director_confirmed', { status: 'done' }),
  ] });
  film.fake.shots.set('forest', new Map([['opening', shot]]));
  film.fake.media.set(old, Buffer.from('old'));
  film.fake.media.set(take.path, Buffer.from('take'));
  assert.deepEqual((await film.ok(['review'])).differences, []);
  film.fake.respond('save_image_from_url_api_assets_images_save_from_url_post', () => {
    film.fake.media.set(fresh, Buffer.from('new'));
    return { image_url: fresh };
  });
  const request = [['job', 'generate_shot_frame'], { body: { shot_id: 'opening', prompt: 'Fog' } }];
  await film.consent(await film.fails('consent.required', ...request));
  film.fake.scriptJob([{ status: 'completed', image_urls: ['http://127.0.0.1:8188/new.png'] }]);
  const result = await film.ok(...request);
  assert.deepEqual(result.recheck, [sid(2), sid(3)]);
  assert.deepEqual([result.change.before.frame_image_path, result.change.after.frame_image_path], [old, fresh]);
  const saved = await film.read();
  assert.deepEqual(saved.plan.steps.map(({ status }) => status), ['done', 'needs_recheck', 'needs_recheck', 'done']);
  const entry = saved.history.findLast(({ operation }) => operation === 'generate_shot_frame');
  assert.equal(entry.before.frame_image_path, old);
  assert.equal(entry.after.frame_image_path, fresh);
  assert.deepEqual(entry.differences.map(({ stepId }) => stepId).sort(), [sid(1), sid(2)]);
});

test('a finished video reports the model the studio saved and add-ons it cannot confirm', async (t) => {
  const film = await localFilm(t);
  const shot = { id: 'opening', project_id: 'forest', video_takes: [] };
  film.fake.shots.set('forest', new Map([['opening', shot]]));
  film.fake.respond('generate_shot_video_api_shots_video_post', () => ({ job_id: 'video', take_id: 'one', status: 'processing' }));
  film.fake.respond('check_video_status_api_shots_video_status__job_id__get', () => {
    const take = { id: 'one', path: '/assets/forest/one.mp4', model_id: 'other_model', mode: 't2v' };
    shot.video_takes = [take];
    film.fake.media.set(take.path, Buffer.from('one'));
    return { status: 'completed', video_url: take.path };
  });
  const loras = [{ name: 'fog', strength: 1 }];
  const done = await film.ok(['job', 'generate_shot_video'], { body: { shot_id: 'opening', prompt: 'Fog', extra_params: { loras } } });
  assert.equal(done.recipe.model, 'other_model');
  assert.deepEqual(done.recipeDifferences, [
    { field: 'addOns', requested: loras, saved: null },
    { field: 'model', requested: 'ltx_video_2_3', saved: 'other_model' },
  ]);
  assert.deepEqual((await film.read()).generations[0].recipeDifferences, done.recipeDifferences);
});

test('a frame made without the establishing frame or a linked reference is reported', async (t) => {
  const film = await localFilm(t);
  film.fake.scenes.set('forest', new Map([['scene', { id: 'scene', establishing_frame_path: '/assets/establish.png' }]]));
  film.fake.assets.set('forest', new Map([['hero', { id: 'hero', primary_image: '/assets/hero.png' }]]));
  film.fake.shots.set('forest', new Map([['opening', { id: 'opening', project_id: 'forest', scene_id: 'scene',
    assets: [{ asset_id: 'hero', image_path: '/assets/old.png' }],
    generation_recipe: { model_id: 'qwen_image_edit', params: {}, reference_paths: ['/assets/old.png'] } }]]));
  const started = await film.ok(['job', 'generate_shot_frame'], {
    body: { shot_id: 'opening', prompt: 'Fog', model_id: 'qwen_image_edit' } }, ['--submit-only']);
  assert.deepEqual(started.recipeDifferences, [{ field: 'references',
    missing: ['/assets/establish.png', '/assets/hero.png'], saved: ['/assets/old.png'] }]);
});

test('a generation refused by the studio is an error for every command', async (t) => {
  const film = await localFilm(t);
  film.fake.shots.set('forest', new Map([['opening', { id: 'opening', project_id: 'forest', video_takes: [] }]]));
  film.fake.respond('generate_shot_video_api_shots_video_post', () => ({ status: 'failed', error_message: 'No memory' }));
  for (const command of ['call', 'job']) {
    const failure = await film.fails('generation.failed', [command, 'generate_shot_video'], { body: { shot_id: 'opening', prompt: 'Fog' } });
    assert.equal(failure.reason, 'No memory');
    assert.equal(failure.exitCode, 1);
  }
  assert.deepEqual((await film.read()).reservations, []);
});

test('speech is made only by the job that can be resumed', async (t) => {
  const film = await localFilm(t);
  const refusal = await film.fails('operation.unclassified', ['call', 'generate_tts'], { query: { text: 'Hello' } });
  assert.equal(refusal.useInstead, 'start_audio_job');
  assert.equal(film.fake.count('generate_tts_api_audio_tts_post'), 0);
});

function openShot(film, extra = {}) {
  const shot = { id: 'opening', project_id: 'forest', video_takes: [], ...extra };
  film.fake.shots.set('forest', new Map([['opening', shot]]));
  return shot;
}
const lastStep = async (film) => (await film.read()).plan.steps[0];

test('a refused variation is a failed generation, not a change', async (t) => {
  const film = await localFilm(t, { steps: [step(1, 'frame_saved')] });
  openShot(film, { frame_image_path: '/assets/f.png' });
  film.fake.respond('generate_shot_variation_api_shots_variation_post', () =>
    ({ shot: { id: 'new', video_takes: [] }, generation: { status: 'failed', error_message: 'No memory' } }));
  for (const command of ['job', 'call']) {
    const failure = await film.fails('generation.failed', [command, 'generate_shot_variation'],
      { body: { source_shot_id: 'opening', name: 'Closer', prompt: 'Closer' } });
    assert.deepEqual([failure.reason, failure.exitCode], ['No memory', 1]);
  }
  assert.deepEqual((await film.read()).reservations, []);
  assert.equal((await lastStep(film)).status, 'todo');
});

test('an image with special characters in its name is collected later with its description', async (t) => {
  const film = await localFilm(t, { steps: [step(1, 'asset_image_saved')] });
  const save = { name: 'Tom & Jerry? #2', asset_type: 'prop', description: 'Two toys: cat & mouse' };
  film.fake.scriptJob([{ status: 'completed', image_urls: ['http://127.0.0.1:8188/toys.png'] }]);
  const sent = await film.ok(['job', 'generate_image'], { query: { prompt: 'Toys' }, save }, ['--submit-only']);
  const done = await film.ok(['resume'], { reservation_id: sent.reservation.id });
  assert.deepEqual([done.step.status, done.result[0].name, done.result[0].description], ['done', save.name, save.description]);
});

test('a sound with a special character in its name is found', async (t) => {
  const film = await localFilm(t, { steps: [step(1, 'sound_saved')] });
  readyScene(film.fake);
  const audio_url = '/assets/forest/audio/j/Line #2, 50%?.wav';
  film.fake.media.set('/assets/forest/audio/j/' + encodeURIComponent('Line #2, 50%?.wav').replace('%2C', ','), Buffer.from('voice'));
  film.fake.respond('start_audio_job_api_audio_job_post', () => ({ job_id: 'j', status: 'processing' }));
  film.fake.respond('get_audio_job_status_api_audio_status__job_id__get', () => ({ job_id: 'j', status: 'completed', audio_url }));
  const done = await film.ok(['job', 'start_audio_job'], { body: { text: 'Hi', clip_name: 'Line #2, 50%?' } },
    ['--for', 'sound', '--kind', 'voice']);
  assert.deepEqual([done.step.status, done.result.path], ['done', audio_url]);
  assert.equal((await lastStep(film)).links.path, audio_url);
  assert.deepEqual((await film.ok(['review'])).differences, []);
});

test('a take that the studio left at the provider is reported and not offered again', async (t) => {
  const film = await localFilm(t, { steps: [step(1, 'take_approved', { links: { shotId: 'opening' } })] });
  const shot = openShot(film);
  const url = 'https://cdn.example/x.mp4';
  film.fake.respond('generate_shot_video_api_shots_video_post', () => ({ job_id: 'j', take_id: 'far', status: 'processing' }));
  film.fake.respond('check_video_status_api_shots_video_status__job_id__get', () => {
    shot.video_takes = [{ id: 'far', path: url, model_id: 'ltx_video_2_3', selected: true, created_at: new Date().toISOString() }];
    return { status: 'completed', video_url: url };
  });
  const request = { body: { shot_id: 'opening', prompt: 'Fog' } };
  const done = await film.ok(['job', 'generate_shot_video'], request);
  assert.deepEqual([done.outcome, done.result.takeId, done.result.url, done.result.temporary], ['done', 'far', url, true]);
  assert.deepEqual([done.step.status, (await lastStep(film)).links.takeId], ['needs_recheck', 'far']);
  shot.video_takes = [];
  const lost = await film.ok(['job', 'generate_shot_video'], request, ['--submit-only']);
  shot.video_takes = [{ id: 'far', path: url, selected: true, created_at: new Date().toISOString() }];
  const found = await film.ok(['review'], { reservation_id: lost.reservation.id, session_ended: true });
  assert.equal(found.finding, 'result_saved');
  assert.deepEqual([found.saved[0].takeId, found.saved[0].temporary], ['far', true]);
});

test('the studio’s own reason for a failure is passed on', async (t) => {
  const film = await localFilm(t);
  readyScene(film.fake);
  openShot(film, { frame_image_path: '/assets/f.png' });
  const video = [['job', 'generate_shot_video'], { body: { shot_id: 'opening', prompt: 'Fog' } }];
  film.fake.scriptJob([{ status: 'failed', error_message: 'Out of memory' }]);
  assert.equal((await film.fails('generation.failed', ...video)).reason, 'Out of memory');
  assert.equal((await film.read()).history.at(-1).reason, 'Out of memory');
  film.fake.scriptJob([{ status: 'failed', error: 'Missing model' }]);
  assert.equal((await film.fails('generation.failed', ...video)).reason, 'Missing model');
  film.fake.respond('start_audio_job_api_audio_job_post', () => ({ job_id: 'q', status: 'failed', message: 'Voice file missing' }));
  assert.equal((await film.fails('generation.failed', ['job', 'start_audio_job'], { body: { text: 'Hi' } },
    ['--for', 'sound', '--kind', 'voice'])).reason, 'Voice file missing');
});

test('an agreed change whose answer is lost has an unknown outcome and stays reserved', async (t) => {
  const film = await localFilm(t, { steps: [step(1, 'shot_saved', { links: { shotId: 'opening' } })] });
  openShot(film);
  film.fake.respond('delete_shot_api_shots__project_id___shot_id__delete', () => {
    throw Object.assign(new Error('Disk busy'), { status: 500 });
  });
  const request = [['call', 'delete_shot'], { path: { shot_id: 'opening' } }, ['--step', stepId]];
  await film.consent(await film.fails('consent.required', ...request));
  const failure = await film.fails('generation.unknown_result', ...request);
  assert.equal(failure.exitCode, 3);
  const { reservations: [held] } = await film.read();
  assert.equal(failure.reservation.id, held.id);
  assert.equal((await lastStep(film)).status, 'unknown_result');
  const found = await film.ok(['review'], { reservation_id: held.id, session_ended: true });
  assert.deepEqual([found.finding, found.saved], ['not_checked', []]);
});
