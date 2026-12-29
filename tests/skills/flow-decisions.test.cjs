const assert = require('node:assert/strict');
const test = require('node:test');
const { filmPlan, flowJournal, journalWorkspace, legacyJournal, planReferenceId, planSceneId, planStep }
  = require('./helpers/journals.cjs');
const { passedRecord, setupRecord } = require('./helpers/setup-records.cjs');

const models = { image: 'z_image', video: 'ltx_video_2_3' };
const words = 'Yes, do it like that';

// One film on a computer whose studio check has passed, unless the test says otherwise.
async function film(t, journal = flowJournal(), record = passedRecord()) {
  const env = await journalWorkspace(t);
  await env.setup(record);
  await env.fixture(journal);
  const { key } = journal;
  const read = async () => (await env.run(['read', key]).result).value;
  const send = async (command, input) =>
    env.run([command], { key, revision: (await read()).revision, ...input }).result;
  return {
    read,
    async ok(command, input) {
      const reply = await send(command, input);
      assert.equal(reply.code, 0, reply.stderr);
      return reply.value;
    },
    // A refusal must leave the journal as it was.
    async fails(command, input, code) {
      const before = await read();
      const reply = await send(command, input);
      const error = JSON.parse(reply.stderr.trim().split('\n').at(-1));
      assert.equal(error.code, code, reply.stderr);
      assert.equal(reply.code, code === 'input.invalid' ? 1 : 2);
      assert.deepEqual(await read(), before);
      return error.details;
    },
  };
}

const withoutPlan = (flow) => flowJournal({ plan: undefined, flow });
const draft = (overrides) => ({ note: 'First plan', steps: [planStep('scene')], ...overrides });
const fullDraft = (overrides) => draft({ models, scenes: [{ id: 'forest', name: 'Forest' }], ...overrides });
const missingSteps = ({ missing }) => missing.map(({ flowStep }) => flowStep);

test('an approved idea finishes step 4, and a new approval keeps the old one in the history', async (t) => {
  const { ok, read, fails } = await film(t, withoutPlan({ idea: undefined }));
  const first = await ok('approve-idea', { description: 'A quiet night fable', words });
  assert.deepEqual(first.finished, [{ flowStep: 4, scene: null }]);
  await ok('approve-idea', { description: 'A loud day comedy', words: 'I changed my mind' });
  const { flow, goal, history } = await read();
  assert.equal(flow.idea.description, 'A loud day comedy');
  assert.equal(flow.idea.words, 'I changed my mind');
  assert.equal(goal, '');
  const [old, latest] = history.slice(-2);
  assert.deepEqual([old.operation, old.flowStep, old.words, old.idea.description],
    ['approve-idea', 4, words, 'A quiet night fable']);
  assert.equal(latest.words, 'I changed my mind');
  await fails('approve-idea', { description: 'A fable', words: ' ' }, 'input.invalid');
  await fails('approve-idea', { description: '', words }, 'input.invalid');
});

test('a draft gives new scenes and references permanent IDs and returns them', async (t) => {
  const { ok, read } = await film(t, withoutPlan());
  const { ids } = await ok('draft', fullDraft({
    references: [{ id: 'fox', name: 'Fox', type: 'character' }],
    scenes: [{ id: 'forest', name: 'Forest', references: ['fox'] }, { id: 'river', name: 'River' }],
  }));
  assert.match(ids.forest, /^plan-scene-[a-f\d-]{36}$/);
  assert.match(ids.fox, /^plan-reference-[a-f\d-]{36}$/);
  assert.match(ids.scene, /^step-[a-f\d-]{36}$/);
  const { draftPlan } = await read();
  assert.deepEqual(draftPlan.models, models);
  assert.deepEqual(draftPlan.references, [{ id: ids.fox, name: 'Fox', type: 'character' }]);
  assert.deepEqual(draftPlan.scenes, [
    { id: ids.forest, name: 'Forest', references: [ids.fox] }, { id: ids.river, name: 'River' },
  ]);

  // A second look at the same draft keeps the IDs it already gave.
  const again = await ok('draft', fullDraft({ scenes: [{ id: ids.river, name: 'Wide river' }] }));
  assert.equal(again.ids[ids.river], ids.river);
});

test('the parts a draft does not name come from the approved plan, without the links to the studio', async (t) => {
  const { ok, read } = await film(t);
  await ok('draft', draft({ note: 'Only new steps' }));
  const { draftPlan, plan } = await read();
  assert.deepEqual(draftPlan.models, plan.models);
  assert.deepEqual(draftPlan.scenes.map(({ id }) => id), [planSceneId(1), planSceneId(2)]);
  assert.ok(!JSON.stringify([draftPlan.scenes, draftPlan.references]).match(/sceneId|assetId/));
});

test('faults in the scenes and references of a draft are named together', async (t) => {
  const { fails } = await film(t);
  const saved = { id: planSceneId(1), name: 'Forest' };
  for (const [name, change, expected] of [
    ['a scene that names an unknown reference', { scenes: [saved, { id: 'sea', name: 'Sea', references: ['boat'] }] },
      [{ scene: 'sea', reason: 'unknown_reference', refs: ['boat'] }]],
    ['a draft without a saved scene', { scenes: [{ id: planSceneId(2), name: 'River' }] },
      [{ scene: planSceneId(1), reason: 'drops_saved_scene', refs: ['s1'] }]],
    ['one name for two scenes', { scenes: [saved, { id: 'sea', name: 'Sea' }, { id: 'sea', name: 'Beach' }] },
      [{ scene: 'sea', reason: 'duplicate_id', refs: ['sea'] }]],
    ['one name for a step, a scene, and a reference',
      { scenes: [saved, { id: 'scene', name: 'Sea' }], references: [{ id: 'scene', name: 'Boat', type: 'prop' }] },
      [{ reference: 'scene', reason: 'duplicate_id', refs: ['scene'] },
        { scene: 'scene', reason: 'duplicate_id', refs: ['scene'] }]],
    ['fields without a valid value',
      { scenes: [saved, { id: 'sea', name: '' }], references: [{ id: 'boat', name: 'Boat', type: 'ship' }] },
      [{ reference: 'boat', reason: 'invalid_field', refs: ['type'] },
        { scene: 'sea', reason: 'invalid_field', refs: ['name'] }]],
  ]) {
    const { faults } = await fails('draft', draft(change), 'plan.invalid');
    assert.deepEqual(faults, expected, name);
  }
  const { faults } = await fails('draft', { note: 'Two kinds of faults', steps: [planStep('one', ['two'])],
    scenes: [saved, { id: 'sea', name: 'Sea', references: ['boat'] }] }, 'plan.invalid');
  assert.deepEqual(faults.map(({ reason }) => reason).sort(), ['missing_dependency', 'unknown_reference']);
});

test('a draft cannot set a link to the studio or an unknown main model', async (t) => {
  const { fails } = await film(t);
  await fails('draft', draft({ scenes: [{ id: 'sea', name: 'Sea', sceneId: 's9' }] }), 'input.invalid');
  await fails('draft', draft({ references: [{ id: 'boat', name: 'Boat', type: 'prop', assetId: 'a9' }] }), 'input.invalid');
  await fails('draft', draft({ models: { ...models, voice: 'chatterbox_tts' } }), 'input.invalid');
  await fails('draft', draft({ models: { image: '' } }), 'input.invalid');
  await fails('draft', draft({ scenes: null }), 'input.invalid');
});

test('a draft may be unfinished, and only its approval asks for both models and the scenes', async (t) => {
  const { ok, fails, read } = await film(t, withoutPlan());
  await ok('draft', draft());
  assert.deepEqual(await fails('approve', { words }, 'plan.incomplete'),
    { missing: ['models.image', 'models.video', 'scenes'] });
  await ok('draft', fullDraft({ models: { image: 'z_image' } }));
  assert.deepEqual(await fails('approve', { words }, 'plan.incomplete'), { missing: ['models.video'] });
  assert.equal((await read()).plan, undefined);
  await ok('draft', fullDraft());
  const approved = await ok('approve', { words });
  assert.deepEqual(approved.models, models);
  assert.deepEqual(approved.finished, [{ flowStep: 5, scene: null }]);
  const entry = (await read()).history.at(-1);
  assert.deepEqual([entry.operation, entry.flowStep, entry.words], ['approve', 5, words]);
});

test('the approved plan stays in force while a change waits, and approval keeps links made meanwhile', async (t) => {
  const { ok, read } = await film(t);
  const before = (await read()).plan;
  const { ids } = await ok('draft', draft({ models: { ...models, image: 'krea2' }, scenes: [
    { id: 'sea', name: 'Sea' }, { id: planSceneId(1), name: 'Dark forest', references: [planReferenceId(1)] },
  ] }));
  assert.deepEqual((await read()).plan, before);
  await ok('approve', { words });
  const { plan } = await read();
  assert.equal(plan.models.image, 'krea2');
  assert.deepEqual(plan.scenes, [{ id: ids.sea, name: 'Sea' },
    { id: planSceneId(1), name: 'Dark forest', references: [planReferenceId(1)], sceneId: 's1' }]);
  assert.equal(plan.references[0].assetId, 'fox');
});

test('a scene saved while a draft without it was waiting stops the approval', async (t) => {
  const waiting = { proposedAt: '2026-12-29T10:00:00Z', note: 'Without the forest', models,
    steps: filmPlan().steps.map(({ status, ...step }) => step), scenes: [{ id: planSceneId(2), name: 'River' }] };
  const { fails } = await film(t, flowJournal({ draftPlan: waiting }));
  const { faults } = await fails('approve', { words }, 'plan.invalid');
  assert.deepEqual(faults, [{ scene: planSceneId(1), reason: 'drops_saved_scene', refs: ['s1'] }]);
});

test('approving a plan moves the main models into it and leaves the other models of the film', async (t) => {
  const chosen = ['image', 'video', 'voice'].map((kind) => ({ kind, modelId: 'old_' + kind, at: '2026-12-29T10:00:00Z', words }));
  const { ok, read } = await film(t, withoutPlan({ models: chosen }));
  await ok('draft', fullDraft());
  await ok('approve', { words });
  assert.deepEqual((await read()).flow.models, [chosen[2]]);
});

test('a model for one kind of work is recorded for the film and needs no plan approval', async (t) => {
  const { ok, fails, read } = await film(t);
  const { plan } = await read();
  await ok('model', { kind: 'voice', modelId: 'chatterbox_tts', words });
  await ok('model', { kind: 'voice', modelId: 'elevenlabs', words: 'The other voice' });
  const journal = await read();
  assert.deepEqual(journal.flow.models.map(({ kind, modelId, words: said }) => [kind, modelId, said]),
    [['voice', 'elevenlabs', 'The other voice']]);
  assert.deepEqual(journal.plan, plan);
  const entry = journal.history.at(-1);
  assert.deepEqual([entry.operation, entry.flowStep, entry.words, entry.model],
    ['model', 5, 'The other voice', { kind: 'voice', modelId: 'elevenlabs' }]);
  assert.deepEqual(await fails('model', { kind: 'image', modelId: 'krea2', words }, 'model.main_in_plan'), { kind: 'image' });
  await fails('model', { kind: 'subtitles', modelId: 'krea2', words }, 'input.invalid');
  await fails('model', { kind: 'music', modelId: '', words }, 'input.invalid');
  await fails('model', { kind: 'music', modelId: 'suno', words: '' }, 'input.invalid');
});

test('a main model is recorded for the film when its plan was skipped or names none', async (t) => {
  const { approval, steps } = filmPlan();
  const skips = [{ flowStep: 5, extent: 'film', at: '2026-12-29T10:00:00Z', words: 'No plan' }];
  for (const journal of [withoutPlan({ skips }), flowJournal({ plan: { steps, approval: { ...approval, at: '2026-01-01T00:00:00Z' } } })]) {
    const { ok, read } = await film(t, journal);
    await ok('model', { kind: 'image', modelId: 'z_image', words });
    assert.equal((await read()).flow.models[0].modelId, 'z_image');
  }
});

test('decisions wait for the steps before them', async (t) => {
  const skipped = (flowStep) => ({ flowStep, extent: 'film', at: '2026-12-29T10:00:00Z', words: 'Skip it' });
  const planned = { draftPlan: { proposedAt: '2026-12-29T10:00:00Z', note: 'First', models,
    steps: filmPlan().steps, scenes: [{ id: planSceneId(1), name: 'Forest' }] } };
  const unsettled = { ...withoutPlan({ idea: undefined }), ...planned };
  const idea = { description: 'A fable', words };

  const early = await film(t, unsettled);
  const refusal = await early.fails('approve', { words }, 'flow.step_missing');
  assert.equal(refusal.flowStep, 5);
  assert.deepEqual(refusal.missing, [{ flowStep: 4, scene: null, needs: [{ reason: 'idea_not_approved' }],
    canSkip: true, extents: ['film'] }]);
  assert.equal(refusal.position.flowStep, 4);
  assert.deepEqual(refusal.found, []);
  assert.deepEqual(missingSteps(await early.fails('model', { kind: 'voice', modelId: 'v', words }, 'flow.step_missing')), [4, 5]);

  const unchecked = await film(t, unsettled, setupRecord());
  assert.deepEqual(missingSteps(await unchecked.fails('approve-idea', idea, 'flow.step_missing')), [2]);
  const homeless = await film(t, legacyJournal({ flow: { openedAt: '2026-12-29T10:00:00Z' } }));
  assert.deepEqual(missingSteps(await homeless.fails('approve-idea', idea, 'flow.step_missing')), [3]);

  const past = await film(t, { ...withoutPlan({ idea: undefined, skips: [skipped(4)] }), ...planned });
  await past.ok('approve', { words });
});

test('a film started earlier takes an approved idea but no plan approval or model', async (t) => {
  const { flow, ...earlier } = flowJournal();
  for (const journal of [earlier, { ...earlier, flow: { intake: { startedAt: '2026-12-29T10:00:00Z' } } }]) {
    const { ok, fails, read } = await film(t, journal);
    await ok('draft', draft());
    await fails('approve', { words }, 'flow.intake_needed');
    await fails('model', { kind: 'voice', modelId: 'chatterbox_tts', words }, 'flow.intake_needed');
    await ok('approve-idea', { description: 'A quiet night fable', words });
    const saved = (await read()).flow;
    assert.equal(saved.idea.words, words);
    assert.ok(saved.intake.startedAt && !saved.openedAt);
  }
});
