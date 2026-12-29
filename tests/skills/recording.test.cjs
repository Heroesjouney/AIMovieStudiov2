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

const { localFilm, step } = require('./helpers/film.cjs');

function filmShot(film, extra = {}) {
  const shot = { id: 'opening', project_id: 'forest', scene_id: 'scene', name: 'Opening', video_takes: [], ...extra };
  film.fake.scenes.set('forest', new Map([['scene', { id: 'scene', name: 'Scene' }]]));
  film.fake.shots.set('forest', new Map([[shot.id, shot]]));
  return shot;
}

for (const withPlan of [false, true]) {
  test('uploads and manual frames complete draft steps ' + (withPlan ? 'beside a plan' : 'before approval'), async (t) => {
    const draftPlan = { proposedAt: '2026-12-28', note: 'Proposal', steps: [
      step(1, 'asset_image_saved'), step(2, 'frame_saved', { links: { shotId: 'opening' } }),
      step(3, 'shot_saved', { links: { shotId: 'opening' } }),
    ] };
    const film = await localFilm(t, withPlan ? { steps: [step(9, 'sound_saved')], journal: { draftPlan } } : { journal: { draftPlan } });
    filmShot(film);
    const picture = '/assets/forest/lamp.png';
    film.fake.media.set(picture, Buffer.from('lamp'));
    const file = path.join(film.fake.progressDir, 'lamp.png');
    await writeFile(file, 'lamp');
    film.fake.respond('upload_asset_api_assets_upload_post', () => {
      const asset = { id: 'lamp', name: 'Lamp', primary_image: picture };
      film.fake.assets.set('forest', new Map([['lamp', asset]]));
      return asset;
    });
    const uploaded = await film.ok(['call', 'upload_asset'], { form: { file, asset_type: 'prop', name: 'Lamp' } });
    assert.deepEqual([uploaded.step?.id, uploaded.step?.status], [step(1, 'x').id, 'done']);
    assert.equal(uploaded.outsidePlan, withPlan);
    const framed = await film.ok(['call', 'update_shot'], { path: { shot_id: 'opening' }, body: { frame_image_path: picture } });
    assert.deepEqual([framed.step?.id, framed.step?.status], [step(2, 'x').id, 'done']);
    const saved = (await film.read()).draftPlan.steps;
    assert.equal(saved[0].links.assetId, 'lamp');
    assert.equal(saved[2].status, 'todo');
    const confirmed = await film.ok(['confirm'], { steps: [step(3, 'x').id] });
    assert.equal(confirmed.steps[0].status, 'done');
  });
}

test('an agreed edit change that does not finish its step leaves the step free to continue', async (t) => {
  const film = await localFilm(t, { steps: [step(1, 'clips_in_edit', { links: { shotId: 'opening' } })] });
  filmShot(film);
  const clip = (id, startTime) => ({ id, sourceId: id, sourceType: 'shot', startTime, trimInSeconds: 0, trimOutSeconds: 2, speed: 1 });
  const edit = (clips) => ({ body: { videoTracks: [{ id: 'video', clips }], audioTracks: [] } });
  film.fake.timelines.set('forest', edit([clip('first', 0), clip('second', 2)]).body);
  const flags = ['--step', step(1, 'x').id];
  const change = edit([clip('second', 0), clip('first', 2)]);
  await film.consent(await film.fails('consent.required', ['call', 'save_timeline'], change, flags));
  const moved = await film.ok(['call', 'save_timeline'], change, flags);
  assert.equal(moved.step.status, 'needs_recheck');
  const journal = await film.read();
  assert.deepEqual(journal.reservations, []);
  assert.equal((await film.ok(['review'])).next.id, step(1, 'x').id);
});
