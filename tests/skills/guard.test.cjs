const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const { startFakeStudio } = require('./helpers/fake-studio.cjs');
const { key, localStudio, saveFilm } = require('./helpers/film.cjs');

const studio = path.join(__dirname, '../../.agents/skills/aimovie-cli/scripts/studio.cjs');
const progress = path.join(__dirname, '../../.agents/skills/aimovie-guide/scripts/progress.cjs');
const pending = ['generate_shot_video_api_shots_video_post', 'create_shot_api_shots__post',
  'delete_shot_api_shots__project_id___shot_id__delete', 'update_shot_api_shots__project_id___shot_id__put'];

async function setup(t) {
  const fake = await startFakeStudio(localStudio);
  t.after(() => fake.stop());
  const project = { id: 'forest', name: 'Night Forest', created_at: '2026-12-28T12:00:00Z' };
  fake.projects.set(project.id, project);
  await saveFilm(fake, { name: project.name });
  fake.shots.set('forest', new Map([['opening', { id: 'opening', name: 'Opening', frame_image_path: '/assets/old.png' }]]));
  return {
    fake,
    run: (command, args, extra = []) => fake.run(studio, [...command, '--json', JSON.stringify(args), ...extra]),
  };
}

function refusal(reply, code) {
  assert.equal(reply.code, 2, reply.stderr);
  const error = JSON.parse(reply.stderr.trim().split('\n').at(-1));
  assert.equal(error.code, code);
  return error.details;
}

test('call, job and clip cannot send an unapproved generation or create a shot first', async (t) => {
  const { fake, run } = await setup(t);
  const args = { project_id: 'forest', body: { prompt: 'A misty forest', model_id: 'fal_seedance_2_5' } };
  for (const command of [['call', 'generate_shot_video'], ['job', 'generate_shot_video'], ['clip']]) {
    const input = command[0] === 'clip' ? args : { ...args, body: { ...args.body, shot_id: 'opening' } };
    const details = refusal(await run(command, input), 'consent.required');
    assert.equal(details.consent.modelId, 'fal_seedance_2_5');
    assert.equal(details.mayBeSentAgain, true);
  }
  assert.deepEqual(pending.map(fake.count), [0, 0, 0, 0]);
});

test('deletion and media replacement both require consent naming the current version', async (t) => {
  const { fake, run } = await setup(t);
  const target = { project_id: 'forest', path: { shot_id: 'opening' } };
  const deletion = refusal(await run(['call', 'delete_shot'], target), 'consent.required');
  assert.equal(deletion.consent.kind, 'loss');
  assert.equal(deletion.consent.items[0].object.id, 'opening');
  const replacement = refusal(await run(['call', 'update_shot'], {
    ...target, body: { frame_image_path: '/assets/next.png' },
  }), 'consent.required');
  assert.ok(replacement.consent.items[0].loses.length);
  assert.deepEqual(pending.map(fake.count), [0, 0, 0, 0]);
});

test('approved work requires a session and another session cannot mutate its shot', async (t) => {
  const { fake, run } = await setup(t);
  const input = {
    key, revision: 1,
    kind: 'paid', operation: 'generate_shot_video', modelId: 'fal_seedance_2_5',
    items: [{ object: { type: 'shot', id: 'opening' }, agreed: 1 }], words: 'Approve one take',
  };
  const source = "require('node:child_process').execFileSync(process.execPath, [" +
    JSON.stringify(progress) + ", 'consent'], {input:" + JSON.stringify(JSON.stringify(input)) + "})";
  const consent = await fake.run('-e', [source]);
  assert.equal(consent.code, 0, consent.stderr);
  const args = { project_id: 'forest', body: { prompt: 'Forest', model_id: 'fal_seedance_2_5', shot_id: 'opening' } };
  refusal(await run(['call', 'generate_shot_video'], args), 'reservation.session_required');
  const started = await run(['call', 'generate_shot_video'], args, ['--session', 'one']);
  assert.equal(started.code, 0, started.stderr);
  const conflict = refusal(await run(['call', 'update_shot'], {
    project_id: 'forest', path: { shot_id: 'opening' }, body: { description: 'New words' },
  }, ['--session', 'two']), 'reservation.conflict');
  assert.equal(conflict.reservation.session, 'one');
  assert.ok(conflict.reservation.startedAt);
  assert.deepEqual(pending.map(fake.count), [1, 0, 0, 0]);
});

test('paid long takes and studio-wide destructive operations are refused before submission', async (t) => {
  const { fake, run } = await setup(t);
  refusal(await run(['call', 'generate_long_take'], {
    project_id: 'forest', body: { shot_id: 'opening', model_id: 'fal_seedance_2_5', prompt: 'Forest' },
  }), 'generation.paid_long_take');
  const details = refusal(await run(['call', 'delete_api_key'], { path: { key_name: 'example' } }), 'operation.unclassified');
  assert.equal(details.doInStudio, true);
  assert.equal(fake.count('generate_long_take_api_shots_long_take_post'), 0);
  assert.equal(fake.count('delete_api_key_api_settings_api_keys__key_name__delete'), 0);
});

const { localFilm, remoteStudio } = require('./helpers/film.cjs');
const { writeFile } = require('node:fs/promises');
const uploads = {
  asset: 'upload_asset_api_assets_upload_post',
  save: 'save_generated_image_api_assets_save_generated_post',
  reference: 'upload_audio_reference_api_audio_references__project_id__post',
  foley: 'upload_foley_video_api_audio_foley_video__project_id__post',
};

test('a library image is not sent to a remote captioner without consent', async (t) => {
  const film = await localFilm(t, { studio: remoteStudio });
  const file = path.join(film.fake.progressDir, 'lamp.png');
  await writeFile(file, 'lamp');
  film.fake.respond(uploads.asset, () => {
    const asset = { id: 'lamp', primary_image: '/assets/forest/lamp/primary.png' };
    film.fake.assets.set('forest', new Map([[asset.id, asset]]));
    return asset;
  });
  const upload = { form: { file, asset_type: 'prop', name: 'Lamp' } };
  const refusal = await film.fails('consent.required', ['call', 'upload_asset'], upload);
  assert.equal(refusal.consent.modelId, 'qwen_vl_caption');
  await film.fails('consent.required', ['call', 'save_generated_image'], { body: { image_url: '/x.png', name: 'Lamp' } });
  assert.deepEqual([film.fake.count(uploads.asset), film.fake.count(uploads.save)], [0, 0]);
  await film.consent(refusal);
  assert.equal((await film.ok(['call', 'upload_asset'], upload)).outcome, 'done');
  assert.equal(film.fake.count(uploads.asset), 1);
  assert.deepEqual((await film.read()).reservations, []);
});

test('a library image is described at once when captioning is local', async (t) => {
  const film = await localFilm(t);
  const file = path.join(film.fake.progressDir, 'lamp.png');
  await writeFile(file, 'lamp');
  film.fake.respond(uploads.asset, () => ({ id: 'lamp', primary_image: null }));
  await film.ok(['call', 'upload_asset'], { form: { file, asset_type: 'prop', name: 'Lamp' } });
  assert.equal(film.fake.count(uploads.asset), 1);
});

for (const [operation, folder, name] of [
  ['upload_audio_reference', 'audio_references', 'voice.wav'], ['upload_foley_video', 'foley_videos', 'steps.mp4'],
]) {
  test(operation + ' does not replace a file with the same name without consent', async (t) => {
    const film = await localFilm(t);
    const id = operation === 'upload_foley_video' ? uploads.foley : uploads.reference;
    const saved = `/assets/forest/${folder}/${name}`;
    const file = path.join(film.fake.progressDir, name);
    await writeFile(file, 'new');
    film.fake.respond(id, () => {
      film.fake.media.set(saved, Buffer.from('new'));
      return { filename: name };
    });
    await film.ok(['call', operation], { form: { file } });
    const refusal = await film.fails('consent.required', ['call', operation], { form: { file } });
    assert.deepEqual(refusal.consent.items[0].loses.map(({ id }) => id), [saved]);
    assert.equal(film.fake.count(id), 1);
    await film.consent(refusal);
    await film.ok(['call', operation], { form: { file } });
    assert.equal(film.fake.count(id), 2);
  });
}

function openingShot(film, extra = {}) {
  const shot = { id: 'opening', project_id: 'forest', scene_id: 'scene', name: 'Opening', video_takes: [], ...extra };
  film.fake.scenes.set('forest', new Map([['scene', { id: 'scene', name: 'Scene' }]]));
  film.fake.shots.set('forest', new Map([[shot.id, shot]]));
  return shot;
}
const ids = (losses) => losses.map(({ type, id }) => type + ':' + id).sort();

test('deleting a parent names what goes with it and respects a reservation on a child', async (t) => {
  const film = await localFilm(t);
  const frame = '/assets/forest/shots/opening/frame.png';
  openingShot(film, { frame_image_path: frame });
  film.fake.media.set(frame, Buffer.from('frame'));
  const deletions = [
    ['delete_scene', { path: { scene_id: 'scene' } }, ['media:' + frame, 'scene:scene', 'shot:opening']],
    ['delete_all_scenes', {}, ['media:' + frame, 'scene:scene', 'shot:opening']],
    ['delete_project', {}, ['media:' + frame, 'project:forest', 'scene:scene', 'shot:opening']],
  ];
  const consents = [];
  for (const [operation, input, expected] of deletions) {
    const refusal = await film.fails('consent.required', ['call', operation], input);
    assert.deepEqual(ids(refusal.consent.items[0].loses), expected, operation);
    consents.push(refusal);
  }
  await film.ok(['job', 'generate_shot_video'], { body: { shot_id: 'opening', prompt: 'Fog' } }, ['--submit-only', '--session', 'two']);
  for (const [index, [operation, input]] of deletions.entries()) {
    await film.consent(consents[index]);
    const conflict = await film.fails('reservation.conflict', ['call', operation], input);
    assert.equal(conflict.reservation.session, 'two');
  }
  assert.equal(film.fake.shots.get('forest').size, 1);
});

test('camera angles name their shot, respect its reservation, and name angles they replace', async (t) => {
  const film = await localFilm(t);
  const front = '/assets/forest/front.png';
  openingShot(film, { frame_image_path: '/assets/forest/frame.png', angle_images: { front } });
  film.fake.media.set(front, Buffer.from('front'));
  const angles = (list) => ({ body: { shot_id: 'opening', angles: list } });
  const refusal = await film.fails('consent.required', ['job', 'generate_camera_angles'], angles(['front', 'left_side']));
  assert.deepEqual(refusal.consent.items[0].object, { type: 'shot', id: 'opening' });
  assert.deepEqual(ids(refusal.consent.items[0].loses), ['media:' + front]);
  const cleared = await film.fails('consent.required', ['call', 'update_shot'], { path: { shot_id: 'opening' }, body: { angle_images: {} } });
  assert.deepEqual(ids(cleared.consent.items[0].loses), ['media:' + front]);
  await film.ok(['call', 'update_shot'], { path: { shot_id: 'opening' }, body: { angle_images: { front, back: '/assets/b.png' } } });
  await film.ok(['job', 'generate_shot_video'], { body: { shot_id: 'opening', prompt: 'Fog' } }, ['--submit-only', '--session', 'two']);
  await film.fails('reservation.conflict', ['job', 'generate_camera_angles'], angles(['left_side']));
  assert.equal(film.fake.count('generate_camera_angles_api_shots_angles_post'), 0);
});

test('a paid set of angles asks for consent for the exact shot', async (t) => {
  const film = await localFilm(t, { studio: remoteStudio });
  openingShot(film, { frame_image_path: '/assets/forest/frame.png' });
  const { consent } = await film.fails('consent.required', ['job', 'generate_camera_angles'], {
    body: { shot_id: 'opening', angles: ['front', 'back'] } });
  assert.deepEqual([consent.kind, consent.items[0].object.id, consent.items[0].agreed], ['paid', 'opening', 2]);
});

test('a variation makes a new shot and asks for no consent to lose the source', async (t) => {
  const film = await localFilm(t);
  openingShot(film, { frame_image_path: '/assets/forest/frame.png' });
  const started = await film.ok(['job', 'generate_shot_variation'], {
    body: { source_shot_id: 'opening', name: 'Closer', prompt: 'Closer' } }, ['--submit-only']);
  assert.equal(started.outcome, 'in_progress');
});

for (const [operation, folder] of [['delete_image', 'images'], ['delete_video', 'videos'],
  ['delete_audio_reference', 'audio_references'], ['delete_audio_file', 'audio/one']]) {
  test('consent for ' + operation + ' ends when the file changes', async (t) => {
    const film = await localFilm(t);
    const file = `/assets/forest/${folder}/old.bin`;
    film.fake.media.set(file, Buffer.from('first'));
    film.fake.respond('list_audio_files_api_audio_files__project_id__get', () =>
      ({ files: [{ filename: 'old.bin', audio_url: file }] }));
    const input = { path: { filename: 'old.bin' } };
    const refusal = await film.fails('consent.required', ['call', operation], input);
    assert.deepEqual(ids(refusal.consent.items[0].loses), ['media:' + file]);
    await film.consent(refusal);
    film.fake.media.set(file, Buffer.from('second'));
    const again = await film.fails('consent.required', ['call', operation], input);
    assert.deepEqual(again.reasons, ['loss_changed']);
    assert.equal(film.fake.requests.filter(({ method }) => method === 'DELETE').length, 0);
  });
}

test('consent to delete a film names its edit and every file, and ends when they change', async (t) => {
  const film = await localFilm(t);
  const files = ['audio/one/rain.wav', 'images/sky.png', 'videos/raw.mp4', 'audio_references/voice.wav',
    'foley_videos/steps.mp4', 'renders/film.mp4'].map((name) => '/assets/forest/' + name);
  for (const file of files) film.fake.media.set(file, Buffer.from(file));
  const edit = { videoTracks: [{ id: 'v', clips: [{ id: 'c', startTime: 0 }] }], audioTracks: [] };
  film.fake.timelines.set('forest', edit);
  const request = [['call', 'delete_project'], {}];
  const refusal = await film.fails('consent.required', ...request);
  assert.deepEqual(ids(refusal.consent.items[0].loses),
    ['edit:forest', 'project:forest', ...files.map((file) => 'media:' + file)].sort());
  await film.consent(refusal);
  edit.videoTracks[0].clips[0].startTime = 2;
  const again = await film.fails('consent.required', ...request);
  assert.deepEqual(again.reasons, ['loss_changed']);
  await film.consent(again);
  film.fake.media.set(files[0], Buffer.from('new rain'));
  assert.deepEqual((await film.fails('consent.required', ...request)).reasons, ['loss_changed']);
  assert.equal(film.fake.projects.size, 1);
});

function twoShots(film) {
  const old = [{ asset_id: 'lamp', retention: 'fully_preserved' }];
  film.fake.scenes.set('forest', new Map([['scene', { id: 'scene', name: 'Scene',
    reference_assets: [{ asset_id: 'hero', retention: 'fully_preserved' }] }]]));
  film.fake.shots.set('forest', new Map([['a', 'scene'], ['b', 'scene'], ['c', 'other']].map(([id, scene_id]) =>
    [id, { id, project_id: 'forest', scene_id, assets: old, video_takes: [] }])));
  return old;
}

test('syncing a scene records the old references of each shot and respects their reservations', async (t) => {
  const film = await localFilm(t);
  const old = twoShots(film);
  const request = [['call', 'sync_recipe_to_shots'], { path: { scene_id: 'scene' } }];
  const { change } = await film.ok(...request);
  assert.deepEqual(change.object, { type: 'scene', id: 'scene' });
  assert.deepEqual(change.before, { shots: [{ id: 'a', assets: old }, { id: 'b', assets: old }] });
  assert.deepEqual(change.after.shots.map(({ id, assets }) => [id, assets[0].asset_id]), [['a', 'hero'], ['b', 'hero']]);
  const { operation, before } = (await film.read()).history.at(-1);
  assert.deepEqual([operation, before], ['sync_recipe_to_shots', change.before]);
  await film.ok(['job', 'generate_shot_video'], { body: { shot_id: 'b', prompt: 'Fog' } }, ['--submit-only', '--session', 'two']);
  assert.equal((await film.fails('reservation.conflict', ...request)).reservation.session, 'two');
  assert.equal(film.fake.count('sync_recipe_to_shots_api_scenes__project_id___scene_id__sync_recipe_post'), 1);
});

test('reordering records the old order so that it can be restored', async (t) => {
  const film = await localFilm(t);
  twoShots(film);
  const { change } = await film.ok(['call', 'reorder_shots'], { body: ['c', 'a'] });
  assert.deepEqual([change.before, change.after], [{ shotIds: ['a', 'b', 'c'] }, { shotIds: ['c', 'a', 'b'] }]);
  await film.ok(['job', 'generate_shot_video'], { body: { shot_id: 'b', prompt: 'Fog' } }, ['--submit-only', '--session', 'two']);
  await film.fails('reservation.conflict', ['call', 'reorder_shots'], { body: change.before.shotIds });
  assert.deepEqual([...film.fake.shots.get('forest').keys()], ['c', 'a', 'b']);
});
