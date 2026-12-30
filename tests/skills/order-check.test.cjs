const assert = require('node:assert/strict');
const { existsSync } = require('node:fs');
const { writeFile } = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');
const { filmState, nextMove } = require('../../.agents/skills/aimovie-guide/scripts/flow.cjs');
const { flowFilm, localFilm, localStudio, project, step, stepId } = require('./helpers/film.cjs');
const { at, filmPlan, flowJournal, journalFilm, planSceneId } = require('./helpers/journals.cjs');
const { setupRecord } = require('./helpers/setup-records.cjs');

const changes = ({ fake }) => fake.requests.filter(({ method }) => method !== 'GET' && method !== 'HEAD')
  .map(({ operationId }) => operationId);
const numbers = ({ missing }) => missing.map(({ flowStep }) => flowStep);
const skip = (flowStep, scene) => ({ flowStep, at, words: 'Skip it', extent: scene ? 'scene' : 'film', ...(scene ? { scene } : {}) });
const forest = { planSceneId: planSceneId(1), sceneId: 's1', name: 'Forest' };
const river = { planSceneId: planSceneId(2), sceneId: 's2', name: 'River' };
const prompt = { prompt: 'Fog' };
const edit = (clips) => ({ body: { videoTracks: [{ id: 'v1', clips }], audioTracks: [] } });
const clip = (shot) => ({ id: 'clip-' + shot, sourceId: shot, sourceUrl: `/assets/forest/shots/${shot}/take.mp4`, startTime: 0 });

test('scene-wide skips cannot substitute for a saved scene in shared editing', async (t) => {
  const film = await localFilm(t);
  const refused = await film.fails('flow.step_missing', ['call', 'save_timeline'], edit([]));
  assert.deepEqual(numbers(refused), [6]);
  assert.equal(refused.missing[0].canSkip, false);
  assert.deepEqual(changes(film), []);
});

test('work of steps 6 to 10 that jumps ahead is refused every time, and the studio receives nothing', async (t) => {
  for (const [upTo, command, input, missing] of [
    [4, ['call', 'create_scene'], { body: { name: 'Lake' } }, [5]],
    [5, ['call', 'create_asset'], { body: { project_id: 'forest', name: 'Fox', type: 'character' } }, [6]],
    [6, ['call', 'create_shot'], { body: { scene_id: 's2', name: 'River 1' } }, [7]],
    [6, ['shot'], { scene_id: 's2', body: prompt }, [7]],
    [7, ['clip'], { scene_id: 's1', body: prompt }, [8]],
    [8, ['call', 'save_timeline'], edit([]), [9]],
    [3, ['clip'], { body: prompt }, [4, 5, 6, 7, 8]],
  ]) {
    const film = await flowFilm(t, { upTo });
    const saved = await film.read();
    for (let attempt = 0; attempt < 2; attempt++) {
      const details = await film.fails('flow.step_missing', command, input);
      assert.deepEqual(numbers(details), missing, command.join(' '));
      assert.equal(details.exitCode, 2);
    }
    assert.deepEqual(changes(film), [], command.join(' '));
    assert.deepEqual(await film.read(), saved);
  }
});

test('a refusal names the work, the position of the film, and the first missing step of the refused scene', async (t) => {
  const film = await flowFilm(t, { upTo: 6 });
  const details = await film.fails('flow.step_missing', ['clip'], { scene_id: 's2', body: prompt });
  assert.deepEqual([details.flowStep, details.scene], [9, river]);
  assert.deepEqual([details.position.flowStep, details.position.scene], [7, forest]);
  assert.deepEqual(details.missing, [
    { flowStep: 7, scene: river, needs: [{ reason: 'references_not_answered' }], canSkip: true, extents: ['scene', 'film'] },
    { flowStep: 8, scene: river, needs: [{ reason: 'no_shots' }], canSkip: true, extents: ['scene', 'film'] },
  ]);
  assert.deepEqual(details.nextMove, { flowStep: 7, scene: river, skill: 'aimovie-cli',
    reason: 'references_not_answered', ask: 'decide' });
  assert.deepEqual(details.found, []);
});

test('work that only waits for an answer is named with the refusal', async (t) => {
  const film = await flowFilm(t, { upTo: 8, journal: { scenes: [{ id: 's2', stage: '2', status: 'done', noReferences: { at, words: 'None' } }] } });
  const { found } = await film.fails('flow.step_missing', ['clip'], { scene_id: 's2', body: prompt });
  assert.deepEqual(found.map(({ flowStep, scene, shots }) => [flowStep, scene.sceneId, shots.length]), [[8, 's2', 1]]);
});

test('an open studio check holds back all work', async (t) => {
  const film = await flowFilm(t, { record: setupRecord() });
  const details = await film.fails('flow.step_missing', ['call', 'update_scene'],
    { path: { scene_id: 's1' }, body: { name: 'Woods' } });
  assert.deepEqual(numbers(details), [2]);
  assert.equal(details.nextMove.skill, 'aimovie-start');
});

test('one scene is not held back by another', async (t) => {
  const film = await flowFilm(t, { upTo: 8 });
  film.scene('s2').reference_assets = [{ asset_id: 'gone', asset_name: 'Boat' }];
  const result = await film.ok(['job', 'generate_shot_video'], { body: { shot_id: 's1-1', ...prompt } }, ['--submit-only']);
  assert.equal(result.outcome, 'in_progress');
  assert.deepEqual([result.position.flowStep, result.position.scene.sceneId], [9, 's1']);
  assert.deepEqual((await film.read()).flow.lastScene.sceneId, 's1');
  const details = await film.fails('flow.step_missing', ['job', 'generate_shot_video'], { body: { shot_id: 's2-1', ...prompt } });
  assert.deepEqual(numbers(details), [7]);
});

test('a clip added to the edit belongs to the scene of its shot', async (t) => {
  const film = await flowFilm(t);
  film.fake.media.delete(film.shot('s2-1').video_takes[0].path);
  assert.equal((await film.ok(['call', 'save_timeline'], edit([clip('s1-1')]))).outcome, 'done');
  const details = await film.fails('flow.step_missing', ['call', 'save_timeline'], edit([clip('s1-1'), clip('s2-1')]));
  assert.deepEqual([numbers(details), details.scene.sceneId], [[9], 's2']);
});

test('the purpose of an image or a sound must be clear', async (t) => {
  const film = await flowFilm(t);
  const image = { query: prompt };
  const sound = { body: { project_id: 'forest', text: 'Hello', generator: 'chatterbox_tts' } };
  assert.deepEqual((await film.fails('flow.purpose_unclear', ['job', 'generate_image'], image)).choices, ['reference', 'frame']);
  assert.deepEqual((await film.fails('flow.purpose_unclear', ['job', 'start_audio_job'], sound)).choices, ['video', 'sound']);
  assert.equal((await film.fails('flow.purpose_unclear', ['job', 'start_audio_job'], sound, ['--for', 'video'])).needsScene, true);
  assert.deepEqual(changes(film), []);
  const flags = ['--submit-only', '--for', 'video', '--scene', 's2', '--kind', 'voice'];
  await film.ok(['job', 'start_audio_job'], sound, flags);
  assert.equal((await film.read()).flow.lastScene.sceneId, 's2');
  const drawn = await flowFilm(t);
  await drawn.ok(['job', 'generate_image'], image, ['--submit-only', '--for', 'frame', '--scene', 's1']);
  assert.equal((await drawn.read()).flow.lastScene.sceneId, 's1');
});

test('a purpose or scene that does not fit is refused before the work', async (t) => {
  const film = await flowFilm(t);
  await film.fails('input.invalid', ['job', 'generate_image'], { query: prompt }, ['--for', 'poster']);
  await film.fails('input.invalid', ['call', 'update_shot'], { path: { shot_id: 's1-1' }, body: { description: 'Fog' } }, ['--scene', 's2']);
  assert.deepEqual(changes(film), []);
});

test('a scene outside the plan can be saved and edited, but its shots wait', async (t) => {
  const film = await flowFilm(t);
  const lake = (await film.ok(['call', 'create_scene'], { body: { name: 'Lake' } })).result;
  await film.ok(['call', 'update_scene'], { path: { scene_id: lake.id }, body: { description: 'Calm water' } });
  const before = changes(film).length;
  const linked = await film.fails('plan.scene_outside', ['link'], { scene_id: lake.id, asset_id: 'fox' });
  assert.deepEqual(linked.scene, { sceneId: lake.id, name: 'Lake' });
  await film.fails('plan.scene_outside', ['shot'], { scene_id: lake.id, body: prompt });
  await film.fails('plan.scene_outside', ['clip'], { scene_id: lake.id, body: prompt });
  assert.equal(changes(film).length, before);
});

test('handed-over material is stored before its step, without a link to any scene', async (t) => {
  const film = await flowFilm(t, { upTo: 3 });
  const file = path.join(film.fake.progressDir, 'lamp.png');
  await writeFile(file, 'lamp');
  film.fake.respond('upload_image_api_assets_images_upload_post', () => ({ image_url: '/assets/forest/images/lamp.png' }));
  const image = await film.ok(['call', 'upload_image'], { form: { file } });
  assert.deepEqual([image.outcome, image.usedAtStep, image.position.flowStep], ['done', 8, 4]);
  const asset = await film.ok(['call', 'upload_asset'], { form: { file, asset_type: 'prop', name: 'Lamp' } });
  assert.equal(asset.usedAtStep, 7);
  assert.deepEqual([film.fake.assets.get('forest').size, film.fake.scenes.get('forest')?.size ?? 0], [1, 0]);
  assert.equal((await film.read()).flow.lastScene, undefined);
});

test('stored material that nothing uses can be deleted early, with consent', async (t) => {
  const film = await flowFilm(t, { upTo: 6 });
  const file = '/assets/forest/images/lamp.png';
  film.fake.media.set(file, Buffer.from('lamp'));
  film.fake.assets.set('forest', new Map([['lamp', { id: 'lamp', project_id: 'forest', name: 'Lamp', type: 'prop' }]]));
  await film.fails('consent.required', ['call', 'delete_image'], { path: { filename: 'lamp.png' } });
  await film.fails('consent.required', ['call', 'delete_asset'], { path: { asset_id: 'lamp' } });
  const open = await flowFilm(t, { upTo: 5 });
  open.fake.media.set(file, Buffer.from('lamp'));
  open.fake.scenes.set('forest', new Map([['s1', { id: 's1', project_id: 'forest', name: 'Forest', establishing_frame_path: file }]]));
  assert.deepEqual(numbers(await open.fails('flow.step_missing', ['call', 'delete_image'], { path: { filename: 'lamp.png' } })), [7]);
});

test('ready material chosen for a shot is in use, although only the journal knows it', async (t) => {
  for (const name of ['river.mp4', 'Річка 1.mp4']) {
    const file = '/assets/forest/videos/' + name;
    const film = await flowFilm(t, { upTo: 6, journal: { shots: [{ id: 's1-1', stage: '4', status: 'done',
      readyMaterial: { path: file, at: '2026-12-29T12:00:00Z', words: 'Use mine' } }] } });
    for (const stored of [file, '/assets/forest/videos/other.mp4']) film.fake.media.set(stored, Buffer.from('ready'));
    await film.fails('flow.step_missing', ['call', 'delete_video'], { path: { filename: name } });
    await film.fails('consent.required', ['call', 'delete_video'], { path: { filename: 'other.mp4' } });
  }
});

test('a skip opens the work but never replaces consent', async (t) => {
  const flow = { skips: [skip(8, { planSceneId: planSceneId(1) })] };
  const film = await flowFilm(t, { upTo: 7, journal: { flow } });
  await film.fails('consent.required', ['clip'], { scene_id: 's1', body: { ...prompt, model_id: 'fal_seedance_2_5' } });
  await film.fails('consent.required', ['call', 'delete_scene'], { path: { scene_id: 's1' } });
  assert.deepEqual(numbers(await film.fails('flow.step_missing', ['clip'], { scene_id: 's2', body: prompt })), [8]);
  assert.deepEqual(changes(film), []);
});

test('earlier work is edited at once, also while the video of its scene is made, and nothing reopens', async (t) => {
  const film = await flowFilm(t);
  await film.ok(['job', 'generate_shot_video'], { body: { shot_id: 's1-1', ...prompt } }, ['--submit-only', '--session', 'two']);
  const before = await film.review();
  const result = await film.ok(['call', 'update_scene'], { path: { scene_id: 's1' }, body: { name: 'Woods' } });
  assert.deepEqual([result.outcome, result.finished], ['done', []]);
  assert.deepEqual([result.position, result.nextMove], [before.position, before.nextMove]);
  assert.equal((await film.read()).flow.lastScene.sceneId, 's1');
});

test('a result names the steps it finished and the next one', async (t) => {
  const film = await flowFilm(t, { upTo: 7 });
  film.scene('s1').reference_assets = [];
  film.fake.respond('add_reference_asset_api_scenes__project_id___scene_id__reference_assets_post', ({ body }) => {
    film.scene('s1').reference_assets.push(body);
    return film.scene('s1');
  });
  const result = await film.ok(['link'], { scene_id: 's1', asset_id: 'fox' });
  assert.deepEqual(result.finished, [{ flowStep: 7, scene: forest }]);
  assert.deepEqual([result.position.flowStep, result.position.scene], [8, forest]);
  assert.deepEqual(result.nextMove, { flowStep: 8, scene: forest, skill: 'aimovie-director', reason: 'no_shots', ask: 'agree' });
});

test('an added scene names the steps that skips for the whole film already cover', async (t) => {
  const flow = { skips: [skip(5), skip(7), skip(8), skip(9, { sceneId: 's1' })] };
  const film = await flowFilm(t, { upTo: 4, journal: { flow } });
  const added = await film.ok(['call', 'create_scene'], { body: { name: 'Lake' } });
  assert.deepEqual(added.coveredBySkips, [7, 8]);
  assert.equal((await film.read()).flow.lastScene.sceneId, added.result.id);
  const renamed = await film.ok(['call', 'update_scene'], { path: { scene_id: added.result.id }, body: { name: 'Pond' } });
  assert.equal(Object.hasOwn(renamed, 'coveredBySkips'), false);
});

test('a job that has started is collected even when an earlier step has reopened', async (t) => {
  const film = await flowFilm(t);
  film.fake.scriptJob([{ status: 'completed', video_url: film.shot('s1-1').video_takes[0].path }]);
  const started = await film.ok(['job', 'generate_shot_video'], { body: { shot_id: 's1-1', ...prompt } }, ['--submit-only']);
  film.fake.assets.get('forest').clear();
  await film.fails('flow.step_missing', ['job', 'generate_shot_video'], { body: { shot_id: 's1-1', ...prompt } });
  const result = await film.ok(['resume'], { reservation_id: started.reservation.id });
  assert.deepEqual([result.outcome, result.position.flowStep, result.nextMove.flowStep], ['done', 7, 7]);
});

test('a film started earlier accepts edits but makes nothing new', async (t) => {
  const film = await localFilm(t, { journal: { flow: undefined } });
  film.fake.scenes.set('forest', new Map([['s1', { id: 's1', project_id: 'forest', name: 'Forest' }]]));
  const file = path.join(film.fake.progressDir, 'lamp.png');
  await writeFile(file, 'lamp');
  for (const [command, input] of [[['call', 'create_scene'], { body: { name: 'Lake' } }], [['clip'], { body: prompt }],
    [['call', 'upload_image'], { form: { file } }], [['call', 'save_timeline'], edit([])]]) {
    await film.fails('flow.intake_needed', command, input);
  }
  assert.deepEqual(changes(film), []);
  const edited = await film.ok(['call', 'update_scene'], { path: { scene_id: 's1' }, body: { name: 'Woods' } });
  assert.deepEqual([edited.position, edited.nextMove, edited.finished], [null, null, []]);
});

test('nothing starts while the studio is silent', async (t) => {
  const film = await flowFilm(t);
  await film.fake.stop();
  await film.fails('studio.unavailable', ['clip'], { scene_id: 's1', body: prompt });
});

test('the checks run in the order of the contract', async (t) => {
  const steps = [step(1, 'take_approved', { links: { shotId: 's1-1' } })];
  const plan = { ...filmPlan(), scenes: undefined, references: undefined, steps };
  const film = await flowFilm(t, { upTo: 6, journal: { plan, flow: { skips: [skip(7)] } } });
  const shot = { id: 's1-1', project_id: 'forest', scene_id: 's1', name: 'Forest 1' };
  film.fake.shots.set('forest', new Map([[shot.id, shot]]));
  const long = { body: { shot_id: 's1-1', model_id: 'fal_seedance_2_5', ...prompt } };
  const flags = ['--step', stepId(9)];
  // Each problem that is put right shows the next one.
  await film.fails('operation.use_export', ['call', 'render_timeline'], {}, flags);
  film.fake.projects.set('forest', { ...project, created_at: null });
  const { exitCode } = await film.fails('project.identity_uncertain', ['call', 'generate_long_take'], long, flags);
  assert.equal(exitCode, 2);
  film.fake.projects.set('forest', { ...project });
  await film.fails('flow.step_missing', ['call', 'generate_long_take'], long, flags);
  const { key, revision } = await film.read();
  film.write('skip', { key, revision, steps: [{ flowStep: 8, extent: 'film' }], words: 'Skip the storyboard' });
  await film.fails('step.not_found', ['call', 'generate_long_take'], long, flags);
  await film.fails('generation.paid_long_take', ['call', 'generate_long_take'], long);
  const paid = [['job', 'generate_shot_video'], long];
  const refusal = await film.fails('consent.required', ...paid);
  await film.consent(refusal);
  await film.fails('reservation.session_required', ...paid, ['--session', '']);
  assert.deepEqual(changes(film), []);
});

test('the next move is advice for every step, led by a skill that exists', () => {
  const settled = (upTo) => ({
    setup: upTo >= 2 ? { studioCheck: { passedAt: at } } : null,
    journal: upTo >= 3 ? flowJournal({ plan: upTo >= 5 ? filmPlan() : undefined, flow: upTo >= 4 ? {} : { idea: undefined } }) : null,
    studio: { project: upTo >= 3 ? { id: 'forest', createdAt: '2026-12-28T12:00:00Z' } : null, scenes: [], shots: [], assets: [], files: {} },
  });
  const moves = [2, 3, 4, 5, 6].map((flowStep) => nextMove(filmState(settled(flowStep - 1)).position));
  const later = [[7, 'references_not_answered'], [7, 'reference_not_linked'], [8, 'no_shots'], [8, 'storyboard_not_approved'],
    [9, 'take_missing'], [9, 'take_not_approved'], [10, 'not_exported']];
  moves.push(...later.map(([flowStep, reason]) => nextMove({ flowStep, scene: null, needs: [{ reason }, { reason: 'other' }] })));
  assert.deepEqual(moves.map(({ flowStep, skill, reason, ask }) => [flowStep, skill, reason, ask]), [
    [2, 'aimovie-start', 'studio_check_open', 'decide'], [3, 'aimovie-guide', 'project_missing', 'agree'],
    [4, 'aimovie-guide', 'idea_not_approved', 'decide'], [5, 'aimovie-guide', 'plan_not_approved', 'decide'],
    [6, 'aimovie-director', 'scene_not_saved', 'agree'], [7, 'aimovie-cli', 'references_not_answered', 'decide'],
    [7, 'aimovie-cli', 'reference_not_linked', 'agree'], [8, 'aimovie-director', 'no_shots', 'agree'],
    [8, 'aimovie-director', 'storyboard_not_approved', 'decide'], [9, 'aimovie-cli', 'take_missing', 'agree'],
    [9, 'aimovie-cli', 'take_not_approved', 'decide'], [10, 'aimovie-cli', 'not_exported', 'agree'],
  ]);
  for (const { skill } of moves) assert.ok(existsSync(path.join(__dirname, '../../.agents/skills', skill, 'SKILL.md')), skill);
  assert.equal(nextMove({ flowStep: null, scene: null, needs: [] }), null);
  assert.equal(nextMove(null), null);
});

test('the journal commands name the same next move', async (t) => {
  const film = await journalFilm(t, flowJournal({ plan: undefined, flow: { idea: undefined } }));
  const details = await film.fails('leave-out', { scenes: [{ sceneId: 's1' }], words: 'Leave it' }, 'flow.step_missing');
  assert.deepEqual(details.nextMove, { flowStep: 4, scene: null, skill: 'aimovie-guide', reason: 'idea_not_approved', ask: 'decide' });
});

test('the review names the next move, and none without a position', async (t) => {
  const film = await flowFilm(t, { upTo: 8 });
  assert.deepEqual((await film.review()).nextMove, { flowStep: 9, scene: forest, skill: 'aimovie-cli', reason: 'take_missing', ask: 'agree' });
  await film.fake.stop();
  assert.equal((await film.review()).nextMove, null);
  const earlier = await localFilm(t, { studio: localStudio, journal: { flow: undefined } });
  assert.equal((await earlier.ok(['review'])).nextMove, null);
});

test('a shot cannot be worked on under the name of another scene', async (t) => {
  const film = await flowFilm(t);
  film.fake.scenes.get('forest').get('s2').reference_assets = [{ asset_id: 'gone', asset_name: 'Boat' }];
  for (const [command, input] of [['clip', { continue_from: 's1-1' }], ['clip', {}], ['shot', {}]]) {
    const details = { shot_id: 's2-1', body: prompt, ...input };
    await film.fails('input.invalid', [command], { ...details, scene_id: 's1' });
    assert.deepEqual(numbers(await film.fails('flow.step_missing', [command], { ...details, scene_id: 's2' })), [7]);
  }
  assert.deepEqual(changes(film), []);
});

const takeOf = (id) => ({ id, path: `/assets/forest/shots/${id}.mp4`, model_id: 'ltx_video_2_3' });

test('in a film started earlier, a change that adds a result waits like new work', async (t) => {
  const film = await localFilm(t, { journal: { flow: undefined } });
  const shot = { id: 's1-1', project_id: 'forest', scene_id: 's1', name: 'Forest 1', video_takes: [takeOf('a'), takeOf('b')],
    assets: [{ asset_id: 'fox', asset_name: 'Fox', retention: 'fully_preserved' }] };
  film.fake.scenes.set('forest', new Map([['s1', { id: 's1', project_id: 'forest', name: 'Forest' }]]));
  film.fake.shots.set('forest', new Map([['s1-1', shot]]));
  const path = { shot_id: 's1-1' };
  for (const [operation, input] of [
    ['update_shot', { path, body: { assets: [...shot.assets, { asset_id: 'owl', asset_name: 'Owl' }] } }],
    ['update_shot', { path, body: { frame_image_path: '/assets/forest/new.png' } }],
    ['update_shot', { path, body: { video_takes: [...shot.video_takes, takeOf('c')] } }],
    ['update_scene', { path: { scene_id: 's1' }, body: { establishing_frame_path: '/assets/forest/new.png' } }],
    ['update_scene', { path: { scene_id: 's1' }, body: { reference_assets: [{ asset_id: 'fox', asset_name: 'Fox' }] } }],
  ]) await film.fails('flow.intake_needed', ['call', operation], input);
  assert.deepEqual(changes(film), []);
  await film.ok(['call', 'update_shot'], { path, body: { description: 'Fog', assets: [{ ...shot.assets[0], retention: 'weak_reference' }] } });
  await film.ok(['call', 'update_shot'], { path, body: { assets: [] } });
});

test('in a film started earlier, edits wait for the studio check', async (t) => {
  const film = await localFilm(t, { journal: { flow: undefined } });
  film.fake.scenes.set('forest', new Map([['s1', { id: 's1', project_id: 'forest', name: 'Forest' }]]));
  await writeFile(path.join(film.fake.progressDir, 'setup.json'), JSON.stringify(setupRecord()));
  const rename = [['call', 'update_scene'], { path: { scene_id: 's1' }, body: { name: 'Woods' } }];
  assert.deepEqual(numbers(await film.fails('flow.step_missing', ...rename)), [2]);
  assert.deepEqual(changes(film), []);
});

test('a used image is found whatever its name', async (t) => {
  for (const [name, saved] of [['лампа.png', (file) => file], ['old lamp.png', (file) => file],
    ['лампа.png', encodeURI], ['50%20.png', (file) => file]]) {
    const film = await flowFilm(t, { upTo: 5 });
    const file = saved('/assets/forest/images/' + name);
    film.fake.scenes.set('forest', new Map([['s1', { id: 's1', project_id: 'forest', name: 'Forest', establishing_frame_path: file }]]));
    const details = await film.fails('flow.step_missing', ['call', 'delete_image'], { path: { filename: name } });
    assert.deepEqual(numbers(details), [7], file);
  }
});
