const assert = require('node:assert/strict');
const test = require('node:test');
const { at, flowJournal, journalFilm: film, legacyJournal, planSceneId } = require('./helpers/journals.cjs');

const words = 'Skip the references and the storyboard for the river scene';
const river = { sceneId: 's2' };
const plannedRiver = { planSceneId: planSceneId(2), name: 'River' };

test('one answer may skip several steps, and each is saved separately with its words', async (t) => {
  const { ok, read } = await film(t);
  const reply = await ok('skip', { steps: [{ flowStep: 7, extent: 'scene', scene: river }, { flowStep: 8, scene: river }], words });
  assert.deepEqual(reply.recorded, [{ flowStep: 7, extent: 'scene', scene: river }, { flowStep: 8, extent: 'scene', scene: river }]);
  assert.deepEqual(reply.alreadyRecorded, []);
  const { flow, history, revision } = await read();
  assert.equal(revision, reply.revision);
  assert.deepEqual(flow.skips.map(({ at: time, ...skip }) => skip), [
    { flowStep: 7, extent: 'scene', scene: river, words }, { flowStep: 8, extent: 'scene', scene: river, words },
  ]);
  assert.deepEqual(history.slice(-2).map((entry) => [entry.operation, entry.flowStep, entry.words]),
    [['skip', 7, words], ['skip', 8, words]]);
});

test('an equal skip is not added again, also when the scene is named by its other ID', async (t) => {
  const { ok, read } = await film(t);
  await ok('skip', { steps: [{ flowStep: 9, scene: { sceneId: 's1' } }], words });
  const before = await read();
  assert.deepEqual(before.flow.skips[0].scene, { planSceneId: planSceneId(1) }, 'the plan lists this scene');
  const again = await ok('skip', { steps: [{ flowStep: 9, scene: { planSceneId: planSceneId(1) } }], words });
  const forest = { planSceneId: planSceneId(1), sceneId: 's1', name: 'Forest' };
  assert.deepEqual(again.alreadyRecorded, [{ flowStep: 9, extent: 'scene', scene: forest }]);
  assert.deepEqual(again.recorded, []);
  assert.deepEqual(await read(), before);
  await ok('skip', { steps: [{ flowStep: 9, extent: 'film' }, { flowStep: 9, scene: { planSceneId: planSceneId(2) } }], words });
  assert.equal((await read()).flow.skips.length, 3, 'the film and another scene are other skips');
});

test('a scene that is planned but not saved yet is skipped under its plan ID', async (t) => {
  const { ok, read } = await film(t);
  const { recorded } = await ok('skip', { steps: [{ flowStep: 8, scene: { planSceneId: planSceneId(2) } }], words });
  assert.deepEqual(recorded[0].scene, plannedRiver);
  assert.deepEqual((await read()).flow.skips[0].scene, { planSceneId: planSceneId(2) });
});

test('steps that cannot be skipped here say why', async (t) => {
  const { fails } = await film(t);
  for (const [flowStep, reason] of [[1, 'not_skippable'], [2, 'use_skip_check'], [3, 'project'], [10, 'not_skippable']]) {
    assert.deepEqual(await fails('skip', { steps: [{ flowStep: 8, extent: 'film' }, { flowStep }], words }, 'flow.cannot_skip'),
      { flowStep, reason });
  }
});

test('a skip never guesses its scene, extent, or words', async (t) => {
  const { fails } = await film(t);
  assert.deepEqual(await fails('skip', { steps: [{ flowStep: 7 }], words }, 'flow.scene_needed'), { flowStep: 7 });
  await fails('skip', { steps: [{ flowStep: 7, extent: 'scene' }], words }, 'flow.scene_needed');
  for (const steps of [
    [], [{ flowStep: 11 }], [{ flowStep: 7, extent: 'computer' }], [{ flowStep: 7, extent: 'film', scene: river }],
    [{ flowStep: 5, extent: 'scene', scene: river }], [{ flowStep: 7, scene: { sceneId: 's2', planSceneId: planSceneId(2) } }],
    [{ flowStep: 7, scene: { planSceneId: planSceneId(9) } }], [{ flowStep: 7, scene: river, reason: 'later' }],
  ]) await fails('skip', { steps, words }, 'input.invalid');
  await fails('skip', { steps: [{ flowStep: 7, scene: river }], words: ' ' }, 'input.invalid');
});

test('a skip waits for the steps before it, unless the same answer skips them', async (t) => {
  const { ok, fails, read } = await film(t, flowJournal({ plan: undefined, flow: { idea: undefined } }));
  const { flowStep, missing } = await fails('skip', { steps: [{ flowStep: 8, extent: 'film' }], words }, 'flow.step_missing');
  assert.equal(flowStep, 8);
  assert.deepEqual(missing.map((entry) => entry.flowStep), [4, 5]);
  const { recorded } = await ok('skip', { steps: [{ flowStep: 8, extent: 'film' }, { flowStep: 5 }, { flowStep: 4 }], words });
  assert.deepEqual(recorded, [{ flowStep: 4, extent: 'film' }, { flowStep: 5, extent: 'film' }, { flowStep: 8, extent: 'film' }]);
  assert.equal((await read()).flow.skips.length, 3);
});

test('a film started earlier is sorted out before anything is skipped or left out', async (t) => {
  const { fails } = await film(t, legacyJournal({ projectId: 'forest', createdAt: at }));
  await fails('skip', { steps: [{ flowStep: 4 }], words }, 'flow.intake_needed');
  await fails('leave-out', { scenes: [river], words }, 'flow.intake_needed');
});

test('a skip gives no consent and stays when the step is done later', async (t) => {
  const consents = [{ id: 'consent-00000000-0000-4000-8000-000000000001', kind: 'paid', at, words: 'Pay for one',
    operation: 'generate_shot_video', modelId: 'veo', items: [{ object: { type: 'shot', id: 'one' }, loses: [], agreed: 1, used: 0 }] }];
  const { ok, read } = await film(t, flowJournal({ consents, flow: { idea: undefined } }));
  await ok('skip', { steps: [{ flowStep: 4 }], words });
  assert.deepEqual((await read()).consents, consents);
  await ok('approve-idea', { description: 'A quiet night fable', words: 'Now I know it' });
  const { flow } = await read();
  assert.equal(flow.skips.length, 1);
  assert.equal(flow.idea.description, 'A quiet night fable');
});

test('a scene is left out of the film and brought back without touching the plan', async (t) => {
  const { ok, read } = await film(t);
  const { plan } = await read();
  const forest = { planSceneId: planSceneId(1), sceneId: 's1', name: 'Forest' };
  const out = await ok('leave-out', { scenes: [{ sceneId: 's1' }, { planSceneId: planSceneId(2) }], words: 'Without these' });
  assert.deepEqual(out.leftOut, [forest, plannedRiver]);
  const saved = await read();
  assert.deepEqual(saved.plan, plan);
  assert.deepEqual(saved.flow.leftOutScenes.map(({ scene, words: said }) => [scene, said]),
    [[{ planSceneId: planSceneId(1) }, 'Without these'], [{ planSceneId: planSceneId(2) }, 'Without these']]);
  const same = await ok('leave-out', { scenes: [{ sceneId: 's1' }], words: 'Without these' });
  assert.equal(same.revision, saved.revision);
  const back = await ok('bring-back', { scenes: [{ planSceneId: planSceneId(1) }], words: 'I want the forest' });
  assert.deepEqual(back.leftOut, [plannedRiver]);
  const { history } = await read();
  assert.deepEqual(history.slice(-2).map((entry) => [entry.operation, entry.flowStep, entry.words]),
    [['leave-out', 5, 'Without these'], ['bring-back', 5, 'I want the forest']]);
  assert.deepEqual((await ok('bring-back', { scenes: [{ planSceneId: planSceneId(2) }], words: 'Both' })).leftOut, []);
});

test('a film with a skipped plan can leave a scene out, and one with an open plan cannot', async (t) => {
  const skipped = await film(t, flowJournal({ plan: undefined, flow: { skips: [{ flowStep: 5, extent: 'film', at, words }] } }));
  assert.deepEqual((await skipped.ok('leave-out', { scenes: [river], words })).leftOut, [river]);
  const open = await film(t, flowJournal({ plan: undefined }));
  const { missing } = await open.fails('leave-out', { scenes: [river], words }, 'flow.step_missing');
  assert.equal(missing[0].flowStep, 5);
  await open.fails('leave-out', { scenes: [], words }, 'input.invalid');
});

test('declined takes are remembered, and a later approval moves them', async (t) => {
  const shots = [{ id: 'one', stage: '4', status: 'active', approvedTakes: [{ takeId: 'good', at, words: 'Good' }] }];
  const { ok, fails, read } = await film(t, flowJournal({ shots }));
  await ok('decline-takes', { takes: [{ shotId: 'one', takeId: 'dark' }, { shotId: 'two', takeId: 'slow' },
    { shotId: 'one', takeId: 'dark' }], words: 'Not these' });
  await ok('decline-takes', { takes: [{ shotId: 'one', takeId: 'dark' }, { shotId: 'one', takeId: 'blurred' }], words: 'Nor this' });
  const declined = async () => Object.fromEntries((await read()).shots.map((row) =>
    [row.id, row.declinedTakes?.map(({ takeId, words: said }) => [takeId, said])]));
  assert.deepEqual(await declined(), { one: [['dark', 'Not these'], ['blurred', 'Nor this']], two: [['slow', 'Not these']] });
  assert.deepEqual(await fails('decline-takes', { takes: [{ shotId: 'two', takeId: 'fast' }, { shotId: 'one', takeId: 'good' }], words },
    'take.already_approved'), { shotId: 'one', takeId: 'good' });
  await ok('approve-takes', { takes: [{ shotId: 'one', takeId: 'dark' }, { shotId: 'two', takeId: 'slow' }], words: 'Fine after all' });
  assert.deepEqual(await declined(), { one: [['blurred', 'Nor this']], two: undefined });
  const journal = await read();
  assert.deepEqual(journal.shots[0].approvedTakes.map(({ takeId }) => takeId), ['good', 'dark']);
  assert.deepEqual(journal.history.slice(-2).map(({ flowStep }) => flowStep), [9, 9]);
});

test('ready material is chosen for a shot and taken away again', async (t) => {
  const { ok, fails, read } = await film(t);
  await ok('ready-material', { items: [{ shotId: 'one', path: '/assets/video/river.mp4' }], words: 'Use my clip' });
  const { path, words: said } = (await read()).shots[0].readyMaterial;
  assert.deepEqual([path, said], ['/assets/video/river.mp4', 'Use my clip']);
  for (const items of [[], [{ shotId: 'one', path: '/tmp/river.mp4' }], [{ shotId: 'one' }], [{ path: '/assets/a.mp4' }],
    [{ shotId: 'one', path: null }, { shotId: 'one', path: '/assets/a.mp4' }]]) {
    await fails('ready-material', { items, words }, 'input.invalid');
  }
  await ok('ready-material', { items: [{ shotId: 'one', path: null }, { shotId: 'new', path: null }], words: 'Not my clip' });
  const { shots, history } = await read();
  assert.deepEqual(shots.map((row) => [row.id, row.readyMaterial]), [['one', undefined]]);
  assert.deepEqual([history.at(-1).operation, history.at(-1).flowStep, history.at(-1).words], ['ready-material', 9, 'Not my clip']);
});
