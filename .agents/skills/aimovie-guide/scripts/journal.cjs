'use strict';

const fs = require('node:fs');
const setup = require('../../aimovie-start/scripts/setup-rules.cjs');
const { filmState, missingSteps, nextMove, planLinks, sameScene, sceneName, studioTime } = require('./flow.cjs');
const { isDeepStrictEqual } = require('node:util');
const { performance } = require('node:perf_hooks');
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');

const folder = process.env.AIMOVIE_PROGRESS_DIR || path.resolve(process.env.AIMOVIE_ROOT || path.join(__dirname, '../../../..'), 'AIMovieProgress');
const keyPattern = /^(draft-[a-f0-9-]{36}|project-[a-f0-9]{64})$/;
const stages = ['1', '2', '3', '4', '5'];
const states = ['unknown', 'pending', 'active', 'blocked', 'done', 'skipped'];
const jobStates = ['unknown', 'pending', 'in_queue', 'processing', 'completed', 'failed', 'partial_failure', 'cancelled'];
const fields = ['projectId', 'createdAt', 'name', 'goal', 'next', 'blockers', 'stages', 'scenes', 'shots', 'generations'];
const text = value => typeof value === 'string' && value.trim().length > 0;
class JournalError extends Error {
  constructor(code, message, details = {}, exitCode = 1) {
    super(message);
    this.code = code;
    this.details = details;
    this.exitCode = exitCode;
  }
}

function check(condition, message, code = 'input.invalid', details = {}, exitCode = 1) {
  if (!condition) throw new JournalError(code, message, details, exitCode);
}

function object(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validate(project) {
  check(object(project), 'Expected a journal object');
  check(text(project.name) && (project.projectId === null || text(project.projectId)), 'Invalid project identity');
  check(typeof project.goal === 'string' && typeof project.next === 'string', 'Invalid goal or next');
  check(Array.isArray(project.blockers) && project.blockers.every(text), 'Invalid blockers');
  check(Array.isArray(project.history), 'Invalid history');
  check(project.revision === undefined || (Number.isSafeInteger(project.revision) && project.revision >= 0), 'Invalid revision');
  check(project.createdAt === undefined || (text(project.createdAt) && text(project.projectId)), 'Invalid project creation date');
  check(project.stages && Object.keys(project.stages).length === 5 &&
    stages.every(id => states.includes(project.stages[id])), 'Expected five valid stages');
  for (const collection of ['scenes', 'shots', 'generations']) {
    const rows = project[collection];
    check(Array.isArray(rows), 'Invalid ' + collection);
    const ids = new Set();
    for (const row of rows) {
      check(text(row.id) && !ids.has(row.id), 'Missing or duplicate ID in ' + collection);
      ids.add(row.id);
      if (collection === 'generations') {
        check(jobStates.includes(row.status) && text(row.type), 'Invalid job type or status');
      } else {
        check(states.includes(row.status) && stages.includes(String(row.stage)), 'Invalid stage or status in ' + collection);
      }
    }
  }
  project.scenes.forEach(validateSceneAnswers);
  project.shots.forEach(validateShotAnswers);
  if ('flow' in project) validateFlow(project.flow);
  if ('plan' in project) {
    check(object(project.plan) && text(project.plan.approval?.at) && text(project.plan.approval?.words),
      'Invalid plan approval');
    verifyPlan(project.plan.steps, 'approved');
    validatePlanParts(project.plan);
  }
  if ('draftPlan' in project) {
    check(object(project.draftPlan) && text(project.draftPlan.proposedAt) && text(project.draftPlan.note),
      'Invalid draft proposal');
    verifyPlan(project.draftPlan.steps, 'draft', new Set(project.plan?.steps.map(({ id }) => id)));
    validatePlanParts(project.draftPlan, true);
  }
  validateReservations(project);
  if ('identityLink' in project) {
    const link = project.identityLink;
    check(object(link) && link.projectId === project.projectId && text(link.at) && text(link.words), 'Invalid film link');
  }
  if ('otherFilms' in project) {
    check(Array.isArray(project.otherFilms) && project.otherFilms.every((entry) =>
      object(entry) && keyPattern.test(entry.key) && text(entry.at) && text(entry.words))
      && new Set(project.otherFilms.map(({ key }) => key)).size === project.otherFilms.length,
    'Invalid list of other films');
  }
}

const workKinds = ['image', 'video', 'image_with_references', 'camera_angles', 'image_description',
  'video_retake', 'long_take', 'voice', 'music', 'sound_effects'];
const mainKinds = ['image', 'video'];
const referenceTypes = ['character', 'location', 'prop', 'vehicle', 'style', 'effect'];
const uuidSuffix = '[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}';
const planSceneIdPattern = new RegExp('^plan-scene-' + uuidSuffix + '$');
const planReferenceIdPattern = new RegExp('^plan-reference-' + uuidSuffix + '$');

const answered = (value) => object(value) && text(value.at) && text(value.words);
const flowStepBetween = (value, first, last) => Number.isInteger(value) && value >= first && value <= last;
const unique = (values) => new Set(values).size === values.length;

function sceneReference(value) {
  if (!object(value) || Object.keys(value).length !== 1) return false;
  return 'planSceneId' in value ? planSceneIdPattern.test(value.planSceneId) : text(value.sceneId);
}

// Checks one optional part. A part that does not apply is absent, never empty or null.
function checkPart(owner, field, valid) {
  if (field in owner) check(valid(owner[field]), 'Invalid ' + field);
}

const everyRow = (valid) => (rows) => Array.isArray(rows) && rows.every((row) => object(row) && valid(row));

function validSkip({ flowStep, extent, scene, ...rest }) {
  if (!flowStepBetween(flowStep, 4, 9) || !answered(rest)) return false;
  return extent === 'scene' ? flowStep >= 6 && sceneReference(scene) : extent === 'film' && scene === undefined;
}

function validIntake(intake) {
  return object(intake) && text(intake.startedAt) && (!('toDo' in intake) || everyRow((entry) =>
    flowStepBetween(entry.flowStep, 1, 10) && answered(entry) && (!('scene' in entry)
      || (flowStepBetween(entry.flowStep, 6, 9) && sceneReference(entry.scene))))(intake.toDo));
}

function validFinishedExport(value) {
  return object(value) && text(value.file) && Array.isArray(value.sceneIds) && value.sceneIds.length > 0
    && value.sceneIds.every(text) && text(value.at)
    && (value.provenBy === 'tool' || (value.provenBy === 'director' && text(value.words)));
}

function validLastPosition(value) {
  // A finished film has no current step.
  const step = ({ flowStep }) => flowStep === null || flowStepBetween(flowStep, 1, 10);
  return object(value) && text(value.at) && step(value) && (value.sceneId == null || text(value.sceneId))
    && (!('scenes' in value) || everyRow(step)(value.scenes))
    && (!('replacedSceneIds' in value) || (Array.isArray(value.replacedSceneIds) && value.replacedSceneIds.every(text)));
}

function validateFlow(flow) {
  check(object(flow) && ('openedAt' in flow ? text(flow.openedAt) && !('intake' in flow) : validIntake(flow.intake)),
    'Invalid flow');
  checkPart(flow, 'idea', (idea) => answered(idea) && text(idea.description));
  checkPart(flow, 'skips', everyRow(validSkip));
  checkPart(flow, 'leftOutScenes', everyRow((entry) => answered(entry) && sceneReference(entry.scene)));
  checkPart(flow, 'models', (models) => everyRow((entry) =>
    workKinds.includes(entry.kind) && text(entry.modelId) && answered(entry))(models)
    && unique(models.map(({ kind }) => kind)));
  checkPart(flow, 'lastScene', (last) => object(last) && text(last.sceneId) && text(last.at));
  checkPart(flow, 'finishedExport', validFinishedExport);
  checkPart(flow, 'lastPosition', validLastPosition);
  checkPart(flow, 'sceneHistory', (history) => object(history) && Array.isArray(history.replacedSceneIds)
    && history.replacedSceneIds.every(text) && everyRow((row) => text(row.sceneId) && text(row.at)
      && (row.name == null || text(row.name)))(history.scenes));
}

// A draft may be unfinished, and only the approved plan holds links to the studio.
function validatePlanParts(plan, draft = false) {
  const validLink = (row, field) => !(field in row) || (!draft && text(row[field]));
  checkPart(plan, 'models', (models) => object(models)
    && Object.entries(models).every(([kind, id]) => mainKinds.includes(kind) && text(id))
    && (draft || mainKinds.every((kind) => kind in models)));
  checkPart(plan, 'references', (rows) => everyRow((row) => planReferenceIdPattern.test(row.id) && text(row.name)
    && referenceTypes.includes(row.type) && validLink(row, 'assetId'))(rows) && unique(rows.map(({ id }) => id)));
  const known = new Set(plan.references?.map(({ id }) => id));
  checkPart(plan, 'scenes', (rows) => everyRow((row) => planSceneIdPattern.test(row.id) && text(row.name)
    && (!('references' in row) || (Array.isArray(row.references) && row.references.every((id) => known.has(id))))
    && validLink(row, 'sceneId'))(rows) && (draft || rows.length > 0)
    && unique(rows.map(({ id }) => id)) && unique(rows.flatMap(({ sceneId }) => sceneId ?? [])));
}

function validateSceneAnswers(row) {
  checkPart(row, 'noReferences', answered);
  checkPart(row, 'storyboard', (value) => answered(value) && typeof value.approved === 'boolean'
    && /^[a-f0-9]{64}$/.test(value.version)
    && (!('shotIds' in value) || (Array.isArray(value.shotIds) && value.shotIds.every(text) && unique(value.shotIds))));
}

function validateShotAnswers(row) {
  checkPart(row, 'declinedTakes', (takes) => everyRow((take) => text(take.takeId) && answered(take))(takes)
    && unique(takes.map(({ takeId }) => takeId))
    && !takes.some(({ takeId }) => row.approvedTakes?.some((take) => (take?.takeId ?? take) === takeId)));
  checkPart(row, 'readyMaterial', (value) => answered(value) && text(value.path) && value.path.startsWith('/assets/'));
}

function journal(key) {
  const directory = path.join(folder, key);
  if (!fs.existsSync(directory)) return path.join(folder, key + '.json');
  check(fs.lstatSync(directory).isDirectory(), 'Expected a project directory');
  const files = fs.readdirSync(directory).filter(file => file.endsWith('.json'));
  if (!files.length) return path.join(folder, key + '.json');
  check(files.length === 1, 'Expected one project journal');
  return path.join(directory, files[0]);
}

function read(key) {
  check(typeof key === 'string' && keyPattern.test(key), 'Invalid key');
  try {
    const file = journal(key);
    check(fs.lstatSync(file).isFile(), 'Expected a regular JSON file');
    const data = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    validate(data);
    return { ...data, key, revision: data.revision ?? 0 };
  } catch (error) {
    if (error.code === 'ENOENT') throw new JournalError('journal.not_found', 'Journal not found', { key });
    throw new JournalError('journal.damaged', error.message, { key });
  }
}

let warnedAboutSetupRecord = false;

function setupTestProject(strict = false) {
  try {
    return setup.readRecord(folder)?.testProject ?? null;
  } catch (error) {
    if (strict || error.code !== 'record.damaged') throw error;
    if (!warnedAboutSetupRecord) {
      warnedAboutSetupRecord = true;
      process.stderr.write('record.damaged: The setup test project could not be identified.\n');
    }
    return null;
  }
}

function refuseSetupTest(project) {
  const saved = setupTestProject();
  if (!saved?.id || saved.id !== project.projectId) return;
  const missing = !text(project.createdAt);
  check(!missing && project.createdAt !== saved.createdAt,
    'This studio project belongs to local setup.',
    'project.is_setup_test', { projectId: saved.id, ...(missing ? { missing: 'createdAt' } : {}) }, 2);
}

function projects() {
  if (!fs.existsSync(folder)) return [];
  return [...new Set(fs.readdirSync(folder).map(entry => entry.replace(/\.json$/, '')).filter(key => keyPattern.test(key)))]
    .flatMap(key => {
      try {
        return [read(key)];
      } catch (error) {
        // One damaged journal must not hide the others.
        if (error.code !== 'journal.not_found') {
          console.error(JSON.stringify({ code: error.code, message: error.message, details: error.details }));
        }
        return [];
      }
    });
}

function mergeRows(rows, changes) {
  check(Array.isArray(changes), 'Expected an array of changes');
  const byId = new Map(rows.map(row => [row.id, row]));
  const seen = new Set();
  for (const row of changes) {
    check(text(row.id) && !seen.has(row.id), 'Missing or duplicate ID in changes');
    seen.add(row.id);
    byId.set(row.id, { ...byId.get(row.id), ...row });
  }
  return [...byId.values()];
}

// Answers that only their own commands may record.
const protectedAnswers = {
  scenes: ['storyboard', 'noReferences'],
  shots: ['approvedTakes', 'declinedTakes', 'readyMaterial'],
};

function protectedAnswer(changes) {
  for (const [rows, names] of Object.entries(protectedAnswers)) {
    const name = Array.isArray(changes[rows]) && names.find((field) =>
      changes[rows].some((row) => object(row) && field in row));
    if (name) return `${rows}[].${name}`;
  }
  return null;
}

function update(input) {
  check(object(input), 'Expected a JSON object');
  const { key, revision, source, note, changes, verified } = input;
  check(['studio', 'local', 'user', 'plan'].includes(source) && text(note), 'Expected source and note');
  check(object(changes) && Object.keys(changes).every(field => fields.includes(field)), 'Unknown field in changes');
  check(verified === undefined || (typeof verified === 'boolean' && source === 'studio'), 'Only studio can verify');
  check(key === undefined || keyPattern.test(key), 'Invalid key');
  check(!('stages' in changes) || (changes.stages && typeof changes.stages === 'object' && !Array.isArray(changes.stages)), 'Invalid stages');
  const all = projects();
  const current = key ? read(key) : {
    projectId: null, name: '', goal: '', next: '', blockers: [], scenes: [], shots: [],
    generations: [], stages: Object.fromEntries(stages.map(id => [id, 'unknown'])),
    history: [], revision: 0, verifiedAt: null
  };
  check(revision === current.revision, 'Stale revision. Read again and reconcile changes',
    'journal.stale_revision', { revision: current.revision });
  const managedField = current.plan && ['stages', 'next'].find((field) => Object.hasOwn(changes, field));
  const protectedField = managedField || protectedAnswer(changes);
  check(!protectedField, 'Use the journal command for this field',
    'journal.field_protected', { field: protectedField }, 2);
  const data = { ...current, ...changes };
  for (const field of ['projectId', 'createdAt']) {
    if (current[field]) {
      check(data[field] === current[field], 'Use link-project to change the film identity',
        'journal.field_protected', { field }, 2);
    }
  }
  if (data.projectId) {
    const conflict = all.find(item => item.key !== key && item.projectId === data.projectId
      && (item.createdAt ?? null) === (data.createdAt ?? null));
    check(!conflict, 'A journal already has this film identity',
      'project.identity_conflict', { key: conflict?.key, projectId: data.projectId, createdAt: data.createdAt }, 2);
  } else {
    check(!all.some(item => item.key !== key && !item.projectId && item.name === data.name), 'Draft already exists');
  }
  data.stages = { ...current.stages, ...changes.stages };
  for (const field of ['scenes', 'shots', 'generations']) {
    if (field in changes) data[field] = mergeRows(current[field], changes[field]);
  }
  validate(data);
  const last = current.history.at(-1);
  if (last?.source === source && last.note === note && isDeepStrictEqual(last.changes, changes) && !verified) {
    return { key, revision, stage: current.stage, next: current.next };
  }
  derivePlan(data);
  setStage(data);
  const now = new Date().toISOString();
  data.updatedAt = now;
  if (verified) data.verifiedAt = now;
  data.history = [...current.history, { at: now, source, note, changes, operation: 'save' }];
  data.revision++;
  data.key = key ?? (data.projectId ? newProjectKey(data, all) : 'draft-' + randomUUID());
  write(data, key ? journal(key) : null);
  return { key: data.key, revision: data.revision, stage: data.stage, next: data.next };
}

const stepIdPattern = /^step-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const stepStates = new Set(['todo', 'in_progress', 'blocked', 'needs_recheck', 'unknown_result', 'done', 'skipped']);
const doneChecks = new Set([
  'scene_saved', 'shot_saved', 'asset_image_saved', 'references_linked', 'establishing_frame_set',
  'frame_saved', 'take_approved', 'sound_saved', 'clips_in_edit', 'export_matches', 'director_confirmed',
]);
const definitionFields = ['id', 'stage', 'action', 'dependsOn', 'criterion'];
const linkFields = ['sceneId', 'shotId', 'assetId', 'takeId', 'path', 'sourceShotId'];
const settled = new Set(['done', 'skipped']);

function verifyPlan(steps, mode, existing = new Set(), otherFaults = []) {
  const faults = [...otherFaults];
  const fault = (step, reason, refs = []) => faults.push({ step, reason, refs });
  if (!Array.isArray(steps) || steps.length === 0) {
    fault(null, 'invalid_field', ['steps']);
    throw new JournalError('plan.invalid', 'A plan needs at least one step', { faults }, 2);
  }
  const indexes = new Map();
  const graph = new Map();
  for (const [index, step] of steps.entries()) {
    const id = text(step?.id) ? step.id : index + 1;
    if (!object(step) || !text(step.id)) {
      fault(id, 'invalid_field', ['id']);
      continue;
    }
    if (indexes.has(id) || (mode !== 'proposal' && !stepIdPattern.test(id))) {
      fault(id, 'invalid_field', ['id']);
    }
    indexes.set(id, index);
    if (!stages.includes(step.stage)) fault(id, 'invalid_field', ['stage']);
    if (!text(step.action)) fault(id, 'invalid_field', ['action']);
    if (!object(step.criterion) || !text(step.criterion.text) || !doneChecks.has(step.criterion.check)) {
      fault(id, 'missing_criterion', ['criterion']);
    }
    if (!Array.isArray(step.dependsOn) || !step.dependsOn.every(text)
      || new Set(step.dependsOn).size !== step.dependsOn.length) {
      fault(id, 'invalid_field', ['dependsOn']);
    } else {
      graph.set(id, step.dependsOn);
    }
    if ('links' in step && (!object(step.links)
      || Object.entries(step.links).some(([key, val]) => !linkFields.includes(key) || !text(val)))) {
      fault(id, 'invalid_field', ['links']);
    }
    if ('notes' in step && typeof step.notes !== 'string') fault(id, 'invalid_field', ['notes']);

    if (mode !== 'approved') {
      const allowed = [...definitionFields];
      if (!existing.has(id)) {
        allowed.push('links', 'notes');
        if (mode === 'draft') allowed.push('status', 'obstacle', 'skip', 'acceptedLosses', 'fingerprint', 'confirmation');
      }
      const extra = Object.keys(step).filter((name) => !allowed.includes(name));
      if (extra.length) fault(id, 'invalid_field', extra);
    }
    if ((mode === 'approved' || (mode === 'draft' && !existing.has(id))) && !stepStates.has(step.status)) {
      fault(id, 'invalid_field', ['status']);
    }
  }

  function reaches(start, target) {
    const seen = new Set();
    const pending = [start];
    while (pending.length) {
      const id = pending.pop();
      if (id === target) return true;
      if (seen.has(id)) continue;
      seen.add(id);
      for (const dep of graph.get(id) ?? []) pending.push(dep);
    }
    return false;
  }

  for (const [id, deps] of graph) {
    for (const dep of deps) {
      if (id === dep) fault(id, 'self_dependency', [dep]);
      else if (!indexes.has(dep)) fault(id, 'missing_dependency', [dep]);
      else if (reaches(dep, id)) fault(id, 'circular_dependency', [dep]);
      else if (indexes.get(dep) > indexes.get(id)) fault(id, 'wrong_order', [dep]);
    }
  }
  if (faults.length) throw new JournalError('plan.invalid', 'Some plan steps need changes', { faults }, 2);
}

function nextStep(plan) {
  if (!plan) return null;
  const done = new Set(plan.steps.filter((step) => settled.has(step.status)).map(({ id }) => id));
  return plan.steps.find((step) => ['todo', 'needs_recheck', 'unknown_result'].includes(step.status)
    && step.dependsOn.every((dependency) => done.has(dependency))) ?? null;
}

function stageStatus(steps) {
  if (steps.every((step) => step.status === 'skipped')) return 'skipped';
  const unfinished = steps.filter((step) => !settled.has(step.status));
  if (!unfinished.length) return 'done';
  if (unfinished.every((step) => step.status === 'blocked')) return 'blocked';
  return steps.every((step) => step.status === 'todo') ? 'pending' : 'active';
}

function setStage(data) {
  const first = stages.find((id) => !settled.has(data.stages[id]));
  data.stage = first && data.stages[first] !== 'unknown' ? Number(first) : null;
}

function derivePlan(data) {
  if (!data.plan) return null;
  const next = nextStep(data.plan);
  data.next = next?.action ?? '';
  data.stages = Object.fromEntries(stages.map((id) =>
    [id, stageStatus(data.plan.steps.filter((step) => step.stage === id))]));
  setStage(data);
  return next;
}

function preventDroppingReserved(journal, from, remaining) {
  const keep = new Set(remaining.map(({ id }) => id));
  const removed = new Set(from.filter(({ id }) => !keep.has(id)).map(({ id }) => id));
  const reservations = (journal.reservations ?? []).filter(({ stepId }) => removed.has(stepId));
  check(!reservations.length, 'A step is reserved by another action', 'plan.step_reserved', { reservations }, 2);
}

function initialStepStatus(step, journal) {
  const { shotId, takeId } = step.links ?? {};
  if (step.criterion.check !== 'take_approved' || !takeId) return 'todo';
  const shot = journal.shots.find(({ id }) => id === shotId);
  return shot?.approvedTakes?.some((take) => take === takeId || take?.takeId === takeId) ? 'todo' : 'needs_recheck';
}

function changeJournal(input, operation, change, { allowCreate = false, requireRevision = true, reuseExisting = false } = {}) {
  check(object(input), 'Expected a JSON object');
  return withLock(() => {
    let data;
    let previous;
    if (input.key === undefined && allowCreate) {
      const { projectId, createdAt, name, words } = input;
      // Without a creation date, only the director's words tie the journal to the studio project.
      const undated = createdAt === null;
      check(text(projectId) && (undated || text(createdAt)) && text(name), 'Expected the film identity');
      check(!undated || text(words), 'A film without a creation date needs the director’s words');
      const all = projects();
      const conflict = all.find((item) => item.projectId === projectId
        && (undated ? item.identityLink : item.createdAt === createdAt));
      if (conflict && reuseExisting) {
        data = conflict;
        previous = journal(data.key);
      } else {
        check(!conflict, 'A journal already has this film identity',
          'project.identity_conflict', { key: conflict?.key, projectId, createdAt }, 2);
        data = {
          projectId, ...(undated ? {} : { createdAt }), name, goal: '', next: '', blockers: [], scenes: [], shots: [],
          generations: [], stages: Object.fromEntries(stages.map((id) => [id, 'unknown'])),
          history: [], revision: 0, verifiedAt: null, stage: null,
          ...(undated ? { identityLink: { projectId, at: new Date().toISOString(), words } } : {}),
        };
        data.key = newProjectKey(data, all);
      }
    } else {
      data = read(input.key);
      previous = journal(data.key);
    }
    if (requireRevision || input.revision !== undefined) {
      check(input.revision === data.revision, 'Stale revision. Read again and reconcile changes',
        'journal.stale_revision', { revision: data.revision });
    }
    const now = new Date().toISOString();
    const history = { at: now, source: 'plan', operation };
    const { unchanged, ...result } = change(data, history, now) ?? {};
    // An answer that is already recorded changes nothing, so it can be sent again.
    if (unchanged) return { key: data.key, revision: data.revision, ...result };
    data.history.push(history);
    data.updatedAt = now;
    data.revision++;
    const next = derivePlan(data);
    write(data, previous);
    return { key: data.key, revision: data.revision, next, ...result };
  });
}

// What a journal alone says about its film. What is in the studio is not known, so the project counts as present
// once the journal is tied to one.
function journalFacts(data) {
  const project = data.projectId ? { id: data.projectId, createdAt: data.createdAt } : null;
  return { setup: setup.readRecord(folder), journal: data, studio: { project, scenes: [], shots: [], assets: [], files: {} } };
}

function refuseMissing(facts, missing, flowStep, message = 'Earlier steps are not finished or skipped') {
  if (missing.length) {
    throw new JournalError('flow.step_missing', message,
      { flowStep, scene: null, position: filmState(facts).position, missing,
        nextMove: nextMove(missing[0]), found: [] }, 2);
  }
}

// Refuses a decision while an earlier step is open. Only the steps before the scenes can be checked here.
function checkOrder(data, flowStep) {
  check(data.flow?.openedAt, 'This film was started earlier. Run studio.cjs review to sort out its steps first',
    'flow.intake_needed', {}, 2);
  const facts = journalFacts(data);
  refuseMissing(facts, missingSteps(filmState(facts), Math.min(flowStep, 6)), flowStep);
}

function approveIdea(input) {
  return changeJournal(input, 'approve-idea', (data, history, now) => {
    check(text(input.description) && text(input.words), 'Expected a description and the director’s words');
    // This may be the first answer about a film that was started earlier.
    if (data.flow?.openedAt) checkOrder(data, 4);
    data.flow ??= { intake: { startedAt: now } };
    data.flow.idea = { description: input.description, at: now, words: input.words };
    Object.assign(history, { flowStep: 4, words: input.words, idea: data.flow.idea });
    return { finished: [{ flowStep: 4, scene: null }], next: undefined };
  });
}

function chooseModel(input) {
  return changeJournal(input, 'model', (data, history, now) => {
    const { kind, modelId, words } = input;
    check(workKinds.includes(kind) && text(modelId) && text(words),
      'Expected a kind of work, a model, and the director’s words');
    checkOrder(data, 6);
    check(!mainKinds.includes(kind) || !data.plan?.models, 'The plan names the main models. Change the plan',
      'model.main_in_plan', { kind }, 2);
    data.flow.models = [...(data.flow.models ?? []).filter((entry) => entry.kind !== kind),
      { kind, modelId, at: now, words }];
    Object.assign(history, { flowStep: 5, words, model: { kind, modelId } });
    return { next: undefined };
  });
}

// The form in which a scene is stored: the plan's own ID whenever the plan lists the scene.
function storedScene(data, reference) {
  check(sceneReference(reference), 'Expected one scene ID');
  const planned = data.plan?.scenes?.find(({ id, sceneId }) =>
    id === reference.planSceneId || (sceneId && sceneId === reference.sceneId));
  check(planned || reference.sceneId, 'The approved plan does not contain this scene');
  return planned ? { planSceneId: planned.id } : { sceneId: reference.sceneId };
}

function namedScene(data, reference) {
  const planned = data.plan?.scenes?.find(({ id }) => id === reference.planSceneId);
  return planned ? sceneName({ planSceneId: planned.id, sceneId: planned.sceneId, name: planned.name })
    : sceneName({ ...reference, name: data.scenes.find(({ id }) => id === reference.sceneId)?.name });
}

const cannotSkip = { 1: 'not_skippable', 2: 'use_skip_check', 3: 'project', 10: 'not_skippable' };

function requestedSkip(data, { flowStep, extent, scene }) {
  check(flowStepBetween(flowStep, 1, 10), 'Expected a flow step from 1 to 10');
  check(!cannotSkip[flowStep], 'This step cannot be skipped here', 'flow.cannot_skip',
    { flowStep, reason: cannotSkip[flowStep] }, 2);
  check(extent === undefined || extent === 'film' || (extent === 'scene' && flowStep >= 6), 'Invalid extent');
  if (flowStep < 6 || extent === 'film') {
    check(scene === undefined, 'A skip for the whole film names no scene');
    return { flowStep, extent: 'film' };
  }
  check(scene !== undefined, 'Name the scene, or say that the skip covers the whole film', 'flow.scene_needed', { flowStep }, 2);
  return { flowStep, extent: 'scene', scene: storedScene(data, scene) };
}

// Returns whether the skip is new.
function addSkip(data, skip, at, words) {
  const equal = data.flow.skips?.some((entry) => entry.flowStep === skip.flowStep && entry.extent === skip.extent
    && (skip.extent === 'film' || sameScene(entry.scene, skip.scene, data.plan?.scenes)));
  if (!equal) (data.flow.skips ??= []).push({ ...skip, at, words });
  return !equal;
}

function skipSteps(input) {
  return changeJournal(input, 'skip', (data, history, now) => {
    const { steps, words } = input;
    check(Array.isArray(steps) && steps.length > 0 && steps.every(object) && text(words),
      'Expected steps and the director’s words');
    const asked = steps.map((entry) => requestedSkip(data, entry)).sort((one, two) => one.flowStep - two.flowStep);
    const recorded = [];
    const alreadyRecorded = [];
    for (const skip of asked) {
      // An earlier step may be settled by this same answer.
      checkOrder(data, skip.flowStep);
      (addSkip(data, skip, now, words) ? recorded : alreadyRecorded).push(skip);
    }
    const entries = recorded.map((skip) => ({ ...history, flowStep: skip.flowStep, words, skip }));
    Object.assign(history, entries.pop());
    data.history.push(...entries);
    const named = (skips) => skips.map((skip) => skip.scene ? { ...skip, scene: namedScene(data, skip.scene) } : skip);
    return { recorded: named(recorded), alreadyRecorded: named(alreadyRecorded), next: undefined, unchanged: !recorded.length };
  });
}

// Nothing is deleted: the scene stays in the plan and in the studio.
function leaveOut(input, operation) {
  return changeJournal(input, operation, (data, history, now) => {
    const { scenes, words } = input;
    check(Array.isArray(scenes) && scenes.length > 0 && text(words), 'Expected scenes and the director’s words');
    checkOrder(data, 6);
    const asked = scenes.map((scene) => storedScene(data, scene));
    const before = data.flow.leftOutScenes ?? [];
    const among = (scene, list) => list.some((entry) => sameScene(entry, scene, data.plan?.scenes));
    const after = operation === 'bring-back' ? before.filter(({ scene }) => !among(scene, asked)) : asked.reduce((list, scene) =>
      among(scene, list.map((entry) => entry.scene)) ? list : [...list, { scene, at: now, words }], before);
    if (after.length) data.flow.leftOutScenes = after;
    else delete data.flow.leftOutScenes;
    Object.assign(history, { flowStep: 5, words, scenes: asked });
    return { leftOut: after.map(({ scene }) => namedScene(data, scene)), next: undefined, unchanged: after.length === before.length };
  });
}

function droppedScenes(plan, scenes) {
  const kept = new Set(scenes.map(({ id }) => id));
  return (plan?.scenes ?? []).filter(({ id, sceneId }) => sceneId && !kept.has(id))
    .map(({ id, sceneId }) => ({ scene: id, reason: 'drops_saved_scene', refs: [sceneId] }));
}

// The models, scenes, and references of a draft. A part that it does not name comes from the approved plan,
// without the links to the studio: approval takes those from the plan again.
function draftParts(input, data) {
  const { plan, draftPlan } = data;
  const definition = (names, row) => Object.fromEntries(names.filter((name) => name in row).map((name) => [name, row[name]]));
  const part = (name, names) => input[name] ?? plan?.[name]?.map((row) => definition(names, row));
  const references = part('references', ['id', 'name', 'type']);
  const scenes = part('scenes', ['id', 'name', 'references']);
  for (const name of ['references', 'scenes']) {
    check(!(name in input) || (Array.isArray(input[name]) && input[name].every((row) => object(row) && text(row.id))),
      'Expected a list of ' + name + ' with IDs');
  }
  const models = 'models' in input ? input.models : plan?.models;
  check(models === undefined || (object(models) && Object.values(models).every(text)), 'Expected main models');

  const taken = new Set(Array.isArray(input.steps) ? input.steps.map((step) => step?.id) : []);
  const ids = {};
  const faults = [];
  const nameRows = (rows, kind, prefix, known, invalidFields) => {
    for (const row of rows ?? []) {
      const invalid = invalidFields(row);
      if (invalid.length) faults.push({ [kind]: row.id, reason: 'invalid_field', refs: invalid });
      if (taken.has(row.id)) faults.push({ [kind]: row.id, reason: 'duplicate_id', refs: [row.id] });
      taken.add(row.id);
      ids[row.id] = known.some(({ id }) => id === row.id) ? row.id : prefix + randomUUID();
    }
  };
  const known = (name) => [...(plan?.[name] ?? []), ...(draftPlan?.[name] ?? [])];
  nameRows(references, 'reference', 'plan-reference-', known('references'), ({ name, type }) =>
    [...(text(name) ? [] : ['name']), ...(referenceTypes.includes(type) ? [] : ['type'])]);
  const inPlan = new Set(references?.map(({ id }) => id));
  nameRows(scenes, 'scene', 'plan-scene-', known('scenes'), ({ name, references: used = [] }) =>
    [...(text(name) ? [] : ['name']), ...(Array.isArray(used) ? [] : ['references'])]);
  for (const { id, references: used } of scenes ?? []) {
    const unknown = Array.isArray(used) ? used.filter((reference) => !inPlan.has(reference)) : [];
    if (unknown.length) faults.push({ scene: id, reason: 'unknown_reference', refs: unknown });
  }
  faults.push(...droppedScenes(plan, scenes ?? []));
  const renamed = (row) => ({ ...row, id: ids[row.id],
    ...(Array.isArray(row.references) ? { references: row.references.map((id) => ids[id]) } : {}) });
  return { ids, faults, parts: {
    ...(models ? { models } : {}),
    ...(references ? { references: references.map(renamed) } : {}),
    ...(scenes ? { scenes: scenes.map(renamed) } : {}),
  } };
}

// The parts of a draft as the new approved plan holds them, with the links that the plan before it has now.
function approvedParts({ models = {}, scenes = [], references }, plan) {
  const missing = [...mainKinds.filter((kind) => !models[kind]).map((kind) => 'models.' + kind),
    ...(scenes.length ? [] : ['scenes'])];
  check(!missing.length, 'The plan needs both main models and at least one scene', 'plan.incomplete', { missing }, 2);
  const faults = droppedScenes(plan, scenes);
  check(!faults.length, 'The draft drops a saved scene', 'plan.invalid', { faults }, 2);
  const linked = (rows, before, field) => rows.map((row) => {
    const link = before?.find(({ id }) => id === row.id)?.[field];
    return link ? { ...row, [field]: link } : row;
  });
  return { models, scenes: linked(scenes, plan?.scenes, 'sceneId'),
    ...(references ? { references: linked(references, plan?.references, 'assetId') } : {}) };
}

// The plan names the main models from now on, so that each has one place.
function dropMainModels(flow) {
  const others = flow.models?.filter(({ kind }) => !mainKinds.includes(kind));
  if (others?.length) flow.models = others;
  else delete flow.models;
}

// Read the draft before consulting the studio. The write still checks the revision under its lock.
function modelsForApproval(input) {
  const data = read(input.key);
  check(input.revision === data.revision, 'Stale revision. Read again and reconcile changes',
    'journal.stale_revision', { revision: data.revision });
  check(text(input.words), 'Expected the director’s words');
  checkOrder(data, 5);
  check(data.draftPlan, 'No draft awaits approval', 'plan.no_draft', {}, 2);
  return approvedParts(data.draftPlan, data.plan).models;
}

function changePlan(input, operation) {
  return changeJournal(input, operation, (data, history, now) => {
    const previous = data.draftPlan;
    const approved = new Map(data.plan?.steps.map((step) => [step.id, step]));
    if (operation === 'draft') {
      check(text(input.note), 'Expected a note for the draft');
      const { ids: partIds, faults, parts } = draftParts(input, data);
      verifyPlan(input.steps, 'proposal', new Set(approved.keys()), faults);
      const proposed = new Map(previous?.steps.map((step) => [step.id, step]));
      const ids = Object.fromEntries(input.steps.map(({ id }) => [
        id, approved.has(id) || proposed.has(id) ? id : 'step-' + randomUUID(),
      ]));
      const steps = input.steps.map((step) => {
        const definition = { ...step, id: ids[step.id], dependsOn: step.dependsOn.map((id) => ids[id]) };
        if (approved.has(step.id)) return definition;
        return proposed.has(step.id) ? reviseDraftStep(proposed.get(step.id), definition)
          : { ...definition, status: initialStepStatus(step, data) };
      });
      preventDroppingReserved(data, previous?.steps ?? [], [...approved.values(), ...steps]);
      data.draftPlan = { steps, ...parts, proposedAt: now, note: input.note };
      history.note = input.note;
      history.draft = data.draftPlan;
      if (previous) history.previousDraft = previous;
      return { ids: { ...ids, ...partIds }, awaitingApproval: true, next: undefined };
    }

    check(text(input.words), 'Expected the director’s words');
    if (operation === 'approve') checkOrder(data, 5);
    check(previous, 'No draft awaits approval', 'plan.no_draft', {}, 2);
    history.flowStep = 5;
    history.words = input.words;
    history.draft = previous;
    let result;
    if (operation === 'approve') {
      const parts = approvedParts(previous, data.plan);
      verifyPlan(previous.steps, 'draft', new Set(approved.keys()));
      preventDroppingReserved(data, [...approved.values()], previous.steps);
      const steps = previous.steps.map((step) => {
        const existing = approved.get(step.id);
        if (!existing) return step;
        const updated = { ...existing, ...step };
        if (existing.status === 'done' && !isDeepStrictEqual(existing.criterion, step.criterion)) {
          updated.status = 'needs_recheck';
        }
        return updated;
      });
      data.plan = { steps, ...parts, approval: { at: now, words: input.words } };
      dropMainModels(data.flow);
      history.approval = data.plan.approval;
      result = { models: parts.models, finished: [{ flowStep: 5, scene: null }] };
    } else {
      preventDroppingReserved(data, previous.steps, [...approved.values()]);
    }
    delete data.draftPlan;
    return result;
  });
}

// Work may start on a proposed step, so an open draft counts next to the approved plan.
function workingSteps(data) {
  const approved = data?.plan?.steps ?? [];
  const ids = new Set(approved.map(({ id }) => id));
  return [...approved, ...(data?.draftPlan?.steps ?? []).filter(({ id }) => !ids.has(id))];
}

const progressFields = ['status', 'links', 'notes', 'obstacle', 'skip', 'acceptedLosses', 'fingerprint', 'confirmation'];

function reviseDraftStep(previous, definition) {
  const progress = Object.fromEntries(progressFields.filter((name) => name in previous).map((name) => [name, previous[name]]));
  const step = { ...progress, ...definition };
  const same = ['criterion', 'links'].every((name) => isDeepStrictEqual(previous[name], step[name]));
  if (step.status === 'done' && !same) step.status = 'needs_recheck';
  return step;
}

function outsidePlan(data, step) {
  return Boolean(data.plan && !data.plan.steps.some(({ id }) => id === step?.id));
}

function findStep(data, id) {
  check(text(id), 'Expected a step ID');
  const step = workingSteps(data).find((item) => item.id === id);
  check(step, 'Step not found', 'step.not_found', { stepId: id }, 2);
  return step;
}

function invalidStep(message, step) {
  throw new JournalError('step.invalid_change', message, { stepId: step.id }, 2);
}

function setManualStatus(data, step, status) {
  if (status !== step.status && data.reservations?.some(({ stepId }) => stepId === step.id)) {
    invalidStep('This step has a live reservation', step);
  }
  step.status = status;
  if (status !== 'blocked') delete step.obstacle;
  if (status !== 'skipped') delete step.skip;
}

function changeStep(input) {
  return changeJournal(input, 'step', (data, history, now) => {
    const step = findStep(data, input.stepId);
    const fields = Object.keys(input).filter((key) => !['key', 'revision', 'stepId'].includes(key));
    check(fields.length === 1 && ['obstacle', 'skip', 'status', 'links', 'notes'].includes(fields[0]),
      'Expected exactly one step change');
    const [field] = fields;
    const value = input[field];
    switch (field) {
      case 'obstacle':
        if (value === null) {
          if (step.status === 'blocked') setManualStatus(data, step, 'todo');
        } else {
          check(object(value) && text(value.text), 'Expected obstacle text');
          setManualStatus(data, step, 'blocked');
          step.obstacle = { text: value.text, at: now };
        }
        break;
      case 'skip':
        check(object(value) && text(value.reason) && text(value.words), 'A skip needs a reason and the director’s words');
        setManualStatus(data, step, 'skipped');
        step.skip = { reason: value.reason, words: value.words, at: now };
        break;
      case 'status':
        if (!['todo', 'in_progress'].includes(value)) invalidStep('This status requires a studio check or recorded decision', step);
        setManualStatus(data, step, value);
        break;
      case 'links': {
        check(object(value) && Object.entries(value).every(([key, val]) =>
          linkFields.includes(key) && (val === null || text(val))), 'Invalid step links');
        const links = { ...step.links, ...value };
        for (const key of Object.keys(links)) if (links[key] === null) delete links[key];
        step.links = links;
        break;
      }
      case 'notes':
        check(typeof value === 'string', 'Expected step notes');
        step.notes = value;
        break;
    }
    history.stepId = step.id;
    history.changes = { [field]: value };
    return { step };
  });
}

function sceneRow(data, sceneId) {
  let scene = data.scenes.find(({ id }) => id === sceneId);
  if (!scene) {
    scene = { id: sceneId, stage: '2', status: 'unknown' };
    data.scenes.push(scene);
  }
  return scene;
}

function shotRow(data, shotId) {
  let shot = data.shots.find(({ id }) => id === shotId);
  if (!shot) {
    const related = workingSteps(data).find(({ links }) => links?.shotId === shotId);
    shot = { id: shotId, stage: related?.stage ?? '4', status: 'unknown' };
    data.shots.push(shot);
  }
  return shot;
}

function dropDeclined(shot, takes) {
  const left = shot.declinedTakes?.filter(({ takeId }) => !takes.has(takeId));
  if (left?.length) shot.declinedTakes = left;
  else delete shot.declinedTakes;
}

function declineTakes(input) {
  return changeJournal(input, 'decline-takes', (data, history, now) => {
    const { takes, words } = input;
    check(text(words) && Array.isArray(takes) && takes.length > 0
      && takes.every((take) => object(take) && text(take.shotId) && text(take.takeId)), 'Expected takes and the director’s words');
    for (const { shotId, takeId } of takes) {
      const shot = shotRow(data, shotId);
      check(!shot.approvedTakes?.some((take) => (take?.takeId ?? take) === takeId), 'This take is already approved',
        'take.already_approved', { shotId, takeId }, 2);
      shot.declinedTakes ??= [];
      if (!shot.declinedTakes.some((take) => take.takeId === takeId)) shot.declinedTakes.push({ takeId, at: now, words });
    }
    Object.assign(history, { flowStep: 9, takes, words });
    return { next: undefined };
  });
}

function chooseReadyMaterial(input) {
  return changeJournal(input, 'ready-material', (data, history, now) => {
    const { items, words } = input;
    check(text(words) && Array.isArray(items) && items.length > 0 && items.every((item) => object(item) && text(item.shotId)
      && (item.path === null || (text(item.path) && item.path.startsWith('/assets/'))))
      && unique(items.map(({ shotId }) => shotId)), 'Expected one studio file for each shot and the director’s words');
    for (const { shotId, path: file } of items) {
      if (file) shotRow(data, shotId).readyMaterial = { path: file, at: now, words };
      else delete data.shots.find(({ id }) => id === shotId)?.readyMaterial;
    }
    Object.assign(history, { flowStep: 9, items, words });
    return { next: undefined };
  });
}

// Returns the approved take IDs by shot.
function addApprovedTakes(data, takes, at, words) {
  const approved = new Map();
  for (const take of takes) {
    check(object(take) && text(take.shotId) && text(take.takeId), 'Expected shot and take IDs');
    if (!approved.has(take.shotId)) approved.set(take.shotId, new Set());
    approved.get(take.shotId).add(take.takeId);
  }
  for (const [shotId, ids] of approved) {
    const shot = shotRow(data, shotId);
    shot.approvedTakes ??= [];
    dropDeclined(shot, ids);
    for (const takeId of ids) {
      if (!shot.approvedTakes.some((item) => item.takeId === takeId)) shot.approvedTakes.push({ takeId, at, words });
    }
  }
  return approved;
}

function approveTakes(input) {
  return changeJournal(input, 'approve-takes', (data, history, now) => {
    check(text(input.words) && Array.isArray(input.takes) && input.takes.length > 0,
      'Expected takes and the director’s words');
    const approved = addApprovedTakes(data, input.takes, now, input.words);
    Object.assign(history, { flowStep: 9, takes: input.takes, words: input.words });
    const confirm = workingSteps(data).filter((step) =>
      !settled.has(step.status) && step.criterion.check === 'take_approved' &&
      approved.get(step.links?.shotId)?.has(step.links?.takeId)).map(({ id }) => id);
    return { confirm, next: undefined };
  });
}

const lossKinds = new Set(['gap', 'overlap', 'speed', 'transition', 'sound_start', 'picture_shape', 'other']);

function acceptLosses(input) {
  return changeJournal(input, 'accept-losses', (data, history, now) => {
    check(text(input.words) && Array.isArray(input.losses) && input.losses.length > 0
      && input.losses.every((loss) => object(loss) && lossKinds.has(loss.kind) && text(loss.detail)),
      'Expected named export losses and the director’s words');
    const losses = input.losses.map(({ kind, detail }) => ({ kind, detail, at: now, words: input.words }));
    if (input.stepId !== null) {
      const step = findStep(data, input.stepId);
      if (step.criterion.check !== 'export_matches') invalidStep('This step is not an export', step);
      const accepted = [...(step.acceptedLosses ?? [])];
      for (const loss of losses) {
        const index = accepted.findIndex(({ kind, detail }) => kind === loss.kind && detail === loss.detail);
        if (index === -1) accepted.push(loss);
        else accepted[index] = loss;
      }
      step.acceptedLosses = accepted;
    }
    history.stepId = input.stepId;
    history.losses = losses;
    return { next: undefined };
  });
}

const objectTypes = new Set(['project', 'scene', 'shot', 'take', 'asset', 'media', 'clip', 'edit']);
const consentKinds = new Set(['paid', 'loss']);
const releaseFindings = new Set(['result_saved', 'failed', 'not_found', 'still_running', 'not_checked']);
const consentIdPattern = new RegExp('^consent-' + uuidSuffix + '$');
const reservationIdPattern = new RegExp('^reservation-' + uuidSuffix + '$');

function validObject(reference) {
  return object(reference) && objectTypes.has(reference.type) && text(reference.id);
}

function sameObject(left, right) {
  return left?.type === right?.type && left?.id === right?.id;
}

function normalizeLosses(losses) {
  check(Array.isArray(losses) && losses.every((loss) =>
    object(loss) && text(loss.type) && text(loss.id) &&
    (loss.sha256 === null || (typeof loss.sha256 === 'string' && /^[a-f0-9]{64}$/.test(loss.sha256)))),
  'Invalid loss list');
  return losses.map(({ type, id, sha256 }) => ({ type, id, sha256 }));
}

function validAllowance(kind, agreed) {
  return Number.isSafeInteger(agreed) && agreed > 0 && (kind !== 'loss' || agreed === 1);
}

function validateReservations(data) {
  const ids = new Set();
  if ('consents' in data) check(Array.isArray(data.consents), 'Invalid consents');
  for (const consent of data.consents ?? []) {
    check(object(consent) && consentIdPattern.test(consent.id) && !ids.has(consent.id) &&
      consentKinds.has(consent.kind) && text(consent.operation) && text(consent.words) && text(consent.at) &&
      (consent.kind !== 'paid' || text(consent.modelId)) &&
      Array.isArray(consent.items) && consent.items.length > 0, 'Invalid consent');
    ids.add(consent.id);
    for (const item of consent.items) {
      check(object(item) && validObject(item.object) && validAllowance(consent.kind, item.agreed) &&
        Number.isSafeInteger(item.used) && item.used >= 0 && item.used <= item.agreed, 'Invalid consent item');
      const loses = normalizeLosses(item.loses);
      check(consent.kind !== 'loss' || loses.length > 0, 'Expected named losses');
    }
  }
  if ('reservations' in data) check(Array.isArray(data.reservations), 'Invalid reservations');
  const steps = new Set([...(data.plan?.steps ?? []), ...(data.draftPlan?.steps ?? [])].map(({ id }) => id));
  const reservations = new Set();
  for (const entry of data.reservations ?? []) {
    check(object(entry) && reservationIdPattern.test(entry.id) && !reservations.has(entry.id) &&
      (entry.stepId === null || steps.has(entry.stepId)) && Array.isArray(entry.objects) &&
      entry.objects.every(validObject) && text(entry.session) && text(entry.operation) && text(entry.startedAt) &&
      (entry.consentId === undefined || ids.has(entry.consentId)) &&
      (entry.job === undefined || (object(entry.job) && isDeepStrictEqual(entry.job, cleanJobRecord(entry.job)))),
    'Invalid reservation');
    reservations.add(entry.id);
  }
}

function recordConsent(input) {
  return changeJournal(input, 'consent', (data, history, now) => {
    const { kind, operation, modelId, words } = input;
    check(consentKinds.has(kind) && text(operation) && text(words) &&
      (kind !== 'paid' || text(modelId)) && Array.isArray(input.items) && input.items.length,
    'Expected consent for named work and the director’s words');
    const items = [];
    for (const item of input.items) {
      check(object(item) && validObject(item.object) && validAllowance(kind, item.agreed) &&
        !items.some((existing) => sameObject(item.object, existing.object)) && !Object.hasOwn(item, 'used'),
      'Invalid consent item');
      const loses = normalizeLosses(item.loses ?? []);
      check(kind !== 'loss' || loses.length > 0, 'Expected named losses');
      items.push({ object: { type: item.object.type, id: item.object.id }, loses, agreed: item.agreed, used: 0 });
    }
    const consent = { id: 'consent-' + randomUUID(), kind, operation, items, words, at: now };
    if (kind === 'paid') consent.modelId = modelId;
    (data.consents ??= []).push(consent);
    history.consentId = consent.id;
    history.words = words;
    return { consentId: consent.id, next: undefined };
  }, { allowCreate: true });
}

function findConsent(data, { kind, operation, modelId, object: target, loses = [], count = 1 }) {
  const reasons = new Set();
  const retry = (data.history ?? []).findLastIndex((event) =>
    event.retryRequired && event.reservation?.operation === operation
    && event.reservation.objects.some((item) => sameObject(item, target)));
  for (const consent of (data.consents ?? []).slice().reverse()) {
    if (consent.kind !== kind || consent.operation !== operation) continue;
    const item = consent.items.find((entry) => sameObject(entry.object, target));
    if (!item) continue;
    if (kind === 'paid' && consent.modelId !== modelId) reasons.add('other_model');
    else if (item.agreed - item.used < count) reasons.add('used_up');
    else if (!loses.every((loss) => item.loses.some((entry) => isDeepStrictEqual(loss, entry)))) reasons.add('loss_changed');
    else if (retry >= 0 && !(data.history ?? []).some((event, index) =>
      index > retry && event.operation === 'consent' && event.consentId === consent.id)) reasons.add('used_up');
    else return { consent, item, reasons: [] };
  }
  return { reasons: reasons.size ? [...reasons] : ['none_recorded'] };
}

function findReservationConflict(data, { stepId, objects = [], session }, { allowSameSession = false } = {}) {
  return (data.reservations ?? []).find((entry) =>
    !(allowSameSession && entry.session === session) &&
    ((stepId && entry.stepId === stepId) || entry.objects.some((one) => objects.some((two) => sameObject(one, two)))));
}

function publicReservation({ id, session, startedAt, stepId, objects }) {
  return { id, session, startedAt, stepId, objects };
}

function requireConsent(data, input) {
  if (!input.kind) return null;
  const { kind, operation, modelId, object: target, loses = [], count = 1, cost } = input;
  const match = findConsent(data, input);
  const consent = { kind, operation, items: [{ object: target, loses, agreed: count }] };
  if (kind === 'paid') consent.modelId = modelId;
  check(match.item, kind === 'paid' ? 'This generation costs money and needs consent' : 'Replacing work needs consent',
    'consent.required', { consent, ...(cost ? { cost } : {}), reasons: match.reasons, mayBeSentAgain: kind === 'paid' }, 2);
  return match;
}

function reserve(input) {
  return changeJournal(input, 'reserve', (data, history, now) => {
    const { stepId = null, objects, operation, session, modelId, kind, count = 1 } = input;
    check(text(operation) && Array.isArray(objects) && objects.every(validObject),
      'Expected an operation and object references');
    check(kind === undefined || (consentKinds.has(kind) && validObject(input.object) &&
      validAllowance(kind, count) && (kind !== 'paid' || text(modelId))), 'Invalid consent request');
    const step = stepId === null ? null : findStep(data, stepId);
    const match = requireConsent(data, { ...input, loses: normalizeLosses(input.loses ?? []) });
    check(text(session), 'This work needs a session name',
      'reservation.session_required', { suggested: 'session-' + randomUUID() }, 2);
    const conflict = findReservationConflict(data, input);
    check(!conflict, 'Another operation already holds this step or object',
      'reservation.conflict', conflict ? { reservation: publicReservation(conflict) } : {}, 2);
    const reservation = {
      id: 'reservation-' + randomUUID(), stepId, session, operation, startedAt: now,
      objects: objects.map(({ type, id }) => ({ type, id })),
    };
    if (text(modelId)) reservation.modelId = modelId;
    if (match) {
      match.item.used += count;
      reservation.consentId = match.consent.id;
    }
    if (step) {
      step.status = 'in_progress';
      delete step.obstacle;
      delete step.skip;
    }
    (data.reservations ??= []).push(reservation);
    history.reservation = publicReservation(reservation);
    history.operation = operation;
    history.source = 'studio';
    history.outcome = 'reserved';
    return { reservation };
  }, { requireRevision: false });
}

const jobFields = new Set([
  'name', 'operation', 'job_id', 'sub_job_id', 'project_id', 'shot_id', 'model_id', 'status',
  'result', 'sub_jobs', 'save', 'asset_id', 'asset_type', 'path', 'output_path', 'output_url',
  'video_url', 'audio_url', 'image_url', 'image_urls', 'images', 'take_id', 'source_shot_id', 'seed', 'width', 'height',
  'index', 'angle', 'generator', 'clip_name', 'description', 'plan_reference',
]);
// Words chosen by the director may hold any character, unlike a link.
const textFields = new Set(['name', 'description', 'clip_name']);

function cleanJobRecord(value, field) {
  if (Array.isArray(value)) return value.flatMap((item) => {
    const cleaned = cleanJobRecord(item, field);
    return cleaned === undefined ? [] : [cleaned];
  });
  if (object(value)) {
    return Object.fromEntries(Object.entries(value).flatMap(([key, entry]) => {
      if (!jobFields.has(key)) return [];
      const cleaned = cleanJobRecord(entry, key);
      return cleaned === undefined ? [] : [[key, cleaned]];
    }));
  }
  if (typeof value === 'string' && value.startsWith('/assets/')) return value;
  if (typeof value === 'string' && textFields.has(field) && !/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) return value;
  if (typeof value === 'string' && (/(?:^[a-z][a-z0-9+.-]*:\/\/|[?&#])/.test(value)
    || ((field?.endsWith('_url') || field?.endsWith('_urls')) && !value.startsWith('/assets/')))) return undefined;
  return value;
}

function heldReservation(data, id, session) {
  const entry = data.reservations?.find((item) => item.id === id);
  check(entry, 'Reservation not found', 'reservation.not_found', { reservationId: id }, 2);
  if (session !== undefined) {
    check(entry.session === session, 'Another session holds this reservation',
      'reservation.conflict', { reservation: publicReservation(entry) }, 2);
  }
  return entry;
}

// The scene last worked on is where the film continues. It is saved together with that work.
function rememberScene(data, sceneId, at) {
  if (data.flow?.openedAt && text(sceneId)) data.flow.lastScene = { sceneId, at };
}

function attachJob(input) {
  return changeJournal(input, 'attach-job', (data, history, now) => {
    check(text(input.session) && object(input.job), 'Expected the session and a job record');
    const entry = heldReservation(data, input.reservationId, input.session);
    entry.job = cleanJobRecord(input.job);
    if (input.export) entry.export = input.export;
    rememberScene(data, input.sceneId, now);
    history.source = 'studio';
    history.reservationId = entry.id;
    return { reservation: entry };
  }, { requireRevision: false });
}

function closeReservation(data, entry, history, finding, words) {
  const step = entry.stepId ? findStep(data, entry.stepId) : null;
  data.reservations = data.reservations.filter((item) => item.id !== entry.id);
  if (step) step.status = finding === 'result_saved' ? 'needs_recheck' : 'todo';
  history.reservation = { ...publicReservation(entry), operation: entry.operation, modelId: entry.modelId };
  history.finding = finding;
  if (words) history.words = words;
  if (finding !== 'result_saved' && data.consents?.some(({ id, kind }) => id === entry.consentId && kind === 'paid')) {
    history.retryRequired = true;
  }
  return { step };
}

function releaseReservation(input) {
  return changeJournal(input, 'release', (data, history) => {
    check(releaseFindings.has(input.finding) && text(input.words), 'Expected the finding and the director’s words');
    const entry = heldReservation(data, input.reservationId);
    return { ...closeReservation(data, entry, history, input.finding, input.words), next: undefined };
  });
}

// Undoes a reservation whose work was never sent, so the consent can still be used.
function cancelReservation(input) {
  return changeJournal(input, 'cancel-reservation', (data, history) => {
    const { reservationId, session, object: target, count, step: before } = input;
    const entry = heldReservation(data, reservationId, session);
    data.reservations = data.reservations.filter(({ id }) => id !== entry.id);
    const item = data.consents?.find(({ id }) => id === entry.consentId)?.items
      .find((row) => sameObject(row.object, target) && row.used >= count);
    if (item) item.used -= count;
    const step = entry.stepId ? findStep(data, entry.stepId) : null;
    if (step && before) {
      step.status = before.status;
      for (const field of ['obstacle', 'skip']) if (before[field]) step[field] = before[field];
    }
    history.source = 'studio';
    history.outcome = 'not_sent';
    history.reservation = { ...publicReservation(entry), operation: entry.operation, modelId: entry.modelId };
    return { next: undefined };
  }, { requireRevision: false });
}

function finishReservation(input) {
  return changeJournal(input, 'finish-reservation', (data, history) => {
    check(text(input.session) && ['result_saved', 'failed'].includes(input.finding), 'Expected the holder and job result');
    const entry = heldReservation(data, input.reservationId, input.session);
    history.source = 'studio';
    history.operation = entry.operation;
    return closeReservation(data, entry, history, input.finding);
  }, { requireRevision: false });
}

function canonicalJson(value) {
  if (Array.isArray(value)) return '[' + value.map((item) => canonicalJson(item ?? null)).join(',') + ']';
  if (!object(value)) return JSON.stringify(value);
  const entries = Object.keys(value).sort().filter((key) => value[key] !== undefined);
  return '{' + entries.map((key) => JSON.stringify(key) + ':' + canonicalJson(value[key])).join(',') + '}';
}

function hashValue(value) {
  return value === undefined ? null : createHash('sha256').update(canonicalJson(value)).digest('hex');
}

function buildFingerprint(step, snapshot, at = new Date().toISOString()) {
  const result = {};
  const inputs = {};
  const { scene, shot, asset, take, earlierTake, timeline, fileHashes = {} } = snapshot;
  const file = (section, filePath) => {
    if (text(filePath)) section['file:' + filePath] = fileHashes[filePath] ?? null;
  };
  function fields(section, prefix, source, names) {
    for (const name of names) section[prefix + '.' + name] = hashValue(source?.[name]);
  }
  function references(section) {
    const all = snapshot.references ?? shot?.assets ?? scene?.reference_assets ?? [];
    // A step about one reference does not depend on the others.
    const { assetId } = step.links ?? {};
    const bound = step.criterion.check === 'references_linked' && assetId
      ? all.filter((item) => (item.asset_id ?? item.id) === assetId) : all;
    const assets = Array.isArray(snapshot.assets) ? snapshot.assets : Object.values(snapshot.assets ?? {});
    const details = bound.map((item) => {
      const id = item.asset_id ?? item.id;
      const reference = assets.find((entry) => entry.id === id);
      return { id, retention: item.retention, image: reference?.primary_image ?? item.image_path };
    }).sort((left, right) => String(left.id).localeCompare(String(right.id)));
    section.references = hashValue(details);
    for (const entry of details) file(section, entry.image);
  }
  function shotInputs() {
    fields(inputs, 'shot', shot, ['description']);
    fields(inputs, 'scene', scene, ['establishing_frame_path']);
    references(inputs);
    file(inputs, scene?.establishing_frame_path);
  }
  function editClips() {
    const tracks = [...(timeline?.videoTracks ?? []), ...(timeline?.audioTracks ?? [])];
    const clipIds = snapshot.clipIds ? new Set(snapshot.clipIds) : null;
    for (const track of tracks) {
      for (const clip of track.clips ?? []) {
        if (clipIds && !clipIds.has(clip.id)) continue;
        const { id, sourceType, sourceId, sourceUrl, trimInSeconds, trimOutSeconds,
          startTime, speed, transitionIn, transitionOut } = clip;
        result['clip:' + id] = hashValue({ track: track.id, sourceType, sourceId, sourceUrl,
          trimInSeconds, trimOutSeconds, startTime, speed, transitionIn, transitionOut });
      }
    }
  }
  switch (step.criterion.check) {
    case 'scene_saved':
      fields(result, 'scene', scene, ['name', 'description', 'time_of_day', 'mood', 'lighting']);
      break;
    case 'shot_saved':
      fields(result, 'shot', shot, ['name', 'description', 'shot_type', 'type']);
      break;
    case 'asset_image_saved':
      fields(result, 'asset', asset, ['primary_image']);
      file(result, asset?.primary_image ?? step.links?.path);
      fields(inputs, 'asset', asset, ['description']);
      break;
    case 'references_linked':
      references(result);
      break;
    case 'establishing_frame_set':
      fields(result, 'scene', scene, ['establishing_frame_path']);
      file(result, scene?.establishing_frame_path ?? step.links?.path);
      break;
    case 'frame_saved':
      fields(result, 'shot', shot, ['frame_image_path']);
      file(result, shot?.frame_image_path ?? step.links?.path);
      shotInputs();
      break;
    case 'take_approved':
      fields(result, 'take', take, ['id', 'path']);
      file(result, take?.path ?? step.links?.path);
      shotInputs();
      fields(inputs, 'shot', shot, ['frame_image_path']);
      file(inputs, shot?.frame_image_path);
      if (earlierTake) {
        fields(inputs, 'continuation', earlierTake, ['id', 'path']);
        file(inputs, earlierTake.path);
      }
      break;
    case 'sound_saved':
    case 'director_confirmed':
      file(result, step.links?.path);
      break;
    case 'clips_in_edit':
      editClips();
      break;
    case 'export_matches':
      file(result, step.links?.path);
      inputs.edit = hashValue(timeline);
      inputs.approvedTakes = hashValue(snapshot.approvedTakes);
      for (const approved of snapshot.approvedTakes ?? []) file(inputs, approved.path);
      break;
    default:
      throw new JournalError('step.invalid_change', 'Unknown criterion check', { stepId: step.id }, 2);
  }
  return { at, result, inputs,
    ...(snapshot.awaitsDescription && step.criterion.check === 'asset_image_saved' ? { awaitsDescription: true } : {}) };
}

const descriptionWait = 5 * 60 * 1000;

// Names what changed since the step was confirmed. The studio describes a new library image
// in the background for up to a few minutes. That first description is not a change to the work.
function stepChanges(step, snapshot, now, { ownDescription = false } = {}) {
  const current = buildFingerprint(step, snapshot, now);
  const changed = compareFingerprints(step.fingerprint, current);
  const field = 'asset.description';
  const described = changed.includes(field) && step.fingerprint.awaitsDescription && !ownDescription
    && studioTime(snapshot.asset?.updated_at) - Date.parse(step.fingerprint.at) <= descriptionWait;
  if (!described) return { changed };
  return { changed: changed.filter((name) => name !== field), description: current.inputs[field] };
}

function acceptDescription(step, description) {
  if (description === undefined) return;
  step.fingerprint.inputs['asset.description'] = description;
  delete step.fingerprint.awaitsDescription;
}

function compareFingerprints(previous, current) {
  const changed = new Set();
  for (const part of ['result', 'inputs']) {
    const before = previous?.[part] ?? {};
    const after = current?.[part] ?? {};
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
      if (before[key] !== after[key]) changed.add(key);
    }
  }
  return [...changed].sort();
}

function invalidateSteps(steps, changedIds) {
  const affected = new Set(changedIds);
  // Plans store dependencies before their dependents. An unfinished step
  // still carries the change through to later steps that were confirmed.
  const recheck = [];
  for (const step of steps) {
    if (step.dependsOn.some((id) => affected.has(id))) affected.add(step.id);
    if (affected.has(step.id) && step.status === 'done') {
      step.status = 'needs_recheck';
      recheck.push(step.id);
    }
  }
  return recheck;
}

function filmIdentity({ key, projectId, createdAt, name }) {
  return { key, projectId, createdAt, name };
}

function findFilm(project, all = projects()) {
  refuseSetupTest(project);
  // Without a stable creation date, only the director can say which film this is.
  const exact = all.filter((entry) => entry.projectId === project.projectId && (project.createdAt
    ? entry.createdAt === project.createdAt : entry.identityLink?.projectId === project.projectId));
  check(exact.length <= 1, 'Multiple journals hold this film identity',
    'project.identity_conflict', { candidates: exact.map(filmIdentity) }, 2);
  if (exact.length) return exact[0];
  const excluded = new Set(project.otherFilms?.map(({ key }) => key));
  const candidates = all.filter((entry) => !excluded.has(entry.key) &&
    (entry.projectId === project.projectId || entry.name === project.name));
  if (!candidates.length) return null;
  const code = !project.createdAt || candidates.some((entry) => !entry.createdAt)
    ? 'project.identity_uncertain' : 'project.identity_mismatch';
  throw new JournalError(code, 'Confirm which saved film matches this studio project',
    { project: filmIdentity(project), candidates: candidates.map(filmIdentity) }, 2);
}

// Starts the journal of a project that was just made. Such a film is in the flow from its first moment.
function openFilm({ projectId, createdAt, name }) {
  return changeJournal({ projectId, createdAt, name }, 'create-project', (data, history, now) => {
    data.flow = { openedAt: now };
    data.verifiedAt = now;
    Object.assign(history, { source: 'studio', note: 'Created the studio project', flowStep: 3, after: filmIdentity(data) });
    return { data, next: undefined };
  }, { allowCreate: true, requireRevision: false });
}

function linkProject(input) {
  return changeJournal(input, 'link-project', (data, history, now) => {
    const { projectId, createdAt, words } = input;
    refuseSetupTest({ projectId, createdAt });
    check(text(projectId) && (createdAt === null || text(createdAt)) && text(words),
      'Expected a film identity and the director’s words');
    if (input.key === undefined) {
      const known = findFilm({ projectId, createdAt, name: input.name });
      check(!known, 'A journal already has this film identity', 'project.identity_conflict', { key: known?.key }, 2);
    }
    const conflict = projects().find((entry) => entry.key !== data.key && entry.projectId === projectId
      && (createdAt ? entry.createdAt === createdAt : entry.identityLink));
    check(!conflict, 'A different journal already holds this film identity',
      'project.identity_conflict', { key: conflict?.key, projectId, createdAt }, 2);
    history.before = filmIdentity(data);
    data.projectId = projectId;
    if (createdAt) data.createdAt = createdAt;
    else delete data.createdAt;
    data.identityLink = { projectId, at: now, words };
    data.verifiedAt = null;
    history.after = filmIdentity(data);
    history.words = words;
    history.flowStep = 3;
    const recheck = [];
    for (const step of workingSteps(data)) {
      if (step.status !== 'done') continue;
      step.status = 'needs_recheck';
      recheck.push(step.id);
    }
    return { recheck, next: undefined };
  }, { allowCreate: true });
}

function otherFilm(input) {
  return changeJournal(input, 'other-film', (data, history, now) => {
    const { otherKey, words } = input;
    check(text(words) && otherKey !== data.key, 'Expected a different journal and the director’s words');
    read(otherKey);
    data.otherFilms ??= [];
    const existing = data.otherFilms.find((item) => item.key === otherKey);
    if (existing) Object.assign(existing, { at: now, words });
    else data.otherFilms.push({ key: otherKey, at: now, words });
    history.otherKey = otherKey;
    history.words = words;
    return { next: undefined };
  }, { allowCreate: true });
}

function markConfirmed(step, snapshot, now, words) {
  step.status = 'done';
  delete step.obstacle;
  delete step.skip;
  step.fingerprint = buildFingerprint(step, snapshot, now);
  if (step.criterion.check === 'director_confirmed') step.confirmation = { at: now, words };
}

function confirmJournalSteps(input) {
  return changeJournal(input, 'confirm', (data, history, now) => {
    const steps = [];
    for (const { step: observed, snapshot, words } of input.results) {
      const step = findStep(data, observed.id);
      if (!isDeepStrictEqual(step, observed) || data.reservations?.some(({ stepId }) => stepId === step.id)) {
        throw new JournalError('journal.stale_revision', 'A step changed before confirmation', { revision: data.revision });
      }
      markConfirmed(step, snapshot, now, words);
      steps.push({ id: step.id, status: step.status });
    }
    history.source = 'studio';
    history.note = 'Confirmed plan steps against studio evidence';
    history.steps = steps;
    data.verifiedAt = now;
    return { steps };
  });
}

// Reopens finished steps whose evidence changed, and finished work that depends on them.
// The step being worked on is not finished, but its old result may still have dependents.
function reopenChanged(data, history, { snapshots, snapshot, step, links, change }, now) {
  const { object: target, before, after } = change ?? {};
  const steps = workingSteps(data);
  const changed = [];
  for (const current of steps) {
    const own = current === step && current.status !== 'done';
    const evidence = own ? snapshot : current.status === 'done' ? snapshots?.[current.id] : null;
    if (!current.fingerprint || !evidence) continue;
    const linked = own ? { ...current, links: { ...current.links, ...links } } : current;
    const ownDescription = target?.type === 'asset' && target.id === linked.links?.assetId
      && after?.description !== undefined && !isDeepStrictEqual(before?.description, after.description);
    const { changed: names, description } = stepChanges(linked, evidence, now, { ownDescription });
    acceptDescription(current, description);
    if (names.length) changed.push({ stepId: current.id, changed: names });
  }
  if (changed.length) history.differences = changed;
  return invalidateSteps(steps, changed.map(({ stepId }) => stepId));
}

function recordShot(data, shot, step) {
  const { id, scene_id: sceneId, name } = shot;
  const existing = data.shots.find((row) => row.id === id);
  const selected = shot.video_takes?.find((take) => take.selected);
  const row = { id, sceneId, name,
    stage: step?.stage ?? existing?.stage ?? '2',
    status: step?.status === 'done' ? 'done' : existing?.status ?? 'active' };
  if (selected) row.selectedTakeId = selected.id;
  if (existing) Object.assign(existing, row);
  else data.shots.push(row);
}

// `apart` marks work that the director keeps outside the plan, so that its name does not tie it later.
function recordPlanMatch(data, history, match) {
  if (!match) return;
  linkEntries(data.plan, match.links);
  history.planMatch = match.apart ? 'none' : match.links;
}

function recordStudioChange(input) {
  return changeJournal(input, input.operation, (data, history, now) => {
    const steps = workingSteps(data);
    const step = input.stepId ? steps.find(({ id }) => id === input.stepId) : null;
    const { object: target, before, after } = input;
    const recheck = reopenChanged(data, history, { ...input, step, change: { object: target, before, after } }, now);
    if (step && input.links) step.links = { ...step.links, ...input.links };
    if (step && input.confirmed && !recheck.includes(step.id) && step.status !== 'skipped') {
      markConfirmed(step, input.snapshot, now, input.words);
    }
    if (input.object?.type === 'shot' && input.shot) recordShot(data, input.shot, step);
    history.source = 'studio';
    history.note = 'Recorded a studio change';
    if (step) history.stepId = step.id;
    history.object = input.object;
    history.before = input.before;
    history.after = input.after;
    if (input.reservationId) {
      const entry = heldReservation(data, input.reservationId, input.session);
      data.reservations = data.reservations.filter(({ id }) => id !== entry.id);
      // The reservation has ended, so a step left open must be offered again.
      if (step?.status === 'in_progress') step.status = input.after === null ? 'todo' : 'needs_recheck';
    }
    if (input.recipe) history.recipe = input.recipe;
    recordPlanMatch(data, history, input.planMatch);
    data.verifiedAt = now;
    rememberScene(data, input.sceneId, now);
    return {
      step: step ? { id: step.id, status: step.status } : null,
      recheck, outsidePlan: outsidePlan(data, step), next: undefined,
    };
  }, { allowCreate: true, requireRevision: false, reuseExisting: true });
}

// Ties plan entries to what the studio saved: {scenes: [{planSceneId, sceneId}], references: [{planReferenceId, assetId}]}.
// Only the gateway calls this, because only it can see that a scene or item exists.
function linkEntries(plan, links = {}) {
  for (const { rows, link, id } of Object.values(planLinks)) {
    for (const entry of links[rows] ?? []) plan[rows].find((row) => row.id === entry[id])[link] = entry[link];
  }
}

function linkPlan(input) {
  return changeJournal(input, 'match', (data, history) => {
    linkEntries(data.plan, input);
    Object.assign(history, { source: 'studio', note: 'Tied saved work to the plan',
      ...(input.scenes?.length ? { scenes: input.scenes } : {}), ...(input.references?.length ? { references: input.references } : {}) });
    return { next: undefined };
  });
}

// Saves the director's answer about one scene: its storyboard, or that it needs no references.
function answerScene(input) {
  return changeJournal(input, input.operation, (data, history, now) => {
    const { sceneId, flowStep, answer, words } = input;
    const [[field, value]] = Object.entries(answer);
    const row = sceneRow(data, sceneId);
    const previous = row[field];
    const same = previous && Object.keys(value).every((name) => isDeepStrictEqual(previous[name], value[name]));
    if (!same) row[field] = { ...value, at: now, words };
    Object.assign(history, { flowStep, words, scene: storedScene(data, { sceneId }), ...answer });
    rememberScene(data, sceneId, now);
    return { next: undefined, unchanged: same };
  }, { allowCreate: true, requireRevision: false, reuseExisting: true });
}

// Saves one answer about a film started earlier in its permanent place, and returns what the history shows of it.
function applyIntakeAnswer(data, { flowStep, answer, scene, extent, finished }, at, words) {
  if (answer === 'skip') {
    const skip = requestedSkip(data, { flowStep, extent, scene });
    addSkip(data, skip, at, words);
    return { skip };
  }
  if (answer === 'now') {
    check(flowStep < 6 || flowStep > 9 || scene, 'Name the scene', 'flow.scene_needed', { flowStep }, 2);
    const asked = { flowStep, ...(scene ? { scene: storedScene(data, scene) } : {}) };
    const list = data.flow.intake.toDo ??= [];
    if (!list.some((entry) => waitsFor(data, entry, asked))) list.push({ ...asked, at, words });
    return { toDo: asked };
  }
  const { description, storyboard, takes, finishedExport } = finished;
  if (description) data.flow.idea = { description, at, words };
  if (storyboard) sceneRow(data, scene.sceneId).storyboard = { ...storyboard, at, words };
  if (takes) addApprovedTakes(data, takes, at, words);
  if (finishedExport) data.flow.finishedExport = { ...finishedExport, provenBy: 'director', at, words };
  return { finished };
}

function waitsFor(data, entry, step) {
  return entry.flowStep === step.flowStep
    && (!entry.scene || Boolean(step.scene && sameScene(entry.scene, step.scene, data.plan?.scenes)));
}

// Answers about a film started earlier. `missing` works out the open steps from the journal as it is with the answers.
// The write that leaves none of them unanswered puts the film into the flow.
function takeIn(input) {
  return changeJournal(input, 'intake', (data, history, now) => {
    const { answers, words, missing } = input;
    data.flow ??= {};
    const intake = data.flow.intake ??= { startedAt: now };
    const entries = answers.map((answer) => ({ ...history, flowStep: answer.flowStep, words,
      ...applyIntakeAnswer(data, answer, now, words) }));
    const remaining = missing(data).filter((step) => !intake.toDo?.some((entry) => waitsFor(data, entry, step)));
    check(answers.length || !remaining.length, 'Expected an answer about the missing steps');
    Object.assign(history, { words }, entries.pop());
    data.history.push(...entries);
    if (!remaining.length) {
      data.flow.openedAt = now;
      history.intake = intake;
      delete data.flow.intake;
    }
    return { complete: !remaining.length, remaining, toDo: namedToDo(data, intake), next: undefined };
  }, { allowCreate: true, requireRevision: false, reuseExisting: true });
}

function namedToDo(data, { toDo = [] } = {}) {
  return toDo.map(({ flowStep, scene }) => ({ flowStep, scene: scene ? namedScene(data, scene) : null }));
}

function recordReview(input) {
  return changeJournal(input, 'review', (data, history, now) => {
    const steps = workingSteps(data);
    for (const { stepId, description } of input.descriptions ?? []) acceptDescription(findStep(data, stepId), description);
    const recheck = invalidateSteps(steps, input.differences.map(({ stepId }) => stepId));
    history.source = 'studio';
    history.note = 'Reviewed the film against current studio evidence';
    history.differences = input.differences;
    data.verifiedAt = now;
    // Keep live scene evidence separate from the position shown while the studio is silent.
    if (input.sceneHistory && data.flow) {
      const { scenes, replacedSceneIds } = input.sceneHistory;
      const last = data.flow.lastPosition;
      const previous = data.flow.sceneHistory?.scenes ?? (last?.scenes ?? [])
        .filter(({ sceneId }) => sceneId).map((row) => ({ sceneId: row.sceneId, name: row.name, at: last.at }));
      const observed = new Map(previous.map((row) => [row.sceneId, row]));
      for (const { id, name } of scenes) observed.set(id, { sceneId: id, name, at: now });
      data.flow.sceneHistory = { scenes: [...observed.values()], replacedSceneIds };
    }
    for (const { sceneId, version, shotIds } of input.storyboards ?? []) {
      const answer = data.scenes.find(({ id }) => id === sceneId)?.storyboard;
      if (answer?.approved && answer.version === version && !answer.shotIds) answer.shotIds = shotIds;
    }
    if (input.position && data.flow) data.flow.lastPosition = { at: now, ...input.position };
    return { data, recheck, next: undefined };
  });
}

function projectKey(identity) {
  return 'project-' + createHash('sha256').update(identity).digest('hex');
}

function newProjectKey(data, all) {
  const plain = projectKey(data.projectId);
  if (!all.some(({ key }) => key === plain) && !fs.existsSync(path.join(folder, plain))
    && !fs.existsSync(path.join(folder, plain + '.json'))) return plain;
  check(data.createdAt || data.identityLink, 'A creation date is needed to distinguish this film',
    'project.identity_conflict', { projectId: data.projectId }, 2);
  return projectKey(data.projectId + '\n' + (data.createdAt ?? randomUUID()));
}

function write(data, previous) {
  refuseSetupTest(data);
  validate(data);
  const directory = path.join(folder, data.key);
  const name = data.name.trim().replace(/[^\p{L}\p{N}_-]+/gu, '-').slice(0, 64);
  const file = path.join(directory, (name || 'project') + '.json');
  fs.mkdirSync(directory, { recursive: true });
  check(fs.lstatSync(directory).isDirectory(), 'Expected a journal directory', 'journal.damaged');
  if (fs.existsSync(file)) {
    check(previous && fs.realpathSync.native(previous) === fs.realpathSync.native(file),
      'The journal file already exists', 'journal.damaged', { key: data.key });
  }
  const temp = file + '.' + randomUUID() + '.tmp';
  try {
    const descriptor = fs.openSync(temp, 'wx', 0o600);
    try {
      fs.writeFileSync(descriptor, JSON.stringify(data, null, 2) + '\n');
      fs.fsyncSync(descriptor);
    } finally {
      fs.closeSync(descriptor);
    }
    if (previous && previous !== file) fs.renameSync(previous, file);
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code !== 'ESRCH';
  }
}

function removeClaim(name) {
  try {
    fs.unlinkSync(name);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

const pauseWord = new Int32Array(new SharedArrayBuffer(4));

function waitFor(predicate, deadline, lock, pid) {
  while (!predicate()) {
    check(performance.now() < deadline, 'Another process is writing the journal',
      'journal.locked', { lock, pid });
    Atomics.wait(pauseWord, 0, 0, 15);
  }
}

function withLock(action) {
  fs.mkdirSync(folder, { recursive: true });
  const queue = path.join(folder, '.writers');
  fs.mkdirSync(queue, { recursive: true });
  const token = process.pid + '-' + randomUUID();
  const choosing = path.join(queue, 'choose-' + token);
  const deadline = performance.now() + 2000;
  const legacyLock = path.join(folder, '.write.lock');

  function contenders() {
    return fs.readdirSync(queue).flatMap((name) => {
      const match = /^(choose|[0-9]+)-([0-9]+)-[a-f0-9-]{36}$/.exec(name);
      if (!match) return [];
      const pid = Number(match[2]);
      if (!alive(pid)) {
        removeClaim(path.join(queue, name));
        return [];
      }
      return [{ name, pid, token: name.slice(match[1].length + 1),
        ticket: match[1] === 'choose' ? null : Number(match[1]) }];
    });
  }

  // Publish a unique claim before choosing a ticket. Peers wait for earlier
  // tickets and for claims still choosing, so only one writer enters.
  fs.closeSync(fs.openSync(choosing, 'wx', 0o600));
  let claim = choosing;
  try {
    const ticket = 1 + Math.max(0, ...contenders().map((entry) => entry.ticket ?? 0));
    const ready = path.join(queue, ticket + '-' + token);
    fs.renameSync(choosing, ready);
    claim = ready;
    let blocker;
    waitFor(() => {
      blocker = contenders().find((entry) => entry.token !== token &&
        (entry.ticket === null || entry.ticket < ticket ||
          (entry.ticket === ticket && entry.token < token)));
      if (blocker && performance.now() >= deadline) {
        throw new JournalError('journal.locked', 'Another process is writing the journal',
          { lock: queue, pid: blocker.pid });
      }
      return !blocker;
    }, deadline, queue);

    // Older skill versions used a single owner file. Handle it while holding
    // the new lock so only one current writer can clear a stale owner.
    waitFor(() => {
      let owner;
      try {
        owner = JSON.parse(fs.readFileSync(legacyLock, 'utf8'));
      } catch (error) {
        if (error.code === 'ENOENT') return true;
        if (error instanceof SyntaxError) return false;
        throw error;
      }
      if (!Number.isSafeInteger(owner?.pid) || owner.pid < 1 || alive(owner.pid)) {
        if (performance.now() >= deadline) {
          throw new JournalError('journal.locked', 'Another process is writing the journal',
            { lock: legacyLock, pid: owner?.pid ?? null });
        }
        return false;
      }
      removeClaim(legacyLock);
      return true;
    }, deadline, legacyLock, null);
    return action();
  } finally {
    removeClaim(claim);
  }
}

function save(input) {
  return withLock(() => update(input));
}

module.exports = {
  modelsForApproval,
  namedToDo, takeIn, waitsFor, answerScene, linkEntries, linkPlan, recordPlanMatch, openFilm, check, text, namedScene, journalFacts, journalFile: journal, publicReservation, refuseMissing, sameScene, cancelReservation, recordShot, reopenChanged, outsidePlan, workingSteps, JournalError, folder, setupTestProject, read, projects, save, approveIdea, chooseModel, skipSteps, leaveOut, declineTakes, chooseReadyMaterial, changePlan, changeStep, approveTakes, acceptLosses, recordConsent, releaseReservation, linkProject, otherFilm, findFilm,
  buildFingerprint, compareFingerprints, stepChanges, studioTime, invalidateSteps, hashValue, recordStudioChange, confirmJournalSteps, markConfirmed, recordReview,
  reserve, attachJob, finishReservation, requireConsent, findConsent, findReservationConflict, cleanJobRecord, changeJournal, derivePlan, nextStep, validate, withLock, write };
