const assert = require('node:assert/strict');
const test = require('node:test');
const {
  at, filmPlan, flowJournal, journalWorkspace, planReferenceId, planSceneId, previousJournals,
} = require('./helpers/journals.cjs');
const { sameScene, validate } = require('../../.agents/skills/aimovie-guide/scripts/journal.cjs');

const words = 'Yes, do it';
const answer = { at, words };
const errorOf = ({ stderr }) => JSON.parse(stderr.trim().split('\n').at(-1));
// A journal is always read from JSON, where an undefined field is absent.
const stored = (journal) => JSON.parse(JSON.stringify(journal));
const accepts = (journal, name) => assert.doesNotThrow(() => validate(stored(journal)), name);
const refuses = (journal, name) => assert.throws(() => validate(stored(journal)), undefined, name);
const inFlow = (flow) => flowJournal({ flow });
const inPlan = (plan) => flowJournal({ plan: filmPlan(plan) });
const inDraft = (draft) => {
  const { approval, scenes, references, ...plan } = filmPlan();
  return flowJournal({ plan: undefined, draftPlan: { proposedAt: at, note: 'First', ...plan, ...draft } });
};
const inScene = (row) => flowJournal({ scenes: [{ id: 's1', stage: '2', status: 'unknown', ...row }] });
const inShot = (row) => flowJournal({ shots: [{ id: 'one', stage: '4', status: 'unknown', ...row }] });

for (const [name, journal] of Object.entries(previousJournals())) {
  for (const nested of [true, false]) {
    test(`a ${nested ? 'nested' : 'flat'} journal of the previous version opens unchanged: ${name}`, async (t) => {
      const env = await journalWorkspace(t);
      const file = await env.fixture(journal, nested);
      const before = await env.readFile(file);
      const reply = await env.run(['read', journal.key]).result;
      assert.equal(reply.code, 0, reply.stderr);
      assert.deepEqual(reply.value, JSON.parse(before));
      assert.deepEqual(await env.readFile(file), before);
    });
  }
}

test('absent new parts stay absent', async (t) => {
  const env = await journalWorkspace(t);
  const journal = flowJournal({ plan: undefined, flow: { idea: undefined } });
  await env.fixture(journal);
  const { value } = await env.run(['read', journal.key]).result;
  assert.deepEqual(value.flow, { openedAt: at });
  assert.ok(!('plan' in value));
});

test('the flow part is accepted when valid and refused when damaged', () => {
  accepts(flowJournal(), 'film in the flow');
  accepts(inFlow({ openedAt: undefined, intake: { startedAt: at } }), 'intake');
  for (const [name, flow] of Object.entries({
    'not an object': null,
    'neither opened nor in intake': {},
    'opened and in intake': { openedAt: at, intake: { startedAt: at } },
    'empty opening time': { openedAt: '' },
  })) refuses({ ...flowJournal(), flow }, name);
});

const scene = { planSceneId: planSceneId(1) };
const parts = {
  idea: {
    valid: [{ description: 'A fable', ...answer }],
    damaged: [null, { description: ' ', ...answer }, { description: 'A fable', at }, { description: 'A fable', words }],
  },
  skips: {
    valid: [[], [{ flowStep: 4, extent: 'film', ...answer }, { flowStep: 9, extent: 'film', ...answer },
      { flowStep: 6, extent: 'scene', scene, ...answer }, { flowStep: 7, extent: 'scene', scene: { sceneId: 's2' }, ...answer }]],
    damaged: [{}, [null],
      ...[3, 10, 6.5, '6'].map((flowStep) => [{ flowStep, extent: 'film', ...answer }]),
      ...[4, 5].map((flowStep) => [{ flowStep, extent: 'scene', scene, ...answer }]),
      [{ flowStep: 6, extent: 'shot', ...answer }],
      [{ flowStep: 6, extent: 'scene', ...answer }],
      [{ flowStep: 6, extent: 'film', scene, ...answer }],
      [{ flowStep: 6, extent: 'scene', scene: { ...scene, sceneId: 's1' }, ...answer }],
      [{ flowStep: 6, extent: 'scene', scene: {}, ...answer }],
      [{ flowStep: 6, extent: 'scene', scene: { planSceneId: 'forest' }, ...answer }],
      [{ flowStep: 6, extent: 'film', at, words: '' }]],
  },
  leftOutScenes: {
    valid: [[], [{ scene, ...answer }]],
    damaged: [{}, [{ scene: {}, ...answer }], [{ scene, at }], [answer]],
  },
  models: {
    valid: [[], ['image', 'video', 'image_with_references', 'camera_angles', 'image_description', 'video_retake',
      'long_take', 'voice', 'music', 'sound_effects'].map((kind) => ({ kind, modelId: 'model', ...answer }))],
    damaged: [{}, [{ kind: 'subtitles', modelId: 'model', ...answer }], [{ kind: 'voice', modelId: '', ...answer }],
      [{ kind: 'voice', modelId: 'model', at }],
      [{ kind: 'voice', modelId: 'one', ...answer }, { kind: 'voice', modelId: 'two', ...answer }]],
  },
  lastScene: { valid: [{ sceneId: 's1', at }], damaged: [null, { sceneId: 's1' }, { at }] },
  finishedExport: {
    valid: [{ file: '/film.mp4', sceneIds: ['s1'], provenBy: 'tool', at },
      { file: '/film.mp4', sceneIds: ['s1'], provenBy: 'director', ...answer }],
    damaged: [null, { file: '', sceneIds: ['s1'], provenBy: 'tool', at }, { file: '/film.mp4', sceneIds: [], provenBy: 'tool', at },
      { file: '/film.mp4', sceneIds: ['s1'], provenBy: 'agent', at }, { file: '/film.mp4', sceneIds: ['s1'], provenBy: 'director', at },
      { file: '/film.mp4', sceneIds: ['s1'], provenBy: 'tool' }],
  },
  lastPosition: {
    valid: [{ at, flowStep: 4 }, { at, flowStep: null },
      { at, flowStep: 8, sceneId: 's1', scenes: [{ sceneId: 's1', name: 'Forest', flowStep: 8 }] }],
    damaged: [null, { flowStep: 4 }, { at, flowStep: 11 }, { at, flowStep: 8, scenes: {} },
      { at, flowStep: 8, sceneId: '' }, { at, flowStep: 8, scenes: [{ sceneId: 's1', flowStep: 0 }] }],
  },
};
for (const [field, { valid, damaged }] of Object.entries(parts)) {
  test(`flow.${field} is accepted when valid and refused when damaged`, () => {
    for (const value of valid) accepts(inFlow({ [field]: value }), JSON.stringify(value));
    for (const value of damaged) refuses(inFlow({ [field]: value }), JSON.stringify(value));
  });
}

test('intake keeps the steps to do now', () => {
  const intake = (value) => inFlow({ openedAt: undefined, intake: value });
  accepts(intake({ startedAt: at, toDo: [{ flowStep: 4, ...answer }, { flowStep: 7, scene, ...answer }] }));
  for (const value of [null, {}, { startedAt: at, toDo: {} },
    { startedAt: at, toDo: [{ flowStep: 4, scene, ...answer }] },
    { startedAt: at, toDo: [{ flowStep: 11, ...answer }] },
    { startedAt: at, toDo: [{ flowStep: 7, scene: {}, ...answer }] },
    { startedAt: at, toDo: [{ flowStep: 7, at }] }]) refuses(intake(value), JSON.stringify(value));
});

test('models, scenes, and references of a plan are accepted when valid and refused when damaged', () => {
  const [forest, river] = filmPlan().scenes;
  const [fox] = filmPlan().references;
  accepts(inPlan({}));
  accepts(inPlan({ references: undefined, scenes: [river] }), 'no references');
  for (const type of ['character', 'location', 'prop', 'vehicle', 'style', 'effect']) {
    accepts(inPlan({ references: [{ ...fox, type }] }), type);
  }
  for (const plan of [
    { models: null }, { models: { image: 'z_image' } }, { models: { image: 'z_image', video: '' } },
    { models: { image: 'z_image', video: 'ltx', music: 'song' } },
    { scenes: {} }, { scenes: [] }, { scenes: [{ ...river, id: 'river' }] }, { scenes: [{ ...river, name: '' }] },
    { scenes: [river, river] }, { scenes: [{ ...river, references: 'fox' }] },
    { scenes: [{ ...river, references: [planReferenceId(2)] }] }, { scenes: [forest, { ...river, sceneId: 's1' }] },
    { scenes: [{ ...river, sceneId: '' }] },
    { references: {} }, { references: [{ ...fox, id: 'fox' }] }, { references: [{ ...fox, name: '' }] },
    { references: [{ ...fox, type: 'animal' }] }, { references: [fox, fox] }, { references: [{ ...fox, assetId: '' }] },
  ]) refuses(inPlan(plan), JSON.stringify(plan));
});

test('a draft plan may be incomplete but holds no links', () => {
  const [forest, river] = filmPlan().scenes;
  const [{ assetId, ...fox }] = filmPlan().references;
  accepts(inDraft({}), 'without scenes');
  accepts(inDraft({ models: undefined }), 'without models');
  accepts(inDraft({ models: { image: 'z_image' }, scenes: [], references: [fox] }), 'unfinished');
  accepts(inDraft({ scenes: [river], references: [fox] }));
  refuses(inDraft({ models: { sound: 'song' } }));
  refuses(inDraft({ scenes: [forest], references: [fox] }), 'scene link');
  refuses(inDraft({ references: [{ ...fox, assetId }] }), 'reference link');
  refuses(inDraft({ scenes: [{ ...river, references: [planReferenceId(3)] }] }), 'unknown reference');
});

test('answers about a scene are accepted when valid and refused when damaged', () => {
  const version = 'a'.repeat(64);
  accepts(inScene({ noReferences: answer, storyboard: { approved: false, version, ...answer } }));
  for (const row of [{ noReferences: null }, { noReferences: { at } }, { storyboard: null },
    { storyboard: { approved: 'yes', version, ...answer } }, { storyboard: { approved: true, version: 'one', ...answer } },
    { storyboard: { approved: true, version, at } }]) refuses(inScene(row), JSON.stringify(row));
});

test('answers about a shot are accepted when valid and refused when damaged', () => {
  const take = (takeId) => ({ takeId, ...answer });
  accepts(inShot({ approvedTakes: [take('one')], declinedTakes: [take('two')],
    readyMaterial: { path: '/assets/fox.mp4', ...answer } }));
  for (const row of [{ declinedTakes: {} }, { declinedTakes: [{ takeId: 'one', at }] }, { declinedTakes: [take('one'), take('one')] },
    { approvedTakes: [take('one')], declinedTakes: [take('one')] }, { readyMaterial: null },
    { readyMaterial: { path: '/tmp/fox.mp4', ...answer } }, { readyMaterial: { path: '/assets/fox.mp4', at } },
  ]) refuses(inShot(row), JSON.stringify(row));
});

test('a damaged part refuses the whole file and repairs nothing', async (t) => {
  const env = await journalWorkspace(t);
  const journal = inFlow({ skips: [{ flowStep: 4, extent: 'scene', scene, ...answer }] });
  const file = await env.fixture(journal);
  const before = await env.readFile(file);
  const reply = await env.run(['read', journal.key]).result;
  assert.notEqual(reply.code, 0);
  assert.equal(errorOf(reply).code, 'journal.damaged');
  assert.deepEqual(await env.readFile(file), before);
});

test('scene references match by either ID through the plan', () => {
  const { scenes } = filmPlan();
  assert.ok(sameScene({ planSceneId: planSceneId(1) }, { sceneId: 's1' }, scenes));
  assert.ok(sameScene({ sceneId: 's1' }, { planSceneId: planSceneId(1) }, scenes));
  assert.ok(sameScene({ sceneId: 's9' }, { sceneId: 's9' }));
  assert.ok(sameScene({ planSceneId: planSceneId(2) }, { planSceneId: planSceneId(2) }, scenes));
  assert.ok(!sameScene({ planSceneId: planSceneId(2) }, { sceneId: 's1' }, scenes));
  assert.ok(!sameScene({ planSceneId: planSceneId(2) }, { sceneId: 's2' }, scenes));
  assert.ok(!sameScene({ planSceneId: planSceneId(8) }, { planSceneId: planSceneId(9) }, scenes));
});

test('save refuses the answers that have their own commands', async (t) => {
  const env = await journalWorkspace(t);
  const journal = flowJournal({
    scenes: [{ id: 's1', stage: '2', status: 'unknown' }], shots: [{ id: 'one', stage: '4', status: 'unknown' }],
  });
  const file = await env.fixture(journal);
  const before = await env.readFile(file);
  const save = (changes) => env.run(['save'],
    { key: journal.key, revision: 1, source: 'user', note: 'Edit', changes }).result;
  for (const [rows, row, field] of [
    ['scenes', 's1', 'storyboard'], ['scenes', 's1', 'noReferences'],
    ['shots', 'one', 'declinedTakes'], ['shots', 'one', 'readyMaterial'], ['shots', 'one', 'approvedTakes'],
  ]) {
    const reply = await save({ [rows]: [{ id: row, [field]: null }] });
    assert.equal(reply.code, 2, reply.stderr);
    const { code, details } = errorOf(reply);
    assert.equal(code, 'journal.field_protected');
    assert.equal(details.field, `${rows}[].${field}`);
  }
  assert.equal(errorOf(await save({ flow: { openedAt: at } })).code, 'input.invalid');
  assert.deepEqual(await env.readFile(file), before);
  assert.equal((await save({ scenes: [{ id: 's1', status: 'done' }] })).code, 0);
});
