const assert = require('node:assert/strict');
const { mkdir, writeFile } = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');
const { startFakeStudio } = require('./helpers/fake-studio.cjs');
const { legacyJournal, planStep, projectKey } = require('./helpers/journals.cjs');

const studio = path.join(__dirname, '../../.agents/skills/aimovie-cli/scripts/studio.cjs');
const progress = path.join(__dirname, '../../.agents/skills/aimovie-guide/scripts/progress.cjs');
const project = { id: 'forest', name: 'Forest', created_at: '2026-12-28T12:00:00Z' };
const key = projectKey(project.id);
const stepId = 'step-00000000-0000-4000-8000-000000000001';
const model = 'fal_seedance_2_5';
const submit = 'generate_shot_video_api_shots_video_post';
const poll = 'check_video_status_api_shots_video_status__job_id__get';

async function fixture(t, { audio = false } = {}) {
  const fake = await startFakeStudio();
  t.after(() => fake.stop());
  fake.projects.set(project.id, project);
  fake.shots.set(project.id, new Map([['opening', { id: 'opening', project_id: project.id, video_takes: [] }]]));
  const folder = path.join(fake.progressDir, key);
  await mkdir(folder);
  const now = project.created_at;
  const operation = audio ? 'start_audio_job' : 'generate_shot_video';
  const criterion = audio ? 'sound_saved' : 'take_approved';
  await writeFile(path.join(folder, 'film.json'), JSON.stringify(legacyJournal({
    key, projectId: project.id, createdAt: now,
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
  })));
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
  error(await run(['job', operation], { body }, ['--session', 'one']), 'generation.no_file', 1);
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
    const file = '/assets/forest/audio/one/voice.wav';
    film.fake.respond('start_audio_job_api_audio_job_post', () => {
      if (saved) film.fake.media.set(file, Buffer.from('voice'));
      return { job_id: 'sound-1', status: 'completed', message: 'Completed' };
    });
    film.fake.respond('get_audio_job_status_api_audio_status__job_id__get', () =>
      ({ job_id: 'sound-1', status: 'completed', audio_url: saved ? file : null }));
    const request = [['job', 'start_audio_job'], { body: { text: 'Hello' } }];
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
