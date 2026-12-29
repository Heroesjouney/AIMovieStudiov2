const assert = require('node:assert/strict');
const test = require('node:test');
const journal = require('../../.agents/skills/aimovie-guide/scripts/journal.cjs');

const at = '2026-12-28T10:00:00Z';
const base = {
  scene: { name: 'Forest', description: 'At dawn', time_of_day: 'morning', mood: 'quiet',
    lighting: 'soft', establishing_frame_path: '/assets/establish.png' },
  shot: { name: 'Opening', description: 'Static camera', shot_type: 'wide', frame_image_path: '/assets/frame.png',
    assets: [{ asset_id: 'actor', retention: 'fully_preserved' }] },
  asset: { primary_image: '/assets/actor.png', description: 'A hiker' },
  assets: [{ id: 'actor', primary_image: '/assets/actor.png' }],
  take: { id: 'take', path: '/assets/take.mp4' },
  earlierTake: { id: 'earlier', path: '/assets/earlier.mp4' },
  timeline: { videoTracks: [{ id: 'v', clips: [{ id: 'c', sourceUrl: '/assets/take.mp4', startTime: 0 }] }], audioTracks: [] },
  approvedTakes: [{ id: 'take', path: '/assets/take.mp4' }],
  fileHashes: Object.fromEntries(['establish.png', 'frame.png', 'actor.png', 'take.mp4', 'earlier.mp4', 'sound.wav', 'export.mp4']
    .map((file) => ['/assets/' + file, 'a'.repeat(64)])),
};

const cases = [
  ['scene_saved', 'scene.name', { scene: { ...base.scene, name: 'Clearing' } }],
  ['shot_saved', 'shot.description', { shot: { ...base.shot, description: 'Pan right' } }],
  ['asset_image_saved', 'file:/assets/actor.png', { file: '/assets/actor.png' }],
  ['asset_image_saved', 'asset.description', { asset: { ...base.asset, description: 'A guide' } }],
  ['references_linked', 'references', { shot: { ...base.shot, assets: [] } }],
  ['establishing_frame_set', 'file:/assets/establish.png', { file: '/assets/establish.png' }],
  ['frame_saved', 'file:/assets/frame.png', { file: '/assets/frame.png' }],
  ['frame_saved', 'shot.description', { shot: { ...base.shot, description: 'Zoom in' } }],
  ['take_approved', 'take.id', { take: { ...base.take, id: 'retake' } }],
  ['take_approved', 'file:/assets/earlier.mp4', { file: '/assets/earlier.mp4' }],
  ['sound_saved', 'file:/assets/sound.wav', { file: '/assets/sound.wav' }, '/assets/sound.wav'],
  ['clips_in_edit', 'clip:c', { timeline: { ...base.timeline, videoTracks: [] } }],
  ['export_matches', 'file:/assets/export.mp4', { file: '/assets/export.mp4' }, '/assets/export.mp4'],
  ['export_matches', 'edit', { timeline: { ...base.timeline, fps: 25 } }, '/assets/export.mp4'],
  ['director_confirmed', 'file:/assets/frame.png', { file: '/assets/frame.png' }, '/assets/frame.png'],
];

test('each criterion fingerprints its relevant result and inputs', () => {
  assert.equal(typeof journal.buildFingerprint, 'function', 'journal must compute a fingerprint');
  for (const [check, field, delta, path] of cases) {
    const step = { criterion: { check }, links: path ? { path } : {} };
    const previous = journal.buildFingerprint(step, base, at);
    const after = delta.file ? { ...base, fileHashes: { ...base.fileHashes, [delta.file]: null } } : { ...base, ...delta };
    const fresh = journal.buildFingerprint(step, after, at);
    assert.ok(journal.compareFingerprints(previous, fresh).includes(field), check + ' ' + field);
  }
});

test('stable values ignore key order and irrelevant scene and shot timestamps', () => {
  const step = { criterion: { check: 'frame_saved' } };
  const { buildFingerprint, compareFingerprints } = journal;
  assert.equal(typeof buildFingerprint, 'function', 'journal must compute a fingerprint');
  const fresh = {
    ...base, scene: { updated_at: 'now', ...base.scene },
    shot: { updated_at: 'now', ...Object.fromEntries(Object.entries(base.shot).reverse()) },
  };
  assert.deepEqual(compareFingerprints(buildFingerprint(step, base, at), buildFingerprint(step, fresh, at)), []);
});

test('a changed result reopens done descendants even behind unfinished steps', () => {
  assert.equal(typeof journal.invalidateSteps, 'function', 'journal must propagate rechecks');
  const steps = [
    { id: 'first', dependsOn: [], status: 'done' },
    { id: 'middle', dependsOn: ['first'], status: 'in_progress' },
    { id: 'last', dependsOn: ['middle'], status: 'done' },
    { id: 'unrelated', dependsOn: [], status: 'done' },
  ];
  assert.deepEqual(journal.invalidateSteps(steps, ['first']), ['first', 'last']);
  assert.deepEqual(steps.map(({ status }) => status), ['needs_recheck', 'in_progress', 'needs_recheck', 'done']);
});

test('a linked reference is fingerprinted by the library image a generation would use', () => {
  const step = { criterion: { check: 'references_linked' } };
  const shot = { ...base.shot, assets: [{ asset_id: 'actor', retention: 'fully_preserved', image_path: '/assets/old.png' }] };
  const before = journal.buildFingerprint(step, { ...base, shot }, at);
  assert.ok('file:/assets/actor.png' in before.result);
  assert.ok(!('file:/assets/old.png' in before.result));
  const after = journal.buildFingerprint(step, { ...base, shot, assets: [{ id: 'actor', primary_image: '/assets/new.png' }] }, at);
  assert.ok(journal.compareFingerprints(before, after).includes('references'));
  const fallback = journal.buildFingerprint(step, { ...base, shot, assets: [] }, at);
  assert.ok('file:/assets/old.png' in fallback.result);
});
