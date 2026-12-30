const assert = require('node:assert/strict');
const test = require('node:test');
const { flowFilm, localFilm } = require('./helpers/film.cjs');
const { at, planSceneId } = require('./helpers/journals.cjs');

const words = 'I like it';
const none = { at, words: 'None' };
const river = { planSceneId: planSceneId(2), sceneId: 's2', name: 'River' };
const noAnswers = { scenes: [{ id: 's2', stage: '2', status: 'done', noReferences: none }] };
const shown = async (film, id = 's2') => (await film.review()).found.find(({ flowStep, scene }) => flowStep === 8 && scene.sceneId === id);
const answer = (version, approved = true, id = 's2') => [['storyboard-answer'], { scene_id: id, version, approved, words }];

test('journal decisions that finish video ask the guide to refresh the film', async (t) => {
  const film = await flowFilm(t);
  const take = film.shot('s2-1').video_takes[0];
  const decision = { key: film.key, revision: (await film.read()).revision, words };
  const chosen = film.write('ready-material', { ...decision, items: [{ shotId: 's2-1', path: take.path }] });
  assert.equal(chosen.reviewNeeded, true);
  const approved = film.write('approve-takes', { ...decision, revision: chosen.revision,
    takes: [{ shotId: 's2-1', takeId: take.id }] });
  assert.equal(approved.reviewNeeded, true);
});

test('a storyboard found in the studio is approved once and nothing is made again', async (t) => {
  const film = await flowFilm(t, { upTo: 8, journal: noAnswers });
  const { version, shots } = await shown(film);
  assert.equal(shots.length, 1);
  const changes = film.fake.requests.length;
  const result = await film.ok(...answer(version));
  assert.deepEqual(result.finished, [{ flowStep: 8, scene: river }]);
  assert.deepEqual([result.position.flowStep, result.position.scene, result.nextMove.reason], [9, river, 'take_missing']);
  assert.ok(film.fake.requests.slice(changes).every(({ method }) => ['GET', 'HEAD'].includes(method)));
  const data = await film.read();
  assert.equal(data.revision, result.revision);
  assert.deepEqual({ ...data.scenes[0].storyboard, at }, { approved: true, version, shotIds: ['s2-1'], at, words });
  assert.deepEqual([data.history.at(-1).flowStep, data.history.at(-1).words, data.flow.lastScene.sceneId], [8, words, 's2']);
  assert.equal(await shown(film), undefined);
  const again = await film.ok(...answer(version));
  assert.deepEqual(again.finished, []);
});

test('an approval stays valid when a frame changes later', async (t) => {
  const film = await flowFilm(t, { upTo: 8 });
  film.fake.media.set(film.shot('s2-1').frame_image_path, Buffer.from('another picture'));
  const review = await film.review();
  assert.deepEqual([review.scenes[1].flowStep, await shown(film)], [9, undefined]);
  assert.deepEqual(review.sceneRecheck.map(({ scene, flowStep }) => [scene.sceneId, flowStep]), [['s2', 8]]);
});

test('a refused storyboard is shown again only when it has changed', async (t) => {
  const film = await flowFilm(t, { upTo: 8, journal: noAnswers });
  const { version } = await shown(film);
  const refused = await film.ok(...answer(version, false));
  assert.deepEqual([refused.finished, refused.position.flowStep], [[], 8]);
  assert.equal(await shown(film), undefined);
  film.fake.media.set(film.shot('s2-1').frame_image_path, Buffer.from('another picture'));
  const next = await shown(film);
  assert.notEqual(next.version, version);
  const before = await film.read();
  assert.equal((await film.fails('storyboard.changed', ...answer(version))).version, next.version);
  assert.deepEqual(await film.read(), before);
});

test('an approval may come before every frame is saved', async (t) => {
  const film = await flowFilm(t, { upTo: 8, shotsPerScene: 2, journal: noAnswers });
  film.fake.media.delete(film.shot('s2-2').frame_image_path);
  const result = await film.ok(...answer((await shown(film)).version));
  assert.deepEqual([result.finished, result.position.needs], [[], [{ reason: 'frame_missing', shotId: 's2-2' }]]);
});

test('there must be shots to approve, in a scene whose earlier steps are settled', async (t) => {
  const film = await flowFilm(t, { upTo: 7 });
  const version = 'a'.repeat(64);
  assert.equal((await film.fails('storyboard.no_shots', ...answer(version))).exitCode, 2);
  const missing = async (current, id) => (await current.fails('flow.step_missing', ...answer(version, true, id))).missing.map(({ flowStep }) => flowStep);
  assert.deepEqual(await missing(film, 'gone'), [6]);
  assert.deepEqual(await missing(await flowFilm(t, { upTo: 6 }), 's2'), [7]);
  await film.fails('input.invalid', ['storyboard-answer'], { scene_id: 's2', version, approved: true, words: ' ' });
  await film.fails('input.invalid', ['storyboard-answer'], { scene_id: 's2', version, approved: 'yes', words });
});

test('the director can say that a scene needs no references', async (t) => {
  const film = await flowFilm(t, { upTo: 6 });
  const request = [['no-references'], { scene_id: 's2', words: 'It needs none' }];
  const result = await film.ok(...request);
  assert.deepEqual(result.finished, [{ flowStep: 7, scene: river }]);
  assert.deepEqual([result.position.flowStep, result.position.scene.sceneId], [8, 's2']);
  assert.deepEqual((await film.ok(...request)).finished, []);
});

test('a scene whose plan or recipe names a reference still needs it', async (t) => {
  const film = await flowFilm(t, { upTo: 6 });
  film.scene('s2').defaults = { location_id: 'bridge' };
  const before = await film.read();
  for (const [id, names] of [['s1', ['Fox']], ['s2', ['bridge']]]) {
    const { references, exitCode } = await film.fails('scene.has_references', ['no-references'], { scene_id: id, words });
    assert.deepEqual([references.map(({ name }) => name), exitCode], [names, 2]);
  }
  assert.deepEqual(await film.read(), before);
});

test('answers wait for a plan with this scene', async (t) => {
  const film = await flowFilm(t, { upTo: 7 });
  film.fake.scenes.get('forest').set('lake', { id: 'lake', project_id: 'forest', name: 'Lake' });
  await film.fails('plan.scene_outside', ['no-references'], { scene_id: 'lake', words });
});

test('both answers can be given while a film started earlier is sorted out', async (t) => {
  for (const journal of [{ flow: { intake: { startedAt: at } } }, { flow: undefined }, null]) {
    const film = await localFilm(t, { journal });
    film.fake.scenes.set('forest', new Map([['s1', { id: 's1', project_id: 'forest', name: 'Forest' }]]));
    film.fake.shots.set('forest', new Map([['one', { id: 'one', scene_id: 's1', frame_image_path: '/assets/one.png' }]]));
    film.fake.media.set('/assets/one.png', Buffer.from('one'));
    const found = (await film.ok(['review'])).found.find(({ flowStep }) => flowStep === 8);
    const answered = await film.ok(['no-references'], { scene_id: 's1', words });
    assert.deepEqual([answered.position, answered.nextMove], [null, null]);
    await film.ok(...answer(found.version, true, 's1'));
    const [row] = (await film.read()).scenes;
    assert.deepEqual([row.id, row.storyboard.approved, row.noReferences.words], ['s1', true, words]);
  }
});
