const assert = require('node:assert/strict');
const test = require('node:test');
const { flowFilm, localFilm } = require('./helpers/film.cjs');
const { previousJournals } = require('./helpers/journals.cjs');
const { setupRecord } = require('./helpers/setup-records.cjs');

const words = 'Do as I said';
const changes = ({ fake }) => fake.requests.filter(({ method }) => !['GET', 'HEAD'].includes(method)).length;
const short = (list) => list.map(({ flowStep, scene }) => scene ? flowStep + ':' + scene.sceneId : flowStep);
const answers = (list) => [['intake'], { answers: list, words }];
const makes = [['call', 'create_scene'], { body: { name: 'Lake' } }];

// A film of the previous version: Forest has a video, River only shots, and nothing names an idea.
async function earlierFilm(t, { journal, ...options } = {}) {
  const { plan, shots, scenes } = previousJournals().withPlan;
  const film = await flowFilm(t, { ...options, journal: { plan, shots, scenes, flow: undefined, ...journal } });
  film.shot('s2-1').video_takes = [];
  return film;
}
const all = [
  { flow_step: 4, answer: 'finished', description: 'A quiet night fable' },
  { flow_step: 7, scene: { scene_id: 's2' }, answer: 'skip' },
];

// flowFilm merges its own flow part, so a film without one is saved again without it.
async function withoutFlow(film) {
  const { writeFile } = require('node:fs/promises');
  const { join } = require('node:path');
  const { flow, ...data } = await film.read();
  await writeFile(join(film.fake.progressDir, film.key, 'film.json'), JSON.stringify(data));
  return film;
}
const opened = async (t, options) => withoutFlow(await earlierFilm(t, options));

test('the review tells what looks finished and what is missing before the work that exists', async (t) => {
  const film = await opened(t);
  const { state, position, intake } = await film.review();
  assert.deepEqual([state, position], ['started_earlier', null]);
  assert.deepEqual(short(intake.looksFinished), [3, 5, '6:s1', '7:s1', '6:s2']);
  // River has shots, so its references are missing. Its own storyboard and video simply follow.
  assert.deepEqual(short(intake.missing), [4, '8:s1', '7:s2']);
  assert.deepEqual(intake.missing[0], { flowStep: 4, scene: null, needs: [{ reason: 'idea_not_approved' }], canSkip: true, extents: ['film'] });
  assert.deepEqual(intake.toDo, []);
});

test('nothing is made until every missing step has an answer, and the same question is asked again', async (t) => {
  const film = await opened(t);
  const { intake } = await film.review();
  assert.deepEqual((await film.fails('flow.intake_needed', ...makes)).intake, intake);
  const before = await film.read();
  const first = await film.ok(...answers(all));
  assert.deepEqual([first.complete, short(first.remaining), first.toDo, first.position, first.nextMove], [false, ['8:s1'], [], null, null]);
  const kept = await film.read();
  assert.equal(first.revision, kept.revision);
  assert.deepEqual([kept.flow.idea.description, kept.flow.idea.words, kept.flow.openedAt], ['A quiet night fable', words, undefined]);
  assert.deepEqual(short((await film.fails('flow.intake_needed', ...makes)).intake.missing), ['8:s1']);
  assert.equal(changes(film), 0);

  const last = await film.ok(...answers([{ flow_step: 8, scene: { scene_id: 's1' }, answer: 'now' }]));
  assert.deepEqual([last.complete, last.remaining, short(last.toDo)], [true, [], ['8:s1']]);
  assert.deepEqual([last.position.flowStep, last.position.scene.sceneId, last.nextMove.flowStep], [8, 's1', 8]);
  const after = await film.read();
  assert.ok(after.flow.openedAt);
  assert.equal(after.flow.intake, undefined);
  for (const part of ['plan', 'scenes', 'shots', 'stages', 'generations', 'goal', 'name']) assert.deepEqual(after[part], before[part], part);
  const own = after.history.filter(({ operation }) => operation === 'intake');
  assert.deepEqual(own.map(({ flowStep, words: said }) => [flowStep, said]), [[4, words], [7, words], [8, words]]);
  assert.deepEqual([own[1].skip.flowStep, own[1].skip.scene], [7, { sceneId: 's2' }]);
  assert.equal(own[2].intake.toDo[0].flowStep, 8);
  assert.equal(changes(film), 0);
  assert.equal((await film.review()).state, 'in_flow');
  assert.equal((await film.ok(...makes)).outcome, 'done');
  await film.fails('flow.already_open', ...answers(all));
});

test('a found storyboard and takes can be confirmed as finished', async (t) => {
  const film = await opened(t);
  const { found } = await film.review();
  const { version } = found.find(({ flowStep }) => flowStep === 8);
  const storyboard = { flow_step: 8, scene: { scene_id: 's1' }, answer: 'finished', version };
  const before = await film.read();
  await film.fails('storyboard.changed', ...answers([...all, { ...storyboard, version: 'a'.repeat(64) }]));
  assert.deepEqual(await film.read(), before, 'one bad answer keeps the others from being saved');
  const done = await film.ok(...answers([...all, storyboard,
    { flow_step: 9, scene: { scene_id: 's1' }, answer: 'finished', takes: [{ shot_id: 's1-1', take_id: 'take-s1-1' }] }]));
  assert.equal(done.complete, true);
  assert.deepEqual([done.position.flowStep, done.position.scene.sceneId], [8, 's2']);
  const data = await film.read();
  assert.equal(data.scenes.find(({ id }) => id === 's1').storyboard.approved, true);
  assert.equal(data.shots.find(({ id }) => id === 's1-1').approvedTakes.at(-1).takeId, 'take-s1-1');
});

test('a film exported before can be confirmed as finished', async (t) => {
  const film = await opened(t);
  const film10 = { flow_step: 10, answer: 'finished', file: '/films/forest.mp4', scene_ids: ['s1', 's2'] };
  // The finished film proves that the videos were made, so their open steps now need an answer too.
  const first = await film.ok(...answers([...all, film10]));
  assert.deepEqual([first.complete, short(first.remaining)], [false, ['8:s1', '9:s1', '8:s2', '9:s2']]);
  const skip = (step) => ({ flow_step: step, extent: 'film', answer: 'skip' });
  const last = await film.ok(...answers([skip(8), skip(9)]));
  assert.deepEqual([last.complete, last.position.flowStep, last.nextMove], [true, null, null]);
  const { finishedExport } = (await film.read()).flow;
  assert.deepEqual({ ...finishedExport, at: 0 }, { file: '/films/forest.mp4', sceneIds: ['s1', 's2'], provenBy: 'director', words, at: 0 });
});

test('a clip in the edit shows that its scene has reached the last step', async (t) => {
  const film = await opened(t);
  const take = film.shot('s1-1').video_takes[0];
  film.fake.timelines.set('forest', { videoTracks: [{ id: 'v', clips: [{ id: 'c', sourceUrl: take.path, startTime: 0 }] }], audioTracks: [] });
  assert.deepEqual(short((await film.review()).intake.missing), [4, '8:s1', '9:s1', '7:s2']);
});

test('the director can correct a step that looks finished', async (t) => {
  const film = await opened(t);
  const result = await film.ok(...answers([{ flow_step: 6, scene: { scene_id: 's1' }, answer: 'now' }]));
  assert.deepEqual([short(result.toDo), short(result.remaining)], [['6:s1'], [4, '8:s1', '7:s2']]);
  assert.deepEqual((await film.review()).intake.toDo, result.toDo);
});

test('words cannot confirm what only the studio shows, and unclear answers are refused', async (t) => {
  const film = await opened(t);
  const before = await film.read();
  for (const [code, answer] of [
    ...[3, 5, 6, 7].map((flow_step) => ['input.invalid', { flow_step, scene: { scene_id: 's2' }, answer: 'finished' }]),
    ['input.invalid', { flow_step: 4, answer: 'finished' }],
    ['input.invalid', { flow_step: 9, scene: { scene_id: 's1' }, answer: 'finished', takes: [{ shot_id: 's1-1', take_id: 'gone' }] }],
    ['input.invalid', { flow_step: 10, answer: 'finished', file: '/films/forest.mp4', scene_ids: ['gone'] }],
    ['input.invalid', { flow_step: 4, answer: 'later' }],
    ['flow.cannot_skip', { flow_step: 3, answer: 'skip' }],
    ['flow.cannot_skip', { flow_step: 2, answer: 'skip' }],
    ['flow.scene_needed', { flow_step: 7, answer: 'skip' }],
    ['flow.scene_needed', { flow_step: 7, answer: 'now' }],
  ]) await film.fails(code, ...answers([answer]));
  await film.fails('input.invalid', ['intake'], { answers: all, words: ' ' });
  await film.fails('input.invalid', ...answers([]));
  assert.deepEqual(await film.read(), before);
});

test('a film without a journal gets one with the first answer', async (t) => {
  const film = await localFilm(t, { journal: null });
  film.fake.scenes.set('forest', new Map([['s1', { id: 's1', project_id: 'forest', name: 'Forest' }]]));
  const { intake } = await film.ok(['review']);
  assert.deepEqual([short(intake.looksFinished), short(intake.missing)], [[3, '6:s1'], [4, 5]]);
  const first = await film.ok(...answers([{ flow_step: 5, answer: 'skip' }]));
  assert.deepEqual([first.key, first.complete, short(first.remaining)], [film.key, false, [4]]);
  const last = await film.ok(...answers([{ flow_step: 4, answer: 'skip' }]));
  assert.deepEqual([last.complete, last.position.flowStep], [true, 7]);
  assert.equal((await film.read()).flow.skips.length, 2);
});

test('an empty film without a journal has nothing to answer and simply enters the flow', async (t) => {
  const film = await localFilm(t, { journal: null });
  assert.deepEqual((await film.ok(['review'])).intake.missing, []);
  const result = await film.ok(...answers([]));
  assert.deepEqual([result.complete, result.position.flowStep], [true, 4]);
});

test('an idea or a scene answer given on its own also counts', async (t) => {
  const film = await opened(t);
  film.write('approve-idea', { key: film.key, revision: (await film.read()).revision, description: 'A night fable', words });
  const { startedAt } = (await film.read()).flow.intake;
  assert.deepEqual(short((await film.review()).intake.missing), ['8:s1', '7:s2']);
  await film.ok(['no-references'], { scene_id: 's2', words });
  const done = await film.ok(...answers([{ flow_step: 8, scene: { scene_id: 's1' }, answer: 'skip' }]));
  assert.equal(done.complete, true);
  assert.equal((await film.read()).history.at(-1).intake.startedAt, startedAt);
});

test('an open studio check stays open after the film has entered the flow', async (t) => {
  const film = await opened(t, { record: setupRecord() });
  const done = await film.ok(...answers([...all, { flow_step: 8, extent: 'film', answer: 'skip' }]));
  assert.deepEqual([done.complete, done.position.flowStep], [true, 2]);
});

test('nothing is recorded while the studio is silent', async (t) => {
  const film = await opened(t);
  const before = await film.read();
  await film.fails('studio.unavailable', ['intake'], { answers: all, words }, ['--base', 'http://127.0.0.1:1']);
  assert.deepEqual(await film.read(), before);
});
