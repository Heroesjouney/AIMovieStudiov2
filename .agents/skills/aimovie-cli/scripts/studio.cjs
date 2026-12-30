#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const execFileAsync = promisify(execFile);
const { createHash, randomUUID } = require('node:crypto');
const journal = require('../../aimovie-guide/scripts/journal.cjs');
const flow = require('../../aimovie-guide/scripts/flow.cjs');
const { outputFile, outputNeedsFilm } = require('../../aimovie-guide/scripts/files.cjs');
const { SetupError, confirmedHere, confirmModel, readRecord, updateRecord } = require('../../aimovie-start/scripts/setup-rules.cjs');
const { bringsResult, captionModel, captionedOperations, classify, fixedModels, isFree, kindOfWork, mainKind, operationClasses, runsHere, stepOf } =
  require('./policy.cjs');
const path = require('node:path');
const { isDeepStrictEqual, parseArgs } = require('node:util');
const { pipeline } = require('node:stream/promises');
const { setTimeout: sleep } = require('node:timers/promises');
const { loadStudio, edit, sample, catalog } = require('./editor.cjs');

const {storyboard} = require('./storyboard.cjs');
const usage = [
  'studio.cjs models | films | project | review | confirm | overview | link | duplicate | breakdown | regenerate | shot | clip',
  'studio.cjs intake | match | storyboard-answer | no-references',
  'studio.cjs export check | export film | export draft | export edl | export xml',
  'studio.cjs routes [filter] | schema OP | call OP | job OP | resume | finish',
  'studio.cjs timeline | previs | sample | capture | presets | download | health',
  'Input: --input file.json (or - for stdin), --json JSON, or --project ID',
  'call/job: {path:{}, query:{}, body:{}, form:{file:"..."}, project_id:"..."}',
  'job: add save:{name,asset_type} to save images. --submit-only returns a resume record.',
  'timeline/previs: {project_id, actions:[[method,...arguments], ...]}. --preview skips PUT.',
  'films: every film with its state, without input',
  'project: {name, description} for a new film, or {key, revision, words} when the project of a film is gone',
  'review: {project_id} or {key}; one reservation: {project_id, reservation_id, session_ended:true}',
  'confirm: {project_id, steps:["step-ID"], words}. resume/finish: {project_id, reservation_id}. --once checks once.',
  'export: {project_id, preset}. --out FILE is required for edl and xml.',
  'download: {url:"/assets/..."} --out FILE.',
  'Work: --session NAME (or AIMOVIE_SESSION) --step ID, or --step none for work outside the plan',
  'match: {project_id, scenes:[{plan_scene_id, scene_id}], references:[{plan_reference_id, asset_id}]}',
  'storyboard-answer: {project_id, scene_id, version, approved, words}. no-references: {project_id, scene_id, words}',
  'intake: {project_id, answers:[{flow_step, scene:{scene_id}, answer:"skip|now|finished", extent, ...}], words}',
  'Plan: --plan-scene ID or --plan-reference ID when saving a scene or library item, or none for work outside the plan',
  'models: {project_id, kind}, both optional. Model of one result: the field of the operation, or --model ID',
  'Sound: --kind voice|music|sound_effects. --first-use-told after the director heard of the first use of a model',
  'Purpose: --for reference|frame|video|sound and --scene ID, when the operation does not say what the result is for',
  'Options: --base http://127.0.0.1:8001 --timeout 3600 --interval 3 --out FILE --offline (routes/schema)'
].join('\n');
const generationText = ['style', 'framing', 'lens', 'lighting', 'composition'];
const inputFields = {
  call: ['path', 'query', 'body', 'form'], job: ['path', 'query', 'body', 'form', 'save'],
  resume: ['reservation_id', 'result'], finish: ['reservation_id', 'result'],
  review: ['key', 'reservation_id', 'session_ended'], confirm: ['steps', 'words'], export: ['preset'],
  shot: ['scene_id', 'shot_id', 'name', 'shot_type', 'style', 'body'],
  clip: ['scene_id', 'shot_id', 'name', 'direction', 'continue_from', 'body'],
  regenerate: ['shot_id', 'body'], duplicate: ['shot_id', 'name'], breakdown: ['scene_id', 'indices'],
  link: ['scene_id', 'shot_id', 'asset_id', 'retention', 'remove'], overview: [],
  timeline: ['actions'], previs: ['actions'], sample: ['actions', 'frame'], capture: ['actions'],
  intake: ['answers', 'words'], match: ['scenes', 'references'], 'no-references': ['scene_id', 'words'],
  'storyboard-answer': ['scene_id', 'version', 'approved', 'words'],
  models: ['kind'], films: [], project: ['name', 'description', 'key', 'revision', 'words'],
  presets: ['section', 'angle', 'next_angle', 'used'], download: ['url'], routes: [], schema: [], health: [],
};
const options = Object.fromEntries(['input','json','project','base','out','timeout','interval','session','step','for','scene',
  'plan-scene','plan-reference','model','kind']
  .map(name => [name, {type:'string'}]));
for (const name of ['preview','submit-only','help','offline','once','first-use-told']) options[name] = {type:'boolean'};
const {values: flags, positionals: [command, operation, ...extra]} =
  parseArgs({options, allowPositionals:true});
const origin = new URL(flags.base || process.env.AIMOVIE_URL || 'http://127.0.0.1:8001');
const timeout = Number(flags.timeout ?? 3600);
const interval = Number(flags.interval ?? 3);
const secrets = [];
const routes = new Map();
let schemas;
let lastMutation;
let lastModel;
// The film that this command changes, with the state of its steps before the first change.
let work;

function check(condition, message) {
  if (!condition) throw Error(message);
}
function object(value) {
  return value && typeof value === 'object' && !Array.isArray(value);
}
function redact(key, value) {
  if (/^(auth_token|api_key|password|token|masked_value|authorization|credentials|secret)$/i.test(key)) return '[redacted]';
  if (typeof value === 'string' && /^https?:\/\//i.test(value) &&
      /[?&](?:[^=&]*signature|[^=&]*token|[^=&]*credential|[^=&]*api_key|sig|key)=/i.test(value)) return '[redacted URL]';
  return value;
}
function clean(text) {
  for (const secret of secrets) text = text.replaceAll(secret, '[redacted]');
  return text.replace(/https?:\/\/[^\s"'<>]+[?&](?:[^=&\s]*signature|[^=&\s]*token|[^=&\s]*credential|sig|key)=[^\s"'<>]+/gi, '[redacted URL]');
}
function print(result) {
  const text = typeof result === 'string' ? result : JSON.stringify(result, redact, 2);
  if (flags.out) fs.writeFileSync(flags.out, text, {flag:'wx'});
  else process.stdout.write(text + '\n');
}
function input() {
  check(!(flags.input && flags.json), 'Use one input source');
  const data = flags.input ? fs.readFileSync(flags.input === '-' ? 0 : flags.input, 'utf8') : flags.json;
  const args = data ? JSON.parse(data.replace(/^\uFEFF/, '')) : {};
  check(object(args), 'Expected a JSON object');
  if (flags.project) {
    check(!args.project_id || args.project_id === flags.project, 'Conflicting project IDs');
    args.project_id = flags.project;
  }
  return args;
}
function segment(value) {
  check(typeof value === 'string' && value && !/[/\\\x00-\x1f]/.test(value)
    && !['.','..'].includes(value), 'Invalid path parameter');
  return encodeURIComponent(value);
}
async function request(url, init = {}) {
  // The studio refuses changes from clients that do not name themselves.
  const headers = new Headers(init.headers);
  headers.set('X-AIMovie-Client', 'studio-cli');
  let response;
  try {
    response = await fetch(new URL(url, origin), {
      ...init, headers, redirect:'error', signal:AbortSignal.timeout(timeout * 1000)
    });
  } catch (error) {
    throw new journal.JournalError('studio.unavailable', 'The studio did not answer', {}, 1);
  }
  if (!response.ok) {
    const error = await response.text();
    throw new journal.JournalError('studio.request_failed', 'HTTP ' + response.status + ' ' + clean(error.slice(0,1500)), { status: response.status }, 1);
  }
  return response;
}
async function discover() {
  const spec = flags.offline ? require('../references/openapi.json') :
    await (await request('/openapi.json')).json();
  check(spec.info?.title === 'AI Movie Studio 2', 'Unexpected server');
  schemas = spec.components.schemas;
  for (const [url, methods] of Object.entries(spec.paths)) {
    for (const [method, def] of Object.entries(methods)) {
      const prefix = url.startsWith('/api/') ? '_api_' + url.split('/')[2] + '_' : url === '/health' ? '_health_get' : '__get';
      const name = def.operationId.split(prefix)[0];
      check(!routes.has(name), 'Duplicate operation ' + name);
      const content = def.requestBody?.content ?? {};
      const type = Object.keys(content)[0];
      const schema = content[type]?.schema;
      const body = schema?.$ref ? schemas[schema.$ref.split('/').pop()] : schema;
      routes.set(name, {method:method.toUpperCase(), url, type, body,
        parameters:def.parameters ?? [], description:def.description, id:def.operationId});
    }
  }
}
function route(name) {
  const value = routes.get(name);
  if (!value) refuse('operation.unclassified', 'Unknown operation. Use routes.', { operation: name });
  return value;
}
function describe(name) {
  const op = route(name);
  const definitions = {};
  function refs(value) {
    if (!object(value) && !Array.isArray(value)) return;
    if (value.$ref) {
      const key = value.$ref.split('/').pop();
      if (!definitions[key]) {
        definitions[key] = schemas[key];
        refs(definitions[key]);
      }
    }
    Object.values(value).forEach(refs);
  }
  refs(op);
  return {...op, definitions};
}
function validateFields(values, allowed, required = []) {
  for (const key of Object.keys(values)) check(allowed.includes(key), 'Unexpected field ' + key);
  for (const key of required) check(values[key] != null, 'Missing field ' + key);
}
const stepChecks = {
  create_scene: 'scene_saved', update_scene: 'scene_saved',
  create_shot: 'shot_saved', update_shot: 'shot_saved',
  create_asset: 'asset_image_saved', update_asset: 'asset_image_saved',
  save_generated_image: 'asset_image_saved', upload_asset: 'asset_image_saved', generate_image: 'asset_image_saved',
  generate_asset_sheet: 'asset_image_saved', generate_character_sheet: 'asset_image_saved',
  generate_turnaround_sheet: 'asset_image_saved',
  add_reference_asset: 'references_linked', remove_reference_asset: 'references_linked',
  update_reference_asset_retention: 'references_linked', sync_recipe_to_shots: 'references_linked',
  generate_shot_frame: 'frame_saved', generate_shot_variation: 'frame_saved',
  generate_shot_video: 'take_approved', generate_retake: 'take_approved', generate_long_take: 'take_approved',
  select_video_take: 'take_approved', start_audio_job: 'sound_saved',
  upload_audio_file: 'sound_saved', save_timeline: 'clips_in_edit', save_timeline_post: 'clips_in_edit',
};
const session = flags.session ?? process.env.AIMOVIE_SESSION;

function refuse(code, message, details = {}, exitCode = 2) {
  throw new journal.JournalError(code, message, details, exitCode);
}

// The link that says which object a step is about. Its scene alone does not.
const ownLink = {
  scene_saved: 'sceneId', establishing_frame_set: 'sceneId', shot_saved: 'shotId', frame_saved: 'shotId',
  take_approved: 'shotId', asset_image_saved: 'assetId', sound_saved: 'path',
};

function workCheck(name, body) {
  if (name === 'render_timeline') return 'export_matches';
  if (name === 'update_scene' && Object.hasOwn(body ?? {}, 'establishing_frame_path')) return 'establishing_frame_set';
  if (name === 'update_shot' && body?.frame_image_path) return 'frame_saved';
  if (name === 'update_shot' && Array.isArray(body?.assets)) return 'references_linked';
  return stepChecks[name];
}

function changedAssets(ids, body, before) {
  if (ids.assetId) return new Set([ids.assetId]);
  const list = (assets) => new Map((assets ?? []).map((asset) => [asset.asset_id, asset]));
  const old = list(before?.assets ?? before?.reference_assets);
  const next = list(body?.assets ?? before?.reference_assets);
  const all = [...new Set([...old.keys(), ...next.keys()])];
  const changed = all.filter((id) => !isDeepStrictEqual(old.get(id), next.get(id)));
  return new Set(changed.length ? changed : all);
}

function editClips(timeline) {
  return [...(timeline?.videoTracks ?? []), ...(timeline?.audioTracks ?? [])].flatMap((track) => track.clips ?? []);
}

function clipFits(links, clip) {
  return Boolean(links.path || links.shotId || links.takeId)
    && (!links.path || clip.sourceUrl === links.path)
    && (!links.shotId || clip.sourceId === links.shotId)
    && (!links.takeId || clip.sourceId === links.takeId || clip.takeId === links.takeId);
}

// The clips this save adds, changes, or removes. Without the earlier edit, all of them.
function changedClips(before, after) {
  const change = timelineChange(before, after);
  return [...change.before.clips, ...change.after.clips];
}

// Whether the work makes a new object or gives an existing one a result that it did not have.
function addsResult(data, name, criterion, body, before, assets) {
  if (!before || /^(?:create_|upload_|start_audio_job|generate_shot_variation)|_sheet$/.test(name)) return true;
  switch (criterion) {
    case 'frame_saved':
      return !before.frame_image_path;
    case 'establishing_frame_set':
      return !before.establishing_frame_path;
    case 'asset_image_saved':
      return !before.primary_image && (name !== 'update_asset' || Boolean(body?.primary_image));
    case 'take_approved':
      return !data?.shots?.find(({ id }) => id === before.id)?.approvedTakes?.length;
    case 'references_linked': {
      const linked = new Set((before.assets ?? before.reference_assets ?? []).map(({ asset_id: id }) => id));
      return [...assets].some((id) => !linked.has(id));
    }
    case 'clips_in_edit': {
      const existing = new Set(editClips(before).map(({ id }) => id));
      return editClips(body).some(({ id }) => !existing.has(id));
    }
    default:
      return false;
  }
}

function workStep(data, name, references, body, before) {
  const steps = journal.workingSteps(data);
  const pending = (step) => journal.outsidePlan(data, step);
  const requireApproved = (step) => {
    if (!pending(step)) return step;
    if (work?.usedAtStep) return null;
    refuse('plan.approval_needed', 'This work is part of a proposed plan change', { stepId: step.id });
  };
  if (flags.step && flags.step !== 'none') {
    const explicit = steps.find(({ id }) => id === flags.step);
    if (!explicit) refuse('step.not_found', 'The named step is missing', { stepId: flags.step });
    return requireApproved(explicit);
  }
  const criterion = workCheck(name, body);
  if (!criterion) return null;
  const matches = steps.filter(({ criterion: check }) => check.check === criterion);
  const ids = Object.fromEntries(references.map(({ type, id }) => [type === 'media' ? 'path' : type + 'Id', id]));
  // A variation of a shot is saved as a new shot.
  if (name === 'generate_shot_variation') delete ids.shotId;
  const settled = ({ status }) => ['done', 'skipped'].includes(status);
  const assets = criterion === 'references_linked' ? changedAssets(ids, body, before) : null;
  const forAsset = ({ assetId }) => !assetId || assets.has(assetId);
  const touched = criterion === 'clips_in_edit' ? changedClips(before, body) : [];
  const fitsAny = (links, clips) => clips.some((clip) => clipFits(links, clip));
  const edited = matches.filter(({ links = {} }) => fitsAny(links, touched));
  const own = matches.filter((step) => {
    const { links = {}, status } = step;
    if (criterion === 'export_matches') return !settled({ status });
    if (criterion === 'clips_in_edit') {
      if (edited.length) return edited.includes(step);
      return fitsAny(links, editClips(body)) && !(touched.length && settled(step));
    }
    if (criterion === 'references_linked') {
      const target = ids.shotId ? links.shotId === ids.shotId : links.sceneId === ids.sceneId && !links.shotId;
      return target && Boolean(ids.shotId ?? ids.sceneId) && forAsset(links);
    }
    const field = ownLink[criterion];
    return Boolean(ids[field]) && links[field] === ids[field];
  });
  // A step that names no object yet is waiting for new work, not for a change to something else.
  const adds = criterion !== 'export_matches' && addsResult(data, name, criterion, body, before, assets);
  const open = !adds ? [] : matches.filter((step) => !settled(step) && Object.entries(step.links ?? {}).every(([field, id]) =>
    field === 'sourceShotId' || (field === 'assetId' && assets ? assets.has(id) : ids[field] === id)));
  const planned = open.filter(({ links }) => Object.keys(links ?? {}).length);
  const unfinished = own.filter((step) => !settled(step));
  const approved = [unfinished, own, planned, open].map((group) => group.filter((step) => !pending(step)));
  const linkedProposal = work?.usedAtStep ? [] : [...new Set([...own, ...planned])];
  if (flags.step === 'none') {
    if (!approved.some(({ length }) => length) && linkedProposal.length) requireApproved(linkedProposal[0]);
    return null;
  }
  const available = approved.find(({ length }) => length) ?? linkedProposal;
  if (available.length > 1) {
    refuse('step.ambiguous', 'Several steps fit this action', { steps: available.map(({ id, action }) => ({ id, action })) });
  }
  return available.length ? requireApproved(available[0]) : null;
}

async function readProject(projectId) {
  const first = await call('get_project', { project_id: projectId });
  const second = await call('get_project', { project_id: projectId });
  return { projectId, name: first.name,
    createdAt: first.created_at && first.created_at === second.created_at ? first.created_at : null };
}

// The studio makes a folder for any project that its window or a script reads, also for a deleted one. Such a folder
// has no project file, so it is named by its ID and its date differs at each read, and it holds no work.
async function strayFolder({ projectId, name, createdAt }) {
  if (createdAt || name !== projectId) return false;
  const rows = await Promise.all(['scenes', 'shots', 'assets'].map(async (type) => {
    const value = await call('list_' + type, { project_id: projectId });
    return Array.isArray(value) ? value : value[type] ?? [];
  }));
  const { media, timeline } = await filmFiles(projectId);
  const { scene } = await call('get_previs_scene', { project_id: projectId });
  return !rows.flat().length && !media.length && !timeline && !scene;
}

// Work in a film whose project the studio no longer has starts with the project step.
function refuseGone(data, flowStep = 3) {
  const facts = goneFacts(data);
  const state = flow.filmState(facts);
  const missing = flow.missingSteps(state, Math.min(Math.max(flowStep, 4), 6));
  refuse('flow.step_missing', 'The studio no longer has the project of this film', { key: data.key, flowStep, scene: null,
    position: state.position, missing, nextMove: flow.nextMove(missing[0]), found: [] });
}

async function activeFilm(projectId, known, flowStep) {
  let project = known;
  try {
    project ??= await readProject(projectId);
  } catch (error) {
    const gone = error.details?.status === 404 && offlineJournal(projectId);
    if (!gone) throw error;
    refuseGone(gone, flowStep);
  }
  if (!project.createdAt) {
    const saved = journal.projects().filter((data) => data.projectId === projectId && data.createdAt);
    if (saved.length === 1 && await strayFolder(project)) refuseGone(saved[0], flowStep);
  }
  const data = journal.findFilm(project);
  if (!project.createdAt && !data) {
    refuse('project.identity_uncertain', 'The studio project has no stable creation date', { project, candidates: [] });
  }
  return { project, data };
}

const isGeneration = (name) => ['generation', 'longTake'].includes(operationClasses[name]);

// Where an operation takes its model, or null when the studio always uses the same one.
function modelField(name, op, query, body) {
  if (name === 'start_audio_job') return { owner: body, field: 'generator' };
  if (op.body?.properties?.model_id && object(body)) return { owner: body, field: 'model_id' };
  return op.parameters.some(({ name: field, in: place }) => field === 'model_id' && place === 'query')
    ? { owner: query, field: 'model_id' } : null;
}

function namedModel(place) {
  const own = place?.owner[place.field];
  check(!own || !flags.model || own === flags.model, 'The call and --model name different models');
  return own ?? flags.model;
}

// The film's model for exactly this kind of work, otherwise its main image or video model.
function filmModel(data, kind) {
  const find = (wanted) => data?.plan?.models?.[wanted] ?? data?.flow?.models?.find((entry) => entry.kind === wanted)?.modelId;
  return find(kind) ?? find(mainKind[kind]);
}

const describesImages = (data) => data?.flow?.models?.some(({ kind, modelId }) =>
  kind === 'image_description' && modelId === captionModel) ?? false;

// Chooses the model of a generation. There is no default: without a choice the director is asked.
async function workModel(name, kind, named, data) {
  const { engine, models } = await modelCatalogue();
  const fixed = fixedModels[name];
  const able = models.filter(({ modelId, kinds }) => kinds.includes(kind) && (!fixed || modelId === fixed));
  const modelId = named ?? filmModel(data, kind);
  if (!modelId) refuse('model.not_chosen', 'No model is chosen for this kind of work', { kind, models: able });
  const model = models.find((entry) => entry.modelId === modelId);
  if (!able.includes(model)) {
    const reason = !model ? 'unknown_to_studio' : fixed ? 'one_fixed_model'
      : kind === 'image_with_references' && !model.maxReferences ? 'no_reference_images' : 'other_kind_of_work';
    refuse('model.cannot_do', 'This model cannot do this work', { kind, modelId, reason, models: able });
  }
  if (operationClasses[name] === 'longTake' && model.needsConsent) {
    refuse('generation.paid_long_take', 'Use separate clips for this model', { model_id: modelId });
  }
  if (model.local) {
    if (engine !== 'running') refuse('engine.not_responding', 'The generation engine does not answer', { modelId });
    const { installed, confirmed, starter, install } = model;
    if (installed === 'no') refuse('model.not_installed', 'Files of this model are missing', { modelId, starter, install });
    if (!confirmed && !flags['first-use-told']) {
      refuse('model.first_use', 'This model has produced nothing on this computer yet. Tell the director first', { modelId });
    }
  }
  return { ...model, able };
}

const uploadFolders = { upload_audio_reference: 'audio_references', upload_foley_video: 'foley_videos' };
const deletedFrom = { delete_image: 'images', delete_video: 'videos', delete_audio_reference: 'audio_references' };

function storedFile(projectId, folder, file) {
  return ['/assets', ...[projectId, folder, ...file.split('/')].map(encodeURIComponent)].join('/');
}

function recordMedia(record) {
  return [record?.frame_image_path, record?.primary_image, ...Object.values(record?.angle_images ?? {}),
    ...(record?.video_takes ?? []).map(({ path: file }) => file)]
    .filter((file) => typeof file === 'string' && file.startsWith('/assets/'));
}

// Every file the studio keeps in the film's folder, and its edit.
async function filmFiles(projectId) {
  const list = async (name, field) => (await call(name, { project_id: projectId }))[field] ?? [];
  const [images, videos, sounds, voices, foley, renders, timeline] = await Promise.all([
    list('list_images', 'images'), list('list_videos', 'videos'), list('list_audio_files', 'files'),
    list('list_audio_references', 'files'), list('list_foley_videos', 'videos'), list('list_renders', 'renders'),
    call('get_timeline', { project_id: projectId }),
  ]);
  return {
    media: [...images.map(({ image_url: file }) => file), ...[...videos, ...renders].map(({ video_url: file }) => file),
      ...sounds.map(({ audio_url: file }) => file),
      ...voices.map(({ filename }) => storedFile(projectId, uploadFolders.upload_audio_reference, filename)),
      ...foley.map(({ filename }) => storedFile(projectId, uploadFolders.upload_foley_video, filename))],
    timeline: editClips(timeline).length ? timeline : null,
  };
}

// Everything the studio removes together with the named object.
async function deletionScope(name, projectId, args, objects) {
  const fields = { ...args.query, ...args.body, ...args.path };
  const rows = [];
  const media = [];
  if (deletedFrom[name]) media.push(storedFile(projectId, deletedFrom[name], fields.filename));
  if (name === 'delete_audio_file') {
    const { files = [] } = await call('list_audio_files', { project_id: projectId });
    media.push(...files.filter(({ filename }) => filename === fields.filename).map(({ audio_url: file }) => file));
  }
  if (name === 'delete_video_take') {
    const shot = await readFilmObject(projectId, { type: 'shot', id: fields.shot_id });
    media.push(...(shot?.video_takes ?? []).filter(({ id }) => id === fields.take_id).map(({ path: file }) => file));
  }
  const whole = ['delete_project', 'delete_all_scenes'].includes(name);
  if (whole || name === 'delete_scene') {
    const list = async (type) => {
      const value = await call('list_' + type + 's', { project_id: projectId });
      return (Array.isArray(value) ? value : value[type + 's'] ?? []).map((record) => ({ type, record }));
    };
    const [scenes, shots, assets] = await Promise.all([list('scene'), list('shot'),
      name === 'delete_project' ? list('asset') : []]);
    rows.push(...scenes.filter(({ record }) => whole || record.id === fields.scene_id),
      ...shots.filter(({ record }) => whole || record.scene_id === fields.scene_id), ...assets);
  } else {
    const target = objects.find(({ type }) => ['shot', 'asset'].includes(type));
    if (target && name !== 'delete_video_take') rows.push({ type: target.type, record: await readFilmObject(projectId, target) });
  }
  if (name === 'delete_project') {
    const files = await filmFiles(projectId);
    media.push(...files.media);
    if (files.timeline) rows.push({ type: 'edit', record: { ...files.timeline, id: projectId } });
  }
  media.push(...rows.flatMap(({ record }) => recordMedia(record)));
  const losses = rows.filter(({ record }) => record)
    .map(({ type, record }) => ({ type, id: record.id, sha256: journal.hashValue(record) }));
  for (const file of new Set(media)) losses.push({ type: 'media', id: file, sha256: await mediaHash(file) });
  return losses;
}

async function runsLocally(modelId) {
  const [drivers, comfyConfig] = await Promise.all([call('get_all_drivers'), call('get_comfy_config')]);
  return isFree(modelId, drivers, comfyConfig);
}

function actionObjects(name, projectId, args, startingShot) {
  const fields = { ...args.form, ...args.query, ...args.body, ...args.path };
  const references = [];
  const add = (type, id) => { if (typeof id === 'string' && id) references.push({ type, id }); };
  if (!startingShot) {
    add('take', fields.take_id);
    add('shot', fields.shot_id ?? fields.source_shot_id);
  }
  add('asset', fields.asset_id);
  add('scene', fields.scene_id);
  if (/timeline|^export_/.test(name)) add('edit', projectId);
  if (fields.filename) add('media', fields.filename);
  if (uploadFolders[name] && fields.file) add('media', storedFile(projectId, uploadFolders[name], path.basename(fields.file)));
  if (!references.length) add('project', projectId);
  return references;
}

function referenceTarget(name, references) {
  return stepChecks[name] === 'references_linked' ? references.find(({ type }) => type === 'scene' || type === 'shot') : undefined;
}

// The part of several shots that one operation changes, so that it can be restored.
async function shotsState(name, projectId, args) {
  if (!['sync_recipe_to_shots', 'reorder_shots'].includes(name)) return null;
  const value = await call('list_shots', { project_id: projectId });
  const shots = Array.isArray(value) ? value : value.shots ?? [];
  if (name === 'reorder_shots') return { shotIds: shots.map(({ id }) => id) };
  return { shots: shots.filter(({ scene_id: sceneId }) => sceneId === args.path?.scene_id)
    .map(({ id, assets }) => ({ id, assets: assets ?? [] })) };
}

function movedShots(before, order) {
  const next = [...order, ...before.filter((id) => !order.includes(id))];
  return before.filter((id, index) => next[index] !== id);
}

async function previousState(name, projectId, references, project) {
  if (!projectId) return undefined;
  if (name === 'save_timeline' || name === 'save_timeline_post') return call('get_timeline', { project_id: projectId });
  const target = referenceTarget(name, references) ?? references.find(({ type }) => ['shot', 'asset', 'scene'].includes(type));
  if (target) return readFilmObject(projectId, target);
  return references[0]?.type === 'project' ? project : undefined;
}

function assertAvailable(data, options, includeSession = false) {
  if (!data) return;
  const conflict = journal.findReservationConflict(data, options, { allowSameSession: !includeSession });
  if (conflict) {
    const { id, session, startedAt, stepId, objects } = conflict;
    refuse('reservation.conflict', 'A session is already working on this step or object',
      { reservation: { id, session, startedAt, stepId, objects } });
  }
}

function requireHeldJob(data, name, jobId, modelId) {
  const entry = data?.reservations?.find((reservation) => {
    const job = reservation.job;
    return job && (job.job_id === jobId || job.result?.job_id === jobId ||
      job.result?.sub_jobs?.some((part) => [part.job_id, part.sub_job_id].includes(jobId)));
  });
  if (!entry || !session || entry.session !== session || jobs[entry.operation]?.[0] !== name ||
    (modelId && entry.modelId && entry.modelId !== modelId)) {
    refuse('reservation.not_found', 'No matching job reservation for this session', {});
  }
  return entry;
}

// The studio rewrites a file in place, so equal content alone does not show that it is fresh.
async function mediaVersion(file) {
  const content = await mediaHash(file);
  if (!content) return null;
  const { headers } = await request(assetUrl(file), { method: 'HEAD' });
  return [content, headers.get('etag'), headers.get('last-modified')].join(' ');
}

function cancelUnsent(decision) {
  if (!decision?.reservation || decision.sent) return;
  const { step } = decision;
  journal.cancelReservation({ key: decision.key, reservationId: decision.reservation.id, session, ...decision.consented,
    step: step ? { status: step.status, obstacle: step.obstacle, skip: step.skip } : undefined });
}

// The studio names a file as it is on disk, so its name may hold characters that split a URL.
function assetUrl(file) {
  return new URL(file.replace(/[?#]|%(?![0-9a-f]{2})/gi, encodeURIComponent), origin);
}

async function mediaHash(file) {
  if (typeof file !== 'string' || !file.startsWith('/assets/')) return null;
  const url = assetUrl(file);
  if (!url.pathname.startsWith('/assets/')) return null;
  try {
    const response = await request(url);
    const hash = createHash('sha256');
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      hash.update(chunk);
    }
    return size ? hash.digest('hex') : null;
  } catch (error) {
    if (error.details?.status === 404) return null;
    throw error;
  }
}

// Every image that the studio adds to a frame: the scene's establishing frame, linked assets, and those in the call.
async function frameReferences(projectId, args, { startingShot, sceneId }) {
  const shotId = args.body?.shot_id;
  const shot = !startingShot && shotId ? await readFilmObject(projectId, { type: 'shot', id: shotId }) : null;
  const sceneKey = shot?.scene_id ?? sceneId;
  const scene = sceneKey ? await readFilmObject(projectId, { type: 'scene', id: sceneKey }) : null;
  let linked = shot?.assets ?? (startingShot ? scene?.reference_assets ?? [] : []);
  if (startingShot && scene?.defaults) {
    const ids = new Set(linked.map(({ asset_id }) => asset_id));
    for (const key of ['hero_cast_id', 'location_id', 'prop_id']) {
      const value = scene.defaults[key];
      if (typeof value === 'string' && !ids.has(value)) {
        linked = [...linked, { asset_id: value }];
        ids.add(value);
      }
    }
  }
  const images = await Promise.all(linked.map(async (entry) => {
    const asset = entry.asset_id && await readFilmObject(projectId, { type: 'asset', id: entry.asset_id });
    const image = asset?.primary_image ?? entry.image_path;
    check(image, 'A linked asset has no reference image: ' + (entry.asset_name ?? entry.asset_id));
    return image;
  }));
  return [...new Set([scene?.establishing_frame_path, ...images, ...(args.body?.reference_image_paths ?? [])].filter(Boolean))];
}

function checkReferences(references, { maxReferences: limit, able }) {
  if (references.length <= limit) return;
  refuse('generation.references_exceed_model', 'This model cannot use all of the shot references',
    { references, limit, models: able.filter((model) => model.maxReferences >= references.length).map(({ modelId }) => modelId) });
}

const videoJobs = ['generate_shot_video', 'generate_retake', 'generate_long_take'];

async function inspectRecipe(projectId, record, args) {
  if (!record.shot_id) return null;
  const explicit = args.body?.reference_image_paths ?? [];
  const requestedAddOns = args.body?.extra_params?.loras ?? [];
  const differences = [];
  const shot = await readFilmObject(projectId, { type: 'shot', id: record.shot_id });
  const scene = shot?.scene_id && await readFilmObject(projectId, { type: 'scene', id: shot.scene_id });
  const establishing = scene?.establishing_frame_path;
  if (videoJobs.includes(record.name)) {
    // A take keeps only its model and mode, so the rest is checked against the request.
    if (requestedAddOns.length) differences.push({ field: 'addOns', requested: requestedAddOns, saved: null });
    if (record.name === 'generate_shot_video' && establishing && args.body?.skip_continuity && !explicit.includes(establishing)) {
      differences.push({ field: 'references', missing: [establishing], saved: null });
    }
    return { recipeDifferences: differences };
  }
  if (!['generate_shot_frame', 'generate_shot_variation'].includes(record.name)) return null;
  const recipe = shot?.generation_recipe;
  if (!recipe) return null;
  const saved = jsonSafe({
    model: recipe.model_id,
    addOns: recipe.params?.loras ?? [],
    baseModel: recipe.params?.checkpoint_override ?? null,
    references: recipe.reference_paths ?? [],
  });
  if (saved.model !== record.model_id) differences.push({ field: 'model', requested: record.model_id, saved: saved.model });
  if (journal.hashValue(saved.addOns) !== journal.hashValue(requestedAddOns)) {
    differences.push({ field: 'addOns', requested: requestedAddOns, saved: saved.addOns });
  }
  const requestedBase = args.body?.extra_params?.checkpoint_override;
  if (requestedBase && requestedBase !== saved.baseModel) {
    differences.push({ field: 'baseModel', requested: requestedBase, saved: saved.baseModel });
  }
  // The studio uses the current library image of each linked asset.
  const linked = await Promise.all((shot.assets ?? []).map(async (item) =>
    (item.asset_id && (await readFilmObject(projectId, { type: 'asset', id: item.asset_id }))?.primary_image) || item.image_path));
  const expected = [record.name === 'generate_shot_frame' && establishing, ...linked, ...explicit].filter(Boolean);
  const missing = [...new Set(expected)].filter((ref) => !saved.references.includes(ref));
  if (missing.length) differences.push({ field: 'references', missing, saved: saved.references });
  return { recipe: saved, recipeDifferences: differences };
}

function takeRecipe(record, take, earlier) {
  const recipe = { model: take.model_id ?? null, mode: take.mode ?? null, addOns: null, references: null };
  const differences = [...(earlier?.recipeDifferences ?? [])];
  if (record.model_id && recipe.model !== record.model_id) {
    differences.push({ field: 'model', requested: record.model_id, saved: recipe.model });
  }
  return { recipe, recipeDifferences: differences };
}

// Changes to what is already there. A film started earlier accepts them before its steps are sorted out.
const edits = /^(?:update|delete|remove|reorder|select|cleanup)_/;

// The studio saves some file names as they are and some encoded for an address.
function readableName(value) {
  try {
    return decodeURIComponent(value).normalize('NFC');
  } catch {
    return value.normalize('NFC');
  }
}

// One form of a stored file's address, for comparing two of them.
function storedName(value) {
  const file = typeof value === 'string' && vaultPath(value);
  return file ? readableName(file) : null;
}

// `rows` are the shots of the journal, where ready material is recorded.
function clipShot(clip, shots, rows = []) {
  const file = storedName(clip.sourceUrl);
  const same = (value) => file !== null && storedName(value) === file;
  const ready = rows.find(({ readyMaterial }) => same(readyMaterial?.path))?.id;
  // Copies of a shot share its files, so the shot that the clip names comes first.
  return shots.find(({ id }) => id === clip.sourceId) ?? shots.find((shot) => shot.id === ready
    || [shot.frame_image_path, ...(shot.video_takes ?? []).map((take) => take.path)].some(same));
}

// The scenes that the result is for. Only the shared edit can concern several of them.
function workScenes(name, args, { studio: { shots }, journal: data }, before, sceneId, shotId) {
  if (/^save_timeline/.test(name)) {
    const existing = new Map(editClips(before).map((entry) => [entry.id, entry.sourceUrl]));
    const added = editClips(args.body).filter((entry) => existing.get(entry.id) !== entry.sourceUrl || !existing.has(entry.id));
    return [...new Set(added.map((entry) => clipShot(entry, shots, data?.shots)?.scene_id).filter(Boolean))];
  }
  const fields = { ...args.form, ...args.query, ...args.body, ...args.path };
  const id = shotId ?? fields.shot_id ?? fields.source_shot_id;
  const shot = id && (before?.id === id ? before : shots.find((entry) => entry.id === id));
  const own = sceneId ?? fields.scene_id ?? shot?.scene_id;
  check(!flags.scene || !own || flags.scene === own, 'This work already belongs to another scene');
  return [own ?? flags.scene].filter(Boolean);
}

// Handed-over material that no scene, shot, or edit uses may be deleted again before its step.
async function unusedMaterial(name, projectId, args, { journal: data, studio: { scenes, shots } }) {
  if (!/^delete_(?:asset|image|video|audio_file|audio_reference)$/.test(name)) return false;
  const targets = await deletionScope(name, projectId, args, actionObjects(name, projectId, args));
  const used = new Set();
  const chosen = data?.shots?.map(({ readyMaterial }) => readyMaterial?.path);
  JSON.stringify([scenes, shots, chosen, await call('get_timeline', { project_id: projectId })], (key, value) => {
    if (typeof value === 'string') used.add(value).add(readableName(value));
    return value;
  });
  const files = [...used].filter((value) => value.includes('/assets/'));
  return targets.every(({ type, id }) => type === 'media'
    ? !files.some((file) => file.includes(id) || file.includes(readableName(id))) : !used.has(id));
}

function refuseMissing({ facts, state }, flowStep, scene, missing) {
  const waits = ({ flowStep: number, scene: other }) => missing.some((entry) => entry.flowStep === number
    && entry.scene && flow.sameScene(entry.scene, other, state.planScenes));
  refuse('flow.step_missing', 'Earlier steps are not finished or skipped', { flowStep, scene: scene && flow.sceneName(scene),
    position: state.position, missing, nextMove: flow.nextMove(missing[0]), found: flow.foundWork(facts, state).filter(waits) });
}

// Refuses work that jumps ahead, before anything is sent. Returns its scene and the plan entry it is for.
async function checkOrder(name, args, { project, data }, { before, sceneId, shotId, record }) {
  const fields = { ...args.query, ...args.body };
  const rule = stepOf(name, { body: args.body, form: args.form, save: record?.save, purpose: flags.for,
    scene: flags.scene ?? sceneId ?? fields.scene_id ?? fields.shot_id, before });
  if (!rule || rule.flowStep === null) return {};
  if (!inFlow(data)) {
    work ??= { project };
    if (edits.test(name) && !bringsResult(name, before, args.body)) {
      const facts = { ...journal.journalFacts(data ?? {}), journal: data };
      journal.refuseMissing(facts, flow.missingSteps(flow.filmState(facts), 3), rule.flowStep);
      return {};
    }
    const { intake } = await readIntake(await readFacts(project, data));
    refuse('flow.intake_needed', 'This film was started earlier. Sort out its steps first', { intake });
  }
  if (rule.choices || rule.needsScene) {
    refuse('flow.purpose_unclear', 'Say what the result is for', rule);
  }
  if (!work?.state) work = { project, ...await readState(project, data) };
  if (rule.storing) {
    work.usedAtStep = rule.usedAtStep;
    return { planMatch: planEntry(name, args, record, work.facts) };
  }
  const { flowStep } = rule;
  const ids = workScenes(name, args, work.facts, before, sceneId, shotId);
  await requireOrder(flowStep, ids, () => unusedMaterial(name, project.projectId, args, work.facts));
  if (/^(?:create_scene|import_screenplay|upload_screenplay)$/.test(name)) work.addsScene = true;
  if (/_screenplay$/.test(name)) work.imports = true;
  if (name === 'delete_project') work.deletes = true;
  return { sceneId: ids.length === 1 && name !== 'delete_scene' ? ids[0] : undefined,
    planMatch: planEntry(name, args, record, work.facts) };
}

// Work of a step waits for the earlier steps of the film and of each scene it belongs to.
async function requireOrder(flowStep, ids, allowed = () => false) {
  const { state } = work;
  const scenes = ids.map((id) => state.scenes.find((scene) => scene.sceneId === id) ?? { sceneId: id });
  for (const scene of scenes.length ? scenes : [null]) {
    const missing = flow.missingSteps(state, flowStep, scene ?? undefined);
    // Its steps cannot be settled before the plan has the scene, so that is said first.
    if (scene?.inPlan === false && flowStep >= 7 && flowStep <= 9 && !missing.some((entry) => entry.flowStep < 6)) {
      refuse('plan.scene_outside', 'The approved plan does not have this scene', { scene: flow.sceneName(scene) });
    }
    if (missing.length && !await allowed()) refuseMissing(work, flowStep, scene, missing);
  }
}

// What a command saves: the kind of plan entry it may be, and its name.
function savedItem(name, { body, form }, save) {
  if (name === 'create_scene') return { kind: 'scene', name: body.name };
  if (name === 'create_asset') return { kind: 'reference', name: body.name };
  if (name === 'upload_asset') return { kind: 'reference', name: form.name };
  const item = name === 'save_generated_image' ? body : name === 'generate_image' ? save : null;
  return item && !item.asset_id ? { kind: 'reference', name: item.name } : null;
}

function chosenEntry(facts, kind, chosen) {
  const { rows, id: planId } = flow.planLinks[kind];
  const entry = facts.journal.plan?.[rows]?.find(({ id }) => id === chosen);
  const reason = !entry ? 'not_in_plan' : flow.freeEntries(facts, kind).includes(entry) ? null : 'already_linked';
  if (reason) refuse('plan.match_refused', 'This plan entry cannot be used', { reason, [planId]: chosen });
  return entry;
}

// Finds the plan entry for what this command is about to save, so that an unclear one stops it first.
function planEntry(name, args, record, facts) {
  const item = savedItem(name, args, record?.save);
  for (const kind of Object.keys(flow.planLinks)) {
    check(!flags['plan-' + kind] || item?.kind === kind, 'This operation saves no new ' + (kind === 'scene' ? 'scene' : 'library item'));
  }
  if (!item) return undefined;
  const { kind } = item;
  const chosen = flags['plan-' + kind];
  if (chosen && chosen !== 'none') return { kind, entryId: chosenEntry(facts, kind, chosen).id };
  if (!facts.journal.plan?.[flow.planLinks[kind].rows]) return undefined;
  const candidates = chosen ? [] : flow.freeEntries(facts, kind).filter((entry) => entry.name === item.name);
  if (candidates.length > 1) {
    refuse('plan.ambiguous_match', 'Several plan entries have this name',
      { candidates: candidates.map(({ id, name: planned }) => ({ id, name: planned })) });
  }
  const { reference_assets: references = [], defaults } = args.body ?? {};
  if (kind === 'scene' && !candidates.length
    && (references?.length || ['hero_cast_id', 'location_id', 'prop_id'].some((field) => defaults?.[field]))) {
    refuse('plan.scene_outside', 'A scene outside the approved plan is saved without references', { scene: { name: item.name } });
  }
  return { kind, entryId: candidates[0]?.id ?? null, ...(chosen ? { apart: true } : {}) };
}

// The link to record once the scene or library item exists, and the field that names it in the result.
function planMatch({ kind, entryId, apart }, savedId) {
  const { rows, link, id: planId } = flow.planLinks[kind];
  return { apart, links: entryId ? { [rows]: [{ [planId]: entryId, [link]: savedId }] } : {},
    shown: { [kind === 'scene' ? 'planScene' : 'planReference']: entryId } };
}

// The scenes are saved already, so another session that writes the journal must not make the import look like a
// failure. Links that cannot be saved now are set by the next review.
async function linkImported(project, data, facts) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return { facts, revision: saveMatches(data, facts.matched).revision };
    } catch (error) {
      if (!['journal.stale_revision', 'journal.locked'].includes(error.code)) throw error;
      data = journal.findFilm(project);
      facts = await readFacts(project, data);
      if (attempt === 3 || error.code === 'journal.locked') return { facts, revision: journal.findFilm(project).revision };
    }
  }
}

// Where the film stands after this command, for its result.
async function flowResult() {
  const { project, state: before, usedAtStep, addsScene, imports, deletes } = work;
  const unknown = { position: null, nextMove: null, finished: [] };
  const data = journal.findFilm(project);
  if (!inFlow(data)) return unknown;
  const extra = {
    ...(usedAtStep ? { usedAtStep } : {}),
    ...(addsScene ? { coveredBySkips: [...new Set((data.flow.skips ?? []).filter(({ extent, flowStep }) =>
      extent === 'film' && flowStep > 6).map(({ flowStep }) => flowStep))].sort((a, b) => a - b) } : {}),
  };
  try {
    let facts = deletes ? goneFacts(data) : await readFacts(project, data);
    if (imports) {
      const linked = await linkImported(project, data, facts);
      facts = linked.facts;
      extra.unmatched = facts.matched.unmatched.filter(({ type }) => type === 'scene');
      extra.revision = linked.revision;
    }
    const state = flow.filmState(facts);
    const { recheck: sceneRecheck } = flow.storyboardEvidence(facts, state);
    return { position: state.position, nextMove: flow.nextMove(state.position),
      finished: before ? flow.finishedSteps(before, state) : [],
      ...(sceneRecheck.length ? { sceneRecheck } : {}), ...extra };
  } catch (error) {
    // The change itself is saved, so an unreadable position must not look like a failure.
    if (!error.code?.startsWith('studio.')) throw error;
    return { ...unknown, ...extra };
  }
}

async function printWork(result) {
  print(work && object(result) ? { ...result, ...await flowResult() } : result);
}

// What each storyboard command makes, for its flow step.
const storyboardWork = { shot: 'generate_shot_frame', regenerate: 'generate_shot_frame', clip: 'generate_shot_video',
  duplicate: 'create_shot', breakdown: 'create_shot', link: 'add_reference_asset' };

// The step whose work needs a project, for a refusal that comes before the work itself is judged.
function stepNeeding(name, { body, form }) {
  const { flowStep, usedAtStep } = stepOf(name, { body, form, purpose: flags.for, scene: flags.scene }) ?? {};
  return flowStep ?? usedAtStep ?? 3;
}

// The studio would save work that names no project in a project called "default".
function refuseWithoutFilm(name, { body, form }) {
  if (stepOf(name, { body, form, purpose: flags.for, scene: flags.scene })?.flowStep === null) return null;
  const facts = { ...journal.journalFacts({}), journal: null };
  journal.refuseMissing(facts, flow.missingSteps(flow.filmState(facts), 4), stepNeeding(name, { body, form }),
    'This work names no film. Name its project, or create one first');
}

async function guard(name, op, args, named, { startingShot = false, assetToSave, sceneId, shotId, continuation, outsidePlan = false, record } = {}) {
  const base = operationClasses[name] ?? 'unknown';
  if (base === 'unknown') refuse('operation.unclassified', 'This operation has no policy', { operation: name });
  if (base === 'read') return null;
  if (base === 'export') refuse('operation.use_export', 'Use export for this operation', { operation: name });
  if (base === 'studioWide') {
    if (name.startsWith('delete_') || [true, 'true', '1', 1, 'on', 'yes', 'y', 't'].includes(args.query?.overwrite)) {
      refuse('operation.unclassified', 'Make this change in studio settings', { doInStudio: true, operation: name });
    }
    return null;
  }

  const generation = ['generation', 'longTake'].includes(base);
  const projectId = args.project_id ?? args.path?.project_id ?? args.query?.project_id
    ?? args.body?.project_id ?? args.form?.project_id;
  if (base === 'jobCheck' && !projectId) {
    refuse('reservation.not_found', 'A job check needs its film and reservation');
  }
  if (!projectId) return refuseWithoutFilm(name, args);
  const { project, data } = await activeFilm(projectId, undefined, stepNeeding(name, args));
  if (base === 'jobCheck') {
    const entry = requireHeldJob(data, name, args.path?.job_id, args.query?.model_id);
    if (entry.operation === 'generate_long_take') {
      const [drivers, config] = await Promise.all([call('get_all_drivers'), call('get_comfy_config')]);
      if (!isFree(entry.modelId, drivers, config)) {
        refuse('generation.paid_long_take', 'This long-take model is no longer local', { model_id: entry.modelId });
      }
    }
    return { project, data, key: data.key, entry, reservation: entry, jobCheck: true, before: undefined };
  }
  const objects = actionObjects(name, projectId, { ...args, query: { ...args.query,
    ...(sceneId ? { scene_id: sceneId } : {}), ...(shotId ? { shot_id: shotId } : {}) } }, startingShot);
  if (assetToSave) objects.unshift({ type: 'asset', id: assetToSave });
  const upload = uploadFolders[name] && objects.find(({ type }) => type === 'media');
  const before = upload ? await mediaHash(upload.id) && { id: upload.id, file: upload.id }
    : startingShot || /^(?:create_|upload_)/.test(name) ? undefined
    : await previousState(name, projectId, objects, project);
  const place = await checkOrder(name, args, { project, data }, { before, sceneId, shotId, record });
  const step = outsidePlan ? null : workStep(data, name, objects, args.body, before);
  let model;
  if (generation) {
    const references = name === 'generate_shot_frame' ? await frameReferences(projectId, args, { startingShot, sceneId })
      : name === 'generate_image' ? args.body ?? [] : [];
    const kind = kindOfWork(name, { references, sound: flags.kind });
    check(kind, 'Say what the sound is with --kind voice, music, or sound_effects');
    model = await workModel(name, kind, named, data);
    if (name === 'generate_shot_frame') checkReferences(references, model);
  }
  const modelId = model?.modelId;
  if (continuation) {
    assertAvailable(data, { session, objects: [{ type: 'shot', id: continuation }] });
  }
  const policy = classify(name, before, args.body ?? args.query);
  if (assetToSave && before?.primary_image) {
    policy.losses.push({ type: 'media', id: before.primary_image, value: before.primary_image });
  }
  const target = objects[0];
  const losses = await Promise.all(policy.losses.map(async ({ type, id, value }) => {
    if (typeof value === 'string' && value.startsWith('/assets/')) {
      return { type: 'media', id: value, sha256: await mediaHash(value) };
    }
    return { type, id, sha256: journal.hashValue(value) };
  }));
  let affected = objects;
  if (base === 'loss') {
    losses.push(...await deletionScope(name, projectId, args, objects));
    if (name === 'delete_project' || !losses.length) losses.push({ ...target, sha256: journal.hashValue(before ?? target) });
    affected = [...objects, ...losses.map(({ type, id }) => ({ type, id })),
      ...(name === 'delete_project' ? (data?.reservations ?? []).flatMap((entry) => entry.objects) : [])]
      .filter((item, index, all) => all.findIndex(({ type, id }) => type === item.type && id === item.id) === index);
  }
  const described = captionedOperations.has(name) && describesImages(data);
  const remoteCaption = described && !await runsLocally(captionModel);
  const kind = remoteCaption || model?.needsConsent ? 'paid' : losses.length ? 'loss' : undefined;
  const count = kind === 'paid' && name === 'generate_camera_angles' ? Math.max(1, args.body?.angles?.length ?? 0)
    : kind === 'paid' && name === 'generate_turnaround_sheet' ? 4 : 1;
  const request = { key: data?.key, ...project, kind, modelId: remoteCaption ? captionModel : modelId, stepId: step?.id ?? null,
    object: target, objects: affected, operation: name, loses: losses, session, count,
    ...(kind === 'paid' ? { cost: remoteCaption || model.local ? 'not_proven_free' : 'cloud' } : {}) };
  if (!kind && !generation) {
    const several = await shotsState(name, projectId, args);
    const changed = several?.shots?.map(({ id }) => id) ?? (several ? movedShots(several.shotIds, args.body) : []);
    assertAvailable(data, { ...request, objects: [...affected, ...changed.map((id) => ({ type: 'shot', id }))] });
    return { project, data, step, before, objects, several, described, ...place };
  }
  if (!data) {
    journal.requireConsent({ consents: [] }, request);
    if (!session) refuse('reservation.session_required', 'Choose a session name', { suggested: 'session-' + randomUUID() });
    const created = journal.save({ revision: 0, source: 'studio', note: 'Linked the current film',
      changes: { name: project.name, projectId, createdAt: project.createdAt } });
    request.key = created.key;
  }
  const reserved = journal.reserve(request);
  return { project, data, step, before, objects, ...place, modelId, described, continuation, consented: { object: target, count },
    key: reserved.key, reservation: reserved.reservation };
}

function jsonSafe(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value, redact));
}

function shallowChange(before, after, requested = {}) {
  if (!object(before) || !object(after)) return { before: before ?? null, after: after ?? null };
  const previous = {};
  const next = {};
  for (const field of new Set([...Object.keys(before), ...Object.keys(after), ...Object.keys(requested)])) {
    if (['created_at', 'updated_at', 'id'].includes(field)) continue;
    if (journal.hashValue(before[field]) === journal.hashValue(after[field]) && !Object.hasOwn(requested, field)) continue;
    previous[field] = before[field] ?? null;
    next[field] = after[field] ?? null;
  }
  return { before: previous, after: next };
}

function timelineChange(before, after) {
  function clips(timeline) {
    return [...(timeline?.videoTracks ?? []), ...(timeline?.audioTracks ?? [])].flatMap((track) =>
      (track.clips ?? []).map((clip) => ({ trackId: track.id, ...clip })));
  }
  const previous = new Map(clips(before).map((clip) => [clip.id, clip]));
  const next = new Map(clips(after).map((clip) => [clip.id, clip]));
  const changed = [...new Set([...previous.keys(), ...next.keys()])].filter((id) =>
    journal.hashValue(previous.get(id)) !== journal.hashValue(next.get(id)));
  const settings = shallowChange(
    { format: before?.format, fps: before?.fps }, { format: after?.format, fps: after?.fps },
  );
  return {
    before: { ...settings.before, clips: changed.flatMap((id) => previous.has(id) ? [previous.get(id)] : []) },
    after: { ...settings.after, clips: changed.flatMap((id) => next.has(id) ? [next.get(id)] : []) },
  };
}

function writeTarget(name, decision, result) {
  if (result?.id) {
    if (/^(create_scene|create_shot|create_asset|save_generated_image|upload_asset)$/.test(name)) {
      const type = name === 'save_generated_image' || name === 'upload_asset' ? 'asset' : name.slice(7);
      return { type, id: result.id };
    }
  }
  if (name === 'select_video_take' || name === 'delete_video_take') {
    return decision.objects.find(({ type }) => type === 'shot') ?? decision.objects[0];
  }
  return referenceTarget(name, decision.objects) ?? decision.objects[0];
}

function readFilmObject(projectId, target) {
  if (!target) return Promise.resolve(undefined);
  if (target.type === 'edit') return call('get_timeline', { project_id: projectId });
  if (!['project', 'shot', 'asset', 'scene'].includes(target.type)) return Promise.resolve(undefined);
  return call('get_' + target.type, { project_id: projectId,
    ...(target.type === 'project' ? {} : { path: { [target.type + '_id']: target.id } }),
  }).catch((error) => {
    if (error.details?.status === 404) return null;
    throw error;
  });
}

async function stepSnapshot(projectId, step, read = (target) => readFilmObject(projectId, target), hash = mediaHash) {
  const links = step.links ?? {};
  const shot = links.shotId && await read({ type: 'shot', id: links.shotId });
  const sceneId = links.sceneId ?? shot?.scene_id;
  const scene = sceneId && await read({ type: 'scene', id: sceneId });
  const asset = links.assetId && await read({ type: 'asset', id: links.assetId });
  const take = shot?.video_takes?.find(({ id }) => id === links.takeId);
  const previousShot = links.sourceShotId && await read({ type: 'shot', id: links.sourceShotId });
  const earlierTake = previousShot?.video_takes?.find(({ selected }) => selected);
  const references = shot?.assets ?? scene?.reference_assets ?? [];
  const assets = await Promise.all([...new Set(references.map(({ asset_id }) => asset_id).filter(Boolean))]
    .map((id) => read({ type: 'asset', id })));
  const timeline = ['export_matches', 'clips_in_edit'].includes(step.criterion.check)
    ? await read({ type: 'edit', id: projectId }) : undefined;
  const clipIds = step.criterion.check === 'clips_in_edit'
    ? editClips(timeline).filter((clip) => clipFits(links, clip)).map(({ id }) => id) : undefined;
  let approvedTakes;
  if (step.criterion.check === 'export_matches') {
    const report = await inspectEdit({ project_id: projectId });
    approvedTakes = report.approvedTakes;
  }
  const files = new Set([links.path, shot?.frame_image_path, scene?.establishing_frame_path,
    asset?.primary_image, take?.path, earlierTake?.path, ...references.map((ref) => ref.image_path),
    ...assets.map((entry) => entry?.primary_image), ...(approvedTakes ?? []).map((entry) => entry.path)].filter(Boolean));
  const fileHashes = Object.fromEntries(await Promise.all([...files].map(async (file) => [file, await hash(file)])));
  return { shot, scene, asset, take, earlierTake, references, fileHashes, assets: assets.filter(Boolean), timeline, clipIds, approvedTakes };
}

function confirmationFailure(step, snapshot, data, words) {
  const { shot, scene, asset, take, fileHashes, timeline } = snapshot;
  const links = step.links ?? {};
  const readable = (file) => Boolean(file && fileHashes[file]);
  let confirmed = false;
  switch (step.criterion.check) {
    case 'scene_saved':
      confirmed = Boolean(scene);
      break;
    case 'shot_saved':
      confirmed = Boolean(shot);
      break;
    case 'asset_image_saved':
      confirmed = readable(asset?.primary_image) && (!links.path || links.path === asset.primary_image);
      break;
    case 'references_linked': {
      const references = snapshot.references ?? [];
      const ids = new Set(references.map(({ asset_id }) => asset_id));
      const paths = new Map(snapshot.assets.map(({ id, primary_image }) => [id, primary_image]));
      confirmed = references.length > 0 && (!links.assetId || ids.has(links.assetId))
        && references.every((reference) => readable(paths.get(reference.asset_id) ?? reference.image_path));
      break;
    }
    case 'establishing_frame_set':
      confirmed = readable(scene?.establishing_frame_path) && (!links.path || links.path === scene.establishing_frame_path);
      break;
    case 'frame_saved':
      confirmed = readable(shot?.frame_image_path) && (!links.path || links.path === shot.frame_image_path);
      break;
    case 'take_approved':
      if (take && !data?.shots?.find(({ id }) => id === links.shotId)?.approvedTakes?.some(({ takeId }) => takeId === take.id)) {
        return 'step.approval_missing';
      }
      confirmed = readable(take?.path) && (!links.path || links.path === take.path);
      break;
    case 'sound_saved':
      confirmed = readable(links.path);
      break;
    case 'clips_in_edit': {
      confirmed = editClips(timeline).some((clip) => clipFits(links, clip));
      break;
    }
    case 'export_matches':
      confirmed = readable(links.path) && Boolean(step.fingerprint)
        && journal.compareFingerprints(step.fingerprint, journal.buildFingerprint(step, snapshot)).length === 0;
      break;
    case 'director_confirmed':
      if (typeof words !== 'string' || !words.trim()) return 'step.approval_missing';
      confirmed = !links.path || readable(links.path);
      break;
  }
  return confirmed ? null : 'step.not_confirmed';
}

async function confirmSteps(args) {
  check(args.project_id && Array.isArray(args.steps) && args.steps.length
    && args.steps.every((id) => typeof id === 'string' && id) &&
    new Set(args.steps).size === args.steps.length, 'Provide project_id and distinct step IDs');
  const { project, data } = await activeFilm(args.project_id);
  work = { project };
  const steps = journal.workingSteps(data);
  const failures = [];
  const results = [];
  for (const id of args.steps) {
    const step = steps.find((entry) => entry.id === id);
    if (!step) {
      failures.push({ id, code: 'step.not_found' });
      continue;
    }
    if (journal.outsidePlan(data, step)) {
      failures.push({ id, code: 'plan.approval_needed' });
      continue;
    }
    if (data.reservations?.some(({ stepId }) => stepId === id)) {
      failures.push({ id, code: 'step.not_confirmed' });
      continue;
    }
    try {
      const snapshot = await stepSnapshot(project.projectId, step);
      const code = confirmationFailure(step, snapshot, data, args.words);
      if (code) failures.push({ id, code });
      else results.push({ step, snapshot, words: args.words });
    } catch (error) {
      if (error.code !== 'studio.unavailable' && error.code !== 'studio.request_failed') throw error;
      failures.push({ id, code: error.code });
    }
  }
  const recorded = results.length
    ? journal.confirmJournalSteps({ key: data.key, revision: data.revision, results })
    : { key: data?.key ?? null, revision: data?.revision ?? null, steps: [], next: journal.nextStep(data?.plan) };
  if (failures.length) {
    const [{ code }] = failures;
    refuse(code, 'Some steps could not be confirmed', { ...recorded, failures },
      code.startsWith('studio.') ? 1 : 2);
  }
  return recorded;
}

function cachedReader(projectId) {
  const cache = new Map();
  return (object) => {
    const key = object.type + ':' + object.id;
    if (!cache.has(key)) cache.set(key, readFilmObject(projectId, object));
    return cache.get(key);
  };
}

async function doneSnapshots(projectId, data, read) {
  const finished = journal.workingSteps(data).filter(({ status, fingerprint }) => status === 'done' && fingerprint);
  return Object.fromEntries(await Promise.all(finished.map(async (step) =>
    [step.id, await stepSnapshot(projectId, step, read)])));
}

async function recordMutation(name, args, decision, result) {
  if (!decision || decision.jobCheck || !decision.project) return;
  if (['failed', 'partial_failure', 'error'].includes((result?.generation ?? result)?.status)) return;
  const { project, data, step, reservation } = decision;
  const projectId = project.projectId;
  const target = writeTarget(name, decision, result);
  const read = cachedReader(projectId);
  try {
    let after = result;
    if (name !== 'delete_project' && target && !name.startsWith('delete_')) {
      after = await read(target) ?? result;
    } else if (name.startsWith('delete_')) {
      if (target && target.type !== 'project') await read(target);
      after = null;
    }
    const before = /^(?:create_|upload_)/.test(name) ? null : decision.before;
    const change = {
      operation: name, object: target,
      ...(decision.several ? { before: decision.several, after: await shotsState(name, projectId, args) }
        : target?.type === 'edit' ? timelineChange(before, after) : shallowChange(before, after, args.body)),
    };
    const links = target && ['scene', 'shot', 'asset', 'take'].includes(target.type)
      ? { [target.type + 'Id']: target.id } : {};
    if (name === 'upload_audio_file' && (result?.audio_url || result?.url)) links.path = result.audio_url ?? result.url;
    const snapshots = await doneSnapshots(projectId, data, read);
    let confirmed = false;
    let snapshot;
    if (step) {
      const linked = { ...step, links: { ...step.links, ...links } };
      snapshot = { ...await stepSnapshot(projectId, linked, read), awaitsDescription: decision.described };
      confirmed = !name.startsWith('delete_') && !confirmationFailure(linked, snapshot, data);
    }
    const match = decision.planMatch && target?.id ? planMatch(decision.planMatch, target.id) : null;
    const recorded = journal.recordStudioChange({
      ...project, key: decision.key ?? data?.key, ...jsonSafe(change), stepId: step?.id,
      links, confirmed, snapshot, snapshots, shot: target?.type === 'shot' ? after : undefined,
      session, reservationId: reservation?.id,
      sceneId: name === 'create_scene' ? target?.id : decision.sceneId, planMatch: match,
    });
    lastMutation = { outcome: 'done', result, change: jsonSafe(change), ...recorded, ...match?.shown };
  } catch (error) {
    if (error.code === 'studio.unavailable' || error.code === 'studio.request_failed') {
      refuse('journal.not_recorded', 'The studio accepted the change but it could not be verified or recorded. Check the film before retrying.',
        { operation: name, object: target }, 1);
    }
    refuse('journal.not_recorded', 'The studio made the change but the journal could not record it. Check the film before retrying.',
      { operation: name, object: target, reason: error.code }, 1);
  }
}

function printable(result) {
  return lastMutation?.outcome === 'in_progress' ? lastMutation : lastMutation ? { ...lastMutation, result } : result;
}

// Reading the scenes of a project that does not exist would make its folder, so each project is asked for first.
const askedProjects = new Map();
async function requireProject(projectId, flowStep) {
  if (!projectId) return;
  if (!askedProjects.has(projectId)) {
    askedProjects.set(projectId, call('get_project', { project_id: projectId }).catch((error) => {
      const gone = error.details?.status === 404 && offlineJournal(projectId);
      if (!gone) throw error;
      return refuseGone(gone, flowStep);
    }));
  }
  await askedProjects.get(projectId);
}

async function call(name, args = {}, internal = {}) {
  const baseClass = operationClasses[name];
  if (!baseClass) refuse('operation.unclassified', 'This operation has no policy', { operation: name });
  if (baseClass === 'export' && !internal.skipGuard) refuse('operation.use_export', 'Use export for this operation', { operation: name });
  if (baseClass === 'studioWide' && name.startsWith('delete_')) {
    refuse('operation.unclassified', 'Make this change in studio settings', { doInStudio: true, operation: name });
  }
  if (name === 'generate_tts') {
    refuse('operation.unclassified', 'This speech could not be resumed or saved. Use the audio job',
      { operation: name, useInstead: 'start_audio_job' });
  }
  if (name === 'generate_camera_angles' && !internal.record) {
    refuse('operation.unclassified', 'Angles belong to a shot, which only the job command knows. Use job with body.shot_id',
      { operation: name, useInstead: 'job' });
  }
  if (name === 'create_project' && !internal.skipGuard) {
    refuse('operation.unclassified', 'Use the project command, which also starts the journal of the film',
      { operation: name, useInstead: 'project' });
  }
  const op = route(name);
  validateFields(args,['path','query','body','form','project_id']);
  const params = {...args.path};
  const query = {...args.query};
  let body = structuredClone(args.body);
  const form = {...args.form};
  const fields = op.body?.properties;
  const pathParams = op.parameters.filter(p => p.in === 'path');
  const queryParams = op.parameters.filter(p => p.in === 'query');
  if (name === 'generate_image' && query.reference_image_paths) {
    check(body === undefined, 'Provide image references only once');
    body = query.reference_image_paths;
    delete query.reference_image_paths;
  }
  if (args.project_id) {
    const target = pathParams.some(p => p.name === 'project_id') ? params :
      queryParams.some(p => p.name === 'project_id') ? query :
      fields?.project_id && op.type === 'multipart/form-data' ? form :
      fields?.project_id ? (body ??= {}) : null;
    if (target) {
      check(!target.project_id || target.project_id === args.project_id, 'Conflicting project IDs');
      target.project_id = args.project_id;
    }
  }
  validateFields(params, pathParams.map(p=>p.name), pathParams.map(p=>p.name));
  validateFields(query, queryParams.map(p=>p.name), queryParams.filter(p=>p.required).map(p=>p.name));
  const place = isGeneration(name) ? modelField(name, op, query, body) : null;
  const named = isGeneration(name) ? namedModel(place) : undefined;
  let url = op.url.replace(/\{(\w+)\}/g, (_, key) => {
    const value = params[key];
    if (key === 'filename' && /^(get_waveform|get_video_thumbnails|delete_image|delete_video)$/.test(name))
      return value.split('/').map(segment).join('/');
    return segment(value);
  });
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value == null) continue;
    if (key === 'filename' || key === 'project_id') segment(value);
    search.set(key, typeof value === 'object' ? JSON.stringify(value) : String(value));
  }
  const init = {method:op.method};
  if (op.type === 'multipart/form-data') {
    check(body === undefined, 'Use form for multipart');
    validateFields(form, Object.keys(fields), op.body.required);
    const data = new FormData();
    for (const [key, value] of Object.entries(form)) {
      if (key === 'file') data.set(key, await fs.openAsBlob(value), path.basename(value));
      else data.set(key, String(value));
    }
    init.body = data;
  } else {
    check(!Object.keys(form).length, 'Unexpected form');
    if (op.type === 'application/json') {
      if (name !== 'generate_image') check(body !== undefined, 'Missing body');
      if (fields) {
        check(object(body), 'Expected object body');
        validateFields(body, Object.keys(fields), op.body.required);
      }
      if (op.body.type === 'array' && body !== undefined) check(Array.isArray(body), 'Expected array body');
      if (body !== undefined) {
        if (name === 'save_api_key' && body.value) secrets.push(body.value);
        if (name === 'save_comfy_config') {
          const previous = await rawConfig();
          body = {...previous, ...body};
          delete body.models_dir_auto_detected;
          if (body.auth_token) secrets.push(body.auth_token);
        }
        init.headers = {'Content-Type':'application/json'};
        init.body = JSON.stringify(body);
      }
    } else check(body === undefined, 'Unexpected body');
  }
  for (const data of [params, query, body, form]) {
    if (data?.project_id) segment(data.project_id);
    if (data?.asset_id) segment(data.asset_id);
  }
  if (body?.clip_name) segment(body.clip_name);
  if (body?.reference_audio_filename) segment(body.reference_audio_filename);
  if (body?.input_video_filename) segment(body.input_video_filename);
  if (query.filename) segment(query.filename);
  if (name === 'get_comfy_config') {
    const {auth_token, ...config} = await rawConfig();
    return {...config, has_auth_token:!!auth_token};
  }
  const normalized = { ...args, path: params, query, body, form };
  const decision = internal.skipGuard ? null : internal.permit ?? await guard(name, op, normalized, named, internal);
  internal.onDecision?.(decision);
  if (internal.preflight) return decision;
  const modelId = decision?.modelId;
  lastModel = modelId;
  if (place && modelId) {
    place.owner[place.field] = modelId;
    if (place.owner === query) search.set(place.field, modelId);
    else init.body = JSON.stringify(body);
  }
  if (decision?.jobCheck && decision.reservation.modelId && queryParams.some(({ name }) => name === 'model_id')) {
    search.set('model_id', decision.reservation.modelId);
  }
  if (search.size) url += '?' + search;
  if (baseClass === 'read' && name !== 'get_project') await requireProject(params.project_id ?? query.project_id);
  let res;
  let result;
  if (decision) decision.sent = true;
  // The studio would describe the image by itself, so without a model for that it is stored in separate steps.
  const plain = decision && captionedOperations.has(name) && !decision.described;
  try {
    if (plain) result = await storeUndescribed(args.project_id ?? decision.project.projectId, body ?? form);
    else res = await request(url, init);
  } catch (error) {
    if (decision?.reservation && !decision.jobCheck) {
      if (error.details?.status >= 400 && error.details.status < 500) {
        journal.finishReservation({ key: decision.key, reservationId: decision.reservation.id, session, finding: 'failed' });
      } else {
        const holder = { key: decision.key, entry: decision.reservation };
        uncertainJob(holder, null, 'The studio’s answer was lost');
      }
    }
    throw error;
  }
  try {
    if (!plain) result = res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text();
  } catch (error) {
    if (decision?.reservation && !decision.jobCheck) {
      uncertainJob({ key: decision.key, entry: decision.reservation }, null, 'The submission response was incomplete');
    }
    throw error;
  }
  let running = false;
  if (decision?.reservation && !decision.jobCheck) {
    const job = result?.generation ?? result;
    if (job?.job_id && !['failed', 'error'].includes(job.status)) {
      running = true;
      journal.attachJob({
        key: decision.key, reservationId: decision.reservation.id, session, sceneId: decision.sceneId,
        job: { ...internal.record, name, project_id: decision.project.projectId, model_id: modelId,
          shot_id: job?.shot_id ?? result?.shot?.id ?? internal.record?.shot_id ??
            body?.shot_id ?? query?.shot_id, result: job },
      });
    } else if (isGeneration(name) && jobs[name] && !['failed', 'error'].includes(job?.status)) {
      uncertainJob({ key: decision.key, entry: decision.reservation }, null, 'The studio returned no job ID');
    } else if (['failed', 'error'].includes(job?.status)) {
      journal.finishReservation({
        key: decision.key, reservationId: decision.reservation.id, session, finding: 'failed',
      });
    }
  }
  if (['failed','partial_failure','error'].includes(result?.status)) process.exitCode = 1;
  if (!running) await recordMutation(name, normalized, decision, result);
  if (running && command === 'call' && !internal.record) {
    const holder = { key: decision.key, data: journal.read(decision.key), entry: decision.reservation };
    lastMutation = pendingJob(holder, { name, model_id: modelId, result });
  }
  return result;
}
async function rawConfig() {
  return (await request('/api/settings/comfy-config')).json();
}

const jobs = {
  generate_image: ['check_status'],
  generate_asset_sheet: ['check_status'],
  generate_character_sheet: ['check_status'],
  generate_turnaround_sheet: ['check_status'],
  analyze_character: ['check_analysis_status'],
  generate_shot_frame: ['check_generation_status'],
  generate_shot_variation: ['check_generation_status'],
  generate_camera_angles: ['check_angles_status'],
  generate_shot_video: ['check_video_status'],
  generate_retake: ['check_video_status'],
  generate_long_take: ['check_long_take_status'],
  render_video: ['check_render_status'],
  start_audio_job: ['get_audio_job_status'],
  render_timeline: ['get_render_status']
};
function failureReason({ error_message: detail, error, message, sub_jobs: parts = [], status }) {
  const failed = parts.find((part) => part.status !== 'completed');
  const reason = detail || error || message || (failed && failureReason(failed));
  if (!reason) return null;
  return clean((typeof reason === 'string' ? reason : JSON.stringify(reason)).slice(0, 1500));
}

function refusedGeneration(result, modelId) {
  const reason = failureReason(result);
  refuse('generation.failed', 'The studio reported a failed generation.', { modelId: modelId ?? null, reason, saved: null }, 1);
}

async function submit(name, args, permit) {
  check(jobs[name], 'Use call for this operation');
  const {save,...requestArgs} = args;
  const project_id = args.project_id || args.path?.project_id || args.body?.project_id || args.query?.project_id;
  const shot_id = args.body?.shot_id || args.query?.shot_id;
  const model_id = args.body?.generator || args.body?.model_id || args.query?.model_id;
  const record = {name, project_id, shot_id, model_id, save, prompt:args.query?.prompt || args.body?.prompt,
    asset_id:args.body?.asset_id, angles:args.body?.angles, plan_reference:flags['plan-reference']};
  if (project_id) await requireProject(project_id, stepNeeding(name, args));
  else refuseWithoutFilm(name, args);
  if (['generate_shot_video','generate_retake','generate_long_take','generate_shot_variation',
       'generate_asset_sheet','generate_turnaround_sheet','generate_character_sheet','analyze_character',
       'start_audio_job','render_timeline'].includes(name)) check(project_id, 'Provide project_id');
  if (name === 'generate_camera_angles' && args.body?.method === '3d_camera')
    throw Error('3d_camera requires 3d_camera_multiview.json and a persistent camera driver. Use qwen_multiangle.');
  if (name === 'generate_shot_frame' || name === 'generate_camera_angles') {
    check(project_id && shot_id, 'Provide project_id and body.shot_id');
    const shot = await call('get_shot', {project_id, path:{shot_id}});
    if (name === 'generate_camera_angles') {
      args.body.source_image_path ??= shot.frame_image_path;
      delete args.body.shot_id;
    }
  }
  if (save) {
    check(name==='generate_image' && project_id && save.name, 'Use save only for generate_image with project_id and name');
    validateFields(save,['name','asset_type','description','asset_id']);
    if (save.asset_id) await call('get_asset',{project_id,path:{asset_id:save.asset_id}});
  }
  if (name === 'generate_image' && save?.asset_type && save.asset_type!=='location' && args.query?.prompt) {
    requestArgs.query = {...args.query, prompt:args.query.prompt+', pure white background, isolated on white, no background'};
  }
  let decision;
  const response = await call(name, requestArgs, { permit, shotId: name === 'generate_camera_angles' ? shot_id : undefined, assetToSave: save?.asset_id, record,
    onDecision: (value) => {
      decision = value;
      if (value?.modelId) record.model_id = value.modelId;
      // Saved together with the job, so that a later session still knows the source.
      if (value?.continuation) record.source_shot_id = value.continuation;
    } });
  record.result = response.generation ?? response;
  if (response.shot) record.shot_id = response.shot.id;
  if (record.result.status === 'failed') {
    refusedGeneration(record.result, decision.modelId);
  }
  if (!record.result.job_id) {
    uncertainJob({ key: decision.key, entry: decision.reservation }, null, 'The studio returned no job ID');
  }
  const holder = { key: decision.key, data: journal.read(decision.key), entry: decision.reservation };
  const look = await inspectRecipe(project_id, record, args);
  if (look) record.look = look;
  // Waiting may be interrupted, so what is known now is saved first.
  const result = updateJob(holder, record);
  if (flags['submit-only']) {
    return { ...pendingJob(holder, record), ...result };
  }
  return resumeJob({ project_id, reservation_id: decision.reservation.id }, record);
}
function reservationView(entry) {
  const { id, session, startedAt, stepId, objects } = entry;
  return { id, session, startedAt, stepId, objects };
}

function pendingJob(holder, record, outcome = 'in_progress', saved) {
  return {
    outcome, result: saved ?? journal.cleanJobRecord(record), key: holder.key, ...record?.look,
    revision: journal.read(holder.key).revision,
    step: holder.entry.stepId ? { id: holder.entry.stepId, status: outcome === 'in_progress' ? 'in_progress'
      : journal.workingSteps(holder.data).find(({ id }) => id === holder.entry.stepId)?.status } : null,
    reservation: reservationView(holder.entry), recheck: [], outsidePlan: Boolean(holder.data.plan && !holder.entry.stepId),
  };
}

async function savedJobResult(projectId, entry) {
  const record = entry.job;
  const shotId = record?.shot_id ?? entry.objects.find(({ type }) => type === 'shot')?.id;
  if (shotId) {
    const shot = await readFilmObject(projectId, { type: 'shot', id: shotId });
    return { frame: shot?.frame_image_path ?? null, angles: shot?.angle_images ?? {}, takes: shot?.video_takes ?? [] };
  }
  if (entry.operation === 'start_audio_job') {
    return call('list_audio_files', { project_id: projectId });
  }
  const asset = entry.objects.find(({ type }) => type === 'asset');
  return asset ? readFilmObject(projectId, asset) : null;
}

async function jobHolder(input) {
  const { project_id, reservation_id } = input;
  check(project_id, 'Provide project_id to continue a job');
  const { project, data } = await activeFilm(project_id);
  const jobId = input.result?.job_id;
  const entry = data?.reservations?.find((item) => reservation_id ? item.id === reservation_id
    : jobId && item.job?.result?.job_id === jobId);
  if (!entry) {
    const prior = data?.generations?.find((generation) =>
      reservation_id ? generation.reservationId === reservation_id : generation.id === jobId);
    if (prior?.status === 'completed') return { finished: { outcome: 'done', result: prior.saved ?? null,
      key: data.key, revision: data.revision, recheck: [], step: null, outsidePlan: false } };
    refuse('reservation.not_found', 'This film has no matching reserved job');
  }
  return { project, data, key: data.key, entry };
}

// Generated library images are saved as assets; other results are files, shots, or takes.
function libraryAsset(saved) {
  return Array.isArray(saved) && saved[0]?.primary_image ? saved[0].id : undefined;
}

function updateJob(holder, record, { outcome, saved, reason, filePath, confirmation, effects, match, elsewhere } = {}) {
  const { key, entry } = holder;
  const rowId = record?.result?.job_id ?? entry.id;
  const job = journal.cleanJobRecord(record ?? {});
  return journal.changeJournal({ key }, entry.operation, (data, history, at) => {
    const live = data.reservations?.find(({ id }) => id === entry.id);
    if (!live || live.session !== session) refuse('reservation.not_found', 'The job is no longer reserved by this session');
    const steps = journal.workingSteps(data);
    const step = steps.find(({ id }) => id === live.stepId);
    const discoveredShot = record?.shot_id;
    if (discoveredShot && !live.objects.some(({ type, id }) => type === 'shot' && id === discoveredShot)) {
      live.objects.push({ type: 'shot', id: discoveredShot });
    }
    const status = outcome === 'done' ? 'completed' : outcome === 'unknown' ? 'unknown'
      : outcome === 'failed' ? 'failed' : 'processing';
    const previous = data.generations.find(({ id }) => id === rowId);
    const look = record?.look ?? (previous?.recipeDifferences
      ? { recipe: previous.recipe, recipeDifferences: previous.recipeDifferences } : null);
    const stored = jsonSafe(saved);
    const row = { id: rowId, reservationId: live.id, type: live.operation, status,
      modelId: live.modelId, ...(elsewhere ? { elsewhere } : {}), ...look, ...(stored === undefined ? {} : { saved: stored }) };
    if (previous) Object.assign(previous, row);
    else data.generations.push(row);
    if (step) {
      if (discoveredShot) step.links = { ...step.links, shotId: discoveredShot };
      if (filePath) step.links = { ...step.links, path: filePath };
      if (saved?.takeId) step.links = { ...step.links, takeId: saved.takeId };
      if (libraryAsset(saved)) step.links = { ...step.links, assetId: libraryAsset(saved) };
      if (videoJobs.includes(live.operation)) {
        const { sourceShotId, ...links } = step.links ?? {};
        step.links = record?.source_shot_id ? { ...links, sourceShotId: record.source_shot_id } : links;
      }
    }
    const recheck = effects ? journal.reopenChanged(data, history, { ...effects, step }, at) : [];
    if (step) {
      if (confirmation && outcome === 'done') journal.markConfirmed(step, confirmation, at);
      else step.status = outcome === 'unknown' ? 'unknown_result' : outcome === 'done' ? 'needs_recheck'
        : outcome === 'failed' ? 'todo' : 'in_progress';
    }
    history.source = 'studio';
    history.note = 'Recorded generation progress';
    history.outcome = outcome ?? 'in_progress';
    history.reservation = { ...reservationView(live), operation: live.operation, modelId: live.modelId };
    if (reason) history.reason = reason;
    if (effects?.shot) journal.recordShot(data, effects.shot, step);
    if (effects?.change) Object.assign(history, jsonSafe(effects.change), { operation: live.operation });
    else if (stored !== undefined) history.after = stored;
    if (look?.recipe) history.recipe = look.recipe;
    if (step) history.stepId = step.id;
    if (outcome === 'done' || outcome === 'failed') {
      data.reservations = data.reservations.filter(({ id }) => id !== live.id);
      if (outcome === 'failed' && data.consents?.some(({ id, kind }) => id === live.consentId && kind === 'paid')) {
        history.retryRequired = true;
      }
    } else if (job.result?.job_id) {
      live.job = job;
    }
    journal.recordPlanMatch(data, history, match);
    if (outcome === 'done') data.verifiedAt = at;
    return { step: step ? { id: step.id, status: step.status } : null, outsidePlan: journal.outsidePlan(data, step),
      recheck, ...match?.shown, ...(effects?.change ? { change: jsonSafe(effects.change) } : {}), ...look, next: undefined };
  }, { requireRevision: false });
}

function missingJob(value) {
  return typeof value === 'string' && /job.*not found|not found.*job/i.test(value);
}

function uncertainJob(holder, record, reason) {
  updateJob(holder, record, { outcome: 'unknown', reason });
  refuse('generation.unknown_result', 'The studio could not confirm the job result. Check saved results before trying again.',
    { reservation: reservationView(holder.entry) }, 3);
}

function failedJob(holder, record, code, reason, saved, effects) {
  updateJob(holder, record, { outcome: 'failed', reason, saved, effects });
  refuse(code, code === 'generation.no_file' ? 'The job finished without a saved file.' : 'The studio reported a failed generation.',
    { modelId: holder.entry.modelId ?? null, reason, saved: saved ?? null, ...(holder.entry.operation === 'start_audio_job' ? { useReadySoundFile: true } : {}) }, 1);
}

function jobTarget({ name, shot_id, asset_id, save }) {
  if (shot_id) return { type: 'shot', id: shot_id };
  const id = name === 'generate_image' ? save?.asset_id : asset_id;
  return id ? { type: 'asset', id } : null;
}

async function jobEffects(projectId, holder, record, { target, before, saved, read }) {
  const created = libraryAsset(saved);
  const object = target ?? (created ? { type: 'asset', id: created } : holder.entry.objects[0]);
  const after = target ? await read(target) : saved;
  return {
    change: { operation: record.name, object, ...(target ? shallowChange(before, after) : { before: null, after }) },
    snapshots: await doneSnapshots(projectId, holder.data, read),
    ...(target?.type === 'shot' && after ? { shot: after } : {}),
  };
}

async function readState(project, data) {
  const facts = await readFacts(project, data);
  return { facts, state: flow.filmState(facts) };
}

// The steps before a job is collected. Collecting never waits for them.
async function stateNow(project, data) {
  if (!inFlow(data)) return {};
  try {
    return await readState(project, data);
  } catch (error) {
    if (!error.code?.startsWith('studio.')) throw error;
    return {};
  }
}

// The plan entry of a generated library image. The finished work is saved even if the entry is no longer free.
async function savedMatch(project, record, saved) {
  if (record.name !== 'generate_image' || !record.save || record.save.asset_id || saved?.length !== 1 || !work.facts) return null;
  const { data } = await activeFilm(project.projectId, project);
  if (!data?.plan?.references) return null;
  const facts = { ...work.facts, journal: data };
  const { plan_reference: chosen, save: { name } } = record;
  const free = flow.freeEntries(facts, 'reference').filter((entry) => chosen ? entry.id === chosen : entry.name === name);
  return planMatch({ kind: 'reference', entryId: free.length === 1 ? free[0].id : null,
    ...(chosen === 'none' ? { apart: true } : {}) }, saved[0].id);
}

async function resumeJob(input, immediate, finishOnly = false) {
  const holder = await jobHolder(input);
  if (holder.finished) return holder.finished;
  const { entry, project } = holder;
  work ??= { project, ...await stateNow(project, holder.data) };
  let record = immediate ?? entry.job;
  if (!record?.result?.job_id || entry.session !== session) {
    return pendingJob(holder, record ?? {}, 'not_checked', await savedJobResult(project.projectId, entry));
  }
  const { name, project_id, model_id } = record;
  if (name === 'render_timeline') {
    const intent = entry.export ?? exportIntent('film', await inspectEdit({ project_id }));
    return finishRender(holder, record, intent, flags.once || finishOnly);
  }
  const [status] = jobs[name] ?? [];
  check(status, 'No status operation for this job');
  const query = route(status).parameters.some((parameter) => parameter.name === 'model_id') && model_id
    ? { model_id } : {};
  const terminal = ['completed', 'failed', 'partial_failure', 'cancelled', 'error'];
  const pending = record.result.sub_jobs?.map((part) => ({ ...part, job_id: part.job_id ?? part.sub_job_id }))
    ?? [{ ...record.result }];
  const target = jobTarget(record);
  const before = target && await readFilmObject(project_id, target);
  const deadline = Date.now() + timeout * 1000;
  let checked = false;
  for (const part of pending) {
    // The studio saves a video during a status check, and names a saved sound only there.
    const unread = () => part.status === 'completed' && !part.persisted
      && (name === 'generate_shot_video' || (name === 'start_audio_job' && !part.audio_url));
    while (!terminal.includes(part.status) || unread()) {
      if (checked && (flags.once || finishOnly || Date.now() >= deadline)) break;
      if (checked) await sleep(Math.min(interval * 1000, Math.max(0, deadline - Date.now())));
      let data;
      try {
        data = await call(status, { path: { job_id: part.job_id }, query, project_id });
      } catch (error) {
        if (error.code === 'generation.paid_long_take') {
          return pendingJob(holder, record, 'not_checked', await savedJobResult(project.projectId, entry));
        }
        if (missingJob(error.message) || error.details?.status === 404) uncertainJob(holder, record, 'Job not found');
        if (error.code === 'studio.unavailable' || error.details?.status >= 500) {
          return pendingJob(holder, record);
        }
        throw error;
      }
      checked = true;
      if (missingJob(data?.error ?? data?.error_message ?? data?.message)) uncertainJob(holder, record, 'Job not found');
      Object.assign(part, data);
      if (data.status === 'completed') part.persisted = true;
    }
  }
  if (record.result.sub_jobs) {
    const complete = pending.every((part) => terminal.includes(part.status));
    record = { ...record, result: { ...record.result, sub_jobs: pending,
      status: complete ? (pending.every((part) => part.status === 'completed') ? 'completed' : 'partial_failure')
        : 'processing' } };
  } else record = { ...record, result: pending[0] };
  if (!terminal.includes(record.result.status)) {
    updateJob(holder, record);
    return pendingJob(holder, record);
  }
  const statusValue = record.result.status;
  if (!['completed', 'partial_failure'].includes(statusValue)) {
    failedJob(holder, record, 'generation.failed', failureReason(record.result));
  }
  let saved;
  try {
    record = await materialize(record);
    saved = record.saved;
  } catch (error) {
    if (error.code === 'generation.no_file') failedJob(holder, record, 'generation.no_file', error.message);
    throw error;
  }
  if (saved && videoJobs.includes(name)) {
    record.look = takeRecipe(record, saved, holder.data.generations?.find(({ id }) => id === record.result.job_id) ?? record.look);
  }
  const read = cachedReader(project.projectId);
  const effects = saved ? await jobEffects(project.projectId, holder, record, { target, before, saved, read }) : undefined;
  if (statusValue === 'partial_failure') {
    failedJob(holder, record, 'generation.failed', ['Some parts did not finish', failureReason(record.result)].filter(Boolean).join(': '), saved, effects);
  }
  const filePath = saved?.path ?? saved?.frame_image_path ?? saved?.[0]?.primary_image;
  let confirmation;
  const current = journal.workingSteps(holder.data)
    .find(({ id }) => id === holder.entry.stepId);
  if (current) {
    const step = { ...current, links: { ...current.links } };
    if (record.shot_id) step.links.shotId = record.shot_id;
    if (filePath) step.links.path = filePath;
    if (saved?.takeId) step.links.takeId = saved.takeId;
    if (libraryAsset(saved)) step.links.assetId = libraryAsset(saved);
    if (record.source_shot_id) step.links.sourceShotId = record.source_shot_id;
    else if (videoJobs.includes(name)) delete step.links.sourceShotId;
    const snapshot = { ...await stepSnapshot(project.projectId, step, read), awaitsDescription: Boolean(libraryAsset(saved)) && describesImages(holder.data) };
    if (effects) effects.snapshot = snapshot;
    if (!confirmationFailure(step, snapshot, holder.data)) confirmation = snapshot;
  }
  // Only an engine on this computer shows that the model works here. An unknown address shows nothing,
  // and must not keep the finished result out of the journal.
  const elsewhere = !runsHere(await rawConfig().catch(() => ({})));
  const result = updateJob(holder, record, { outcome: 'done', saved, filePath, confirmation, effects, elsewhere,
    match: await savedMatch(project, record, saved) });
  process.exitCode = 0;
  const confirmedModel = elsewhere ? null : await confirmHere(entry, record.result.job_id);
  return { outcome: 'done', result: saved, ...result, ...(confirmedModel ? { confirmedModel } : {}) };
}

// Writes the setup record after the journal, so the two locks are never held together. If this fails, the row in the
// journal still confirms the model. Returns the model only when this result is its first one here.
async function confirmHere({ modelId, operation: name }, rowId) {
  try {
    const { local } = (await modelCatalogue()).models.find((model) => model.modelId === modelId) ?? {};
    if (!local) return null;
    const others = journal.projects().flatMap(({ generations }) => generations ?? []).filter(({ id }) => id !== rowId);
    const known = confirmedHere(readRecord(journal.folder), others).has(modelId);
    await updateRecord((record) => { confirmModel(record, modelId, name, new Date().toISOString()); }, journal.folder);
    return known ? null : modelId;
  } catch (error) {
    process.stderr.write(JSON.stringify({ warning: 'The setup record was not updated', reason: error.code ?? error.message }) + '\n');
    return null;
  }
}

async function saveToLibrary(write, project_id, body) {
  const { data } = await activeFilm(project_id);
  if (describesImages(data) && await runsLocally(captionModel)) return write('save_generated_image', { project_id, body });
  return storeUndescribed(project_id, body);
}

// Stores a library image in steps that start no description of it.
async function storeUndescribed(project_id, body) {
  const write = (name, args) => call(name, args, { skipGuard: true });
  const { image_url, name, asset_type = 'character', description, prompt, asset_id } = body;
  const file = body.file ? await write('upload_image', { project_id, form: { file: body.file } })
    : await write('save_image_from_url', { project_id, query: { image_url } });
  const id = asset_id ?? (await write('create_asset', { project_id,
    body: { project_id, name, type: asset_type, description: description ?? prompt } })).id;
  try {
    return await write('update_asset', { project_id, path: { asset_id: id }, body: { primary_image: file.image_url,
      thumbnail: file.image_url, status: 'ready', ...(prompt ? { generation_prompt: prompt } : {}) } });
  } catch (error) {
    // Without its image the new item would take the place of the one that a retry makes.
    if (!asset_id) {
      await write('delete_asset', { project_id, path: { asset_id: id } })
        .catch(() => { error.details = { ...error.details, emptyItem: id }; });
    }
    throw error;
  }
}

async function finishedTake(project_id, shot_id, result) {
  const shot = await call('get_shot', { project_id, path: { shot_id } });
  const take = shot.video_takes?.find((item) =>
    (result.take_id && item.id === result.take_id) || (result.video_url && item.path === result.video_url));
  return take ? storedTake(take) : null;
}

// When the studio cannot download a finished video, the take keeps the provider's address, which expires.
async function storedTake(take) {
  if (/^https?:\/\//i.test(take.path ?? '')) {
    const { path: url, ...rest } = take;
    return { ...rest, takeId: take.id, url, temporary: true };
  }
  return await mediaHash(take.path) ? { ...take, takeId: take.id } : null;
}

async function materialize(record) {
  const {name,project_id,shot_id,result,save} = record;
  check(jobs[name] && result?.job_id, 'Expected job record');
  const write = (operation, args) => call(operation, args, { skipGuard: true });
  const need = (condition, message) => {
    if (!condition) refuse('generation.no_file', message, {}, 1);
  };
  if (record.saved) return record;
  const images = result.image_urls ?? [];
  if (name === 'generate_camera_angles' && result.sub_jobs) {
    const shot = await call('get_shot',{project_id,path:{shot_id}});
    const angle_images = {...shot.angle_images};
    let count = 0;
    for (const sub of result.sub_jobs) {
      if (sub.status !== 'completed' || !sub.image_urls?.[0]) continue;
      const saved = await write('save_image_from_url',{project_id,query:{image_url:sub.image_urls[0]}});
      angle_images[sub.angle] = saved.image_url;
      count++;
    }
    if (count) record.saved = await write('update_shot',{project_id,path:{shot_id},body:{angle_images}});
    need(count > 0, 'No generated angle was saved');
    return record;
  }
  if (result.status !== 'completed') {
    process.exitCode = 1;
    if (name === 'generate_long_take' && result.status === 'partial_failure') {
      const take = await finishedTake(project_id, shot_id, result);
      if (take) record.saved = take;
    }
    return record;
  }
  if (name === 'analyze_character') {
    const description = result.metadata?.description;
    need(description, 'No description was produced');
    record.saved = await write('update_asset',{project_id,path:{asset_id:record.asset_id},body:{description}});
  }
  if (['generate_shot_video','generate_retake','generate_long_take'].includes(name)) {
    const take = await finishedTake(project_id, shot_id, result);
    need(take, 'Video finished but the take file was missing');
    record.saved = take;
  }
  if (name === 'generate_shot_frame' || name === 'generate_shot_variation') {
    need(images.length, 'No generated frame');
    const saved = await write('save_image_from_url',{project_id,query:{image_url:images[0]}});
    record.saved = await write('update_shot',{project_id,path:{shot_id},
      body:{frame_image_path:saved.image_url,status:'frame_generated'}});
  } else if (name.endsWith('_sheet') || save) {
    need(images.length, 'No generated images');
    const original = record.asset_id && await call('get_asset',{project_id,path:{asset_id:record.asset_id}});
    const info = save ?? {name:original.name + ' - ' + name, asset_type:original.type, description:original.description};
    record.saved = [];
    check(!info.asset_id || images.length===1, 'Choose one image for an existing asset');
    for (const [index,image_url] of images.entries()) {
      const label = images.length === 1 ? info.name : info.name + ' ' + (index + 1);
      record.saved.push(await saveToLibrary(write, project_id, {prompt:record.prompt,...info,name:label,image_url}));
    }
    if (original) await write('update_asset',{project_id,path:{asset_id:record.asset_id},
      body:{character_sheet_path:record.saved[0].primary_image}});
  }
  if (name === 'start_audio_job') {
    need(result.audio_url && await mediaHash(result.audio_url), 'No sound file was saved');
    record.saved = { path: result.audio_url };
  }
  if (name === 'render_video') {
    need(result.video_url, 'No video file was returned');
    record.saved = { path: result.video_url };
  }
  if (name === 'generate_image' && !save) {
    need(images.length, 'No generated image');
    record.saved = [];
    for (const image_url of images) {
      const file = await write('save_image_from_url', { project_id, query: { image_url } });
      need(file.image_url && await mediaHash(file.image_url), 'No image file was saved');
      record.saved.push({ path: file.image_url });
    }
  }
  return record;
}
// Whether a file can be read, without reading it whole.
async function readableFile(file) {
  if (typeof file !== 'string' || !file.startsWith('/assets/')) return null;
  try {
    const { headers } = await request(assetUrl(file), { method: 'HEAD' });
    return headers.get('content-length') === '0' ? null : true;
  } catch (error) {
    if (error.details?.status === 404) return null;
    throw error;
  }
}

// The studio reads its files from a disk, so it is not asked for hundreds of them at once.
async function readFiles(files, read) {
  const waiting = [...files];
  const found = {};
  await Promise.all(Array.from({ length: 16 }, async () => {
    for (let file; (file = waiting.pop());) found[file] = await read(file);
  }));
  return found;
}

// Everything the rules of the flow need to know about a film, read from the studio once.
async function readFacts(project, data) {
  const list = async (type) => {
    const value = await call('list_' + type, { project_id: project.projectId });
    return Array.isArray(value) ? value : value[type] ?? [];
  };
  const [scenes, shots, assets] = await Promise.all(['scenes', 'shots', 'assets'].map(list));
  const frames = new Set(shots.filter(({ hidden }) => !hidden).map((shot) => shot.frame_image_path).filter(Boolean));
  const others = new Set([...shots.flatMap((shot) => (shot.video_takes ?? []).map(({ path: file }) => file)),
    ...assets.map(({ primary_image: file }) => file), ...(data?.shots ?? []).map(({ readyMaterial }) => readyMaterial?.path)]
    .filter((file) => file && !frames.has(file)));
  const files = { ...await readFiles(others, readableFile), ...await readFiles(frames, mediaHash) };
  const facts = { setup: readRecord(journal.folder), journal: data,
    studio: { project: { id: project.projectId, createdAt: project.createdAt }, scenes, shots, assets, files } };
  // Work made in the studio's window counts at once, although only some commands save its link.
  const apart = (data?.history ?? []).filter(({ planMatch: match }) => match === 'none').map(({ object: target }) => target?.id);
  const matched = flow.matchByName(facts, new Set(apart));
  if (matched.scenes.length || matched.references.length) {
    facts.journal = structuredClone(data);
    journal.linkEntries(facts.journal.plan, matched);
  }
  return { ...facts, matched };
}

function saveMatches(data, { scenes, references }) {
  if (!scenes.length && !references.length) return data;
  journal.linkPlan({ key: data.key, revision: data.revision, scenes, references });
  return journal.read(data.key);
}

// Answers from the facts instead of asking the studio again.
function factsReader(projectId, { studio }) {
  const rows = { scene: studio.scenes, shot: studio.shots, asset: studio.assets };
  const other = cachedReader(projectId);
  const hashes = new Map(Object.entries(studio.files).filter(([, value]) => value !== true));
  return {
    read: async (target) => rows[target.type] ? rows[target.type].find(({ id }) => id === target.id) ?? null : other(target),
    async hash(file) {
      if (!hashes.has(file)) hashes.set(file, mediaHash(file));
      return hashes.get(file);
    },
  };
}

const chosenModels = (data) => [...Object.entries(data?.plan?.models ?? {}).map(([kind, modelId]) => ({ kind, modelId })),
  ...(data?.flow?.models ?? []).map(({ kind, modelId }) => ({ kind, modelId }))];

// The main models of the film and those for other kinds of work, each with what is known about it here.
async function filmModels(data) {
  const chosen = chosenModels(data);
  if (!chosen.length) return [];
  const { models } = await modelCatalogue();
  return chosen.map(({ kind, modelId }) => {
    const { installed = null, confirmed = null } = models.find((model) => model.modelId === modelId) ?? {};
    return { kind, modelId, installed, confirmed };
  });
}

const kindsOfWork = ['image', 'video', 'image_with_references', 'camera_angles', 'image_description', 'video_retake',
  'long_take', 'voice', 'music', 'sound_effects'];

async function listModels({ project_id: projectId, kind }) {
  check(kind === undefined || kindsOfWork.includes(kind), 'Expected a kind of work');
  const data = projectId ? (await activeFilm(projectId)).data : null;
  const { engine, models } = await modelCatalogue();
  return { engine, models: models.filter(({ kinds }) => !kind || kinds.includes(kind)),
    ...(projectId ? { film: chosenModels(data) } : {}) };
}

async function modelCatalogue() {
  const { isDockerHost, readEngine } = require('../../aimovie-start/scripts/engine.cjs');
  const { readModels } = require('../../aimovie-start/scripts/models.cjs');
  const [drivers, comfyConfig] = await Promise.all([call('get_all_drivers'), rawConfig()]);
  const record = readRecord(journal.folder);
  // Identify a local program before allowing the engine reader to send the configured token.
  const identification = comfyConfig.auth_token ? { folder: record?.engine?.folder, identifyWithin: 3500 } : { probe: async () => null };
  const engine = await readEngine(comfyConfig, { remote: true, docker: isDockerHost(comfyConfig.url), ...identification, timeout: 3000 });
  return readModels({ drivers, comfyConfig, engine, record,
    generations: journal.projects().flatMap(({ generations }) => generations ?? []) });
}

const inFlow = (data) => Boolean(data?.flow?.openedAt);

const shownMove = (position) => ({ position, nextMove: flow.nextMove(position) });

function flowSummary(facts, state, { film, models = [], sceneRecheck = [] }) {
  const { journal: data } = facts;
  return {
    state: film, ...shownMove(inFlow(data) ? state.position : null), lastPosition: null,
    ...(sceneRecheck.length ? { sceneRecheck } : {}),
    scenes: state.scenes.map(({ planSceneId = null, sceneId = null, name, flowStep, needs, inPlan, leftOut, skipped }) =>
      ({ planSceneId, sceneId, name, flowStep, needs, inPlan, leftOut, skipped })),
    lost: flow.lostResults(facts, state), found: flow.foundWork(facts, state), outsidePlan: state.outsidePlan,
    unmatched: facts.matched?.unmatched ?? [], models,
    skips: (data?.flow?.skips ?? []).map((skip) => skip.scene ? { ...skip, scene: journal.namedScene(data, skip.scene) } : skip),
    folder: data ? path.join(journal.folder, data.key) : null,
  };
}

function shownPosition({ position, scenes }) {
  return { flowStep: position.flowStep, ...(position.scene?.sceneId ? { sceneId: position.scene.sceneId } : {}),
    scenes: scenes.map(({ sceneId, name, flowStep }) => ({ ...(sceneId ? { sceneId } : {}), name, flowStep })) };
}

function savedPosition(data) {
  const last = data?.flow?.lastPosition;
  return last ? { at: last.at, flowStep: last.flowStep } : null;
}

// Pairs each studio project with its journal. Without a creation date on both sides only the ID can tell.
async function listFilms() {
  const saved = journal.projects();
  const row = (data, state) => ({ key: data.key, projectId: data.projectId, createdAt: data.createdAt ?? null,
    name: data.name, state, lastPosition: savedPosition(data) });
  let found;
  try {
    await discover();
    const value = await call('list_projects');
    found = Array.isArray(value) ? value : value.projects ?? [];
  } catch (error) {
    if (error.code !== 'studio.unavailable') throw error;
    return { studio: 'unavailable', films: saved.map((data) => row(data, 'unknown')) };
  }
  const setupTest = journal.setupTestProject();
  const projects = found.filter(({ id, created_at: at }) => !(setupTest?.id === id && setupTest.createdAt === at));
  const sameFilm = (data, { id, created_at: at }) => data.projectId === id && (!data.createdAt || !at || data.createdAt === at);
  const known = saved.filter(({ projectId, createdAt }) => !setupTest?.id || projectId !== setupTest.id || createdAt !== setupTest.createdAt);
  const strays = new Set();
  for (const project of projects) {
    if (project.name !== project.id || known.some((data) => sameFilm(data, project))) continue;
    try {
      if (await strayFolder(await readProject(project.id))) strays.add(project.id);
    } catch (error) {
      if (error.details?.status !== 404) throw error;
      strays.add(project.id);
    }
  }
  return { studio: 'available', films: [
    ...known.map((data) => row(data, data.projectId && !projects.some((project) => sameFilm(data, project)) ? 'project_gone'
      : inFlow(data) ? 'in_flow' : 'started_earlier')),
    ...projects.filter((project) => !strays.has(project.id) && !known.some((data) => sameFilm(data, project))).map(({ id, name, created_at: at }) =>
      ({ key: null, projectId: id, createdAt: at ?? null, name, state: 'started_earlier', lastPosition: null })),
  ] };
}

// The project of a saved film may be replaced only when the studio no longer has it.
async function requireProjectGone(data) {
  if (!data.projectId) return;
  try {
    const project = await readProject(data.projectId);
    if (data.createdAt && project.createdAt && data.createdAt !== project.createdAt) return;
    if (await strayFolder(project)) {
      // The studio would refuse the name of the film because of this empty folder.
      await call('delete_project', { project_id: data.projectId }, { skipGuard: true });
      return;
    }
  } catch (error) {
    if (error.details?.status !== 404) throw error;
    return;
  }
  refuse('project.identity_conflict', 'The studio still has the project of this film', { key: data.key, projectId: data.projectId });
}

// The studio gives each film its own ID and refuses only a name that another film has.
async function refuseTakenName(name) {
  const plain = (value) => String(value ?? '').trim().toLowerCase();
  const projects = await call('list_projects');
  const existing = (Array.isArray(projects) ? projects : projects.projects ?? []).find((project) => plain(project.name) === plain(name));
  refuse('project.identity_conflict', 'Another film already has this name. Choose a different one',
    { project_id: existing?.id ?? null, existing_name: existing?.name ?? name });
}

async function sendProject(name, description) {
  let made;
  try {
    made = await call('create_project', { body: { name, description } }, { skipGuard: true });
  } catch (error) {
    if (error.details?.status === 409) await refuseTakenName(name);
    // Only a clear refusal shows that nothing was made.
    if (error.details?.status >= 400 && error.details.status < 500) throw error;
  }
  if (typeof made?.id !== 'string' || !made.id) {
    refuse('project.unknown_result', 'The answer of the studio was lost. Look at films before trying again', { name }, 3);
  }
  return { projectId: made.id, name: made.name ?? name, createdAt: made.created_at ?? null };
}

async function createProject(args) {
  const { key, revision, words, description = '' } = args;
  const known = key === undefined ? null : journal.read(key);
  check(!args.project_id, 'The studio gives the project its ID');
  check(known ? journal.text(words) : words === undefined && revision === undefined && journal.text(args.name),
    'Expected the name of a new film, or the key, revision, and words for a film whose project is gone');
  if (known && known.revision !== revision) {
    refuse('journal.stale_revision', 'Stale revision. Read again and reconcile changes', { revision: known.revision }, 1);
  }
  const facts = { ...journal.journalFacts(known ?? {}), journal: known };
  journal.refuseMissing(facts, flow.missingSteps(flow.filmState(facts), 3), 3);
  await discover();
  if (known) await requireProjectGone(known);
  const name = args.name ?? known.name;
  const project = await sendProject(name, description);
  const made = { projectId: project.projectId, name, linked: Boolean(known) };
  try {
    if (!known) journal.findFilm(project);
    const saved = known ? journal.linkProject({ key, revision, projectId: project.projectId, createdAt: project.createdAt, words })
      : journal.openFilm(project);
    const data = journal.read(saved.key);
    return { key: data.key, revision: data.revision, ...made, folder: path.join(journal.folder, data.key),
      finished: [{ flowStep: 3, scene: null }],
      ...shownMove(inFlow(data) ? flow.filmState(journal.journalFacts(data)).position : null) };
  } catch (error) {
    if (!known && error.code?.startsWith('project.identity_')) {
      // The film exists now, so the question about its journal must not look like a refusal.
      return { key: null, revision: null, ...made, folder: null, finished: [], ...shownMove(null),
        identity: { code: error.code, ...error.details } };
    }
    return refuse('journal.not_recorded', 'The project was made, but its journal could not be saved. Do not make it again',
      { project, reason: error.code ?? error.message }, 1);
  }
}

function matchRefused(reason, entry) {
  refuse('plan.match_refused', 'This work cannot be tied to that plan entry', { reason, ...entry });
}

// Ties saved scenes and library items to the approved plan when their names could not.
async function matchPlan(args) {
  const { project, data } = await activeFilm(args.project_id);
  const facts = { ...await readFacts(project, data), journal: data };
  const matched = {};
  for (const [kind, { rows, saved, link, id: planId }] of Object.entries(flow.planLinks)) {
    const fields = kind === 'scene' ? ['plan_scene_id', 'scene_id'] : ['plan_reference_id', 'asset_id'];
    const asked = args[rows] ?? [];
    check(Array.isArray(asked) && asked.every((row) => object(row) && fields.every((field) => journal.text(row[field])))
      && new Set(asked.map((row) => row[fields[0]])).size === asked.length, 'Expected pairs of ' + fields.join(' and '));
    const free = flow.freeEntries(facts, kind);
    matched[rows] = asked.map((row) => {
      const [chosen, savedId] = fields.map((field) => row[field]);
      const pair = { [planId]: chosen, [link]: savedId };
      const entry = data?.plan?.[rows]?.find(({ id }) => id === chosen);
      if (!entry) matchRefused('not_in_plan', pair);
      if (!facts.studio[saved].some(({ id }) => id === savedId)) matchRefused('not_in_studio', pair);
      const taken = kind === 'scene' && (data.plan.scenes.some((other) => other !== entry && other.sceneId === savedId)
        || asked.filter((other) => other.scene_id === savedId).length > 1);
      if (taken || (entry[link] !== savedId && !free.includes(entry))) matchRefused('already_linked', pair);
      return pair;
    });
  }
  check(matched.scenes.length || matched.references.length, 'Name scenes or references to match');
  work = { project, facts, state: flow.filmState(facts) };
  const saved = journal.linkPlan({ key: data.key, revision: data.revision, ...matched });
  return { key: saved.key, revision: saved.revision, matched };
}

// Both answers need the scene, its references, and its frames, so they are checked here and not by the journal.
async function answerScene(args, flowStep, answerFrom) {
  check(journal.text(args.scene_id) && journal.text(args.words), 'Expected the scene and the director’s words');
  const { project, data } = await activeFilm(args.project_id);
  work = { project, ...await readState(project, data) };
  const scene = work.state.scenes.find(({ sceneId }) => sceneId === args.scene_id);
  // While a film started earlier is sorted out, its answers may come in any order.
  if (inFlow(data) || !scene) await requireOrder(flowStep, [args.scene_id]);
  const answer = answerFrom(scene, work.facts);
  const { key, revision } = journal.answerScene({ ...project, key: data?.key, operation: command,
    sceneId: args.scene_id, flowStep, answer, words: args.words });
  return { key, revision };
}

// A film started earlier may have no journal yet. Its project exists, and the first answer creates the journal.
function intakeJournal({ journal: data, studio: { project } }) {
  return data ?? { projectId: project.id, createdAt: project.createdAt, scenes: [], shots: [] };
}

async function readIntake(facts) {
  const timeline = await call('get_timeline', { project_id: facts.studio.project.id });
  const edited = new Set(editClips(timeline).map((clip) => clipShot(clip, facts.studio.shots, facts.journal?.shots)?.scene_id));
  const stepsWith = (data) => flow.intakeSteps({ ...facts, journal: data }, edited);
  const data = intakeJournal(facts);
  const { looksFinished, missing } = stepsWith(data);
  const asked = data.flow?.intake?.toDo ?? [];
  return { stepsWith, intake: { looksFinished, toDo: journal.namedToDo(data, data.flow?.intake),
    missing: missing.filter((step) => !asked.some((entry) => journal.waitsFor(data, entry, step))) } };
}

// What the director confirms by words. Everything else is read from the studio.
function confirmedAnswer(facts, { flow_step: flowStep, description, version, takes, file, scene_ids: sceneIds }, scene) {
  const { shots, scenes, files } = facts.studio;
  switch (flowStep) {
    case 4:
      check(journal.text(description), 'Expected the description of the idea');
      return { description };
    case 8:
      check(scene?.sceneId && journal.text(version), 'Expected the scene and the shown version');
      return { storyboard: { approved: true, ...shownStoryboard(facts, scene.sceneId, version) } };
    case 9: {
      const saved = ({ shot_id: id, take_id: takeId }) => shots.some((shot) => shot.id === id
        && (!scene || shot.scene_id === scene.sceneId) && shot.video_takes?.some((take) => take.id === takeId && files[take.path]));
      check(Array.isArray(takes) && takes.length && takes.every((take) => object(take) && saved(take)),
        'Expected takes that the studio has');
      return { takes: takes.map(({ shot_id: shotId, take_id: takeId }) => ({ shotId, takeId })) };
    }
    case 10:
      check(journal.text(file) && Array.isArray(sceneIds) && sceneIds.length
        && sceneIds.every((id) => scenes.some((entry) => entry.id === id)), 'Expected the exported file and its scenes');
      return { finishedExport: { file, sceneIds } };
    default:
      return check(false, 'Only the studio shows whether this step is finished');
  }
}

function intakeAnswer(facts, state, answer) {
  check(object(answer) && Number.isInteger(answer.flow_step) && answer.flow_step >= 1 && answer.flow_step <= 10
    && ['skip', 'now', 'finished'].includes(answer.answer), 'Expected a flow step and the answer skip, now, or finished');
  validateFields(answer, ['flow_step', 'answer', 'scene', 'extent', 'description', 'version', 'takes', 'file', 'scene_ids']);
  let scene;
  if (answer.scene !== undefined) {
    const { scene_id: sceneId, plan_scene_id: planSceneId } = answer.scene ?? {};
    const found = state.scenes.find((entry) => sceneId ? entry.sceneId === sceneId : planSceneId && entry.planSceneId === planSceneId);
    check(found && answer.flow_step >= 6 && answer.flow_step <= 9, 'This film or step has no such scene');
    scene = found.sceneId ? { sceneId: found.sceneId } : { planSceneId: found.planSceneId };
  }
  return { flowStep: answer.flow_step, answer: answer.answer, scene, extent: answer.extent,
    ...(answer.answer === 'finished' ? { finished: confirmedAnswer(facts, answer, scene) } : {}) };
}

// Saves the director's answers about a film started earlier and puts it into the flow with the last of them.
async function takeInFilm(args) {
  check(Array.isArray(args.answers) && journal.text(args.words), 'Expected answers and the director’s words');
  const { project, data } = await activeFilm(args.project_id);
  if (inFlow(data)) refuse('flow.already_open', 'This film is already in the flow');
  const facts = await readFacts(project, data);
  const { stepsWith } = await readIntake(facts);
  const state = flow.filmState(facts);
  const answers = args.answers.map((answer) => intakeAnswer(facts, state, answer));
  const { key, revision, complete, remaining, toDo } = journal.takeIn({ ...project, key: data?.key, answers, words: args.words,
    missing: (saved) => stepsWith(saved).missing });
  const position = complete ? flow.filmState({ ...facts, journal: journal.read(key) }).position : null;
  return { key, revision, complete, remaining, toDo, ...shownMove(position) };
}

function shownStoryboard(facts, sceneId, shown) {
  const shots = flow.sceneShots(facts, sceneId);
  if (!shots.length) refuse('storyboard.no_shots', 'This scene has no shots to approve', { sceneId });
  const version = flow.storyboardVersion(shots, facts.studio.files);
  if (version !== shown) refuse('storyboard.changed', 'The storyboard is no longer the one that was shown', { version });
  return { version, shotIds: shots.map(({ id }) => id) };
}

function answerStoryboard(args) {
  check(typeof args.approved === 'boolean' && journal.text(args.version), 'Expected the shown version and approved');
  return answerScene(args, 8, ({ sceneId }, facts) =>
    ({ storyboard: { approved: args.approved, ...shownStoryboard(facts, sceneId, args.version) } }));
}

function answerNoReferences(args) {
  return answerScene(args, 7, (scene, facts) => {
    const references = flow.sceneReferences(facts, scene).map(({ reference }) => reference);
    if (references.length) refuse('scene.has_references', 'The plan or the recipe of this scene names references', { references });
    return { noReferences: {} };
  });
}

// The scenes and media are gone with the project, but the journal and the working files are still here.
function goneFacts(data) {
  const facts = journal.journalFacts(data);
  facts.studio.project = null;
  return facts;
}

function reviewGone(data) {
  const facts = goneFacts(data);
  return { ...reviewSummary(data, 'available'), confirmed: false,
    ...flowSummary(facts, flow.filmState(facts), { film: 'project_gone' }) };
}

function reviewOffline(data) {
  return { ...reviewSummary(data, 'unavailable'), state: 'unknown', ...shownMove(null),
    lastPosition: data?.flow?.lastPosition ?? null, folder: data ? path.join(journal.folder, data.key) : null };
}

function reviewSummary(data, studio, differences = [], takes = []) {
  const steps = journal.workingSteps(data);
  const summary = {
    studio, confirmed: studio === 'available' && Boolean(data?.projectId), verifiedAt: data?.verifiedAt ?? null,
    key: data?.key ?? null, revision: data?.revision ?? null, name: data?.name ?? null,
    plan: data?.plan ? 'approved' : data?.draftPlan ? 'draft' : 'none',
    next: journal.nextStep(data?.plan),
    done: steps.filter(({ status }) => status === 'done'),
    blocked: steps.filter(({ status }) => status === 'blocked'),
    inProgress: steps.filter(({ status }) => status === 'in_progress'),
    differences, recheck: steps.filter(({ status }) => status === 'needs_recheck').map(({ id }) => id),
    draft: data?.draftPlan ?? null, unapprovedTakes: takes,
    unknown: steps.filter(({ status }) => status === 'unknown_result'),
    reservations: (data?.reservations ?? []).map(reservationView),
  };
  if (data && summary.plan === 'none') {
    summary.legacy = { stages: data.stages, next: data.next, blockers: data.blockers };
  }
  return summary;
}

function offlineJournal(projectId) {
  if (!projectId) return null;
  const candidates = journal.projects().filter(({ projectId: id }) => id === projectId);
  if (candidates.length > 1) {
    refuse('project.identity_uncertain', 'More than one saved film uses this project ID',
      { project: { projectId }, candidates: candidates.map(({ key, projectId, createdAt, name }) =>
        ({ key, projectId, createdAt, name })) });
  }
  return candidates[0] ?? null;
}

async function confirmSavedOutcome(data, entry, parts = []) {
  const { projectId } = data;
  const recorded = entry.job?.result ?? {};
  const results = parts.length ? parts : [recorded];
  const since = Date.parse(entry.startedAt);
  const stored = await savedJobResult(projectId, entry);
  const output = [];
  const add = async (file, extra = {}) => {
    if (file && !output.some(({ path }) => path === file) && await mediaHash(file)) output.push({ path: file, ...extra });
  };
  for (const take of stored?.takes ?? []) {
    const matches = results.some((result) => (result.take_id && take.id === result.take_id)
      || (result.video_url && take.path === result.video_url))
      || (journal.studioTime(take.created_at) >= since && (!entry.modelId || take.model_id === entry.modelId));
    const found = matches && await storedTake(take);
    if (found) output.push(found);
  }
  // Work the director agreed to replace was there before the job, so it is not the result.
  const replaced = (data.consents?.find(({ id }) => id === entry.consentId)?.items ?? []).flatMap(({ loses }) => loses ?? []);
  const addNew = async (file, extra) => {
    const old = replaced.find(({ id }) => id === file);
    if (!old || old.sha256 !== await mediaHash(file)) await add(file, extra);
  };
  if (entry.operation === 'generate_shot_frame' || (entry.operation === 'generate_shot_variation' && entry.job?.shot_id)) {
    await addNew(stored?.frame);
  }
  if (entry.operation === 'generate_camera_angles') {
    for (const { angle } of recorded.sub_jobs ?? []) await addNew(stored?.angles?.[angle], { angle });
  }
  if (entry.operation === 'start_audio_job') {
    const folder = recorded.job_id && '/audio/' + recorded.job_id + '/';
    for (const { audio_url: file, modified_at: at } of stored?.files ?? []) {
      if (folder ? file.includes(folder) : Date.parse(at) >= since) await add(file, folder ? {} : { possible: true });
    }
  }
  for (const { video_url, audio_url, image_urls, angle } of results) {
    for (const file of [video_url, audio_url, ...(image_urls ?? [])]) {
      if (file?.startsWith('/assets/')) await add(file, angle ? { angle } : {});
      else if (file && image_urls?.includes(file)) output.push({ ...(angle ? { angle } : {}), url: file, temporary: true });
    }
  }
  return output;
}

async function reviewReservation(args, data) {
  check(args.session_ended === true, 'The director must confirm the other session has ended');
  const entry = data?.reservations?.find(({ id }) => id === args.reservation_id);
  if (!entry) refuse('reservation.not_found', 'Reservation not found', { reservationId: args.reservation_id });
  const summary = { reservation: reservationView(entry), key: data.key, revision: data.revision };
  let saved = await confirmSavedOutcome(data, entry);
  if (saved.length) return { finding: 'result_saved', saved, ...summary };
  const record = entry.job;
  // Only the object itself shows whether a lost change or deletion took place.
  if (!jobs[entry.operation]) return { finding: 'not_checked', saved, ...summary };
  if (!record?.result?.job_id) return { finding: 'not_found', saved, ...summary };
  // Checking a long take starts its next part, so its state cannot be read safely.
  if (entry.operation === 'generate_long_take') return { finding: 'not_checked', saved, ...summary };
  const [name] = jobs[entry.operation] ?? [];
  if (!name || !operationClasses[name] || operationClasses[name] !== 'jobCheck') {
    return { finding: 'still_running', saved, ...summary };
  }
  const query = entry.modelId && route(name).parameters.some(({ in: place, name }) => place === 'query' && name === 'model_id')
    ? { model_id: entry.modelId } : {};
  const parts = [];
  for (const part of record.result.sub_jobs ?? [record.result]) {
    try {
      const status = await call(name, { project_id: data.projectId,
        path: { job_id: part.job_id ?? part.sub_job_id }, query }, { skipGuard: true });
      parts.push({ ...part, ...status, missing: missingJob(status.error ?? status.error_message ?? status.message) });
    } catch (error) {
      if (error.details?.status !== 404) throw error;
      parts.push({ ...part, missing: true });
    }
  }
  process.exitCode = 0;
  saved = await confirmSavedOutcome(data, entry, parts);
  const ended = ['failed', 'cancelled', 'partial_failure', 'completed', 'error'];
  const finding = parts.some(({ status, missing }) => !missing && !ended.includes(status)) ? 'still_running'
    : saved.length ? 'result_saved' : parts.every(({ missing }) => missing) ? 'not_found' : 'failed';
  return { finding, saved, ...summary };
}

async function reviewFilm(args) {
  check(args.key || args.project_id, 'Provide the film project ID or journal key');
  const known = args.key ? journal.read(args.key) : null;
  if (known && args.project_id && known.projectId !== args.project_id) {
    refuse('project.identity_mismatch', 'This journal belongs to a different film',
      { project: { projectId: args.project_id }, candidates: [{ key: known.key, name: known.name,
        projectId: known.projectId, createdAt: known.createdAt }] });
  }
  const projectId = args.project_id ?? known?.projectId;
  if (!projectId) return { ...reviewOffline(known), state: 'started_earlier' };
  try {
    await discover();
    let found;
    try {
      found = await readProject(projectId);
    } catch (error) {
      const gone = error.details?.status === 404 && !args.reservation_id && (known ?? offlineJournal(projectId));
      if (!gone) throw error;
      return reviewGone(gone);
    }
    if (known?.createdAt && found.createdAt && known.createdAt !== found.createdAt && !args.project_id) return reviewGone(known);
    const saved = found.createdAt || args.reservation_id ? null : known ?? offlineJournal(projectId);
    if (saved && await strayFolder(found)) return reviewGone(saved);
    let { project, data } = await activeFilm(projectId, found);
    if (known && known.key !== data?.key) {
      refuse('project.identity_mismatch', 'The studio film does not match this journal',
        { project, candidates: [{ key: known.key, name: known.name, projectId: known.projectId, createdAt: known.createdAt }] });
    }
    if (args.reservation_id) return reviewReservation(args, data);
    const [facts, models] = await Promise.all([readFacts(project, data), filmModels(data)]);
    data = saveMatches(data, facts.matched);
    const answers = new Map((data?.shots ?? []).map(({ id, approvedTakes = [], declinedTakes = [] }) =>
      [id, new Set([...approvedTakes, ...declinedTakes].map(({ takeId }) => takeId))]));
    const takes = facts.studio.shots.flatMap((shot) =>
      (shot.video_takes ?? []).filter(({ id }) => !answers.get(shot.id)?.has(id))
        .map(({ id, path }) => ({ shotId: shot.id, takeId: id, path })));
    const state = flow.filmState(facts);
    const { backfill: storyboards, recheck: sceneRecheck } = flow.storyboardEvidence(facts, state);
    const summary = { ...flowSummary(facts, state, { film: inFlow(data) ? 'in_flow' : 'started_earlier', models, sceneRecheck }),
      ...(inFlow(data) ? {} : { intake: (await readIntake(facts)).intake }) };
    if (!data) return { ...reviewSummary(null, 'available', [], takes), name: project.name, ...summary };
    const { read, hash } = factsReader(projectId, facts);
    const differences = [];
    const descriptions = [];
    const steps = journal.workingSteps(data);
    for (const step of steps) {
      if (step.status !== 'done' || !step.fingerprint) continue;
      const snapshot = await stepSnapshot(projectId, step, read, hash);
      const { changed, description } = journal.stepChanges(step, snapshot);
      if (description !== undefined) descriptions.push({ stepId: step.id, description });
      if (changed.length) differences.push({ stepId: step.id, changed });
    }
    const updated = journal.recordReview({ key: data.key, revision: data.revision, differences, descriptions,
      position: inFlow(data) ? shownPosition(state) : undefined, storyboards,
      sceneHistory: !data.plan?.scenes ? { scenes: facts.studio.scenes, replacedSceneIds: state.replaced } : undefined });
    return { ...reviewSummary(updated.data, 'available', differences, takes), ...summary };
  } catch (error) {
    if (error.code !== 'studio.unavailable' || args.reservation_id) throw error;
    return reviewOffline(known ?? offlineJournal(projectId));
  }
}

const outputSizes = { '720p': [1280, 720], '1080p': [1920, 1080], '4k': [3840, 2160] };
const editorHandoff = { soundIncluded: false, relinkNeeded: true };

function vaultPath(value) {
  try {
    const url = /^\/(?:api\/)?assets\//.test(value) ? assetUrl(value) : new URL(value, origin);
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) ||
      !['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
    const pathname = url.pathname.replace(/^\/api\/assets\//, '/assets/');
    return pathname.startsWith('/assets/') ? pathname : null;
  } catch {
    return null;
  }
}

async function probeFile(file) {
  try {
    const { stdout } = await execFileAsync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file],
      { timeout: 15000, maxBuffer: 1024 * 1024 });
    const value = JSON.parse(stdout);
    const video = value.streams?.find((stream) => stream.codec_type === 'video');
    const audio = value.streams?.find((stream) => stream.codec_type === 'audio');
    return { width: video?.width, height: video?.height, audio: Boolean(audio),
      duration: Number(value.format?.duration ?? video?.duration ?? audio?.duration) };
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    return null;
  }
}

async function inspectClipMedia(media, needsProbe) {
  if (!media) return { available: false, probe: null };
  if (!needsProbe) return { available: Boolean(await mediaHash(media)), probe: null };
  const directory = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'aimovie-media-'));
  try {
    const file = path.join(directory, 'clip' + path.extname(media));
    try {
      const response = await request(media);
      await pipeline(response.body, fs.createWriteStream(file, { flags: 'wx' }));
    } catch (error) {
      if (error.details?.status === 404) return { available: false, probe: null };
      throw error;
    }
    const { size } = await fs.promises.stat(file);
    return { available: size > 0, probe: size ? await probeFile(file) : null };
  } finally {
    await fs.promises.rm(directory, { recursive: true, force: true });
  }
}

function stillImage({ clip, media }) {
  return clip.sourceType === 'asset_image' || /\.(?:png|jpe?g|webp|bmp|gif|tiff|svg|ico)$/i.test(media ?? '');
}

function sameShape(firstWidth, firstHeight, secondWidth, secondHeight) {
  if (![firstWidth, firstHeight, secondWidth, secondHeight].every((value) => Number.isFinite(value) && value > 0)) return true;
  return Math.abs(firstWidth / firstHeight - secondWidth / secondHeight) < 0.002;
}

function editTiming(clip, probe) {
  const trimIn = Number(clip.trimInSeconds ?? 0);
  const trimOut = Number(clip.trimOutSeconds);
  const hasOut = clip.trimOutSeconds != null && Number.isFinite(trimOut) && trimOut > trimIn;
  const available = Number(clip.mediaDurationSeconds ?? probe?.duration);
  const duration = hasOut ? trimOut - trimIn : available > trimIn ? available - trimIn : 5;
  const speed = Number(clip.speed ?? 1);
  const start = Number(clip.startTime ?? 0);
  return { start, end: start + duration / (speed > 0 ? speed : 1),
    duration, renderDuration: hasOut ? trimOut - trimIn : 5, hasOut };
}

async function inspectEdit(args) {
  const projectId = args.project_id;
  const preset = args.preset ?? 'source';
  check(projectId && (preset === 'source' || Object.hasOwn(outputSizes, preset)),
    'Provide project_id and a supported output preset');
  const { project, data } = await activeFilm(projectId);
  const [timeline, shots] = await Promise.all([
    call('get_timeline', { project_id: projectId }), call('list_shots', { project_id: projectId }),
  ]);
  const format = { width: 1920, height: 1080, aspectRatio: '16:9', ...timeline.format };
  const [width, height] = outputSizes[preset] ?? [format.width, format.height];
  const entries = ['videoTracks', 'audioTracks'].flatMap((type) => (timeline[type] ?? []).flatMap((track) =>
    (track.clips ?? []).map((clip) => ({ clip, track, video: type === 'videoTracks', media: vaultPath(clip.sourceUrl) }))));
  const sources = new Map();
  for (const entry of entries) {
    if (!entry.media) continue;
    const { width, height } = entry.clip;
    // A video file may hold sound that the renderer leaves out, so its streams are always read.
    const needsProbe = entry.video && (!stillImage(entry) || !(width && height));
    sources.set(entry.media, sources.get(entry.media) || needsProbe);
  }
  const inspected = new Map(await Promise.all([...sources].map(async ([file, needsProbe]) =>
    [file, await inspectClipMedia(file, needsProbe)])));
  const knownShots = Array.isArray(shots) ? shots : shots.shots ?? [];
  const takes = new Map(knownShots.flatMap((shot) => (shot.video_takes ?? []).map((take) =>
    [vaultPath(take.path), { shot, take }])));
  const approvals = new Map((data?.shots ?? []).map(({ id, approvedTakes }) =>
    [id, new Set(approvedTakes?.map(({ takeId }) => takeId))]));
  const unavailable = [];
  const unapproved = [];
  const approvedTakes = new Map();
  const losses = [];
  const add = (kind, detail) => losses.push({ kind, detail });
  let duration = 0;
  let videoEnd = 0;
  const video = [];
  const soundTracks = entries.filter((entry) => !entry.video)
    .map((entry) => ({ ...entry, time: editTiming(entry.clip, inspected.get(entry.media)?.probe) }));
  for (const entry of entries) {
    const { clip, track, media } = entry;
    const file = inspected.get(media);
    const match = media && takes.get(media);
    const detail = { clipId: clip.id, name: clip.name ?? clip.id, path: media,
      ...(match ? { shotId: match.shot.id, shotName: match.shot.name, takeId: match.take.id } : {}) };
    if (!file?.available) unavailable.push(detail);
    if (match && !approvals.get(match.shot.id)?.has(match.take.id)) unapproved.push(detail);
    else if (match) approvedTakes.set(match.take.id, { id: match.take.id, path: media });
    const time = editTiming(clip, file?.probe);
    duration = Math.max(duration, time.end);
    const label = (clip.name ?? clip.id) + ' (' + clip.id + ')';
    if (entry.video) video.push(time);
    const separate = soundTracks.some((sound) => sound.media === media && sound.time.start < time.end && time.start < sound.time.end);
    if (entry.video && file?.probe?.audio && !separate) {
      add('other', label + ' has sound in its video file that the export leaves out');
    }
    if (!entry.video && time.start > 0) add('sound_start', label + ' starts at ' + time.start + 's but export starts it at 0s');
    if (clip.speed && clip.speed !== 1) add('speed', label + ' uses ' + clip.speed + '× playback');
    if (clip.transitionIn || clip.transitionOut) add('transition', label + ' has a transition');
    if ((clip.volume !== undefined && clip.volume !== 1) || (track.volume !== undefined && track.volume !== 1)
      || clip.fadeInSeconds > 0 || clip.fadeOutSeconds > 0) add('other', label + ' uses volume changes or fades');
    if (!time.hasOut && Math.abs(time.duration - 5) > 0.01) {
      add('other', label + ' has no end trim and the renderer uses 5s instead of ' + time.duration + 's');
    } else if (!time.hasOut && !Number.isFinite(file?.probe?.duration) && !clip.mediaDurationSeconds) {
      add('other', label + ' has no end trim and the renderer assumes 5s');
    }
    if (entry.video && !sameShape(clip.width ?? file?.probe?.width, clip.height ?? file?.probe?.height, width, height)) {
      add('picture_shape', label + ' will be fitted to ' + width + '×' + height);
    }
  }
  for (const time of video.sort((a, b) => a.start - b.start)) {
    if (time.start - videoEnd > 0.01) add('gap', 'Picture gap from ' + videoEnd + 's to ' + time.start + 's');
    if (videoEnd - time.start > 0.01) add('overlap', 'Picture overlap from ' + time.start + 's to ' + Math.min(videoEnd, time.end) + 's');
    videoEnd = Math.max(videoEnd, time.end);
  }
  if (!sameShape(width, height, format.width, format.height)) {
    add('picture_shape', 'The ' + preset + ' preset changes the edit’s picture shape');
  }
  const exportStep = workStep(data, 'render_timeline', [{ type: 'edit', id: projectId }], {});
  const rows = data?.history.flatMap((event) =>
    event.operation === 'accept-losses' && event.stepId === null ? event.losses ?? [] : []) ?? [];
  // A finished export is done again outside its step, but its accepted losses still hold.
  const finished = journal.workingSteps(data).filter(({ criterion }) => criterion.check === 'export_matches')
    .flatMap(({ acceptedLosses }) => acceptedLosses ?? []);
  const recorded = exportStep?.acceptedLosses ?? [...(exportStep ? [] : finished), ...rows];
  const accepted = losses.filter((loss) => recorded.some((entry) => entry.kind === loss.kind && entry.detail === loss.detail));
  const report = {
    ready: video.length > 0 && !unavailable.length && !unapproved.length,
    unavailable, unapproved, losses, accepted,
    edit: { aspectRatio: format.aspectRatio, width, height, duration, fps: timeline.fps ?? 24, sound: soundTracks.length > 0 },
    editorHandoff,
  };
  return { report, project, data, timeline, exportStep, media: [...sources.keys()], preset, approvedTakes: [...approvedTakes.values()] };
}

async function handoffExport(args, mode, edit) {
  check(flags.out, 'Provide --out for the editing file');
  const result = await call('export_' + mode, { project_id: args.project_id }, { skipGuard: true });
  await fs.promises.writeFile(flags.out, typeof result === 'string' ? result : JSON.stringify(result), { flag: 'wx' });
  journal.recordStudioChange({
    ...edit.project, key: edit.data?.key, operation: 'export_' + mode, object: { type: 'edit', id: args.project_id },
    before: null, after: { file: flags.out, media: edit.media },
  });
  return { file: flags.out, media: edit.media, ...editorHandoff };
}

function filmExportReady(report) {
  if (!report.ready) {
    refuse('export.not_ready', 'The edit has no picture, unavailable files, or unapproved takes',
      { unavailable: report.unavailable, unapproved: report.unapproved }, 2);
  }
  const losses = report.losses.filter((loss) => !report.accepted.some((item) =>
    item.kind === loss.kind && item.detail === loss.detail));
  if (losses.length) {
    refuse('export.losses_not_accepted', 'Review the losses before rendering the finished film', { losses }, 2);
  }
}

function recordExport(intent, holder, { file, exported = file, actual, draft, differences, fingerprint, accepted, finding }) {
  return journal.changeJournal({ key: holder.key }, 'render_timeline', (data, history, at) => {
    const live = data.reservations?.find(({ id }) => id === holder.entry.id);
    if (!live || live.session !== session) refuse('reservation.not_found', 'The render is no longer reserved');
    const steps = journal.workingSteps(data);
    const step = steps.find(({ id }) => id === live.stepId);
    if (finding !== 'unknown') data.reservations = data.reservations.filter(({ id }) => id !== live.id);
    if (step) {
      if (fingerprint && !draft && !differences.length) {
        step.links = { ...step.links, path: file };
        journal.markConfirmed(step, fingerprint, at);
      } else {
        step.status = finding === 'unknown' ? 'unknown_result' : 'todo';
      }
    }
    history.source = 'studio';
    history.note = 'Recorded the result of rendering the film edit';
    if (step) history.stepId = step.id;
    history.reservation = reservationView(live);
    history.before = intent.edit;
    history.after = { file, actual, draft, differences, finding,
      ...(draft ? { leftOutSceneIds: (intent.leftOutScenes ?? []).map(({ sceneId }) => sceneId).filter(Boolean) } : {}) };
    if (fingerprint && inFlow(data) && intent.sceneIds?.length) {
      data.flow.finishedExport = { file: exported, sceneIds: intent.sceneIds, provenBy: 'tool', at };
    }
    history.acceptedLosses = accepted;
    if (finding === 'result_saved') data.verifiedAt = at;
    return { step: step ? { id: step.id, status: step.status } : null, next: undefined,
      outsidePlan: journal.outsidePlan(data, step), recheck: [] };
  }, { requireRevision: false });
}

async function downloadRender(file, destination) {
  check(vaultPath(file), 'The studio returned a non-local render file');
  const response = await request(vaultPath(file));
  await pipeline(response.body, fs.createWriteStream(destination, { flags: 'wx' }));
}

async function renderFilm(args, mode, edit) {
  const draft = mode === 'draft';
  if (!draft) filmExportReady(edit.report);
  if (!session) refuse('reservation.session_required', 'Rendering needs a session name', { suggested: 'session-' + randomUUID() });
  const target = { type: 'edit', id: args.project_id };
  const available = edit.data ?? journal.save({
    revision: 0, source: 'studio', note: 'Linked the film before rendering',
    changes: { name: edit.project.name, projectId: args.project_id, createdAt: edit.project.createdAt },
  });
  const locked = journal.reserve({
    key: available.key, session, stepId: edit.exportStep?.id ?? null, objects: [target], operation: 'render_timeline',
  });
  const holder = { key: locked.key, entry: locked.reservation, data: journal.read(locked.key) };
  let result;
  try {
    const fresh = await inspectEdit(args);
    if (!draft) filmExportReady(fresh.report);
    if (journal.hashValue(edit.timeline) !== journal.hashValue(fresh.timeline)) {
      refuse('export.not_ready', 'The edit changed before rendering. Check it again.',  { unavailable: [], unapproved: [] });
    }
    result = await call('render_timeline', { project_id: args.project_id, query: { preset: edit.preset } }, { skipGuard: true });
  } catch (error) {
    if (error.code === 'studio.unavailable' || error.details?.status >= 500) {
      recordExport({ edit: edit.report.edit }, holder, { draft, differences: [], finding: 'unknown' });
      refuse('generation.unknown_result', 'The render submission could not be confirmed',
        { reservation: reservationView(holder.entry) }, 3);
    }
    recordExport({ edit: edit.report.edit }, holder, { draft, differences: [], finding: 'failed' });
    throw error;
  }
  const jobId = result?.job_id;
  if (!jobId) {
    recordExport({ edit: edit.report.edit }, holder, { draft, differences: [], finding: 'unknown' });
    refuse('generation.unknown_result', 'The studio did not return a render job ID',
      { reservation: reservationView(holder.entry) }, 3);
  }
  const job = { name: 'render_timeline', project_id: args.project_id, result };
  const intent = exportIntent(mode, edit);
  journal.attachJob({ key: holder.key, reservationId: holder.entry.id, session, job, export: intent });
  return finishRender(holder, job, intent);
}

// What the director asked for, kept with the reservation so that a later session checks the same thing.
function exportIntent(mode, { report, timeline, approvedTakes, preset, scenes }) {
  const kept = scenes && (mode === 'draft' ? { leftOutScenes: scenes.notInDraft }
    : { sceneIds: scenes.ready.map(({ sceneId }) => sceneId) });
  return jsonSafe({ mode, preset, ...kept, edit: report.edit, timeline: journal.hashValue(timeline), approvedTakes,
    losses: report.losses, accepted: report.accepted });
}

async function finishRender(holder, job, intent, once = false) {
  const { project_id } = job;
  const draft = intent.mode === 'draft';
  const destinationFile = flags.out && outputFile(flags.out, holder.key);
  let { result } = job;
  const jobId = result.job_id;
  const ended = () => ['completed', 'failed', 'error', 'cancelled'].includes(result.status);
  const deadline = Date.now() + timeout * 1000;
  for (let checked = false; !ended() && !(checked && (once || Date.now() >= deadline)); checked = true) {
    if (checked) await sleep(Math.min(interval * 1000, Math.max(0, deadline - Date.now())));
    try {
      result = await call('get_render_status', { project_id, path: { job_id: jobId } }, { skipGuard: true });
    } catch (error) {
      if (error.code !== 'studio.unavailable' && error.details?.status !== 404 && !(error.details?.status >= 500)) throw error;
      recordExport(intent, holder, { draft, differences: [], finding: 'unknown' });
      refuse('generation.unknown_result', 'The studio could not confirm the render result',
        { reservation: reservationView(holder.entry) }, 3);
    }
  }
  if (!ended()) {
    return { ...pendingJob(holder, job), draft };
  }
  if (result.status !== 'completed') {
    recordExport(intent, holder, { draft, differences: [], finding: 'failed' });
    refuse('generation.failed', 'The studio did not finish the render', { reason: failureReason(result) }, 1);
  }
  const file = vaultPath(result.video_url);
  if (!file) {
    recordExport(intent, holder, { draft, differences: [], finding: 'failed' });
    refuse('generation.no_file', 'The studio did not return the rendered file', {}, 1);
  }
  const differences = [];
  let actual;
  let fileHash;
  const temporary = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'aimovie-export-'));
  try {
    const destination = path.join(temporary, 'export.mp4');
    await downloadRender(file, destination);
    actual = await probeFile(destination);
    const hash = createHash('sha256');
    for await (const chunk of fs.createReadStream(destination)) hash.update(chunk);
    fileHash = hash.digest('hex');
    if (destinationFile) await fs.promises.copyFile(destination, destinationFile, fs.constants.COPYFILE_EXCL);
  } catch (error) {
    differences.push({ field: 'file', reason: error.message });
  } finally {
    await fs.promises.rm(temporary, { recursive: true, force: true });
  }
  let after;
  if (!draft) {
    after = await inspectEdit({ project_id, preset: intent.preset });
    const expected = intent.edit;
    const expectedShape = String(expected.aspectRatio).split(':').map(Number);
    if (!actual || !Number.isFinite(actual.duration) || !actual.width || !actual.height) {
      differences.push({ field: 'file', reason: 'The output could not be checked with ffprobe' });
    } else {
      if (!sameShape(actual.width, actual.height, ...expectedShape)) {
        differences.push({ field: 'picture_shape', expected: expected.aspectRatio, actual: [actual.width, actual.height] });
      }
      if (actual.width !== expected.width || actual.height !== expected.height) {
        differences.push({ field: 'resolution', expected: [expected.width, expected.height], actual: [actual.width, actual.height] });
      }
      if (expected.sound && !actual.audio) {
        differences.push({ field: 'sound', reason: 'The edit has sound tracks but the file has no sound' });
      }
      if (Math.abs(actual.duration - expected.duration) > 0.500001) {
        differences.push({ field: 'length', expected: expected.duration, actual: actual.duration });
      }
    }
    if (journal.hashValue(after.timeline) !== intent.timeline) differences.push({ field: 'edit', reason: 'The edit changed during rendering' });
    if (after.report.unavailable.length) differences.push({ field: 'unavailable', clips: after.report.unavailable });
    if (after.report.unapproved.length) differences.push({ field: 'unapproved', clips: after.report.unapproved });
    const newLosses = after.report.losses.filter((loss) => !intent.losses.some(({ kind, detail }) =>
      loss.kind === kind && loss.detail === detail));
    if (newLosses.length) differences.push({ field: 'new_losses', losses: newLosses });
  }
  const verifiedSnapshot = !draft && !differences.length ? {
    timeline: after.timeline, approvedTakes: intent.approvedTakes,
    fileHashes: Object.fromEntries([[file, fileHash], ...await Promise.all(intent.approvedTakes.map(async (take) =>
      [take.path, await mediaHash(take.path)]))]),
  } : null;
  const saved = recordExport(intent, holder, {
    file, exported: destinationFile ? path.resolve(destinationFile) : file, actual, draft, differences, fingerprint: verifiedSnapshot,
    accepted: intent.accepted, finding: 'result_saved',
  });
  if (!draft && differences.length) {
    refuse('export.mismatch', 'The rendered file did not match the approved edit', { file: destinationFile ?? file, differences }, 1);
  }
  const unsaved = differences.find(({ field }) => field === 'file');
  if (unsaved) {
    refuse('export.not_saved', 'The draft was rendered in the studio, but its file could not be read or copied', { file, reason: unsaved.reason }, 1);
  }
  return { outcome: 'done', file: destinationFile ?? file, ...(draft ? { draft: true, leftOutScenes: intent.leftOutScenes ?? [] } : {}), actual, ...saved };
}

// Ties each clip of the edit to the scene of its shot and says which scenes can be exported.
async function readExportScenes({ project, data, timeline }) {
  const { facts, state } = await readState(project, data);
  const audioClips = new Set((timeline?.audioTracks ?? []).flatMap((track) => track.clips ?? []));
  const clips = editClips(timeline).map((clip) => ({ clipId: clip.id, name: clip.name ?? clip.id, audio: audioClips.has(clip),
    sceneId: clipShot(clip, facts.studio.shots, data?.shots)?.scene_id }));
  work = { project, facts, state };
  return flow.exportScenes(facts, state, clips);
}

// The studio renders the whole saved edit, and the tool never changes it, so a scene that does not fit is refused.
async function scenesReady(mode, scenes, data) {
  const { facts, state } = work;
  if (!inFlow(data)) {
    const { intake } = await readIntake(facts);
    refuse('flow.intake_needed', 'This film was started earlier. Sort out its steps first', { intake });
  }
  const missing = flow.missingSteps(state, 6);
  if (missing.length) refuseMissing(work, 10, null, missing);
  const { ready, unfinished, empty, notInEdit, leftOutInEdit, unready } = scenes;
  if (mode === 'film') {
    if ([unfinished, empty, notInEdit, leftOutInEdit, unready].some((list) => list.length)) {
      refuse('export.scenes_not_ready', 'Some scenes are not ready for the finished film',
        { unfinished, empty, notInEdit, leftOutInEdit, unready });
    }
    return;
  }
  if (!ready.length) {
    refuse('export.nothing_ready', 'No scene is ready to show', { missing: unfinished.flatMap(({ missing }) => missing), empty, notInEdit });
  }
  if (unready.length) refuse('export.draft_holds_unready', 'The edit holds clips of scenes that are not ready', { clips: unready });
  // An editing file may also hold only uploaded material.
  if (mode === 'draft' && notInEdit.length === ready.length) {
    refuse('export.nothing_ready', 'The edit shows none of the ready scenes', { missing: [], empty, notInEdit });
  }
}

async function exportCommand(args, mode) {
  check(['check', 'edl', 'xml', 'film', 'draft'].includes(mode), 'Use export check, film, draft, edl, or xml');
  const edit = await inspectEdit(args);
  edit.scenes = await readExportScenes(edit);
  if (mode === 'check') {
    const { ready, unfinished, empty, notInEdit, leftOut, unready } = edit.scenes;
    return { ...edit.report, scenes: { ready, unfinished, empty, notInEdit, leftOut, unready } };
  }
  await scenesReady(mode, edit.scenes, edit.data);
  if (flags.out) {
    flags.out = outputFile(flags.out, edit.data?.key);
    check(!fs.existsSync(flags.out), 'Output file exists');
  }
  const result = await (['film', 'draft'].includes(mode) ? renderFilm(args, mode, edit) : handoffExport(args, mode, edit));
  return { ...result, ...await flowResult() };
}

async function main() {
  if (!command || flags.help || command === 'help') return print(usage);
  check(extra.length === 0, 'Unexpected arguments');
  check(['127.0.0.1','localhost','[::1]'].includes(origin.hostname) && origin.protocol === 'http:' &&
    !origin.username && !origin.password && origin.pathname === '/', 'Expected local backend URL');
  check(Number.isFinite(timeout) && timeout > 0 && timeout <= 86400 && interval > 0 && interval <= 3600, 'Invalid timeout or interval');
  const args = input();
  if (inputFields[command]) validateFields(args, ['project_id', ...inputFields[command]]);
  if (object(args.direction)) validateFields(args.direction, generationText);
  if (flags.out && !['export', 'download'].includes(command)) check(!fs.existsSync(flags.out), 'Output file exists');
  check(!flags.for || ['reference', 'frame', 'video', 'sound'].includes(flags.for), 'Use --for reference, frame, video, or sound');
  if (flags['submit-only']) check(['job','regenerate','shot','clip'].includes(command), 'Use --submit-only with job or regenerate');
  if (flags.preview) check(['timeline','previs'].includes(command), 'Preview is only available for timeline and previs');
  if (command === 'presets') return print(catalog(loadStudio(),{...args,section:operation ?? args.section}));
  if (command === 'health') return print(await (await request('/health')).json());
  if (flags.offline) check(['routes','schema'].includes(command),'Offline mode only supports routes and schema');
  if (command === 'films') return print(await listFilms());
  if (command === 'project') return print(await createProject(args));
  if (command === 'review') return print(await reviewFilm(args));
  await discover();
  // Only the typed command is judged. The commands it runs on the way, such as status checks, use no model.
  if (flags.model) {
    check(['call', 'job'].includes(command) ? isGeneration(operation) || operationClasses[operation] === 'read'
      : ['shot', 'clip', 'regenerate'].includes(command), 'This operation uses no model');
  }
  if (command === 'routes') return print([...routes].filter(([key,op])=>!operation || (key+' '+op.url).includes(operation))
    .map(([name,op])=>[name,op.method,op.url]));
  if (command === 'schema') return print(describe(operation));
  if (command === 'export') {
    const result = await exportCommand(args, operation);
    return process.stdout.write(JSON.stringify(result, redact, 2) + '\n');
  }
  if (command === 'models') return print(await listModels(args));
  if (command === 'intake') return print(await takeInFilm(args));
  if (command === 'match') return printWork(await matchPlan(args));
  if (command === 'storyboard-answer') return printWork(await answerStoryboard(args));
  if (command === 'no-references') return printWork(await answerNoReferences(args));
  if (command === 'confirm') return printWork(await confirmSteps(args));
  if (command === 'download') {
    check(flags.out && args.url?.startsWith('/assets/'), 'Expected /assets/ URL and --out');
    const url = assetUrl(args.url);
    check(url.pathname.startsWith('/assets/'), 'Invalid asset path');
    let key;
    if (outputNeedsFilm(flags.out)) {
      const projectId = decodeURIComponent(url.pathname.split('/')[2]);
      check(!args.project_id || args.project_id === projectId, 'The file belongs to another project');
      if (projectId && url.pathname.split('/').length > 3) {
        const { data } = await activeFilm(projectId);
        key = data?.key;
      }
    }
    const file = outputFile(flags.out, key);
    check(!fs.existsSync(file), 'Output file exists');
    const response = await request(url);
    await pipeline(response.body, fs.createWriteStream(file, { flags: 'wx' }));
    return process.stdout.write(JSON.stringify({ file }) + '\n');
  }
  if (['overview','duplicate','link','breakdown','regenerate','shot','clip'].includes(command))
    {
      if (!args.project_id && storyboardWork[command]) refuseWithoutFilm(storyboardWork[command], {});
      await requireProject(args.project_id, storyboardWork[command] && stepNeeding(storyboardWork[command], {}));
      const result = await storyboard(command, args, call, submit, (name, payload, details) =>
        call(name, payload, { preflight: true, ...details }), refuse, { cancelUnsent, mediaVersion });
      return printWork(result?.outcome ? result : printable(result));
    }
  if (command === 'call') {
    const result = await call(operation, args);
    const answer = result?.generation ?? result;
    if ((isGeneration(operation) || operationClasses[operation] === 'jobCheck')
      && ['failed', 'partial_failure', 'error'].includes(answer?.status)) refusedGeneration(answer, lastModel);
    return printWork(printable(result));
  }
  if (command === 'job') return printWork(await submit(operation,args));
  if (['resume', 'finish'].includes(command)) return printWork(await resumeJob(args, undefined, command === 'finish'));
  if (['timeline','previs','sample','capture'].includes(command)) {
    check(args.project_id, 'Missing project_id');
    const project_id = args.project_id;
    await requireProject(project_id);
    const studio = loadStudio();
    const timeline = command === 'timeline';
    const get = timeline ? 'get_timeline' : 'get_previs_scene';
    const current = await call(get,{project_id});
    const body = edit(studio, timeline, current, args.actions ?? []);
    if (command === 'sample') return print(sample(studio,body,args.frame ?? 0));
    if (command === 'capture') {
      check(current.scene || args.actions?.length, 'No saved previs scene');
      const {capture} = require('./capture.cjs');
      return print(await capture(studio, body, project_id, call));
    }
    if (flags.preview || !args.actions?.length) return print(body);
    check(JSON.stringify(current) === JSON.stringify(await call(get,{project_id})), 'Project changed during edit');
    await call(timeline ? 'save_timeline' : 'save_previs_scene',{project_id,body});
    return printWork(printable(body));
  }
  throw Error('Unknown command. Use help.');
}
main().catch(error => {
  const known = error instanceof journal.JournalError || error instanceof SetupError;
  const code = known ? error.code : 'input.invalid';
  const message = clean(error.message);
  console.error(JSON.stringify({ code, message, details: error.details ?? {} }, redact));
  process.exitCode = error.exitCode ?? 1;
});
