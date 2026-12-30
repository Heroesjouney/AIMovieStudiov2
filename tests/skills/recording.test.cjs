const assert = require('node:assert/strict');
const { writeFile } = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');
const { startFakeStudio } = require('./helpers/fake-studio.cjs');
const { saveFilm, workingRecord } = require('./helpers/film.cjs');
const { planStep, projectKey } = require('./helpers/journals.cjs');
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
  await writeFile(path.join(fake.progressDir, 'setup.json'), JSON.stringify(workingRecord()));
  if (journal) await saveFilm(fake, { name: project.name, ...journal });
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

const { localFilm, readyScene, step, stepId } = require('./helpers/film.cjs');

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
    if (withPlan) {
      assert.equal(uploaded.step, null, 'stored material must not close a proposed plan unit');
      const refused = await film.fails('plan.approval_needed', ['call', 'update_shot'],
        { path: { shot_id: 'opening' }, body: { frame_image_path: picture } }, ['--step', stepId(2)]);
      assert.equal(refused.stepId, stepId(2));
      assert.equal((await film.read()).draftPlan.steps[1].status, 'todo');
      return;
    }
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

const credited = (reply) => [reply.step?.id ?? null, reply.step?.status ?? null];
const sid = (number) => step(number, 'x').id;

test('a new shot is not credited to a finished step for another shot in its scene', async (t) => {
  const film = await localFilm(t, { steps: [
    step(1, 'shot_saved', { status: 'done', links: { sceneId: 'scene', shotId: 'opening' } }), step(2, 'shot_saved'),
  ] });
  filmShot(film);
  const created = await film.ok(['call', 'create_shot'], { body: { name: 'River', scene_id: 'scene' } });
  assert.deepEqual(credited(created), [sid(2), 'done']);
  const extra = await film.ok(['call', 'create_shot'], { body: { name: 'Lake', scene_id: 'scene' } });
  assert.deepEqual(credited(extra), [null, null]);
  assert.equal(extra.outsidePlan, true);
  const { steps } = (await film.read()).plan;
  assert.equal(steps[0].links.shotId, 'opening');
  assert.equal(steps[1].links.shotId, created.result.id);
});

test('a new shot fills the unfinished step planned for its scene', async (t) => {
  const film = await localFilm(t, { steps: [step(1, 'shot_saved'), step(2, 'shot_saved', { links: { sceneId: 'scene' } }),
    step(3, 'shot_saved', { links: { sceneId: 'other' } })] });
  filmShot(film);
  assert.deepEqual(credited(await film.ok(['call', 'create_shot'], { body: { name: 'River', scene_id: 'scene' } })), [sid(2), 'done']);
});

test('linked references are credited to the step for that asset and target', async (t) => {
  const film = await localFilm(t, { steps: [
    step(1, 'references_linked', { status: 'done', links: { sceneId: 'scene', assetId: 'hero' } }),
    step(2, 'references_linked', { links: { sceneId: 'scene', assetId: 'lamp' } }),
    step(3, 'references_linked', { links: { sceneId: 'scene', shotId: 'opening' } }),
    step(4, 'shot_saved', { links: { shotId: 'opening' } }),
  ] });
  filmShot(film);
  film.fake.assets.set('forest', new Map(['hero', 'lamp'].map((id) => {
    const primary_image = '/assets/forest/' + id + '.png';
    film.fake.media.set(primary_image, Buffer.from(id));
    return [id, { id, name: id, type: 'prop', primary_image }];
  })));
  film.fake.respond('add_reference_asset_api_scenes__project_id___scene_id__reference_assets_post', ({ body }) => {
    const scene = film.fake.scenes.get('forest').get('scene');
    scene.reference_assets = [...(scene.reference_assets ?? []), body];
    return scene;
  });
  assert.deepEqual(credited(await film.ok(['link'], { scene_id: 'scene', asset_id: 'lamp' })), [sid(2), 'done']);
  assert.deepEqual(credited(await film.ok(['link'], { shot_id: 'opening', asset_id: 'hero' })), [sid(3), 'done']);
  assert.equal((await film.read()).plan.steps[3].status, 'todo');
});

test('saving the edit completes the step for the clip it adds', async (t) => {
  const film = await localFilm(t, { steps: [
    step(1, 'clips_in_edit', { links: { shotId: 'opening' } }), step(2, 'clips_in_edit', { links: { shotId: 'later' } }),
  ] });
  filmShot(film);
  const clips = [{ id: 'one', sourceId: 'opening', sourceType: 'shot', startTime: 0, trimInSeconds: 0, trimOutSeconds: 2, speed: 1 }];
  const saved = await film.ok(['call', 'save_timeline'], { body: { videoTracks: [{ id: 'video', clips }], audioTracks: [] } });
  assert.deepEqual(credited(saved), [sid(1), 'done']);
});

test('a variation makes a new shot, so it is not credited to the step of its source', async (t) => {
  const film = await localFilm(t, { steps: [step(1, 'frame_saved', { status: 'done', links: { shotId: 'opening' } }), step(2, 'frame_saved')] });
  filmShot(film, { frame_image_path: '/assets/forest/frame.png' });
  const started = await film.ok(['job', 'generate_shot_variation'], {
    body: { source_shot_id: 'opening', name: 'Closer', prompt: 'Closer' } }, ['--submit-only']);
  assert.equal(started.step.id, sid(2));
});

test('an image generated into the library links its asset and completes the step', async (t) => {
  const film = await localFilm(t, { steps: [step(1, 'asset_image_saved')] });
  const picture = '/assets/forest/lamp.png';
  film.fake.media.set(picture, Buffer.from('lamp'));
  film.fake.respond('save_generated_image_api_assets_save_generated_post', () => {
    const asset = { id: 'lamp', name: 'Lamp', primary_image: picture };
    film.fake.assets.set('forest', new Map([['lamp', asset]]));
    return asset;
  });
  film.fake.scriptJob([{ status: 'completed', image_urls: ['http://127.0.0.1:8188/lamp.png'] }]);
  const done = await film.ok(['job', 'generate_image'], { query: { prompt: 'A lamp' }, save: { name: 'Lamp', asset_type: 'prop' } });
  assert.deepEqual(credited(done), [sid(1), 'done']);
  assert.deepEqual((await film.read()).plan.steps[0].links, { path: picture, assetId: 'lamp' });
});

test('a saved key never reaches the output, a file, or an error', async (t) => {
  const film = await localFilm(t);
  const key = 'fal-0123456789abcdef';
  film.fake.respond('get_api_keys_api_settings_api_keys_get', () => ({
    fal: { label: 'fal.ai', is_set: true, masked_value: 'fal-0123...cdef', api_key: key },
  }));
  const run = (args) => film.fake.run(studio, args);
  const shown = await run(['call', 'get_api_keys']);
  assert.equal(shown.code, 0, shown.stderr);
  assert.deepEqual(JSON.parse(shown.stdout).fal,
    { label: 'fal.ai', is_set: true, masked_value: '[redacted]', api_key: '[redacted]' });
  const out = path.join(film.fake.progressDir, 'keys.json');
  assert.equal((await run(['call', 'get_api_keys', '--out', out])).code, 0);
  assert.doesNotMatch(await require('node:fs/promises').readFile(out, 'utf8'), /fal-0123/);
  film.fake.respond('save_api_key_api_settings_api_keys_post', ({ body }) => {
    throw Object.assign(new Error('Cannot store ' + body.value), { status: 500 });
  });
  const failed = await run(['call', 'save_api_key', '--json', JSON.stringify({ body: { key_name: 'fal', value: key } })]);
  assert.equal(JSON.parse(failed.stderr.trim().split('\n').at(-1)).code, 'studio.request_failed');
  assert.match(failed.stderr, /Cannot store \[redacted\]/);
  assert.doesNotMatch(failed.stdout + failed.stderr, new RegExp(key));
});

const clip = (id, shotId, startTime) => ({ id, sourceId: shotId, sourceType: 'shot', startTime,
  trimInSeconds: 0, trimOutSeconds: 2, speed: 1 });
const editOf = (...clips) => ({ body: { videoTracks: [{ id: 'v', clips }], audioTracks: [] } });
const states = async (film) => (await film.read()).plan.steps.map(({ status }) => status);

test('clips added one by one complete their own steps and reopen no other', async (t) => {
  const film = await localFilm(t, { steps: ['a', 'b', 'c'].map((shotId, index) =>
    step(index + 1, 'clips_in_edit', { links: { shotId } })) });
  readyScene(film.fake);
  film.fake.shots.set('forest', new Map(['a', 'b', 'c', 'x'].map((id) => [id, { id, video_takes: [] }])));
  const clips = [];
  for (const [index, shotId] of ['a', 'b', 'c'].entries()) {
    clips.push(clip(String(index), shotId, index * 2));
    const saved = await film.ok(['call', 'save_timeline'], editOf(...clips));
    assert.deepEqual(saved.step, { id: stepId(index + 1), status: 'done' });
    assert.deepEqual(saved.recheck, []);
  }
  const extra = await film.ok(['call', 'save_timeline'], editOf(...clips, clip('9', 'x', 6)));
  assert.deepEqual([extra.step, extra.recheck, extra.outsidePlan], [null, [], true]);
  assert.deepEqual((await film.ok(['review'])).differences, []);
  assert.deepEqual(await states(film), ['done', 'done', 'done']);
});

test('a changed clip reopens only its own step', async (t) => {
  const film = await localFilm(t, { steps: ['a', 'b'].map((shotId, index) =>
    step(index + 1, 'clips_in_edit', { links: { shotId } })) });
  readyScene(film.fake);
  film.fake.shots.set('forest', new Map(['a', 'b'].map((id) => [id, { id, video_takes: [] }])));
  await film.ok(['call', 'save_timeline'], editOf(clip('1', 'a', 0)));
  await film.ok(['call', 'save_timeline'], editOf(clip('1', 'a', 0), clip('2', 'b', 2)));
  film.fake.timelines.set('forest', editOf(clip('1', 'a', 0), { ...clip('2', 'b', 2), trimOutSeconds: 1 }).body);
  assert.deepEqual((await film.ok(['review'])).differences.map(({ stepId: id }) => id), [stepId(2)]);
});

test('linking a second reference leaves the first step done', async (t) => {
  const film = await localFilm(t, { steps: ['hero', 'lamp'].map((assetId, index) =>
    step(index + 1, 'references_linked', { links: { sceneId: 's', assetId } })) });
  const scene = { id: 's', name: 'S', reference_assets: [] };
  film.fake.scenes.set('forest', new Map([['s', scene]]));
  film.fake.assets.set('forest', new Map(['hero', 'lamp'].map((id) => {
    const primary_image = '/assets/forest/' + id + '.png';
    film.fake.media.set(primary_image, Buffer.from(id));
    return [id, { id, name: id, type: 'prop', primary_image }];
  })));
  film.fake.respond('add_reference_asset_api_scenes__project_id___scene_id__reference_assets_post', ({ body }) => {
    scene.reference_assets.push(body);
    return scene;
  });
  for (const [index, asset_id] of ['hero', 'lamp'].entries()) {
    const linked = await film.ok(['link'], { scene_id: 's', asset_id });
    assert.deepEqual([linked.step, linked.recheck], [{ id: stepId(index + 1), status: 'done' }, []]);
  }
  scene.reference_assets[0].retention = 'weak_reference';
  assert.deepEqual((await film.ok(['review'])).differences.map(({ stepId: id }) => id), [stepId(1)]);
});

test('changing objects outside the plan completes no planned step', async (t) => {
  const film = await localFilm(t, { steps: [
    step(1, 'shot_saved', { action: 'Create the river shot' }), step(2, 'scene_saved', { action: 'Create the lake scene' }),
    step(3, 'frame_saved', { action: 'Make the river frame' }), step(4, 'asset_image_saved', { action: 'Draw the boat' }),
    step(5, 'references_linked', { action: 'Link the boat' }), step(6, 'shot_saved', { links: { sceneId: 's' } }),
  ] });
  const { fake } = film;
  for (const name of ['old', 'new', 'hero']) fake.media.set('/assets/' + name + '.png', Buffer.from(name));
  const hero = { asset_id: 'hero', image_path: '/assets/hero.png', retention: 'fully_preserved' };
  fake.shots.set('forest', new Map([['old', { id: 'old', name: 'Old', scene_id: 's', video_takes: [],
    frame_image_path: '/assets/old.png', assets: [hero] }]]));
  fake.scenes.set('forest', new Map([['s', { id: 's', name: 'Old scene' }]]));
  fake.assets.set('forest', new Map([['hero', { id: 'hero', name: 'Hero', type: 'character', primary_image: '/assets/hero.png' }]]));
  const outside = async (operation, input) => {
    const args = ['call', operation];
    const first = await film.run(args, input);
    if (first.code) await film.consent(JSON.parse(first.stderr.trim().split('\n').at(-1)).details);
    const result = first.code ? await film.ok(args, input) : JSON.parse(first.stdout);
    assert.deepEqual([operation, result.step, result.outsidePlan], [operation, null, true]);
  };
  const shot = { path: { shot_id: 'old' } };
  await outside('update_shot', { ...shot, body: { description: 'New words' } });
  await outside('update_shot', { ...shot, body: { scene_id: 's', description: 'More words' } });
  await outside('update_scene', { path: { scene_id: 's' }, body: { mood: 'dark' } });
  await outside('update_shot', { ...shot, body: { frame_image_path: '/assets/new.png' } });
  await outside('update_shot', { ...shot, body: { assets: [{ ...hero, retention: 'weak_reference' }] } });
  await outside('update_asset', { path: { asset_id: 'hero' }, body: { description: 'Taller' } });
  assert.deepEqual(await states(film), Array(6).fill('todo'));
});

test('work that adds a missing result still fills an unlinked step', async (t) => {
  const film = await localFilm(t, { steps: [step(1, 'shot_saved'), step(2, 'frame_saved', { dependsOn: [stepId(1)] })] });
  film.fake.media.set('/assets/river.png', Buffer.from('river'));
  const made = await film.ok(['call', 'create_shot'], { body: { name: 'River' } });
  assert.deepEqual(made.step, { id: stepId(1), status: 'done' });
  const framed = await film.ok(['call', 'update_shot'],
    { path: { shot_id: made.result.id }, body: { frame_image_path: '/assets/river.png' } });
  assert.deepEqual(framed.step, { id: stepId(2), status: 'done' });
});
