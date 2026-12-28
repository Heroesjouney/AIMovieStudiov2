const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { mkdir, writeFile } = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');
const { startFakeStudio } = require('./helpers/fake-studio.cjs');
const { legacyJournal, planStep, projectKey } = require('./helpers/journals.cjs');
const { buildFingerprint } = require('../../.agents/skills/aimovie-guide/scripts/journal.cjs');

const studio = path.join(__dirname, '../../.agents/skills/aimovie-cli/scripts/studio.cjs');
const progress = path.join(__dirname, '../../.agents/skills/aimovie-guide/scripts/progress.cjs');
const project = { id: 'forest', name: 'Forest', created_at: '2026-12-28T12:00:00Z' };
const key = projectKey(project.id);
const evidence = Buffer.from('test media');
const checksum = createHash('sha256').update(evidence).digest('hex');
const frame = '/assets/forest/frame.png';
const take = '/assets/forest/take.mp4';
const sound = '/assets/forest/sound.wav';
const exported = '/assets/forest/export.mp4';
const timeline = { videoTracks: [{ id: 'v', clips: [{ id: 'c', sourceUrl: take }] }], audioTracks: [] };
const checks = {
  scene_saved: { sceneId: 'scene' }, shot_saved: { shotId: 'shot' },
  asset_image_saved: { assetId: 'asset' }, references_linked: { shotId: 'shot', assetId: 'asset' },
  establishing_frame_set: { sceneId: 'scene', path: frame }, frame_saved: { shotId: 'shot', path: frame },
  take_approved: { shotId: 'shot', takeId: 'take' }, sound_saved: { path: sound },
  clips_in_edit: { path: take }, export_matches: { path: exported }, director_confirmed: {},
};
const steps = Object.entries(checks).map(([check, links], index) => {
  const step = planStep('step-00000000-0000-4000-8000-' + String(index).padStart(12, '0'), [],
    { links, status: 'todo', criterion: { text: 'Confirm ' + check, check } });
  if (check === 'export_matches') {
    step.status = 'done';
    step.fingerprint = buildFingerprint(step, {
      timeline, approvedTakes: [{ id: 'take', path: take }], fileHashes: { [exported]: checksum, [take]: checksum },
    });
  }
  return step;
});

async function fixture(t, { approved = true, draft = false } = {}) {
  const fake = await startFakeStudio();
  t.after(() => fake.stop());
  fake.projects.set(project.id, project);
  fake.scenes.set(project.id, new Map([['scene', { id: 'scene', name: 'Scene', establishing_frame_path: frame }]]));
  fake.shots.set(project.id, new Map([['shot', { id: 'shot', scene_id: 'scene', name: 'Opening', frame_image_path: frame,
    assets: [{ asset_id: 'asset', image_path: frame }], video_takes: [{ id: 'take', path: take, selected: true }] }]]));
  fake.assets.set(project.id, new Map([['asset', { id: 'asset', primary_image: frame }]]));
  fake.timelines.set(project.id, timeline);
  for (const file of [frame, take, sound, exported]) fake.media.set(file, evidence);
  const folder = path.join(fake.progressDir, key);
  await mkdir(folder);
  const at = project.created_at;
  await writeFile(path.join(folder, 'film.json'), JSON.stringify(legacyJournal({
    key, projectId: project.id, createdAt: at,
    ...(draft ? { draftPlan: { steps, note: 'Draft', proposedAt: at } }
      : { plan: { steps, approval: { at, words: 'Approved' } } }),
    shots: [{ id: 'shot', stage: '4', status: 'active',
      ...(approved ? { approvedTakes: [{ takeId: 'take', at, words: 'Use this take' }] } : {}) }],
  })));
  const run = (stepIds, words) => fake.run(studio, ['confirm', '--json',
    JSON.stringify({ project_id: project.id, steps: stepIds, words })]);
  return { fake, run, read: async () => JSON.parse((await fake.run(progress, ['read', key])).stdout) };
}

test('all eleven checks confirm when the studio shows the evidence', async (t) => {
  const { run, read } = await fixture(t, { draft: true });
  const result = await run(steps.map(({ id }) => id), 'Confirmed');
  assert.equal(result.code, 0, result.stderr);
  const journal = await read();
  assert.equal(journal.draftPlan.steps.filter(({ status }) => status === 'done').length, 11);
  assert.ok(journal.draftPlan.steps.every(({ fingerprint }) => fingerprint));
  assert.equal(journal.plan, undefined);
});

test('confirmation reports every failure and still saves the steps it verified', async (t) => {
  const { run, fake, read } = await fixture(t, { approved: false });
  fake.media.set(sound, Buffer.alloc(0));
  fake.media.delete(exported);
  fake.timelines.set(project.id, { videoTracks: [], audioTracks: [] });
  const result = await run(steps.map(({ id }) => id));
  assert.equal(result.code, 2, result.stderr);
  const failure = JSON.parse(result.stderr.trim().split('\n').at(-1));
  assert.equal(failure.code, 'step.approval_missing');
  assert.equal(failure.details.failures.length, 5);
  const journal = await read();
  assert.equal(journal.plan.steps.find((step) => step.criterion.check === 'scene_saved').status, 'done');
  assert.equal(journal.plan.steps.find((step) => step.criterion.check === 'sound_saved').status, 'todo');
  const takeStep = journal.plan.steps.find((step) => step.criterion.check === 'take_approved');
  assert.equal(takeStep.status, 'todo');
});

test('missing scene, shot, frame, asset and references do not count as evidence', async (t) => {
  const { run, fake } = await fixture(t);
  fake.shots.clear();
  fake.assets.clear();
  fake.scenes.clear();
  fake.media.delete(frame);
  const result = await run(steps.slice(0, 6).map(({ id }) => id));
  assert.equal(result.code, 2, result.stderr);
  const failure = JSON.parse(result.stderr.trim().split('\n').at(-1));
  assert.equal(failure.code, 'step.not_confirmed');
  assert.equal(failure.details.failures.length, 6);
});
