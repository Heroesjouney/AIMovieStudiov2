const assert = require('node:assert/strict');
const test = require('node:test');
const schema = require('../../.agents/skills/aimovie-cli/references/openapi.json');
const { operationClasses, stepOf } = require('../../.agents/skills/aimovie-cli/scripts/policy.cjs');
const { missingFor, storyboardVersion } = require('../../.agents/skills/aimovie-guide/scripts/flow.cjs');
const { at, filmPlan, flowJournal, planSceneId } = require('./helpers/journals.cjs');
const { passedRecord } = require('./helpers/setup-records.cjs');

// Every operation of the studio, read from its schema.
const operations = Object.entries(schema.paths).flatMap(([url, methods]) => {
  const suffix = url.startsWith('/api/') ? '_api_' + url.split('/')[2] + '_' : url === '/health' ? '_health_get' : '__get';
  return Object.values(methods).map(({ operationId }) => operationId.split(suffix)[0]);
});

const expected = {
  3: 'create_project delete_project',
  6: 'create_scene update_scene delete_scene delete_all_scenes import_screenplay upload_screenplay',
  7: `create_asset update_asset delete_asset save_generated_image generate_asset_sheet generate_character_sheet
    generate_turnaround_sheet analyze_character add_reference_asset remove_reference_asset
    update_reference_asset_retention sync_recipe_to_shots`,
  8: `create_shot update_shot delete_shot reorder_shots generate_shot_frame generate_shot_variation
    generate_camera_angles delete_image`,
  9: `generate_shot_video generate_retake generate_long_take render_video select_video_take delete_video_take
    cleanup_stale_video_refs delete_video save_previs_scene render_previs_to_mp4`,
  10: `save_timeline save_timeline_post delete_audio_file delete_audio_reference render_timeline export_edl export_xml`,
};
const steps = Object.fromEntries(Object.entries(expected).flatMap(([step, names]) =>
  names.trim().split(/\s+/).map((name) => [name, Number(step)])));
const stored = { upload_asset: 7, upload_image: 8, save_image_from_url: 8, upload_video: 9, upload_foley_video: 9,
  upload_audio_file: 10, upload_audio_reference: 10 };

test('every operation of the schema has exactly one step rule or is never held back', () => {
  assert.ok(operations.length > 80);
  for (const name of operations) {
    const rule = stepOf(name);
    if (steps[name]) assert.deepEqual(rule, { flowStep: steps[name] }, name);
    else if (stored[name]) assert.deepEqual(rule, { storing: true, usedAtStep: stored[name] }, name);
    else if (name === 'generate_image') assert.deepEqual(rule, { choices: ['reference', 'frame'] });
    else if (name === 'start_audio_job') assert.deepEqual(rule, { choices: ['video', 'sound'] });
    else if (name === 'generate_tts') assert.deepEqual(rule, { refused: true });
    else {
      assert.deepEqual(rule, { flowStep: null }, name);
      assert.ok(['read', 'jobCheck', 'studioWide'].includes(operationClasses[name]), name + ' changes the film without a step');
    }
  }
  assert.equal(stepOf('unlisted'), null);
  assert.equal(stepOf('constructor'), null);
});

test('the purpose decides where one operation serves several steps', () => {
  for (const [name, input, rule] of [
    ['generate_image', { save: { name: 'Fox' } }, { flowStep: 7 }],
    ['generate_image', { purpose: 'reference' }, { flowStep: 7 }],
    ['generate_image', { purpose: 'frame' }, { flowStep: 8 }],
    ['generate_image', { purpose: 'sound' }, { choices: ['reference', 'frame'] }],
    ['start_audio_job', { purpose: 'sound' }, { flowStep: 10 }],
    ['start_audio_job', { purpose: 'video', scene: { sceneId: 's1' } }, { flowStep: 9 }],
    ['start_audio_job', { purpose: 'video' }, { needsScene: true }],
    ['update_scene', { body: { description: 'Fog' } }, { flowStep: 6 }],
    ['update_scene', { body: { reference_assets: [] } }, { flowStep: 7 }],
    ['update_scene', { body: { defaults: { location_id: 'forest' } } }, { flowStep: 7 }],
    ['update_scene', { body: { reference_assets: [], establishing_frame_path: '/assets/a.png' } }, { flowStep: 8 }],
    ['update_shot', { body: { description: 'Fog' } }, { flowStep: 8 }],
    ['update_shot', { body: { assets: [] } }, { flowStep: 7 }],
    ['update_shot', { body: { assets: [], description: 'Fog' } }, { flowStep: 8 }],
    ['update_shot', { body: { assets: [], video_clip_path: '/assets/a.mp4' } }, { flowStep: 9 }],
    ['update_shot', { body: { video_takes: [] } }, { flowStep: 9 }],
    ['create_scene', { body: { name: 'Forest', reference_assets: [{ asset_id: 'fox' }] } }, { flowStep: 6 }],
    ['import_screenplay', { body: { dry_run: true } }, { flowStep: null }],
    ['upload_screenplay', { form: { dry_run: 'true' } }, { flowStep: null }],
    ['upload_screenplay', { form: { dry_run: 'false' } }, { flowStep: 6 }],
  ]) assert.deepEqual(stepOf(name, input), rule, name + ' ' + JSON.stringify(input));
});

test('fields sent without a change do not move the work to another step', () => {
  const before = { description: 'Fog', assets: [{ asset_id: 'fox' }], video_clip_path: '/assets/a.mp4' };
  assert.deepEqual(stepOf('update_shot', { before, body: { ...before, assets: [] } }), { flowStep: 7 });
  assert.deepEqual(stepOf('update_shot', { before, body: { ...before, description: 'Rain' } }), { flowStep: 8 });
  assert.deepEqual(stepOf('update_shot', { before, body: before }), { flowStep: 8 });
});

// Settles the film and one scene up to the given step. The second scene stays behind.
function facts(settled, { project = true } = {}) {
  const [first, second] = filmPlan().scenes;
  const shots = settled >= 8 ? [{ id: 'one', scene_id: 's1', frame_image_path: '/assets/one.png',
    video_takes: [{ id: 'take', path: '/assets/take.mp4' }] }] : [];
  const files = { '/assets/fox.png': 'f', '/assets/one.png': '1', '/assets/take.mp4': 't' };
  const words = { at, words: 'Yes' };
  return {
    setup: settled >= 2 ? passedRecord() : null,
    journal: settled < 3 ? null : flowJournal({
      plan: settled >= 5 ? filmPlan({ scenes: [first, { ...second, sceneId: 's2' }] }) : undefined,
      flow: settled >= 4 ? {} : { idea: undefined },
      scenes: settled >= 8 ? [{ id: 's1', stage: '2', status: 'unknown',
        storyboard: { approved: true, version: storyboardVersion(shots, files), ...words } }] : [],
      shots: settled >= 9 ? [{ id: 'one', stage: '4', status: 'unknown', approvedTakes: [{ takeId: 'take', ...words }] }] : [],
    }),
    studio: {
      project: settled >= 3 && project ? { id: 'forest', createdAt: '2026-12-28T12:00:00Z' } : null,
      scenes: settled >= 6 ? [{ id: 's1', name: 'Forest', reference_assets: settled >= 7 ? [{ asset_id: 'fox' }] : [] },
        { id: 's2', name: 'River' }] : [],
      shots, assets: [{ id: 'fox', name: 'Fox', primary_image: '/assets/fox.png' }], files,
    },
  };
}
const scene = { sceneId: 's1' };
const numbers = (value, work) => missingFor(value, work).map(({ flowStep }) => flowStep);

test('work of each step starts when the steps before it are settled and is refused one step earlier', () => {
  for (let flowStep = 3; flowStep <= 10; flowStep++) {
    const work = { flowStep, scene: flowStep >= 7 ? scene : undefined };
    // The project comes before scenes; step 6 waits for the steps of the film only.
    assert.deepEqual(numbers(facts(flowStep - 1), work), [], `step ${flowStep} may start`);
    if (flowStep === 7) {
      assert.deepEqual(numbers(facts(5), work), [6]);
      continue;
    }
    const missing = numbers(facts(flowStep - 2), work);
    assert.deepEqual(missing, [flowStep - 1], `step ${flowStep} waits`);
  }
});

test('a jump names every missing step in order', () => {
  assert.deepEqual(numbers(facts(1), { flowStep: 9, scene: { planSceneId: planSceneId(1) } }), [2, 3, 4, 5, 6]);
  assert.deepEqual(numbers(facts(6), { flowStep: 10, scene }), [7, 8, 9]);
  const project = missingFor(facts(2), { flowStep: 6 }).find(({ flowStep }) => flowStep === 3);
  assert.deepEqual([project.canSkip, project.extents], [false, []]);
});

test('two scenes at different steps do not affect each other', () => {
  assert.deepEqual(numbers(facts(8), { flowStep: 9, scene }), []);
  assert.deepEqual(numbers(facts(8), { flowStep: 9, scene: { sceneId: 's2' } }), [7, 8]);
  assert.deepEqual(numbers(facts(9), { flowStep: 10 }), [], 'shared work opens with the first scene');
  assert.deepEqual(numbers(facts(7), { flowStep: 10 }), [8, 9]);
});

test('stored material waits only for the project', () => {
  assert.deepEqual(numbers(facts(3), { storing: true }), []);
  assert.deepEqual(numbers(facts(2), { storing: true }), [3]);
  assert.deepEqual(numbers(facts(9, { project: false }), { storing: true }), [3]);
});
