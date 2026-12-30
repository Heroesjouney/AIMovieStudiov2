const assert = require('node:assert/strict');
const { existsSync } = require('node:fs');
const { mkdir, writeFile } = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');
const { date, flowFilm, localFilm, project } = require('./helpers/film.cjs');
const { at, filmPlan, legacyJournal, planSceneId, projectKey } = require('./helpers/journals.cjs');
const { previousRecords, setupRecord } = require('./helpers/setup-records.cjs');

const forest = { planSceneId: planSceneId(1), sceneId: 's1', name: 'Forest' };
const river = { planSceneId: planSceneId(2), sceneId: 's2', name: 'River' };
const noStudio = ['--base', 'http://127.0.0.1:1'];
const steps = ({ scenes }) => scenes.map(({ flowStep }) => flowStep);

async function saveJournal(fake, journal) {
  await mkdir(path.join(fake.progressDir, journal.key), { recursive: true });
  await writeFile(path.join(fake.progressDir, journal.key, 'film.json'), JSON.stringify(journal));
}

// `films` takes no input, so it is run without the project that the helper adds.
async function films(fake, flags = []) {
  const reply = await fake.run(path.join(__dirname, '../../.agents/skills/aimovie-cli/scripts/studio.cjs'), ['films', ...flags]);
  assert.equal(reply.code, 0, reply.stderr);
  return JSON.parse(reply.stdout);
}

test('every film is listed once with its state, and films with one name stay apart', async (t) => {
  const { fake, key } = await flowFilm(t);
  const film = (id, overrides) => legacyJournal({ key: projectKey(id), projectId: id, createdAt: date, name: 'Lake', ...overrides });
  await saveJournal(fake, film('lake'));
  await saveJournal(fake, film('gone', { flow: { openedAt: at } }));
  await saveJournal(fake, film('replaced', { createdAt: '2026-01-01T00:00:00Z' }));
  for (const id of ['lake', 'replaced', 'browser']) fake.projects.set(id, { id, name: 'Lake', created_at: date });
  const { studio, films: listed } = await films(fake);
  assert.equal(studio, 'available');
  const row = (id, state, found = projectKey(id), createdAt = date) =>
    ({ key: found, projectId: id, createdAt, name: 'Lake', state, lastPosition: null });
  assert.deepEqual(listed.find((entry) => entry.key === key), { ...row('forest', 'in_flow'), name: 'Night Forest' });
  const byState = (one, two) => one.projectId.localeCompare(two.projectId) || one.state.localeCompare(two.state);
  assert.deepEqual(listed.filter((entry) => entry.key !== key).sort(byState), [
    row('browser', 'started_earlier', null), row('gone', 'project_gone'), row('lake', 'started_earlier'),
    row('replaced', 'project_gone', projectKey('replaced'), '2026-01-01T00:00:00Z'), row('replaced', 'started_earlier', null),
  ].sort(byState));
});

test('there may be no film, and the test project of the older setup is not one', async (t) => {
  const { fake } = await localFilm(t, { journal: null });
  fake.projects.clear();
  assert.deepEqual(await films(fake), { studio: 'available', films: [] });
  const { testProject } = previousRecords().finished;
  await writeFile(path.join(fake.progressDir, 'setup.json'), JSON.stringify(previousRecords().finished));
  fake.projects.set(testProject.id, { id: testProject.id, name: testProject.name, created_at: testProject.createdAt });
  assert.deepEqual((await films(fake)).films, []);
});

test('an empty folder from a studio read without a journal is omitted from films', async (t) => {
  const { fake } = await localFilm(t, { journal: null });
  fake.projects.clear();
  fake.projects.set('empty', { id: 'empty', name: 'empty' });
  fake.projects.set('legacy', { id: 'legacy', name: 'legacy' });
  fake.scenes.set('legacy', new Map([['scene', { id: 'scene', name: 'A saved scene' }]]));
  fake.projects.set('new', { id: 'new', name: 'new', created_at: date });
  const { films: listed } = await films(fake);
  assert.deepEqual(listed.map(({ projectId }) => projectId).sort(), ['legacy', 'new']);
  assert.ok(fake.projects.has('empty'), 'listing leaves the studio folders in place');
});

test('a silent studio leaves the saved films with their last known position', async (t) => {
  const { fake, review } = await flowFilm(t, { upTo: 8 });
  await review();
  fake.projects.set('browser', { id: 'browser', name: 'Lake', created_at: date });
  const { studio, films: [film, ...others] } = await films(fake, noStudio);
  assert.equal(studio, 'unavailable');
  assert.deepEqual(others, []);
  assert.equal(film.state, 'unknown');
  assert.equal(film.lastPosition.flowStep, 9);
  assert.ok(Date.parse(film.lastPosition.at));
});

test('the review names the current step of the film and of each scene', async (t) => {
  for (const [upTo, flowStep, scene, scenes] of [
    [3, 4, null, []], [4, 5, null, []], [5, 6, { planSceneId: planSceneId(1), name: 'Forest' }, [6, 6]],
    [6, 7, forest, [7, 7]], [7, 8, forest, [8, 8]], [8, 9, forest, [9, 9]], [9, 10, null, [null, null]],
  ]) {
    const { review, key, fake } = await flowFilm(t, { upTo });
    const result = await review();
    assert.equal(result.state, 'in_flow');
    assert.deepEqual([result.position.flowStep, result.position.scene], [flowStep, scene], 'after step ' + upTo);
    assert.deepEqual(steps(result), scenes);
    assert.equal(result.lastPosition, null);
    assert.equal(result.folder, path.join(fake.progressDir, key));
  }
});

test('the scene last worked on leads, and the others are listed beside it', async (t) => {
  const { review, shot } = await flowFilm(t, { journal: { flow: { lastScene: { sceneId: 's2', at },
    skips: [{ flowStep: 8, extent: 'scene', scene: { planSceneId: planSceneId(1) }, at, words: 'No frames' }] } } });
  shot('s2-1').video_takes = [];
  shot('s1-1').frame_image_path = null;
  shot('s1-1').video_takes = [];
  const result = await review();
  assert.deepEqual(result.position, { flowStep: 9, scene: river, needs: [{ reason: 'take_missing', shotId: 's2-1' }] });
  assert.deepEqual(result.scenes[0], { ...forest, flowStep: 9, needs: [{ reason: 'take_missing', shotId: 's1-1' }],
    inPlan: true, leftOut: false, skipped: [8] });
  assert.deepEqual(result.skips, [{ flowStep: 8, extent: 'scene', scene: forest, at, words: 'No frames' }]);
});

test('a lost result reopens its step for its scene only', async (t) => {
  for (const [name, lose, expected] of [
    ['the frame file', ({ fake, shot }) => fake.media.delete(shot('s1-1').frame_image_path),
      { flowStep: 8, scene: forest, object: { type: 'media', id: '/assets/forest/shots/s1-1/frame.png' } }],
    ['the approved take', ({ shot }) => { shot('s1-1').video_takes = []; },
      { flowStep: 9, scene: forest, object: { type: 'take', id: 'take-s1-1', shotId: 's1-1' } }],
    ['the file of the approved take', ({ fake, shot }) => fake.media.delete(shot('s1-1').video_takes[0].path),
      { flowStep: 9, scene: forest, object: { type: 'take', id: 'take-s1-1', shotId: 's1-1' } }],
    ['the library item', ({ fake }) => fake.assets.get('forest').delete('fox'),
      { flowStep: 7, scene: forest, object: { type: 'asset', id: 'fox' } }],
    ['the library image', ({ fake }) => fake.media.delete('/assets/forest/fox.png'),
      { flowStep: 7, scene: forest, object: { type: 'media', id: '/assets/forest/fox.png' } }],
    ['the scene', ({ fake }) => fake.scenes.get('forest').delete('s1'),
      { flowStep: 6, scene: forest, object: { type: 'scene', id: 's1' } }],
  ]) {
    const film = await flowFilm(t);
    assert.deepEqual((await film.review()).lost, [], name);
    lose(film);
    const result = await film.review();
    assert.deepEqual(result.lost, [expected], name);
    assert.deepEqual(steps(result), [expected.flowStep, null], name);
  }
});

test('review remembers the approved shots even when one of several is deleted', async (t) => {
  const film = await flowFilm(t, { shotsPerScene: 2 });
  assert.deepEqual(steps(await film.review()), [null, null]);
  const first = (await film.read()).scenes.find(({ id }) => id === 's1').storyboard;
  assert.deepEqual(first.shotIds, ['s1-1', 's1-2']);
  film.fake.shots.get('forest').delete('s1-2');
  const reviewed = await film.review();
  assert.deepEqual(steps(reviewed), [8, null]);
  assert.deepEqual(reviewed.lost, [{ flowStep: 8, scene: forest, object: { type: 'shot', id: 's1-2' } }]);
});

// A film whose plan was skipped, and one whose plan was approved in the previous version. Neither names its scenes.
const withoutPlannedScenes = [
  ['a skipped plan', { plan: undefined, flow: { skips: [{ flowStep: 5, extent: 'film', at, words: 'Skip it' }] } }],
  ['an older plan', { plan: { ...filmPlan(), approval: { at: '2026-12-01T12:00:00Z', words: 'Yes' }, models: undefined,
    references: undefined, scenes: undefined } }],
];

test('a scene deleted in the studio is lost also when the plan names no scenes', async (t) => {
  for (const [name, journal] of withoutPlannedScenes) {
    const { fake, review, ok, write, key, read } = await flowFilm(t, { journal });
    assert.deepEqual(steps(await review()), [null, null], name);
    fake.scenes.get('forest').delete('s2');
    const result = await review();
    const gone = { sceneId: 's2', name: 'River' };
    assert.deepEqual(result.lost, [{ flowStep: 6, scene: gone, object: { type: 'scene', id: 's2' } }], name);
    assert.deepEqual([result.position.flowStep, result.position.scene], [6, gone], name);
    // It is named until the director decides, also after another review.
    assert.deepEqual((await review()).lost, result.lost, name);
    assert.deepEqual((await ok(['export', 'check'])).scenes.unfinished.map(({ sceneId }) => sceneId), ['s2'], name);
    write('leave-out', { key, revision: (await read()).revision, scenes: [{ sceneId: 's2' }], words: 'Without it' });
    const left = await review();
    assert.deepEqual([left.lost, left.position.flowStep], [[], 10], name);
  }
});

test('without planned scenes, a scene made again takes the place of the deleted one', async (t) => {
  for (const [name, journal] of withoutPlannedScenes) {
    const film = await flowFilm(t, { journal });
    await film.review();
    film.fake.scenes.get('forest').delete('s2');
    const { result: made } = await film.ok(['call', 'create_scene'], { body: { name: 'River' } });
    const again = await film.review();
    assert.deepEqual([again.lost, again.scenes.map(({ sceneId }) => sceneId)], [[], ['s1', made.id]], name);
    assert.equal((await film.ok(['export', 'check'])).scenes.unfinished.some(({ sceneId }) => sceneId === 's2'), false, name);
    // The older scene was there before the other was deleted, so it replaces nothing.
    Object.assign(film.fake.scenes.get('forest').get('s1'), { name: 'River', created_at: '2026-12-01T12:00:00' });
    film.fake.scenes.get('forest').delete(made.id);
    assert.deepEqual((await film.review()).lost.map(({ object }) => object.id), [made.id], name);
  }
});

test('without planned scenes, two scenes with one name leave the deleted one to the director', async (t) => {
  const film = await flowFilm(t, { journal: withoutPlannedScenes[0][1] });
  await film.review();
  const scenes = film.fake.scenes.get('forest');
  scenes.delete('s2');
  for (const id of ['s3', 's4']) scenes.set(id, { id, project_id: 'forest', name: 'River', defaults: {}, created_at: '2099-01-01T00:00:00' });
  assert.deepEqual((await film.review()).lost.map(({ object }) => object.id), ['s2']);
});

test('without planned scenes, a deleted project shows its lost scenes', async (t) => {
  for (const [name, journal] of withoutPlannedScenes) {
    const { fake, review } = await flowFilm(t, { journal });
    fake.projects.clear();
    const result = await review();
    assert.deepEqual([result.position.flowStep, result.lost.map(({ object }) => object.id)], [3, ['s1', 's2']], name);
  }
});

test('without planned scenes, a scene that the director agreed to delete is not lost', async (t) => {
  const film = await flowFilm(t, { journal: withoutPlannedScenes[0][1] });
  await film.review();
  const request = [['call', 'delete_scene'], { path: { scene_id: 's2' } }];
  await film.consent(await film.fails('consent.required', ...request));
  await film.ok(...request);
  const result = await film.review();
  assert.deepEqual([result.lost, result.scenes.map(({ sceneId }) => sceneId)], [[], ['s1']]);
});

test('work without a recorded answer is found, and answered work is not named again', async (t) => {
  const film = await flowFilm(t, { journal: { scenes: [{ id: 's2', stage: '2', status: 'done', noReferences: { at, words: 'None' } }],
    shots: [{ id: 's1-1', stage: '4', status: 'active', declinedTakes: [{ takeId: 'take-s1-1', at, words: 'No' }] }] } });
  film.shot('s1-1').video_takes.push({ id: 'new', path: '/assets/forest/new.mp4' });
  film.fake.media.set('/assets/forest/new.mp4', Buffer.from('new'));
  const { found, unapprovedTakes } = await film.review();
  const [first, second, third] = found;
  assert.match(first.version, /^[a-f\d]{64}$/);
  assert.deepEqual({ ...first, version: null }, { flowStep: 8, scene: forest, version: null,
    shots: [{ shotId: 's1-1', frame: '/assets/forest/shots/s1-1/frame.png' }] });
  assert.deepEqual(second, { flowStep: 9, scene: forest, takes: [{ shotId: 's1-1', takeId: 'new', path: '/assets/forest/new.mp4' }] });
  assert.equal(third.scene.sceneId, 's2');
  assert.deepEqual(unapprovedTakes.map(({ takeId }) => takeId), ['new', 'take-s2-1']);
});

test('a scene outside the plan is named and does not count for the film', async (t) => {
  const { fake, review } = await flowFilm(t);
  fake.scenes.get('forest').set('s3', { id: 's3', name: 'Lake', defaults: {} });
  const { outsidePlan, position, scenes } = await review();
  assert.deepEqual(outsidePlan, [{ sceneId: 's3', name: 'Lake' }]);
  assert.equal(position.flowStep, 10);
  assert.equal(scenes[2].inPlan, false);
});

test('a deleted project leaves the film folder, and the film returns to the project step', async (t) => {
  const { fake, review, key, read } = await flowFilm(t);
  const before = await read();
  fake.projects.clear();
  for (const input of [{}, { project_id: undefined, key }]) {
    const result = await review(input);
    assert.equal(result.state, 'project_gone');
    assert.deepEqual(result.position, { flowStep: 3, scene: null, needs: [{ reason: 'project_gone' }] });
    assert.deepEqual(result.lost.map(({ object }) => object.id), ['s1', 's2']);
    assert.equal(result.confirmed, false);
    assert.ok(existsSync(result.folder));
  }
  // Another project may take the same ID later. It is not this film.
  fake.projects.set(project.id, { ...project, created_at: '2027-01-01T00:00:00Z' });
  assert.equal((await review({ project_id: undefined, key })).state, 'project_gone');
  assert.deepEqual(await read(), before);
});

test('films started earlier are recognised with and without a journal', async (t) => {
  const { fake, review } = await localFilm(t, { journal: { flow: undefined } })
    .then((film) => ({ ...film, review: (input) => film.ok(['review'], input) }));
  const known = await review();
  assert.deepEqual([known.state, known.position, known.key], ['started_earlier', null, projectKey('forest')]);
  fake.projects.set('browser', { id: 'browser', name: 'Lake', created_at: date });
  const unknown = await review({ project_id: 'browser' });
  assert.deepEqual([unknown.state, unknown.position, unknown.key, unknown.folder], ['started_earlier', null, null, null]);
});

test('while the studio is silent only the last known position is shown, with its date', async (t) => {
  const { ok, review, read } = await flowFilm(t, { upTo: 8 });
  await review();
  const saved = (await read()).flow.lastPosition;
  assert.deepEqual({ ...saved, at: null }, { at: null, flowStep: 9, sceneId: 's1',
    scenes: [{ sceneId: 's1', name: 'Forest', flowStep: 9 }, { sceneId: 's2', name: 'River', flowStep: 9 }] });
  const silent = await ok(['review'], {}, noStudio);
  assert.deepEqual([silent.state, silent.studio, silent.position, silent.lastPosition], ['unknown', 'unavailable', null, saved]);
});

test('the review tells which models of the film are installed and confirmed', async (t) => {
  const { review } = await flowFilm(t, {
    record: { ...setupRecord(), confirmedModels: [{ modelId: 'ltx_video_2_3', at, operation: 'generate_shot_video' }] },
    journal: { flow: { models: [{ kind: 'voice', modelId: 'chatterbox_tts', at, words: 'This voice' }] } },
    studio: { drivers: { image: [{ driver_id: 'z_image', display_name: 'Z-Image', category: 'local', supported_features: [] }],
      video: [{ driver_id: 'ltx_video_2_3', display_name: 'LTX', category: 'local', supported_features: [] }],
      audio: [{ driver_id: 'chatterbox_tts', display_name: 'Chatterbox', category: 'local', supported_features: ['tts'] }] },
    comfyConfig: { url: 'http://127.0.0.1:1', is_remote: false } },
  });
  assert.deepEqual((await review()).models, [
    { kind: 'image', modelId: 'z_image', installed: 'unknown', confirmed: false },
    { kind: 'video', modelId: 'ltx_video_2_3', installed: 'unknown', confirmed: true },
    { kind: 'voice', modelId: 'chatterbox_tts', installed: 'unknown', confirmed: false },
  ]);
});

test('a film with 100 shots is reviewed in one set of reads within five seconds', async (t) => {
  const { fake, review } = await flowFilm(t, { shotsPerScene: 50 });
  const started = Date.now();
  const { position } = await review();
  assert.ok(Date.now() - started < 5000, 'took ' + (Date.now() - started) + ' ms');
  assert.equal(position.flowStep, 10);
  assert.ok(fake.requests.every(({ method }) => ['GET', 'HEAD'].includes(method)));
  const lists = fake.requests.filter(({ operationId }) => /^list_/.test(operationId ?? ''));
  assert.deepEqual(lists.map(({ operationId }) => operationId.split('_api_')[0]).sort(), ['list_assets', 'list_scenes', 'list_shots']);
  const media = fake.requests.filter(({ path: file }) => file.startsWith('/assets/')).map(({ path: file }) => file);
  assert.equal(new Set(media).size, media.length, 'every file is read once');
  assert.equal(media.length, 201);
  assert.ok(!fake.requests.some(({ operationId }) => /^get_(shot|scene|asset)_/.test(operationId ?? '')));
});
