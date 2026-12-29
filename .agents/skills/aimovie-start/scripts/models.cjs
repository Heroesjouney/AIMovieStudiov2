'use strict';

const fs = require('node:fs');
const path = require('node:path');
const rules = require('./setup-rules.cjs');
const policy = require('../../aimovie-cli/scripts/policy.cjs');

const workflowDirectory = path.resolve(__dirname, '../../../../backend/core/workflows');

// Most models use the workflow with their own name. Other workflows of LTX and MiniMax H3 serve extra modes
// with extra files, so they do not decide whether the model itself is installed.
const workflowNames = { comfy_audio: 'minimax_music3' };

// The studio describes images with this model, but does not list it among its drivers.
const captionDriver = { driver_id: policy.captionModel, display_name: 'Qwen VL Caption', category: 'local',
  supported_features: ['image_description'], max_reference_images: 1 };

// Where ComfyUI looks for the files of each input.
const inputFolders = {
  unet_name: 'diffusion_models', clip_name: 'text_encoders', clip_name1: 'text_encoders', clip_name2: 'text_encoders',
  text_encoder: 'text_encoders', vae_name: 'vae', lora_name: 'loras', ckpt_name: 'checkpoints',
};
// These loaders use a general input name, so the folder follows from the node. The README names the same folders.
const nodeFolders = { HunyuanModelLoader: { model_name: 'diffusion_models' },
  HunyuanDependenciesLoader: { synchformer_name: 'text_encoders' } };

function kindsOf(type, driver) {
  const can = (feature) => (driver.supported_features ?? []).includes(feature);
  const kinds = {
    image: { image: can('text_to_image'),
      image_with_references: can('image_to_image') && referenceLimit(type, driver) > 0,
      // The studio makes camera angles with this one model only.
      camera_angles: driver.driver_id === 'qwen_multiangle',
      image_description: can('image_description') },
    video: { video: can('text_to_video') || can('image_to_video'),
      // Both join a new part to frames that already exist at each end.
      video_retake: can('first_last_frame'), long_take: can('first_last_frame') },
    audio: { voice: can('tts'), music: can('music'), sound_effects: can('foley') },
  }[type];
  return Object.keys(kinds).filter((kind) => kinds[kind]);
}

function referenceLimit(type, driver) {
  return type === 'audio' ? 0 : driver.max_reference_images ?? 0;
}

function readWorkflow(name) {
  if (!/^[\w-]+$/.test(name)) return null;
  try {
    return JSON.parse(fs.readFileSync(path.join(workflowDirectory, name + '.json'), 'utf8'));
  } catch {
    return null;
  }
}

// Null when there is no workflow to look at.
function neededFiles(modelId) {
  const workflow = readWorkflow(workflowNames[modelId] ?? modelId);
  return workflow && rules.workflowFacts(workflow).files;
}

function choices(info, input) {
  const entry = info?.input?.required?.[input] ?? info?.input?.optional?.[input];
  const names = Array.isArray(entry?.[0]) ? entry[0] : entry?.[1]?.options;
  return Array.isArray(names) ? names : null;
}

// Asks each loader which files it can see. A loader that does not answer leaves its files unknown.
async function readLoaders(engine, nodes) {
  if (engine?.state !== 'running' || !engine.request) return new Map();
  return new Map(await Promise.all([...new Set(nodes)].map(async (node) => {
    const reply = await engine.request('/object_info/' + encodeURIComponent(node)).catch(() => null);
    return [node, reply?.[node]];
  })));
}

function installation(files, loaders) {
  if (!files?.length) return { installed: 'unknown', missing: [] };
  const seen = files.map((file) => ({ ...file, listed: choices(loaders.get(file.node), file.input)?.includes(file.name) }));
  const missing = new Map(seen.filter(({ listed }) => listed === false).map(({ name, node, input }) =>
    [name, { name, folder: nodeFolders[node]?.[input] ?? inputFolders[input] ?? null }]));
  const known = seen.every(({ listed }) => listed !== undefined);
  return { installed: missing.size ? 'no' : known ? 'yes' : 'unknown', missing: [...missing.values()] };
}

function describe({ type, driver }, { files, loaders, confirmed, starters, drivers, comfyConfig }) {
  const modelId = driver.driver_id;
  const local = driver.category === 'local';
  const { installed, missing } = installation(files, loaders);
  const starter = starters.get(modelId) ?? null;
  const needsConsent = !policy.isFree(modelId, drivers, comfyConfig);
  // A workflow that loads no model, and is not known to run here, hands the work to a service.
  const service = needsConsent && files?.length === 0;
  return {
    modelId, name: (driver.display_name ?? modelId).replace(/ \(ComfyUI\)$/, ''), type, local, kinds: kindsOf(type, driver),
    maxReferences: referenceLimit(type, driver),
    installed: local ? installed : null,
    confirmed: local ? confirmed.has(modelId) : null,
    starter, needsConsent,
    sendsMaterial: !local || !policy.runsHere(comfyConfig) || service,
    install: local && installed === 'no' && !starter ? { files: missing } : null,
  };
}

// `drivers` and `comfyConfig` come from the studio, `engine` from engine.cjs, and `generations` from the journals.
async function readModels({ drivers, comfyConfig, engine, record, generations = [], sources = rules.readSources() }) {
  const listed = ['image', 'video', 'audio'].flatMap((type) =>
    (drivers?.[type] ?? []).map((driver) => ({ type, driver })));
  if (!listed.some(({ driver }) => driver.driver_id === captionDriver.driver_id)) {
    listed.push({ type: 'image', driver: captionDriver });
  }
  const needed = listed.map((entry) => entry.driver.category === 'local' ? neededFiles(entry.driver.driver_id) : null);
  const loaders = await readLoaders(engine, needed.flatMap((files) => (files ?? []).map(({ node }) => node)));
  const shared = { loaders, drivers, comfyConfig, confirmed: rules.confirmedHere(record, generations),
    starters: new Map(sources.models.map(({ id, studioModelId }) => [studioModelId, id])) };
  return { engine: engine?.state ?? 'not_responding',
    models: listed.map((entry, index) => describe(entry, { ...shared, files: needed[index] })) };
}

module.exports = { readModels };
