'use strict';

const { isIP } = require('node:net');
const { isDeepStrictEqual } = require('node:util');

const groups = {
  read: `health_check root list_projects get_project list_videos list_images list_assets get_asset
    get_waveform get_video_thumbnails list_scenes get_scene list_shots get_shot get_all_drivers
    get_image_drivers get_video_drivers get_audio_drivers list_loras list_models list_audio_files
    list_audio_references list_foley_videos get_timeline list_renders get_api_keys get_comfy_config
    list_workflows analyze_workflow check_workflow_models preview_screenplay get_previs_scene`,
  safe: `create_project create_asset create_scene create_shot upload_video upload_image
    upload_audio_file save_image_from_url add_reference_asset
    remove_reference_asset update_reference_asset_retention sync_recipe_to_shots reorder_shots
    select_video_take import_screenplay upload_screenplay save_previs_scene render_previs_to_mp4`,
  loss: `delete_project delete_asset delete_image delete_video delete_audio_file delete_audio_reference
    delete_scene delete_all_scenes delete_shot delete_video_take cleanup_stale_video_refs`,
  dependent: `update_scene update_shot update_asset save_generated_image save_timeline save_timeline_post
    upload_asset upload_audio_reference upload_foley_video`,
  generation: `generate_image generate_asset_sheet generate_character_sheet generate_turnaround_sheet
    analyze_character generate_shot_frame generate_shot_variation generate_camera_angles
    generate_shot_video generate_retake render_video start_audio_job generate_tts`,
  longTake: 'generate_long_take',
  jobCheck: `check_status check_generation_status check_angles_status check_video_status
    check_long_take_status check_analysis_status check_render_status get_audio_job_status
    get_render_status download_video`,
  export: 'render_timeline export_edl export_xml',
  studioWide: `save_api_key delete_api_key save_comfy_config upload_lora upload_model upload_model_to_subdir
    register_workflow delete_workflow`,
};

const operationClasses = Object.freeze(Object.assign(Object.create(null),
  Object.fromEntries(Object.entries(groups).flatMap(([kind, operations]) =>
    operations.split(/\s+/).map((operation) => [operation, kind])))));

// The flow step each operation belongs to, by what its result is for.
const stepGroups = {
  3: 'create_project delete_project',
  6: 'create_scene update_scene delete_scene delete_all_scenes import_screenplay upload_screenplay',
  7: `create_asset update_asset delete_asset save_generated_image generate_asset_sheet generate_character_sheet
    generate_turnaround_sheet analyze_character add_reference_asset remove_reference_asset
    update_reference_asset_retention sync_recipe_to_shots`,
  8: `create_shot update_shot delete_shot reorder_shots generate_shot_frame generate_shot_variation
    generate_camera_angles delete_image`,
  9: `generate_shot_video generate_retake generate_long_take render_video select_video_take delete_video_take
    cleanup_stale_video_refs delete_video save_previs_scene render_previs_to_mp4`,
  10: `save_timeline save_timeline_post delete_audio_file delete_audio_reference render_timeline
    export_edl export_xml`,
};
const operationSteps = new Map(Object.entries(stepGroups).flatMap(([step, operations]) =>
  operations.trim().split(/\s+/).map((operation) => [operation, Number(step)])));

// Material the director hands over is stored before the step that uses it.
const storedForStep = new Map(Object.entries({
  upload_asset: 7, upload_image: 8, save_image_from_url: 8, upload_video: 9, upload_foley_video: 9,
  upload_audio_file: 10, upload_audio_reference: 10,
}));

const purposes = {
  generate_image: { reference: 7, frame: 8 },
  start_audio_job: { video: 9, sound: 10 },
};

const referenceDefaults = ['hero_cast_id', 'location_id', 'prop_id'];
const videoFields = ['video_clip_path', 'video_takes', 'last_frame_path', 'audio_clip_path'];
const stepOfField = {
  update_scene(field, value) {
    if (field === 'establishing_frame_path') return 8;
    const linksDefault = field === 'defaults' && referenceDefaults.some((name) => value && Object.hasOwn(value, name));
    return field === 'reference_assets' || linksDefault ? 7 : 6;
  },
  update_shot(field) {
    if (videoFields.includes(field)) return 9;
    return field === 'assets' ? 7 : 8;
  },
};

const resultFields = {
  update_scene: ['establishing_frame_path', 'reference_assets', 'defaults'],
  update_shot: ['assets', 'frame_image_path', 'angle_images', ...videoFields],
  update_asset: ['primary_image', 'thumbnail', 'image_path', 'video_path', 'file_path'],
};

function resultsIn(field, value) {
  if (Array.isArray(value)) return value.map((item) => item?.asset_id ?? item?.id ?? item?.path ?? JSON.stringify(item));
  if (field === 'defaults') return referenceDefaults.map((name) => value?.[name]).filter(Boolean);
  return (value && typeof value === 'object' ? Object.values(value) : [value]).filter(Boolean);
}

// Whether an update brings in a link, an image, or a video that was not there, and so is more than an edit.
function bringsResult(operation, before, after) {
  return (resultFields[operation] ?? []).some((field) => {
    const known = new Set(resultsIn(field, before?.[field]));
    return resultsIn(field, after?.[field]).some((item) => !known.has(item));
  });
}

const isTrue = (value) => [true, 'true', '1', 1, 'on', 'yes', 'y', 't'].includes(value);

// Says where work belongs: {flowStep}, where null is never held back; {storing, usedAtStep} for handed-over
// material; {choices} or {needsScene} when the purpose is unclear; {refused}; or null without a rule.
function stepOf(operation, { body, form, save, purpose, scene, before } = {}) {
  const kind = operationClasses[operation];
  if (!kind) return null;
  if (operation === 'generate_tts') return { refused: true };
  if (['read', 'jobCheck', 'studioWide'].includes(kind)) return { flowStep: null };
  if (storedForStep.has(operation)) return { storing: true, usedAtStep: storedForStep.get(operation) };
  if (purposes[operation]) {
    const choices = purposes[operation];
    const chosen = purpose ?? (operation === 'generate_image' && save ? 'reference' : undefined);
    if (!Object.hasOwn(choices, chosen ?? '')) return { choices: Object.keys(choices) };
    return chosen === 'video' && !scene ? { needsScene: true } : { flowStep: choices[chosen] };
  }
  if (/_screenplay$/.test(operation) && isTrue(body?.dry_run ?? form?.dry_run)) return { flowStep: null };
  if (stepOfField[operation]) {
    // The latest step among the fields that change counts.
    const changed = Object.entries(body ?? {}).filter(([field, value]) =>
      !before || !isDeepStrictEqual(before[field], value)).map(([field, value]) => stepOfField[operation](field, value));
    return { flowStep: changed.length ? Math.max(...changed) : operationSteps.get(operation) };
  }
  return operationSteps.has(operation) ? { flowStep: operationSteps.get(operation) } : null;
}

// The kinds of work of the data model. A frame or an image also depends on whether it has reference images.
const generationKinds = {
  generate_asset_sheet: 'image_with_references', generate_character_sheet: 'image_with_references',
  generate_turnaround_sheet: 'image_with_references', generate_shot_variation: 'image_with_references',
  generate_camera_angles: 'camera_angles', analyze_character: 'image_description',
  generate_shot_video: 'video', render_video: 'video', generate_retake: 'video_retake', generate_long_take: 'long_take',
};
const soundKinds = ['voice', 'music', 'sound_effects'];
const mainKind = { image_with_references: 'image', camera_angles: 'image', image_description: 'image',
  video_retake: 'video', long_take: 'video' };

function kindOfWork(operation, { references = [], sound } = {}) {
  if (operation === 'start_audio_job') return soundKinds.includes(sound) ? sound : null;
  return generationKinds[operation] ?? (references.length ? 'image_with_references' : 'image');
}

const localModels = new Set([
  'qwen_image', 'z_image', 'flux2', 'qwen_image_edit', 'qwen_multiangle', 'flux2_kontext',
  'qwen_vl_caption', 'ltx_video_2_3', 'minimax_h3', 'comfy_audio', 'minimax_music3',
  'chatterbox_tts', 'hunyuan_foley',
]);

// The studio describes a new library image with this model by itself, wherever ComfyUI runs.
const captionModel = 'qwen_vl_caption';
const captionedOperations = new Set(['upload_asset', 'save_generated_image']);

// The studio always uses these models, so no other one can be chosen for these operations.
const fixedModels = { generate_turnaround_sheet: 'qwen_image_edit', analyze_character: captionModel };

// Whether the generation engine that the studio uses is on this computer.
function runsHere(comfyConfig) {
  if (!comfyConfig?.url || comfyConfig.is_remote) return false;
  let url;
  try {
    url = new URL(comfyConfig.url);
  } catch {
    return false;
  }
  const { hostname } = url;
  // The last name is how a studio in Docker calls this computer.
  const loopback = ['localhost', '[::1]', 'host.docker.internal'].includes(hostname)
    || (isIP(hostname) === 4 && hostname.startsWith('127.'));
  return loopback && ['http:', 'https:'].includes(url.protocol);
}

function isFree(modelId, drivers, comfyConfig) {
  if (!localModels.has(modelId) || !runsHere(comfyConfig)) return false;
  const entries = Array.isArray(drivers) ? drivers : Object.values(drivers ?? {}).flat();
  return !entries.some((driver) => driver?.driver_id === modelId && driver.category === 'cloud');
}

function listClips(edit) {
  return ['videoTracks', 'audioTracks'].flatMap((type) =>
    (edit?.[type] ?? []).flatMap((track) =>
      (track.clips ?? []).map((clip) => ({ clip, lane: type + ':' + track.id }))));
}

function interval({ clip }) {
  const { startTime: start, trimInSeconds: trimIn = 0, speed = 1 } = clip;
  const trimOut = clip.trimOutSeconds ?? clip.mediaDurationSeconds;
  return [start, start + (trimOut - trimIn) / speed];
}

function overlaps(a, b) {
  const [startA, endA] = interval(a);
  const [startB, endB] = interval(b);
  if (![startA, endA, startB, endB].every(Number.isFinite)) return true;
  return startA < endB && startB < endA;
}

function timelineLosses(before, after) {
  const existing = listClips(before);
  const desired = listClips(after);
  const oldIds = new Set(existing.map(({ clip }) => clip.id));
  const nextById = new Map(desired.map((entry) => [entry.clip.id, entry]));
  const additions = desired.filter(({ clip }) => !oldIds.has(clip.id));
  return existing.flatMap((entry) => {
    const { clip, lane } = entry;
    const next = nextById.get(clip.id);
    const changed = !isDeepStrictEqual(entry, next) ||
      additions.some((added) => added.lane === lane && overlaps(entry, added));
    return changed ? [{ type: 'clip', id: clip.id, value: entry }] : [];
  });
}

const alwaysReplaces = new Set(['save_generated_image', 'upload_audio_reference', 'upload_foley_video']);
const mediaFields = {
  update_shot: ['frame_image_path', 'video_clip_path', 'last_frame_path', 'video_takes'],
  update_asset: ['primary_image', 'thumbnail', 'image_path', 'video_path', 'file_path'],
  save_generated_image: ['primary_image', 'thumbnail'],
  upload_audio_reference: ['file'],
  upload_foley_video: ['file'],
  generate_shot_frame: ['frame_image_path'],
};

function replacedAngles(operation, before, after) {
  const angles = Object.entries(before?.angle_images ?? {}).filter(([, file]) => file);
  let replaced = [];
  if (operation === 'generate_camera_angles') {
    replaced = angles.filter(([name]) => !after?.angles || after.angles.includes(name));
  } else if (operation === 'update_shot' && after && Object.hasOwn(after, 'angle_images')) {
    replaced = angles.filter(([name, file]) => after.angle_images?.[name] !== file);
  }
  return replaced.map(([name, value]) => ({ type: 'angle_images', id: before.id + ':' + name, value }));
}

function replacedMedia(operation, before, after, generating) {
  const fields = (mediaFields[operation] ?? []).flatMap((field) => {
    const value = before?.[field];
    const replaces = generating || (after && Object.hasOwn(after, field) && !isDeepStrictEqual(value, after[field]))
      || alwaysReplaces.has(operation);
    if (!value || (Array.isArray(value) && !value.length) || !replaces) return [];
    return [{ type: field, id: before.id ?? field, value }];
  });
  return [...fields, ...replacedAngles(operation, before, after)];
}

function classify(operation, before, after) {
  let kind = operationClasses[operation] ?? 'unknown';
  let losses = [];
  if (kind === 'dependent') {
    losses = operation.startsWith('save_timeline')
      ? timelineLosses(before, after)
      : replacedMedia(operation, before, after, false);
    kind = losses.length ? 'loss' : 'safe';
  } else if (kind === 'generation' || kind === 'longTake') {
    losses = replacedMedia(operation, before, after, true);
  }
  return { kind, losses };
}

module.exports = { bringsResult, captionModel, captionedOperations, classify, fixedModels, isFree, isTrue, kindOfWork, mainKind,
  operationClasses, runsHere, stepOf };
