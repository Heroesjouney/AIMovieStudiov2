const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { mkdir, writeFile } = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');
const { startFakeStudio } = require('./helpers/fake-studio.cjs');
const { legacyJournal, planStep, projectKey } = require('./helpers/journals.cjs');
const { buildFingerprint } = require('../../.agents/skills/aimovie-guide/scripts/journal.cjs');

const script = path.join(__dirname, '../../.agents/skills/aimovie-cli/scripts/studio.cjs');
const ids = ['1', '2', '3'].map((n) => 'step-00000000-0000-4000-8000-' + n.repeat(12));
const date = '2026-01-01T00:00:00Z';
const key = projectKey('film');
const framePath = '/assets/film/frame.png';

function stepsWith(statuses, dependencies) {
  return statuses.map((status, i) => planStep(ids[i], (dependencies?.[i] ?? []).map((j) => ids[j]), { status }));
}

async function fixture(t, changes = {}) {
  const fake = await startFakeStudio();
  t.after(() => fake.stop());
  fake.projects.set('film', { id: 'film', name: 'Forest', created_at: date });
  const folder = path.join(fake.progressDir, key);
  await mkdir(folder);
  await writeFile(path.join(folder, 'forest.json'), JSON.stringify(legacyJournal({
    key, name: 'Forest', projectId: 'film', createdAt: date, verifiedAt: date, ...changes,
  })));
  return fake;
}

async function review(fake, args = { project_id: 'film' }, env) {
  const result = await fake.run(script, ['review', '--json', JSON.stringify(args)], { env });
  assert.equal(result.code, 0, result.stderr);
  return JSON.parse(result.stdout);
}

for (const [statuses, dependencies, expected] of [
  [['done', 'todo', 'todo'], [[], [0], []], 1],
  [['blocked', 'todo', 'todo'], [[], [0], []], 2],
  [['skipped', 'needs_recheck', 'todo'], [[], [0], []], 1],
  [['in_progress', 'unknown_result', 'todo'], [[], [], [0]], 1],
  [['in_progress', 'blocked', 'todo'], [[], [], [0, 1]], null],
]) {
  test('review chooses the next step for ' + statuses.join('/'), async (t) => {
    const fake = await fixture(t, { plan: { approval: { at: date, words: 'Yes' }, steps: stepsWith(statuses, dependencies) } });
    const result = await review(fake);
    assert.equal(result.next?.id ?? null, expected === null ? null : ids[expected]);
    assert.ok(fake.requests.every(({ method, path }) => method === 'GET' && !path.includes('/status/')));
  });
}

test('review works offline by key and retains the last verified date', async (t) => {
  const fake = await fixture(t, { plan: { approval: { at: date, words: 'Yes' }, steps: stepsWith(['done', 'todo']) } });
  const available = await review(fake);
  const url = fake.url;
  const closed = new URL(url);
  closed.port = '1';
  // Use a separate process with the same journal directory and an unreachable loopback endpoint.
  const result = await fake.run(script, ['review', '--base', closed.origin, '--json', JSON.stringify({ key })]);
  assert.equal(result.code, 0, result.stderr);
  const offline = JSON.parse(result.stdout);
  assert.equal(offline.verifiedAt, available.verifiedAt);
  assert.equal(offline.confirmed, false);
  assert.equal(offline.studio, 'unavailable');
  assert.equal(offline.next.id, ids[1]);
});

test('changed media reopens its done step and dependents and groups unapproved takes', async (t) => {
  const [frame, dependant] = stepsWith(['done', 'done'], [[], [0]]);
  frame.links = { shotId: 'opening' };
  frame.criterion.check = 'frame_saved';
  const shot = {
    id: 'opening', frame_image_path: framePath, video_takes: [
      { id: 'approved', path: '/assets/approved.mp4' }, { id: 'pending', path: '/assets/pending.mp4' },
    ],
  };
  frame.fingerprint = buildFingerprint(frame, {
    shot, fileHashes: { [framePath]: createHash('sha256').update('old').digest('hex') },
  });
  const fake = await fixture(t, { plan: { approval: { at: date, words: 'Yes' }, steps: [frame, dependant] },
    shots: [{ id: 'opening', stage: '4', status: 'active', approvedTakes: [{ takeId: 'approved', at: date, words: 'Good' }] }] });
  fake.shots.set('film', new Map([[shot.id, shot]]));
  fake.media.set(framePath, Buffer.from('new'));
  const result = await review(fake);
  assert.deepEqual(result.recheck, ids.slice(0, 2));
  assert.ok(result.differences[0].changed.includes('file:' + framePath));
  assert.deepEqual(result.unapprovedTakes.map(({ takeId }) => takeId), ['pending']);
});

test('reviewing an abandoned ordinary job polls exactly once, without releasing it', async (t) => {
  const reservation = {
    id: 'reservation-00000000-0000-4000-8000-000000000001', stepId: null,
    session: 'abandoned', operation: 'generate_shot_video', modelId: 'ltx_video_2_3', startedAt: date,
    objects: [{ type: 'shot', id: 'opening' }],
    job: { name: 'generate_shot_video', shot_id: 'opening', result: { job_id: 'unknown-job', status: 'processing' } },
  };
  const fake = await fixture(t, { reservations: [reservation] });
  fake.shots.set('film', new Map([['opening', { id: 'opening', video_takes: [] }]]));
  const checked = await review(fake, { project_id: 'film', reservation_id: reservation.id, session_ended: true });
  assert.equal(checked.finding, 'not_found');
  assert.equal(checked.reservation.id, reservation.id);
  assert.equal(fake.count('check_video_status_api_shots_video_status__job_id__get'), 1);
  assert.equal((await review(fake)).revision, 2);
  assert.equal(fake.count('check_video_status_api_shots_video_status__job_id__get'), 1);
});

const { localFilm } = require('./helpers/film.cjs');
const reservationId = 'reservation-00000000-0000-4000-8000-000000000001';
const consentId = 'consent-00000000-0000-4000-8000-000000000001';
const started = '2026-12-28T12:00:00.000Z';

async function abandoned(t, reservation, journal = {}) {
  const film = await localFilm(t, { journal: { ...journal, reservations: [{
    id: reservationId, stepId: null, session: 'gone', startedAt: started,
    objects: [{ type: 'shot', id: 'opening' }], ...reservation,
  }] } });
  film.shot = { id: 'opening', project_id: 'forest', video_takes: [] };
  film.fake.shots.set('forest', new Map([['opening', film.shot]]));
  film.inspect = (env) => film.ok(['review'], { reservation_id: reservationId, session_ended: true }, [], { env });
  return film;
}

for (const zone of ['UTC', 'Europe/Kyiv', 'America/New_York']) {
  test('a take is matched to its lost job by studio time in ' + zone, async (t) => {
    const film = await abandoned(t, { operation: 'generate_shot_video', modelId: 'fal_seedance_2_5',
      job: { name: 'generate_shot_video', shot_id: 'opening', result: { job_id: 'lost', status: 'processing' } } });
    const take = { id: 'take', path: '/assets/forest/take.mp4', model_id: 'fal_seedance_2_5' };
    film.fake.media.set(take.path, Buffer.from('take'));
    film.shot.video_takes = [{ ...take, created_at: '2026-12-28T12:05:00.123456' }];
    const found = await film.inspect({ TZ: zone });
    assert.equal(found.finding, 'result_saved');
    assert.deepEqual(found.saved.map(({ id }) => id), ['take']);
    film.shot.video_takes = [{ ...take, created_at: '2026-12-28T11:00:00.123456' }];
    assert.equal((await film.inspect({ TZ: zone })).finding, 'not_found');
  });
}

test('a saved frame is found, but the frame it was meant to replace is not a result', async (t) => {
  const old = '/assets/forest/old.png';
  const film = await abandoned(t, { operation: 'generate_shot_frame', modelId: 'qwen_image_edit', consentId },
    { consents: [{ id: consentId, kind: 'loss', operation: 'generate_shot_frame', words: 'Replace it', at: started,
      items: [{ object: { type: 'shot', id: 'opening' }, agreed: 1, used: 1,
        loses: [{ type: 'media', id: old, sha256: createHash('sha256').update('old').digest('hex') }] }] }] });
  film.shot.frame_image_path = old;
  film.fake.media.set(old, Buffer.from('old'));
  assert.equal((await film.inspect()).finding, 'not_found');
  film.shot.frame_image_path = '/assets/forest/new.png';
  film.fake.media.set('/assets/forest/new.png', Buffer.from('new'));
  const found = await film.inspect();
  assert.equal(found.finding, 'result_saved');
  assert.deepEqual(found.saved, [{ path: '/assets/forest/new.png' }]);
});

test('a saved sound is found by its job, and a sound of a lost submission is only a candidate', async (t) => {
  const files = [
    { filename: 'a.wav', audio_url: '/assets/forest/audio/other/a.wav', modified_at: '2026-12-29T12:00:00' },
    { filename: 'b.wav', audio_url: '/assets/forest/audio/lost/b.wav', modified_at: '2026-12-29T12:00:00' },
    { filename: 'c.wav', audio_url: '/assets/forest/audio/early/c.wav', modified_at: '2026-12-26T12:00:00' },
  ];
  const sound = { operation: 'start_audio_job', modelId: 'fal_audio', objects: [{ type: 'project', id: 'forest' }] };
  for (const [job, expected] of [
    [{ job: { name: 'start_audio_job', result: { job_id: 'lost', status: 'processing' } } }, [{ path: files[1].audio_url }]],
    [{}, [{ path: files[0].audio_url, possible: true }, { path: files[1].audio_url, possible: true }]],
  ]) {
    const film = await abandoned(t, { ...sound, ...job });
    for (const { audio_url: file } of files) film.fake.media.set(file, Buffer.from(file));
    film.fake.respond('list_audio_files_api_audio_files__project_id__get', () => ({ files }));
    const found = await film.inspect();
    assert.equal(found.finding, 'result_saved');
    assert.deepEqual(found.saved, expected);
  }
});

test('every angle of an abandoned job is checked', async (t) => {
  const film = await abandoned(t, { operation: 'generate_camera_angles', modelId: 'qwen_multiangle',
    job: { name: 'generate_camera_angles', shot_id: 'opening', result: { status: 'processing',
      job_id: 'parent', sub_jobs: [{ sub_job_id: 'one', angle: 'front' }, { sub_job_id: 'two', angle: 'overhead' }] } } });
  const poll = 'check_angles_status_api_shots_angles_status__job_id__get';
  const replies = { one: { status: 'failed' }, two: { status: 'completed', image_urls: ['http://127.0.0.1:8188/view?filename=two.png'] } };
  film.fake.respond(poll, ({ params }) => replies[params.job_id]);
  const found = await film.inspect();
  assert.equal(found.finding, 'result_saved');
  assert.deepEqual(found.saved, [{ angle: 'overhead', url: 'http://127.0.0.1:8188/view?filename=two.png', temporary: true }]);
  assert.equal(film.fake.count(poll), 2);
  replies.two = { status: 'processing' };
  assert.equal((await film.inspect()).finding, 'still_running');
  replies.two = { status: 'failed', error: 'Job not found' };
  assert.equal((await film.inspect()).finding, 'failed');
});

test('an abandoned long take without a result can be released after the director confirms', async (t) => {
  const film = await abandoned(t, { operation: 'generate_long_take', modelId: 'ltx_video_2_3',
    job: { name: 'generate_long_take', shot_id: 'opening', result: { job_id: 'lost', take_id: 'long', status: 'generating' } } });
  const found = await film.inspect();
  assert.equal(found.finding, 'not_checked');
  assert.equal(film.fake.count('check_long_take_status_api_shots_long_take_status__job_id__get'), 0);
  film.write('release', { key: found.key, revision: found.revision, reservationId, finding: found.finding, words: 'It has stopped' });
  assert.deepEqual((await film.read()).reservations, []);
});

const { step, stepId } = require('./helpers/film.cjs');

async function libraryImage(t, how) {
  const film = await localFilm(t, { steps: [step(1, 'asset_image_saved')] });
  const image_url = 'http://127.0.0.1:8188/lamp.png';
  film.fake.scriptJob([{ status: 'completed', image_urls: [image_url] }]);
  const made = how === 'job'
    ? await film.ok(['job', 'generate_image'], { query: { prompt: 'A lamp' }, save: { name: 'Lamp', asset_type: 'prop' } })
    : await film.ok(['call', 'save_generated_image'], { body: { image_url, name: 'Lamp', asset_type: 'prop' } });
  assert.deepEqual(made.step, { id: stepId(1), status: 'done' });
  const [asset] = film.fake.assets.get('forest').values();
  return { film, asset };
}

for (const how of ['job', 'call']) {
  test('the description the studio writes for a new image keeps the step done, saved by ' + how, async (t) => {
    const { film, asset } = await libraryImage(t, how);
    film.fake.finishCaptions('A brass lamp with a green shade');
    const review = await film.ok(['review']);
    assert.deepEqual([review.differences, review.recheck], [[], []]);
    asset.description = 'A red lamp';
    assert.deepEqual((await film.ok(['review'])).differences, [{ stepId: stepId(1), changed: ['asset.description'] }]);
  });
}

test('the studio description is accepted while other work is recorded, but not the director’s own change', async (t) => {
  const { film, asset } = await libraryImage(t, 'job');
  film.fake.finishCaptions('A brass lamp with a green shade');
  assert.deepEqual((await film.ok(['call', 'create_scene'], { body: { name: 'Lake' } })).recheck, []);
  const reworded = await film.ok(['call', 'update_asset'], { path: { asset_id: asset.id }, body: { description: 'A red lamp' } });
  assert.deepEqual(reworded.recheck, [stepId(1)]);
});

test('a description changed by hand before the studio wrote one reopens the step', async (t) => {
  const own = await libraryImage(t, 'job');
  const reworded = await own.film.ok(['call', 'update_asset'],
    { path: { asset_id: own.asset.id }, body: { description: 'A red lamp' } });
  assert.deepEqual(reworded.recheck, [stepId(1)]);
  const late = await libraryImage(t, 'job');
  late.film.fake.finishCaptions('Changed in the browser an hour later', 3600_000);
  assert.equal((await late.film.ok(['review'])).differences.length, 1);
});
