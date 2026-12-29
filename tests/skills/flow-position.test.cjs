const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const test = require('node:test');
const { at, filmPlan, flowJournal, planReferenceId, planSceneId } = require('./helpers/journals.cjs');
const { passedRecord, skippedRecord } = require('./helpers/setup-records.cjs');

const script = require.resolve('../../.agents/skills/aimovie-guide/scripts/flow.cjs');
const { filmState, finishedSteps, foundWork, missingSteps, storyboardVersion } = require(script);

const answer = { at, words: 'Yes' };
const forest = { planSceneId: planSceneId(1), sceneId: 's1', name: 'Forest' };
const river = { planSceneId: planSceneId(2), sceneId: 's2', name: 'River' };
const reasons = (needs) => needs.map(({ reason }) => reason);

// Two planned scenes. The first is ready for the export, the second has only been saved.
function facts({ plan, flow, journal, studio = {}, setup = passedRecord() } = {}) {
  const shot = { id: 'one', scene_id: 's1', frame_image_path: '/assets/one.png',
    video_takes: [{ id: 'take', path: '/assets/take.mp4', selected: true }] };
  const files = { '/assets/fox.png': 'f', '/assets/one.png': '1', '/assets/take.mp4': 't', ...studio.files };
  const shots = studio.shots ?? [shot];
  const version = storyboardVersion(shots.filter(({ scene_id: id }) => id === 's1'), files);
  const [first, second] = filmPlan().scenes;
  return {
    setup,
    journal: flowJournal({
      plan: plan === null ? undefined : filmPlan({ scenes: [first, { ...second, sceneId: 's2' }], ...plan }), flow,
      scenes: [{ id: 's1', stage: '2', status: 'unknown', storyboard: { approved: true, version, ...answer } }],
      shots: [{ id: 'one', stage: '4', status: 'unknown', approvedTakes: [{ takeId: 'take', ...answer }] }],
      ...journal,
    }),
    studio: {
      project: { id: 'forest', createdAt: '2026-12-28T12:00:00Z' },
      scenes: [{ id: 's1', name: 'Forest', reference_assets: [{ asset_id: 'fox', asset_name: 'Fox' }] },
        { id: 's2', name: 'River', reference_assets: [] }],
      shots, assets: [{ id: 'fox', name: 'Fox', primary_image: '/assets/fox.png' }], ...studio, files,
    },
  };
}
const skip = (flowStep, scene) => ({ flowStep, extent: scene ? 'scene' : 'film', ...(scene ? { scene } : {}), ...answer });
const scenesOf = (value) => Object.fromEntries(filmState(value).scenes.map((scene) => [scene.sceneId ?? scene.planSceneId, scene]));

test('the film steps open in order and each says what it needs', () => {
  const exported = { file: '/film.mp4', sceneIds: ['s1'], provenBy: 'tool', at };
  const settled = [6, 7, 8, 9].map((number) => skip(number));
  for (const [name, value, flowStep, needs] of [
    ['no setup record', facts({ setup: null }), 2, [{ reason: 'studio_check_open' }]],
    ['no journal', { ...facts(), journal: null }, 3, [{ reason: 'project_missing' }]],
    ['no project', facts({ journal: { projectId: null, createdAt: undefined } }), 3, [{ reason: 'project_missing' }]],
    ['project deleted', facts({ studio: { project: null } }), 3, [{ reason: 'project_gone' }]],
    ['another project with this ID', facts({ studio: { project: { id: 'forest', createdAt: '2026-12-29' } } }), 3, [{ reason: 'project_gone' }]],
    ['no idea', facts({ flow: { idea: undefined } }), 4, [{ reason: 'idea_not_approved' }]],
    ['no plan', facts({ plan: null }), 5, [{ reason: 'plan_not_approved' }]],
    ['plan without models after opening', facts({ plan: { models: undefined, approval: { at: '2026-12-30T00:00:00.000Z', words: 'Yes' } } }), 5,
      [{ reason: 'plan_not_approved' }]],
    ['never exported', facts({ flow: { skips: settled } }), 10, [{ reason: 'not_exported' }]],
    ['a scene was added after the export', facts({ flow: { skips: settled, finishedExport: exported } }), 10,
      [{ reason: 'scene_not_exported', scene: river }]],
    ['finished', facts({ flow: { skips: settled, finishedExport: { ...exported, sceneIds: ['s1', 's2'] } } }), null, []],
  ]) assert.deepEqual(filmState(value).position, { flowStep, scene: null, needs }, name);
});

test('skips and older approvals settle the film steps', () => {
  const flowStep = (value) => filmState(value).position.flowStep;
  assert.equal(flowStep(facts({ setup: skippedRecord() })), 7);
  assert.equal(flowStep(facts({ flow: { idea: undefined, skips: [skip(4)] } })), 7);
  assert.equal(flowStep(facts({ plan: null, flow: { skips: [skip(5)] } })), 7);
  const older = { models: undefined, approval: { at: '2026-12-01T00:00:00.000Z', words: 'Yes' } };
  assert.equal(flowStep(facts({ plan: older })), 7);
  assert.equal(flowStep(facts({ plan: older, journal: { flow: { intake: { startedAt: at }, idea: { description: 'Fable', ...answer } } } })), 7);
});

test('the position names the scene last worked on, or the first unfinished one', () => {
  assert.deepEqual(filmState(facts()).position,
    { flowStep: 7, scene: river, needs: [{ reason: 'references_not_answered' }] });
  const both = { studio: { shots: [] }, flow: { lastScene: { sceneId: 's2', at } } };
  assert.equal(filmState(facts({ studio: { shots: [] } })).position.scene.name, 'Forest');
  assert.equal(filmState(facts(both)).position.scene.name, 'River');
  assert.equal(filmState(facts({ flow: { lastScene: { sceneId: 's1', at } } })).position.scene.name, 'River');
  assert.deepEqual(filmState(facts({ plan: null, flow: { skips: [skip(5)] }, studio: { scenes: [], shots: [] } })).position,
    { flowStep: 6, scene: null, needs: [{ reason: 'scene_not_saved' }] });
});

test('each scene moves at its own pace', () => {
  const state = scenesOf(facts());
  assert.equal(state.s1.flowStep, null);
  assert.equal(state.s2.flowStep, 7);
  assert.deepEqual(missingSteps(filmState(facts()), 9, { sceneId: 's1' }), []);
});

test('a scene step says exactly what is missing', () => {
  const fox = { planReferenceId: planReferenceId(1), assetId: 'fox', name: 'Fox' };
  const [first] = filmPlan().scenes;
  const [{ assetId, ...unsaved }] = filmPlan().references;
  const oneShot = (changes) => [{ id: 'one', scene_id: 's1', frame_image_path: '/assets/one.png', video_takes: [], ...changes }];
  const take = (id) => ({ id, path: `/assets/${id}.mp4` });
  for (const [name, options, flowStep, needs] of [
    ['scene deleted', { studio: { scenes: [], shots: [] } }, 6, [{ reason: 'scene_not_saved' }]],
    ['reference not in the library yet', { plan: { references: [unsaved], scenes: [first] },
      studio: { scenes: [{ id: 's1', name: 'Forest' }] } }, 7,
      [{ reason: 'reference_not_in_library', reference: { planReferenceId: planReferenceId(1), name: 'Fox' } }]],
    ['library item deleted', { studio: { assets: [] } }, 7, [{ reason: 'reference_not_in_library', reference: fox }]],
    ['no readable image', { studio: { files: { '/assets/fox.png': null } } }, 7, [{ reason: 'reference_without_image', reference: fox }]],
    ['not linked to the scene', { studio: { scenes: [{ id: 's1', name: 'Forest' }] } }, 7, [{ reason: 'reference_not_linked', reference: fox }]],
    ['no shots', { studio: { shots: [] } }, 8, [{ reason: 'no_shots' }]],
    ['only scratch shots', { studio: { shots: oneShot({ hidden: true }) } }, 8, [{ reason: 'no_shots' }]],
    ['frame deleted', { studio: { files: { '/assets/one.png': null } } }, 8, [{ reason: 'frame_missing', shotId: 'one' }]],
    ['no take', { studio: { shots: oneShot() } }, 9, [{ reason: 'take_missing', shotId: 'one' }]],
    ['take file deleted', { studio: { files: { '/assets/take.mp4': null } } }, 9, [{ reason: 'take_missing', shotId: 'one' }]],
    ['take without an answer', { studio: { shots: oneShot({ video_takes: [take('new')] }), files: { '/assets/new.mp4': 'n' } } }, 9,
      [{ reason: 'take_not_approved', shotId: 'one', takeIds: ['new'] }]],
  ]) {
    const { s1 } = scenesOf(facts(options));
    assert.equal(s1.flowStep, flowStep, name);
    assert.deepEqual(s1.needs, needs, name);
  }
});

test('a storyboard needs an approval, which outlives later changes, while a refusal covers one version', () => {
  const stored = (storyboard) => facts({ journal: { scenes: [{ id: 's1', stage: '2', status: 'unknown', storyboard }] } });
  const version = storyboardVersion(facts().studio.shots, facts().studio.files);
  assert.match(version, /^[a-f0-9]{64}$/);
  assert.deepEqual(scenesOf(stored(undefined)).s1.needs, [{ reason: 'storyboard_not_approved', version }]);
  const old = 'a'.repeat(64);
  assert.equal(scenesOf(stored({ approved: true, version: old, ...answer })).s1.flowStep, null);
  const refused = stored({ approved: false, version, ...answer });
  assert.equal(scenesOf(refused).s1.flowStep, 8);
  assert.deepEqual(foundWork(refused), []);
  assert.deepEqual(foundWork(stored({ approved: false, version: old, ...answer })),
    [{ flowStep: 8, scene: forest, version, shots: [{ shotId: 'one', frame: '/assets/one.png' }] }]);
  const { files } = facts().studio;
  const shots = [{ id: 'one', frame_image_path: '/assets/one.png' }, { id: 'two' }];
  assert.notEqual(storyboardVersion(shots, files), storyboardVersion([...shots].reverse(), files));
  assert.notEqual(storyboardVersion(shots, files), storyboardVersion(shots, { ...files, '/assets/one.png': 'new' }));
});

test('ready material and approved takes finish a shot, and declined takes are not found again', () => {
  const row = (changes) => ({ journal: { shots: [{ id: 'one', stage: '4', status: 'unknown', ...changes }] } });
  assert.equal(scenesOf(facts({ ...row({ readyMaterial: { path: '/assets/fox.png', ...answer } }) })).s1.flowStep, null);
  assert.equal(scenesOf(facts({ ...row({ readyMaterial: { path: '/assets/gone.png', ...answer } }) })).s1.flowStep, 9);
  assert.equal(scenesOf(facts({ ...row({ approvedTakes: ['take'] }) })).s1.flowStep, null, 'older form of an approval');
  assert.deepEqual(foundWork(facts(row({}))),
    [{ flowStep: 9, scene: forest, takes: [{ shotId: 'one', takeId: 'take', path: '/assets/take.mp4' }] }]);
  const declined = facts(row({ declinedTakes: [{ takeId: 'take', ...answer }] }));
  assert.deepEqual(foundWork(declined), []);
  assert.deepEqual(scenesOf(declined).s1.needs, [{ reason: 'take_missing', shotId: 'one' }]);
});

test('references of the plan and of the recipe both count, and an answer covers only a scene without any', () => {
  const noReferences = { journal: { scenes: [{ id: 's2', stage: '2', status: 'unknown', noReferences: answer }] } };
  assert.equal(scenesOf(facts(noReferences)).s2.flowStep, 8);
  const scenes = [{ id: 's1', name: 'Forest', reference_assets: [{ asset_id: 'fox' }] },
    { id: 's2', name: 'River', reference_assets: [{ asset_id: 'owl', asset_name: 'Owl' }] }];
  assert.deepEqual(scenesOf(facts({ ...noReferences, studio: { scenes } })).s2.needs,
    [{ reason: 'reference_not_in_library', reference: { assetId: 'owl', name: 'Owl' } }]);
});

test('a skip settles its own scene or the whole film, and later work counts as finished', () => {
  const planned = facts({ flow: { skips: [skip(7, { planSceneId: planSceneId(2) })] } });
  assert.equal(scenesOf(planned).s2.flowStep, 8);
  assert.deepEqual(scenesOf(planned).s2.skipped, [7]);
  assert.equal(scenesOf(facts({ flow: { skips: [skip(7, { sceneId: 's1' })] } })).s2.flowStep, 7);
  const film = scenesOf(facts({ flow: { skips: [skip(7), skip(8)] } }));
  assert.equal(film.s2.flowStep, 9);
  assert.deepEqual(film.s1.skipped, [], 'the first scene did both steps');
});

test('planned, left-out, and outside scenes are told apart', () => {
  const [first] = filmPlan().scenes;
  const state = filmState(facts({ plan: { scenes: [first] } }));
  assert.deepEqual(state.outsidePlan, [{ sceneId: 's2', name: 'River' }]);
  assert.deepEqual(state.scenes.map(({ name, inPlan }) => [name, inPlan]), [['Forest', true], ['River', false]]);
  assert.equal(state.position.flowStep, 10, 'a scene outside the plan does not count');
  const left = facts({ flow: { leftOutScenes: [{ scene: { planSceneId: planSceneId(2) }, ...answer }] } });
  assert.equal(scenesOf(left).s2.leftOut, true);
  assert.equal(filmState(left).position.flowStep, 10);
  const noPlan = filmState(facts({ plan: null, flow: { skips: [skip(5)] } }));
  assert.deepEqual([noPlan.outsidePlan, noPlan.scenes.every(({ inPlan }) => inPlan)], [[], true]);
});

test('missing steps are named with what a skip may cover', () => {
  const missing = (value, ...rest) => missingSteps(filmState(value), ...rest);
  const empty = facts({ setup: null, flow: { idea: undefined }, plan: null, studio: { project: null, scenes: [], shots: [] } });
  assert.deepEqual(missing(empty, 6).map(({ flowStep, canSkip, extents }) => [flowStep, canSkip, extents]),
    [[2, true, ['computer']], [3, false, []], [4, true, ['film']], [5, true, ['film']]]);
  assert.deepEqual(missing(empty, 3).map(({ flowStep }) => flowStep), [2]);
  assert.deepEqual(missing(facts(), 9, { planSceneId: planSceneId(2) }), [
    { flowStep: 7, scene: river, needs: [{ reason: 'references_not_answered' }], canSkip: true, extents: ['scene', 'film'] },
    { flowStep: 8, scene: river, needs: [{ reason: 'no_shots' }], canSkip: true, extents: ['scene', 'film'] },
  ]);
  assert.deepEqual(missing(facts(), 7, { sceneId: 's2' }), []);
  assert.deepEqual(missing(facts(), 10), [], 'one scene has reached the edit');
  assert.deepEqual(missing(facts(), 10, { sceneId: 's2' }).map(({ flowStep }) => flowStep), [7, 8, 9]);
  assert.deepEqual(missing(facts(), 9, { sceneId: 'gone' }), [
    { flowStep: 6, scene: { sceneId: 'gone' }, needs: [{ reason: 'scene_not_saved' }], canSkip: true, extents: ['scene', 'film'] },
  ], 'an unknown scene is never judged by another one');
  const unsaved = facts({ studio: { scenes: [], shots: [] } });
  assert.deepEqual(missing(unsaved, 7).map(({ flowStep }) => flowStep), [6]);
  const skipped = facts({ plan: null, flow: { skips: [skip(5)] }, studio: { scenes: [], shots: [] } });
  assert.deepEqual(missing(skipped, 7), [
    { flowStep: 6, scene: null, needs: [{ reason: 'scene_not_saved' }], canSkip: true, extents: ['film'] }]);
});

test('finished steps are the difference between two states', () => {
  const before = filmState(facts({ flow: { idea: undefined }, studio: { files: { '/assets/take.mp4': null } } }));
  assert.deepEqual(finishedSteps(before, filmState(facts())),
    [{ flowStep: 4, scene: null }, { flowStep: 9, scene: forest }]);
  assert.deepEqual(finishedSteps(filmState(facts()), before), []);
  assert.deepEqual(finishedSteps(filmState(facts()), filmState(facts({ flow: { skips: [skip(7)] } }))), [], 'a skip finishes nothing');
  const one = facts();
  one.studio = { ...one.studio, scenes: one.studio.scenes.slice(0, 1) };
  assert.deepEqual(finishedSteps(filmState(one), filmState(facts())), [{ flowStep: 6, scene: river }]);
});

test('a deleted result reopens only its step and its scene', () => {
  const lost = scenesOf(facts({ studio: { files: { '/assets/one.png': null } } }));
  assert.equal(lost.s1.flowStep, 8);
  assert.deepEqual(reasons(lost.s1.steps[9].needs), []);
  assert.equal(lost.s2.flowStep, scenesOf(facts()).s2.flowStep);
});

test('the rules read neither files, nor the network, nor the last known position', () => {
  const source = readFileSync(script, 'utf8');
  const modules = [...source.matchAll(/require\(['"]([^'"]+)['"]\)/g)].map(([, name]) => name);
  assert.deepEqual(modules.filter((name) => name !== 'node:crypto'), []);
  assert.doesNotMatch(source, /process\.|fetch\(/);
  const read = facts();
  Object.defineProperty(read.journal.flow, 'lastPosition', { get: () => assert.fail('lastPosition was read') });
  filmState(read);
  foundWork(read);
});
