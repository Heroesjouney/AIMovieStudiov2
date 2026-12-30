const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const { readFile, writeFile } = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');
const { flowFilm, localStudio, remoteStudio } = require('./helpers/film.cjs');
const { at, filmPlan } = require('./helpers/journals.cjs');
const { loader } = require('./helpers/models.cjs');
const { passedRecord } = require('./helpers/setup-records.cjs');

const changes = ({ fake }) => fake.requests.filter(({ method }) => !['GET', 'HEAD'].includes(method));
const chosen = (kind, modelId) => ({ kind, modelId, at, words: 'This one' });
const withModels = (...models) => ({ journal: { flow: { models } } });
const ids = (models) => models.map(({ modelId }) => modelId);
const video = { body: { shot_id: 's1-1', prompt: 'Fog' } };
const drawing = { query: { prompt: 'A fox' } };
const submit = ['--submit-only'];
const setupRecord = async ({ fake }) => JSON.parse(await readFile(path.join(fake.progressDir, 'setup.json'), 'utf8'));
const lastBody = ({ fake }) => fake.requests.findLast(({ method }) => method === 'POST');

test('the model named in the call comes first, then the one for this kind of work, then the main one', async (t) => {
  const main = await flowFilm(t);
  await main.ok(['job', 'generate_shot_video'], video, submit);
  assert.equal(lastBody(main).body.model_id, 'ltx_video_2_3');
  const named = await flowFilm(t, withModels(chosen('video_retake', 'minimax_h3')));
  const refused = await named.fails('consent.required', ['job', 'generate_shot_video'], { body: { ...video.body, model_id: 'wan_video' } },
    [...submit, '--first-use-told']);
  assert.deepEqual([refused.consent.modelId, refused.cost], ['wan_video', 'not_proven_free']);
  await named.ok(['job', 'generate_retake'], { query: { shot_id: 's1-1', start_seconds: 0, end_seconds: 1, prompt: 'Fog' } },
    [...submit, '--first-use-told']);
  assert.equal(lastBody(named).query.model_id, 'minimax_h3');
  assert.deepEqual((await named.read()).flow.models.map(({ modelId }) => modelId), ['minimax_h3']);
});

test('without a model the work waits, and the models that can do it are listed', async (t) => {
  const film = await flowFilm(t);
  const sound = { body: { text: 'Hello' } };
  const { kind, models, exitCode } = await film.fails('model.not_chosen', ['job', 'start_audio_job'], sound, ['--for', 'sound', '--kind', 'voice']);
  assert.deepEqual([kind, exitCode], ['voice', 2]);
  assert.ok(ids(models).includes('chatterbox_tts') && !ids(models).includes('comfy_audio'));
  assert.equal(models.find(({ modelId }) => modelId === 'chatterbox_tts').needsConsent, false);
  await film.fails('input.invalid', ['job', 'start_audio_job'], sound, ['--for', 'sound']);
  assert.deepEqual(changes(film), []);
  film.write('model', { key: film.key, revision: (await film.read()).revision, kind: 'voice', modelId: 'chatterbox_tts', words: 'This voice' });
  await film.ok(['job', 'start_audio_job'], sound, ['--for', 'sound', '--kind', 'voice', ...submit]);
  assert.equal(lastBody(film).body.generator, 'chatterbox_tts');
});

test('a skipped plan or a plan of the previous version names no model', async (t) => {
  const { approval, steps } = filmPlan();
  const skips = [{ flowStep: 5, extent: 'film', at, words: 'Skip' }];
  for (const journal of [{ plan: undefined, flow: { skips } }, { plan: { approval: { ...approval, at: '2026-12-01T00:00:00Z' }, steps } }]) {
    const film = await flowFilm(t, { journal });
    assert.equal((await film.fails('model.not_chosen', ['job', 'generate_shot_video'], video)).kind, 'video');
  }
});

test('a main model that cannot do the work is refused with those that can', async (t) => {
  const film = await flowFilm(t);
  const frame = { body: { shot_id: 's1-1', prompt: 'Fog' } };
  const details = await film.fails('model.cannot_do', ['job', 'generate_shot_frame'], frame);
  assert.deepEqual([details.kind, details.modelId, details.reason], ['image_with_references', 'z_image', 'no_reference_images']);
  assert.ok(ids(details.models).includes('qwen_image_edit') && !ids(details.models).includes('z_image'));
  const unknown = await film.fails('model.cannot_do', ['job', 'generate_shot_video'], { body: { ...video.body, model_id: 'dream' } });
  assert.equal(unknown.reason, 'unknown_to_studio');
  const voice = await film.fails('model.cannot_do', ['job', 'start_audio_job'], { body: { text: 'Hi', generator: 'comfy_audio' } },
    ['--for', 'sound', '--kind', 'voice']);
  assert.equal(voice.reason, 'other_kind_of_work');
  assert.deepEqual(changes(film), []);
});

test('a model named with --model carries the work to its end', async (t) => {
  const film = await flowFilm(t);
  const flags = ['--model', 'minimax_h3'];
  for (const [command, input] of [
    [['job', 'generate_shot_video'], video],
    [['clip'], { shot_id: 's1-1', body: { prompt: 'Fog' } }],
    [['clip'], { scene_id: 's1', body: { prompt: 'Fog' } }],
  ]) {
    film.fake.scriptJob([{ status: 'processing' }, { status: 'completed' }]);
    assert.equal((await film.ok(command, input, flags)).outcome, 'done', command.join(' '));
    assert.equal((await film.read()).generations.at(-1).modelId, 'minimax_h3');
  }
  assert.deepEqual((await film.read()).reservations ?? [], []);
  const sent = changes(film).length;
  await film.fails('input.invalid', ['call', 'update_scene'], { path: { scene_id: 's1' }, body: { name: 'Woods' } }, flags);
  await film.fails('input.invalid', ['link'], { scene_id: 's1', asset_id: 'fox' }, flags);
  assert.equal(changes(film).length, sent);
});

test('a damaged setup record is named as such', async (t) => {
  const film = await flowFilm(t);
  await writeFile(path.join(film.fake.progressDir, 'setup.json'), '{');
  const { file } = await film.fails('record.damaged', ['job', 'generate_shot_video'], video);
  assert.equal(path.basename(file), 'setup.json');
});

test('two operations always use one model, which still has to be chosen', async (t) => {
  const film = await flowFilm(t);
  const body = { body: { project_id: 'forest', asset_id: 'fox' } };
  const describe = await film.fails('model.cannot_do', ['job', 'analyze_character'], body, ['--model', 'z_image']);
  assert.deepEqual([describe.reason, ids(describe.models)], ['one_fixed_model', ['qwen_vl_caption']]);
  const sheet = await film.fails('model.cannot_do', ['job', 'generate_turnaround_sheet'], body, ['--model', 'flux2_kontext']);
  assert.deepEqual(ids(sheet.models), ['qwen_image_edit']);
  await film.ok(['job', 'generate_turnaround_sheet'], body, ['--model', 'qwen_image_edit', ...submit]);
  await film.fails('input.invalid', ['job', 'generate_shot_video'], { body: { ...video.body, model_id: 'wan_video' } }, ['--model', 'ltx_video_2_3']);
});

test('a silent engine holds back only local work and calls nothing missing', async (t) => {
  const film = await flowFilm(t);
  film.fake.engine.running = false;
  assert.deepEqual(await film.fails('engine.not_responding', ['job', 'generate_shot_video'], video), { modelId: 'ltx_video_2_3', exitCode: 2 });
  const cloud = { body: { ...video.body, model_id: 'fal_seedance_2_5' } };
  assert.equal((await film.fails('consent.required', ['job', 'generate_shot_video'], cloud)).cost, 'cloud');
  assert.equal((await film.ok(['call', 'update_shot'], { path: { shot_id: 's1-1' }, body: { description: 'Fog' } })).outcome, 'done');
});

test('a model whose file is missing waits, with a download for a starter and an explanation for others', async (t) => {
  const film = await flowFilm(t);
  film.fake.engine.nodes = { UNETLoader: loader({ unet_name: [] }) };
  const starter = await film.fails('model.not_installed', ['job', 'generate_image'], drawing, ['--for', 'frame']);
  assert.deepEqual([starter.modelId, starter.starter, starter.install], ['z_image', 'image', null]);
  const other = await film.fails('model.not_installed', ['job', 'generate_image'], { query: { ...drawing.query, model_id: 'qwen_image' } }, ['--for', 'frame']);
  assert.deepEqual([other.modelId, other.starter], ['qwen_image', null]);
  assert.ok(other.install.files.every(({ name, folder }) => name && folder));
  assert.deepEqual(changes(film), []);
});

test('the first use stops once at each start, and a saved result confirms the model for every film', async (t) => {
  const film = await flowFilm(t, { record: passedRecord() });
  assert.equal((await film.fails('model.first_use', ['job', 'generate_shot_video'], video)).modelId, 'ltx_video_2_3');
  await film.fails('model.first_use', ['job', 'generate_shot_video'], video);
  assert.deepEqual(changes(film), []);
  film.fake.scriptJob([{ status: 'failed' }]);
  const failure = await film.fails('generation.failed', ['job', 'generate_shot_video'], video, ['--first-use-told']);
  assert.deepEqual([failure.modelId, failure.reason], ['ltx_video_2_3', null]);
  await film.fails('model.first_use', ['job', 'generate_shot_video'], video);
  film.fake.scriptJob([{ status: 'completed' }]);
  const done = await film.ok(['job', 'generate_shot_video'], video, ['--first-use-told']);
  assert.equal(done.confirmedModel, 'ltx_video_2_3');
  const { confirmedModels } = await setupRecord(film);
  assert.deepEqual(confirmedModels.map(({ modelId, operation }) => [modelId, operation]), [['ltx_video_2_3', 'generate_shot_video']]);
  assert.doesNotMatch(JSON.stringify(confirmedModels), /forest/i);
  film.fake.scriptJob([{ status: 'completed' }]);
  const again = await film.ok(['job', 'generate_shot_video'], video);
  assert.equal(Object.hasOwn(again, 'confirmedModel'), false);
});

test('a studio in Docker works with the engine on this computer, and its result confirms the model', async (t) => {
  const film = await flowFilm(t, { record: passedRecord(), studio: { ...localStudio, engine: 'host.docker.internal' } });
  const { engine, models } = await film.ok(['models'], { kind: 'video' });
  const { needsConsent, sendsMaterial } = models.find(({ modelId }) => modelId === 'ltx_video_2_3');
  assert.deepEqual([engine, needsConsent, sendsMaterial], ['running', false, false]);
  film.fake.scriptJob([{ status: 'completed' }]);
  const done = await film.ok(['job', 'generate_shot_video'], video, ['--first-use-told']);
  assert.equal(done.confirmedModel, 'ltx_video_2_3');
});

test('an engine that asks for the token does local work, and an unidentified program never gets the token', async (t) => {
  const film = await flowFilm(t, { record: passedRecord(),
    studio: { ...localStudio, comfyConfig: { is_remote: false, auth_token: 'secret-fixture' } } });
  film.fake.engine.token = 'secret-fixture';
  const { engine, models } = await film.ok(['models'], { kind: 'video' });
  const { installed, needsConsent } = models.find(({ modelId }) => modelId === 'ltx_video_2_3');
  assert.deepEqual([engine, installed, needsConsent], ['running', 'unknown', false]);
  film.fake.scriptJob([{ status: 'completed' }]);
  assert.equal((await film.ok(['job', 'generate_shot_video'], video, ['--first-use-told'])).confirmedModel, 'ltx_video_2_3');
  assert.ok(film.fake.engine.tokens.length && film.fake.engine.tokens.every((sent) => sent === null));
});

test('the catalogue asks an identified token-protected engine about installed models', async (t) => {
  const film = await flowFilm(t, { record: passedRecord(),
    studio: { ...localStudio, comfyConfig: { is_remote: false, auth_token: 'secret-fixture' } } });
  film.fake.engine.token = 'secret-fixture';
  film.fake.engine.nodes = { UNETLoader: loader({ unet_name: [] }) };
  const preload = path.join(film.fake.progressDir, 'probe-fixture.cjs');
  const enginePath = require.resolve('../../.agents/skills/aimovie-start/scripts/engine.cjs');
  await writeFile(preload, [
    'const engine = require(' + JSON.stringify(enginePath) + ');',
    'const read = engine.readEngine;',
    'engine.readEngine = (settings, options) => read(settings, {',
    '  probe: async () => ({ folder: __dirname, startedAt: Date.now() - 1000 }), ...options,',
    '});',
  ].join('\n'));
  const { models } = await film.ok(['models'], { kind: 'image' }, [], { env: { NODE_OPTIONS: '--require "' + preload + '"' } });
  assert.equal(models.find(({ modelId }) => modelId === 'z_image').installed, 'no');
});

test('a result recorded only in a journal still confirms the model', async (t) => {
  const film = await flowFilm(t, { record: passedRecord(),
    journal: { generations: [{ id: 'old', status: 'completed', type: 'generate_shot_video', modelId: 'ltx_video_2_3' }] } });
  assert.equal((await film.ok(['job', 'generate_shot_video'], video, submit)).outcome, 'in_progress');
});

test('a result of an engine on another computer confirms nothing here', async (t) => {
  const film = await flowFilm(t, { record: passedRecord(), studio: remoteStudio });
  const flags = ['--first-use-told'];
  await film.consent(await film.fails('consent.required', ['job', 'generate_shot_video'], video, flags));
  film.fake.scriptJob([{ status: 'completed' }]);
  const done = await film.ok(['job', 'generate_shot_video'], video, flags);
  assert.deepEqual([done.outcome, done.confirmedModel], ['done', undefined]);
  assert.equal((await setupRecord(film)).confirmedModels, undefined);
  await film.fails('model.first_use', ['job', 'generate_shot_video'], video);
});

test('a long take on a model that is not proven free stays refused', async (t) => {
  const film = await flowFilm(t);
  for (const model_id of ['fal_seedance_2_5', 'wan_video']) {
    const details = await film.fails('generation.paid_long_take', ['job', 'generate_long_take'], { body: { ...video.body, model_id } });
    assert.equal(details.model_id, model_id);
  }
});

test('a library image is described only when the film has the model for it', async (t) => {
  const film = await flowFilm(t);
  const file = path.join(film.fake.progressDir, 'lamp.png');
  await writeFile(file, 'lamp');
  const upload = [['call', 'upload_asset'], { form: { file, asset_type: 'prop', name: 'Lamp', description: 'Brass' } }];
  const plain = await film.ok(...upload);
  assert.deepEqual([plain.usedAtStep, plain.result.name, plain.result.description], [7, 'Lamp', 'Brass']);
  assert.ok(film.fake.media.has(plain.result.primary_image));
  const saved = await film.ok(['call', 'save_generated_image'], { body: { image_url: '/assets/forest/new.png', name: 'Boat' } });
  assert.equal(saved.result.primary_image, '/assets/forest/images/saved.png');
  const own = ['upload_asset_api_assets_upload_post', 'save_generated_image_api_assets_save_generated_post'];
  assert.deepEqual(own.map(film.fake.count), [0, 0]);
  film.write('model', { key: film.key, revision: (await film.read()).revision, kind: 'image_description',
    modelId: 'qwen_vl_caption', words: 'Describe them' });
  await film.ok(['call', 'save_generated_image'], { body: { image_url: '/assets/forest/new.png', name: 'Bridge' } });
  assert.deepEqual(own.map(film.fake.count), [0, 1]);
});

test('a library image that could not be stored leaves no empty item behind', async (t) => {
  const film = await flowFilm(t);
  const file = path.join(film.fake.progressDir, 'wolf.png');
  await writeFile(file, 'wolf');
  const upload = [['call', 'upload_asset'], { form: { file, asset_type: 'character', name: 'Wolf' } }];
  const wolves = () => [...film.fake.assets.get('forest').values()].filter(({ name }) => name === 'Wolf');
  const broken = () => { throw Object.assign(new Error('Disk full'), { status: 500 }); };
  const [update, remove] = ['update_asset', 'delete_asset'].map((name) => name + '_api_assets__project_id___asset_id__');
  film.fake.respond(update + 'put', broken);
  assert.equal((await film.fails('studio.request_failed', ...upload)).emptyItem, undefined);
  assert.deepEqual(wolves(), []);
  film.fake.respond(remove + 'delete', broken);
  const { emptyItem } = await film.fails('studio.request_failed', ...upload);
  assert.deepEqual(wolves().map(({ id }) => id), [emptyItem]);
  // An item that was there before is never removed.
  film.fake.respond(remove + 'delete', () => assert.fail('An older item was removed'));
  const again = { body: { image_url: '/assets/forest/images/wolf.png', name: 'Wolf', asset_type: 'character', asset_id: emptyItem } };
  assert.equal((await film.fails('studio.request_failed', ['call', 'save_generated_image'], again)).emptyItem, undefined);
  assert.equal(film.fake.count(remove + 'delete'), 2);
});

test('models are listed with the choice of the film', async (t) => {
  const film = await flowFilm(t, withModels(chosen('voice', 'chatterbox_tts')));
  const all = await film.ok(['models']);
  assert.equal(all.engine, 'running');
  assert.deepEqual(all.film, [{ kind: 'image', modelId: 'z_image' }, { kind: 'video', modelId: 'ltx_video_2_3' },
    { kind: 'voice', modelId: 'chatterbox_tts' }]);
  const voices = await film.ok(['models'], { kind: 'voice' });
  assert.ok(voices.models.length && voices.models.every(({ kinds }) => kinds.includes('voice')));
  const plain = await film.ok(['models'], { project_id: undefined });
  assert.deepEqual([Object.hasOwn(plain, 'film'), plain.models.length], [false, all.models.length]);
  await film.fails('input.invalid', ['models'], { kind: 'poster' });
  assert.deepEqual(changes(film), []);
});

test('no script names a default model', () => {
  const folder = path.join(__dirname, '../../.agents/skills/aimovie-cli/scripts');
  for (const name of readdirSync(folder).filter((entry) => entry.endsWith('.cjs'))) {
    assert.doesNotMatch(readFileSync(path.join(folder, name), 'utf8'), /defaultModel|default_model/i, name);
  }
  const named = /'(?:ltx_video|qwen_|z_image|chatterbox|minimax)/;
  assert.equal(named.test(readFileSync(path.join(folder, 'studio.cjs'), 'utf8')), false);
});
