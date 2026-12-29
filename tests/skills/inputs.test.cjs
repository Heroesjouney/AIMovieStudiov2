const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const { startFakeStudio } = require('./helpers/fake-studio.cjs');

const studio = path.join(__dirname, '../../.agents/skills/aimovie-cli/scripts/studio.cjs');
const project = { id: 'forest', name: 'Forest', created_at: '2026-12-28T12:00:00Z' };

async function fixture(t) {
  const fake = await startFakeStudio({
    drivers: { image: [
      { driver_id: 'qwen_image_edit', category: 'local', max_reference_images: 3 },
      { driver_id: 'flux2_kontext', category: 'local', max_reference_images: 5 },
    ], video: [{ driver_id: 'ltx_video_2_3', category: 'local' }] },
    comfyConfig: { url: 'http://127.0.0.1:8188' },
  });
  t.after(() => fake.stop());
  fake.projects.set(project.id, project);
  const run = (args, payload, extra = []) => fake.run(studio, [...args, '--json', JSON.stringify(payload), ...extra]);
  return { fake, run };
}

function refused(result, code) {
  assert.equal(result.code, 2, result.stderr);
  const failure = JSON.parse(result.stderr.trim().split('\n').at(-1));
  assert.equal(failure.code, code);
  return failure.details;
}

test('storyboard reference limits are evaluated before a shot exists', async (t) => {
  const { fake, run } = await fixture(t);
  const sceneId = 'scene';
  fake.scenes.set(project.id, new Map([[sceneId, {
    id: sceneId, establishing_frame_path: '/assets/establish.png',
    reference_assets: [{ asset_id: 'char', image_path: '/assets/char.png' }],
  }]]));
  const reply = await run(['shot'], {
    project_id: project.id, scene_id: sceneId, body: {
      prompt: 'Forest', reference_image_paths: ['/assets/char.png', '/assets/road.png', '/assets/tree.png'],
    },
  }, ['--session', 'one', '--submit-only']);
  const details = refused(reply, 'generation.references_exceed_model');
  assert.equal(details.limit, 3);
  assert.equal(details.references.length, 4);
  assert.deepEqual(details.models, ['flux2_kontext']);
  assert.equal(fake.count('create_shot_api_shots__post'), 0);
  assert.equal(fake.count('generate_shot_frame_api_shots_frame_post'), 0);
});

test('a continuation reselects the approved visual source before sending the new job', async (t) => {
  const { fake, run } = await fixture(t);
  const shot = {
    id: 'prior', project_id: project.id, last_frame_path: '/assets/forest/shots/prior/last_frame.png',
    video_takes: [{ id: 'selected', path: '/assets/selected.mp4', selected: true },
      { id: 'rejected', path: '/assets/rejected.mp4', selected: false }],
  };
  fake.shots.set(project.id, new Map([[shot.id, shot]]));
  fake.media.set(shot.last_frame_path, Buffer.from('rejected'));
  const result = await run(['clip'], {
    project_id: project.id, continue_from: shot.id, body: { prompt: 'The camera follows' },
  }, ['--session', 'one', '--submit-only']);
  assert.equal(result.code, 0, result.stderr);
  const selected = fake.requests.findIndex((request) => request.operationId === 'select_video_take_api_shots_video_take_select_post');
  const submitted = fake.requests.findIndex((request) => request.operationId === 'generate_shot_video_api_shots_video_post');
  assert.ok(selected >= 0 && selected < submitted);
  assert.equal(fake.requests[selected].query.take_id, 'selected');
  assert.equal(fake.requests[submitted].body.first_frame_path, shot.last_frame_path);
  assert.equal(fake.media.get(shot.last_frame_path).toString(), 'selected');
  shot.video_takes.forEach((take) => { take.selected = false; });
  shot.video_clip_path = null;
  refused(await run(['clip'], {
    project_id: project.id, continue_from: shot.id, body: { prompt: 'Continue' },
  }, ['--session', 'two', '--submit-only']), 'generation.no_selected_take');
  assert.equal(fake.count('generate_shot_video_api_shots_video_post'), 1);
});

test('a colliding Cyrillic name is refused without calling create_project', async (t) => {
  const { fake, run } = await fixture(t);
  fake.projects.set('untitled', { ...project, id: 'untitled', name: 'Ліс' });
  const result = await run(['call', 'create_project'], { body: { name: 'Річка' } });
  const details = refused(result, 'project.identity_conflict');
  assert.deepEqual({ project_id: details.project_id, existing_name: details.existing_name },
    { project_id: 'untitled', existing_name: 'Ліс' });
  assert.equal(fake.count('create_project_api_projects__post'), 0);
});

const { localFilm, step, stepId } = require('./helpers/film.cjs');

test('selecting another source take reopens the finished continuation', async (t) => {
  const film = await localFilm(t, { steps: [step(1, 'take_approved')] });
  const last = '/assets/forest/shots/prior/last_frame.png';
  const takes = ['one', 'two'].map((id) => ({ id, path: '/assets/' + id + '.mp4', selected: id === 'one' }));
  for (const take of takes) film.fake.media.set(take.path, Buffer.from(take.id));
  const next = { id: 'next', project_id: 'forest', video_takes: [] };
  film.fake.shots.set('forest', new Map([['prior', { id: 'prior', project_id: 'forest', last_frame_path: last, video_takes: takes }], ['next', next]]));
  film.fake.media.set(last, Buffer.from('one'));
  film.fake.respond('generate_shot_video_api_shots_video_post', () => ({ job_id: 'video', take_id: 'made', status: 'processing' }));
  film.fake.respond('check_video_status_api_shots_video_status__job_id__get', () => {
    const take = { id: 'made', path: '/assets/made.mp4', model_id: 'ltx_video_2_3', selected: true };
    next.video_takes = [take];
    film.fake.media.set(take.path, Buffer.from('made'));
    return { status: 'completed', video_url: take.path };
  });
  const made = await film.ok(['clip'], { shot_id: 'next', continue_from: 'prior', body: { prompt: 'The camera follows' } });
  const { key, revision, plan } = await film.read();
  assert.equal(plan.steps[0].links.sourceShotId, 'prior');
  film.write('approve-takes', { key, revision, words: 'Good', takes: [{ shotId: 'next', takeId: 'made' }] });
  await film.ok(['confirm'], { steps: [made.step.id] });
  const changed = await film.ok(['call', 'select_video_take'], { query: { shot_id: 'prior', take_id: 'two' } }, ['--step', 'none']);
  assert.deepEqual(changed.recheck, [made.step.id]);
});

test('a new film with the name of a saved one is created and returned with the identity question', async (t) => {
  const film = await localFilm(t, { steps: [step(1, 'scene_saved')] });
  film.fake.projects.delete('forest');
  const before = await film.read();
  const created = await film.ok(['call', 'create_project'], { project_id: undefined, body: { name: 'Forest' } });
  assert.equal(created.outcome, 'done');
  assert.equal(created.result.id, 'forest');
  assert.equal(created.identity.code, 'project.identity_mismatch');
  assert.deepEqual(created.identity.candidates.map(({ key }) => key), [film.key]);
  assert.equal(created.identity.project.projectId, 'forest');
  assert.equal(created.key, null);
  assert.deepEqual(await film.read(), before);
  const { projectId, createdAt, name } = created.identity.project;
  film.write('other-film', { projectId, createdAt, name, revision: 0, otherKey: film.key, words: 'This is a new film' });
  assert.equal((await film.ok(['call', 'create_scene'], { body: { name: 'Lake' } })).outcome, 'done');
});

test('a film without a stable creation date works after the director links it', async (t) => {
  const film = await localFilm(t, { steps: [step(1, 'scene_saved')] });
  let reads = 0;
  Object.defineProperty(film.fake.projects.get('forest'), 'created_at', { enumerable: true,
    get: () => new Date(Date.UTC(2027, 0, 1) + 1000 * reads++).toISOString() });
  const change = [['call', 'create_scene'], { body: { name: 'Lake' } }];
  const question = await film.fails('project.identity_uncertain', ...change);
  assert.equal(question.project.createdAt, null);
  const { revision } = await film.read();
  film.write('link-project', { key: film.key, revision, projectId: 'forest', createdAt: null, words: 'It is the same film' });
  const made = await film.ok(...change);
  assert.equal(made.key, film.key);
  assert.equal(made.step.status, 'done');
  assert.equal((await film.ok(['review'])).key, film.key);
});

const { remoteStudio } = require('./helpers/film.cjs');
const videoPost = 'generate_shot_video_api_shots_video_post';

function continued(film, extra = {}) {
  const last = '/assets/forest/shots/prior/last_frame.png';
  const take = { id: 'one', path: '/assets/one.mp4', selected: true };
  film.fake.media.set(take.path, Buffer.from('one'));
  film.fake.media.set(last, Buffer.from('rejected'));
  film.fake.scenes.set('forest', new Map([['scene', { id: 'scene', establishing_frame_path: '/assets/establish.png' }]]));
  film.fake.shots.set('forest', new Map([
    ['prior', { id: 'prior', project_id: 'forest', scene_id: 'scene', last_frame_path: last, video_takes: [take], ...extra }],
    ['next', { id: 'next', project_id: 'forest', scene_id: 'scene', video_takes: [] }],
  ]));
  return last;
}

for (const target of ['next', undefined]) {
  test('a continuation into ' + (target ? 'a shot without a frame' : 'a new shot') + ' keeps the establishing frame', async (t) => {
    const film = await localFilm(t);
    const last = continued(film);
    await film.ok(['clip'], { shot_id: target, scene_id: 'scene', continue_from: 'prior',
      body: { prompt: 'The camera follows', mode: 'i2v', reference_image_paths: ['/assets/road.png'] } }, ['--submit-only']);
    const { body } = film.fake.requests.find(({ operationId }) => operationId === videoPost);
    assert.equal(body.first_frame_path, last);
    assert.deepEqual(body.reference_image_paths, ['/assets/establish.png', '/assets/road.png']);
  });
}

test('a frame left by a rejected take is not used, and nothing is spent or reserved', async (t) => {
  const film = await localFilm(t, { studio: remoteStudio, steps: [step(1, 'take_approved', { links: { shotId: 'next' } })] });
  continued(film);
  const request = [['clip'], { shot_id: 'next', continue_from: 'prior', body: { prompt: 'Follow', model_id: 'fal_seedance_2_5' } }, ['--submit-only']];
  await film.consent(await film.fails('consent.required', ...request));
  film.fake.extraction.works = false;
  const failure = await film.fails('generation.no_file', ...request);
  assert.equal(failure.shot_id, 'prior');
  const journal = await film.read();
  assert.deepEqual(journal.reservations, []);
  assert.equal(journal.consents[0].items[0].used, 0);
  assert.equal(journal.plan.steps[0].status, 'todo');
  assert.equal(film.fake.count(videoPost), 0);
  film.fake.extraction.works = true;
  assert.equal((await film.ok(...request)).outcome, 'in_progress');
  assert.equal(film.fake.count(videoPost), 1);
});

test('a new shot that cannot be created leaves nothing spent or reserved', async (t) => {
  const film = await localFilm(t);
  film.fake.respond('create_shot_api_shots__post', () => { throw Object.assign(new Error('Disk full'), { status: 500 }); });
  await film.fails('studio.request_failed', ['clip'], { body: { prompt: 'Fog' } }, ['--submit-only']);
  assert.deepEqual((await film.read()).reservations, []);
});

test('unknown fields stop a command before it does anything', async (t) => {
  const film = await localFilm(t);
  continued(film);
  for (const [command, input, field] of [
    [['clip'], { continueFrom: 'prior', body: { prompt: 'Follow' } }, 'continueFrom'],
    [['clip'], { direction: { lense: 'wide' }, body: { prompt: 'Follow' } }, 'lense'],
    [['shot'], { sceneId: 'scene', body: { prompt: 'Forest' } }, 'sceneId'],
    [['regenerate'], { shot_id: 'prior', prompt: 'Forest' }, 'prompt'],
    [['duplicate'], { shot_id: 'prior', title: 'Copy' }, 'title'],
    [['link'], { shot_id: 'prior', assetId: 'hero' }, 'assetId'],
    [['breakdown'], { scene_id: 'scene', index: [0] }, 'index'],
    [['review'], { reservationId: 'r' }, 'reservationId'],
    [['confirm'], { steps: ['a'], word: 'Yes' }, 'word'],
    [['export', 'check'], { size: '720p' }, 'size'],
    [['resume'], { reservationId: 'r' }, 'reservationId'],
    [['timeline'], { action: [] }, 'action'],
    [['call', 'create_shot'], { bodi: {} }, 'bodi'],
    [['job', 'generate_image'], { query: { prompt: 'Lamp' }, saved: {} }, 'saved'],
  ]) {
    const reply = await film.run(command, input);
    assert.equal(reply.code, 1, command + ' ' + reply.stdout);
    const error = JSON.parse(reply.stderr.trim().split('\n').at(-1));
    assert.equal(error.code, 'input.invalid');
    assert.equal(error.message, 'Unexpected field ' + field);
  }
  assert.ok(film.fake.requests.every(({ method }) => method === 'GET'));
});

function continuing(film) {
  const { fake } = film;
  const frame = '/assets/forest/shots/prior/last_frame.png';
  const next = { id: 'next', project_id: 'forest', video_takes: [] };
  fake.media.set(frame, Buffer.from('rejected'));
  fake.media.set('/assets/one.mp4', Buffer.from('one'));
  fake.shots.set('forest', new Map([['next', next], ['prior', { id: 'prior', project_id: 'forest', last_frame_path: frame,
    video_takes: [{ id: 'one', path: '/assets/one.mp4', selected: true }] }]]));
  const request = { shot_id: 'next', continue_from: 'prior',
    body: { prompt: 'Follow', extra_params: { loras: [{ name: 'fog' }] } } };
  return { next, request };
}

for (const named of [true, false]) {
  test('a continuation that stops early leaves its step on the new shot, step named: ' + named, async (t) => {
    const film = await localFilm(t, { steps: [step(1, 'take_approved', named ? { links: { shotId: 'next' } } : {})] });
    const { request } = continuing(film);
    const flags = named ? ['--step', stepId(1)] : [];
    film.fake.extraction.works = false;
    await film.fails('generation.no_file', ['clip'], request, flags);
    const [before] = (await film.read()).plan.steps;
    assert.deepEqual([before.status, before.links ?? {}], ['todo', named ? { shotId: 'next' } : {}]);
    film.fake.extraction.works = true;
    const sent = await film.ok(['clip'], request, ['--submit-only', ...flags]);
    assert.deepEqual([sent.step.id, sent.outsidePlan], [stepId(1), false]);
    const [after] = (await film.read()).plan.steps;
    assert.equal(after.links.shotId, 'next');
  });
}

test('a continuation resumed after a failed check knows its source and what could not be confirmed', async (t) => {
  const film = await localFilm(t, { steps: [step(1, 'take_approved')] });
  const { next, request } = continuing(film);
  let available = false;
  film.fake.respond('generate_shot_video_api_shots_video_post', () => ({ job_id: 'video', take_id: 'made', status: 'processing' }));
  film.fake.respond('check_video_status_api_shots_video_status__job_id__get', () => {
    if (!available) throw Object.assign(new Error('busy'), { status: 500 });
    const take = { id: 'made', path: '/assets/made.mp4', model_id: 'ltx_video_2_3', selected: true };
    next.video_takes = [take];
    film.fake.media.set(take.path, Buffer.from('made'));
    return { status: 'completed', video_url: take.path };
  });
  const sent = await film.ok(['clip'], request);
  assert.equal(sent.outcome, 'in_progress');
  assert.equal((await film.read()).reservations[0].job.source_shot_id, 'prior');
  available = true;
  const done = await film.ok(['resume'], { reservation_id: sent.reservation.id });
  assert.deepEqual(done.recipeDifferences, [{ field: 'addOns', requested: [{ name: 'fog' }], saved: null }]);
  const [{ links }] = (await film.read()).plan.steps;
  assert.deepEqual([links.shotId, links.sourceShotId], ['next', 'prior']);
});

function undated(film) {
  let reads = 0;
  Object.defineProperty(film.fake.projects.get('forest'), 'created_at', { enumerable: true,
    get: () => new Date(Date.UTC(2027, 0, 1) + 1000 * reads++).toISOString() });
}

test('a film without a creation date and without a journal starts after the director names it', async (t) => {
  const film = await localFilm(t);
  undated(film);
  const change = [['call', 'create_scene'], { body: { name: 'Lake' } }];
  const question = await film.fails('project.identity_uncertain', ...change);
  assert.deepEqual([question.candidates, question.project.createdAt], [[], null]);
  const { projectId, createdAt, name } = question.project;
  const identity = { projectId, createdAt, name, revision: 0 };
  assert.throws(() => film.write('link-project', identity), /director/);
  const linked = film.write('link-project', { ...identity, words: 'This is my new film' });
  const made = await film.ok(...change);
  assert.equal(made.key, linked.key);
  assert.equal((await film.ok(['review'])).key, linked.key);
});

test('a film without a creation date can be told apart from a saved film', async (t) => {
  const film = await localFilm(t, { steps: [step(1, 'scene_saved')] });
  undated(film);
  const before = await film.read();
  const change = [['call', 'create_scene'], { body: { name: 'Lake' } }];
  const { project, candidates } = await film.fails('project.identity_uncertain', ...change);
  assert.deepEqual(candidates.map(({ key }) => key), [film.key]);
  const answer = film.write('other-film', { projectId: project.projectId, createdAt: null, name: project.name,
    revision: 0, otherKey: film.key, words: 'That is an older film' });
  assert.notEqual(answer.key, film.key);
  assert.equal((await film.ok(...change)).key, answer.key);
  assert.deepEqual(await film.read(), before);
});

test('consent can be the first record of a film without a creation date', async (t) => {
  const film = await localFilm(t);
  undated(film);
  const items = [{ object: { type: 'shot', id: 'opening' }, loses: [], agreed: 1 }];
  const given = film.write('consent', { projectId: 'forest', createdAt: null, name: 'Forest', revision: 0,
    kind: 'paid', operation: 'generate_shot_video', modelId: 'fal_seedance_2_5', items, words: 'Yes' });
  assert.equal((await film.ok(['review'])).key, given.key);
});

test('camera angles run only as a job, which knows their shot', async (t) => {
  const film = await localFilm(t);
  const refusal = await film.fails('operation.unclassified', ['call', 'generate_camera_angles'],
    { body: { source_image_path: '/assets/f.png', angles: ['front'] } });
  assert.deepEqual([refusal.useInstead, refusal.exitCode], ['job', 2]);
  assert.equal(film.fake.count('generate_camera_angles_api_shots_angles_post'), 0);
});
