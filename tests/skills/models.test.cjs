const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startFakeEngine } = require('./helpers/fake-engine.cjs');
const { loader, starterLoaders, studioDrivers } = require('./helpers/models.cjs');
const { passedRecord } = require('./helpers/setup-records.cjs');
const { readModels } = require('../../.agents/skills/aimovie-start/scripts/models.cjs');

const repo = path.resolve(__dirname, '../..');
const comfyConfig = { url: 'http://127.0.0.1:8188', is_remote: false };

// Answers like ComfyUI: {} for a node it does not have.
function engineWith(nodes, { broken = [] } = {}) {
  const asked = [];
  return { asked, state: 'running', request: async (resource) => {
    asked.push(resource);
    const node = resource.split('/').at(-1);
    if (broken.includes(node)) throw new Error('No answer');
    return Object.hasOwn(nodes, node) ? { [node]: nodes[node] } : {};
  } };
}
const silent = { state: 'not_responding' };
async function catalogue(engine = silent, options = {}) {
  const { models } = await readModels({ drivers: studioDrivers, comfyConfig, record: null, engine, ...options });
  return Object.fromEntries(models.map((model) => [model.modelId, model]));
}

test('a starter model is described with everything the director needs to choose it', async () => {
  const result = await readModels({ drivers: studioDrivers, comfyConfig, record: null, engine: engineWith(starterLoaders) });
  assert.equal(result.engine, 'running');
  assert.deepEqual(result.models.find(({ modelId }) => modelId === 'z_image'), {
    modelId: 'z_image', name: 'Z-Image', type: 'image', local: true, kinds: ['image'], maxReferences: 0,
    installed: 'yes', confirmed: false, starter: 'image', needsConsent: false, sendsMaterial: false, install: null,
  });
});

test('every driver of the studio has a kind of work', async () => {
  const source = fs.readFileSync(path.join(repo, 'backend/core/drivers/__init__.py'), 'utf8');
  const listed = [...source.matchAll(/driver_id="(\w+)"/g)].map(([, id]) => id);
  const known = Object.values(studioDrivers).flat().map(({ driver_id: id }) => id);
  assert.ok(listed.length > 10);
  for (const id of listed) assert.ok(known.includes(id), 'missing in the test list: ' + id);
  const models = await catalogue();
  const expected = {
    qwen_image: ['image'], krea2: ['image'], flux2: ['image'],
    qwen_image_edit: ['image_with_references'], flux2_kontext: ['image_with_references'],
    qwen_multiangle: ['image_with_references', 'camera_angles'],
    qwen_vl_caption: ['image_description'],
    fal_nano_banana: ['image', 'image_with_references'],
    ltx_video_2_3: ['video', 'video_retake', 'long_take'], wan_video: ['video', 'video_retake', 'long_take'],
    minimax_h3: ['video', 'video_retake', 'long_take'], fal_minimax_h3: ['video'],
    fish_speech: ['voice'], comfy_audio: ['music'], hunyuan_foley: ['sound_effects'], fal_elevenlabs: ['voice'],
  };
  for (const [id, kinds] of Object.entries(expected)) assert.deepEqual(models[id].kinds, kinds, id);
  for (const id of known) assert.ok(models[id].kinds.length, id);
});

test('a silent engine makes every local model unknown, never missing', async () => {
  const models = Object.values(await catalogue());
  assert.ok(models.some(({ local }) => local));
  for (const model of models) {
    assert.equal(model.installed, model.local ? 'unknown' : null, model.modelId);
    assert.equal(model.install, null, model.modelId);
  }
});

test('one missing file means not installed, and the director learns its name and folder', async () => {
  const edit = {
    UNETLoader: loader({ unet_name: ['qwen_image_edit_2511_bf16.safetensors'] }),
    CLIPLoader: loader({ clip_name: ['qwen_2.5_vl_7b_fp8_scaled.safetensors'] }),
    VAELoader: loader({ vae_name: ['qwen_image_vae.safetensors'] }),
    LoraLoaderModelOnly: loader({ lora_name: ['qwen-image-edit-2511-multiple-angles-lora.safetensors'] }),
  };
  const models = await catalogue(engineWith(edit));
  assert.equal(models.qwen_image_edit.installed, 'no');
  assert.deepEqual(models.qwen_image_edit.install, { files: [
    { name: 'Qwen-Image-Edit-2511-Lightning-4steps-V1.0-bf16.safetensors', folder: 'loras' }] });
  assert.equal(models.z_image.installed, 'no');
  assert.equal(models.z_image.install, null, 'the agent can download a starter model');
  assert.equal(models.z_image.starter, 'image');
  assert.equal(models.ltx_video_2_3.starter, 'video');
  assert.equal(models.qwen_image_edit.starter, null);
});

test('what the engine does not tell stays unknown, unless another file is certainly missing', async () => {
  const partly = await catalogue(engineWith(starterLoaders, { broken: ['VAELoader'] }));
  assert.equal(partly.z_image.installed, 'unknown');
  assert.equal(partly.qwen_image.installed, 'no');
  const odd = { ...starterLoaders, VAELoader: { input: { required: { vae_name: ['COMBO', { remote: {} }] } } } };
  assert.equal((await catalogue(engineWith(odd))).z_image.installed, 'unknown');
});

test('a model whose files cannot be determined is unknown even while the engine answers', async () => {
  const custom = { driver_id: 'custom_fox', display_name: 'Fox', category: 'local', supported_features: ['text_to_image'] };
  const strange = { ...custom, driver_id: '../settings' };
  const drivers = { ...studioDrivers, image: [...studioDrivers.image, custom, strange] };
  const models = await catalogue(engineWith(starterLoaders), { drivers });
  for (const id of ['wan_video', 'krea2', 'chatterbox_tts', 'fish_speech', 'custom_fox', '../settings']) {
    assert.equal(models[id].installed, 'unknown', id);
    assert.equal(models[id].install, null, id);
  }
});

test('a cloud model costs money and sends material, and is never installed or confirmed', async () => {
  const record = { ...passedRecord(), confirmedModels: [] };
  const generations = [{ modelId: 'fal_seedance_2_5', status: 'completed' }];
  const model = (await catalogue(engineWith({}), { record, generations })).fal_seedance_2_5;
  assert.deepEqual([model.local, model.installed, model.confirmed, model.needsConsent, model.sendsMaterial, model.install],
    [false, null, null, true, true, null]);
  assert.equal(model.name, 'Seedance 2.5 (Fal.ai)');
});

test('a local model that is not proven free needs consent', async () => {
  const models = await catalogue(engineWith(starterLoaders));
  assert.equal(models.wan_video.needsConsent, true);
  assert.equal(models.wan_video.sendsMaterial, false);
  assert.equal(models.krea2.needsConsent, true);
  assert.equal(models.krea2.sendsMaterial, true, 'its workflow loads no model here');
  assert.equal(models.chatterbox_tts.sendsMaterial, false);
  assert.equal(models.minimax_h3.needsConsent, false);
  const remote = await catalogue(silent, { comfyConfig: { url: 'https://gpu.example.com', is_remote: true } });
  assert.deepEqual([remote.z_image.needsConsent, remote.z_image.sendsMaterial], [true, true]);
});

test('a saved result anywhere on this computer confirms a local model', async () => {
  const generations = [{ modelId: 'flux2', status: 'completed' }, { modelId: 'qwen_image', status: 'failed' }];
  const models = await catalogue(silent, { generations });
  assert.deepEqual([models.flux2.confirmed, models.qwen_image.confirmed], [true, false]);
});

test('the engine is only read, and each loader is asked once', async (t) => {
  const engine = await startFakeEngine({ nodes: starterLoaders });
  t.after(engine.stop);
  const request = async (resource) => (await fetch(engine.url + resource)).json();
  const models = await catalogue({ state: 'running', request });
  assert.equal(models.z_image.installed, 'yes');
  const log = fs.readFileSync(engine.log, 'utf8').trim().split('\n').map(JSON.parse);
  assert.ok(log.length > 3);
  for (const entry of log) assert.equal(entry.method, 'GET');
  assert.equal(new Set(log.map((entry) => entry.path)).size, log.length);
});
