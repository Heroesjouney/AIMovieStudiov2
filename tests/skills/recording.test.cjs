const assert = require('node:assert/strict');
const { mkdir, writeFile } = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');
const { startFakeStudio } = require('./helpers/fake-studio.cjs');
const { legacyJournal, planStep, projectKey } = require('./helpers/journals.cjs');
const { buildFingerprint } = require('../../.agents/skills/aimovie-guide/scripts/journal.cjs');

const studio = path.join(__dirname, '../../.agents/skills/aimovie-cli/scripts/studio.cjs');
const progress = path.join(__dirname, '../../.agents/skills/aimovie-guide/scripts/progress.cjs');
const stage = '1';
const id = (digit) => 'step-00000000-0000-4000-8000-' + digit.repeat(12);
const first = id('a');
const second = id('b');
const project = { id: 'forest', name: 'Night Forest', created_at: '2026-12-28T12:00:00Z' };
const key = projectKey(project.id);
const original = { id: 'opening', name: 'Opening', description: 'Fog' };

async function fixture(t, journal) {
  const fake = await startFakeStudio();
  t.after(() => fake.stop());
  fake.projects.set(project.id, project);
  fake.shots.set(project.id, new Map([[original.id, { ...original }]]));
  if (journal) {
    const folder = path.join(fake.progressDir, key);
    await mkdir(folder);
    await writeFile(path.join(folder, 'forest.json'), JSON.stringify(legacyJournal({
      key, name: project.name, projectId: project.id, createdAt: project.created_at, ...journal,
    })));
  }
  return {
    fake,
    call: async (name, args, flags = []) => {
      const output = await fake.run(studio, ['call', name, '--json', JSON.stringify({ project_id: project.id, ...args }), ...flags]);
      assert.equal(output.code, 0, output.stderr);
      return JSON.parse(output.stdout);
    },
    read: async () => {
      const output = await fake.run(progress, ['read', key]);
      assert.equal(output.code, 0, output.stderr);
      return JSON.parse(output.stdout);
    },
  };
}

test('safe changes create a journal, keep only the patch, and can be undone', async (t) => {
  const env = await fixture(t);
  const patch = { description: 'Fog over the river' };
  const target = { path: { shot_id: original.id } };
  const changed = await env.call('update_shot', { ...target, body: patch });
  assert.equal(changed.outcome, 'done');
  assert.equal(changed.key, key);
  assert.deepEqual(changed.change.before, { description: 'Fog' });
  assert.deepEqual(changed.change.after, patch);
  const restored = await env.call('update_shot', { ...target, body: changed.change.before });
  assert.equal(restored.result.description, original.description);
  await env.call('update_shot', { ...target, body: changed.change.before });
  const journal = await env.read();
  assert.equal(journal.plan, undefined);
  assert.equal(journal.history.filter(({ operation }) => operation === 'update_shot').length, 3);
});

test('creating a planned shot links and completes the draft step without approving the film', async (t) => {
  const draftStep = planStep(first, [], {
    stage, status: 'todo', criterion: { text: 'Shot saved', check: 'shot_saved' },
  });
  const env = await fixture(t, { draftPlan: { steps: [draftStep], proposedAt: project.created_at, note: 'Proposal' } });
  const changed = await env.call('create_shot', { body: { name: 'River', description: 'Wide view' } });
  assert.equal(changed.step.id, first);
  assert.equal(changed.step.status, 'done');
  const journal = await env.read();
  assert.equal(journal.plan, undefined);
  assert.equal(journal.draftPlan.steps[0].links.shotId, changed.result.id);
  assert.equal(journal.draftPlan.steps[0].status, 'done');
  assert.equal(journal.shots.filter(({ id }) => id === changed.result.id).length, 1);
});

test('a changed establishing frame invalidates done dependent steps and reports work outside the plan', async (t) => {
  const scene = { id: 'scene', name: 'Forest', establishing_frame_path: '/assets/old.png' };
  const frame = planStep(first, [], {
    status: 'done', links: { shotId: original.id },
    criterion: { text: 'Frame saved', check: 'frame_saved' },
  });
  const shot = { ...original, scene_id: scene.id, frame_image_path: '/assets/frame.png' };
  frame.fingerprint = buildFingerprint(frame, { shot, scene });
  const env = await fixture(t, { plan: {
    approval: { words: 'Approved', at: project.created_at },
    steps: [frame, planStep(second, [first], { status: 'done' })],
  } });
  env.fake.shots.get(project.id).set(shot.id, shot);
  env.fake.scenes.set(project.id, new Map([[scene.id, scene]]));
  const result = await env.call('update_scene', {
    path: { scene_id: scene.id }, body: { establishing_frame_path: '/assets/new.png' },
  }, ['--step', 'none']);
  assert.equal(result.outsidePlan, true);
  assert.deepEqual(result.recheck, [first, second]);
  assert.equal((await env.read()).plan.steps[0].status, 'needs_recheck');
});

test('scene references and uploaded sound can complete their matching steps', async (t) => {
  const referencePath = '/assets/forest/reference.png';
  const audioPath = '/assets/forest/voice.wav';
  const env = await fixture(t, { plan: {
    approval: { words: 'Approved', at: project.created_at },
    steps: [
      planStep(first, [], { status: 'todo', criterion: { text: 'Reference linked', check: 'references_linked' } }),
      planStep(second, [first], { status: 'todo', criterion: { text: 'Sound saved', check: 'sound_saved' } }),
    ],
  } });
  env.fake.assets.set(project.id, new Map([['reference', { id: 'reference', primary_image: referencePath }]]));
  env.fake.scenes.set(project.id, new Map([['scene', { id: 'scene', name: 'Scene' }]]));
  env.fake.media.set(referencePath, Buffer.from('image fixture'));
  env.fake.media.set(audioPath, Buffer.from('audio fixture'));
  env.fake.respond('add_reference_asset_api_scenes__project_id___scene_id__reference_assets_post', ({ body }) => {
    const scene = env.fake.scenes.get(project.id).get('scene');
    scene.reference_assets = [body];
    return scene;
  });
  env.fake.respond('upload_audio_file_api_audio_upload__project_id__post', () => ({ audio_url: audioPath }));
  const linked = await env.call('add_reference_asset', { path: { scene_id: 'scene' }, body: {
    asset_id: 'reference', asset_type: 'location', asset_name: 'Reference', image_path: referencePath,
    retention: 'fully_preserved',
  } });
  assert.equal(linked.step.status, 'done');
  assert.equal(linked.change.object.type, 'scene');
  const file = path.join(env.fake.progressDir, 'voice.wav');
  await writeFile(file, 'audio fixture');
  const sound = await env.call('upload_audio_file', { form: { file } });
  assert.equal(sound.step.status, 'done');
  const recorded = (await env.read()).plan.steps;
  assert.equal(recorded[0].links.sceneId, 'scene');
  assert.equal(recorded[1].links.path, audioPath);
});
