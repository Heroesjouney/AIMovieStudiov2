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

const defaultModels = Object.freeze({
  generate_image: 'qwen_image',
  generate_asset_sheet: 'qwen_image_edit',
  generate_character_sheet: 'qwen_image_edit',
  generate_turnaround_sheet: 'qwen_image_edit',
  analyze_character: 'qwen_vl_caption',
  generate_shot_frame: 'qwen_image_edit',
  generate_shot_variation: 'qwen_image_edit',
  generate_camera_angles: 'qwen_multiangle',
  generate_shot_video: 'ltx_video_2_3',
  generate_retake: 'ltx_video_2_3',
  generate_long_take: 'ltx_video_2_3',
  render_video: 'ltx_video_2_3',
  start_audio_job: 'chatterbox_tts',
  generate_tts: 'chatterbox_tts',
});

const localModels = new Set([
  'qwen_image', 'z_image', 'flux2', 'qwen_image_edit', 'qwen_multiangle', 'flux2_kontext',
  'qwen_vl_caption', 'ltx_video_2_3', 'minimax_h3', 'comfy_audio', 'minimax_music3',
  'chatterbox_tts', 'hunyuan_foley',
]);

// The studio describes a new library image with this model by itself, wherever ComfyUI runs.
const captionModel = 'qwen_vl_caption';
const captionedOperations = new Set(['upload_asset', 'save_generated_image']);

function isFree(modelId, drivers, comfyConfig) {
  if (!localModels.has(modelId) || !comfyConfig?.url || comfyConfig.is_remote) return false;
  let url;
  try {
    url = new URL(comfyConfig.url);
  } catch {
    return false;
  }
  const { hostname } = url;
  const loopback = ['localhost', '[::1]'].includes(hostname)
    || (isIP(hostname) === 4 && hostname.startsWith('127.'));
  if (!loopback || !['http:', 'https:'].includes(url.protocol)) return false;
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

module.exports = { captionModel, captionedOperations, classify, defaultModels, isFree, operationClasses };
