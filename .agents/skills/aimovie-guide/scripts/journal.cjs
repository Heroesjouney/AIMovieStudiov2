'use strict';

const fs = require('node:fs');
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
  if ('plan' in project) {
    check(object(project.plan) && text(project.plan.approval?.at) && text(project.plan.approval?.words),
      'Invalid plan approval');
    verifyPlan(project.plan.steps, 'approved');
  }
  if ('draftPlan' in project) {
    check(object(project.draftPlan) && text(project.draftPlan.proposedAt) && text(project.draftPlan.note),
      'Invalid draft proposal');
    verifyPlan(project.draftPlan.steps, 'draft', new Set(project.plan?.steps.map(({ id }) => id)));
  }
  for (const field of ['consents', 'reservations', 'otherFilms']) {
    if (field in project) check(Array.isArray(project[field]) && project[field].every(object), 'Invalid ' + field);
  }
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
  const takeChange = Array.isArray(changes.shots) && changes.shots.some((shot) => object(shot) && 'approvedTakes' in shot);
  check(!managedField && !takeChange, 'Use the journal command for this field',
    'journal.field_protected', { field: managedField || 'shots[].approvedTakes' }, 2);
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
const linkFields = ['sceneId', 'shotId', 'assetId', 'takeId', 'path'];
const settled = new Set(['done', 'skipped']);

function verifyPlan(steps, mode, existing = new Set()) {
  const faults = [];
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
        if (mode === 'draft') allowed.push('status', 'obstacle', 'skip', 'acceptedLosses');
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

function changeJournal(input, operation, change) {
  check(object(input), 'Expected a JSON object');
  return withLock(() => {
    const data = read(input.key);
    check(input.revision === data.revision, 'Stale revision. Read again and reconcile changes',
      'journal.stale_revision', { revision: data.revision });
    const now = new Date().toISOString();
    const history = { at: now, source: 'plan', operation };
    const result = change(data, history, now) ?? {};
    data.history.push(history);
    data.updatedAt = now;
    data.revision++;
    const next = derivePlan(data);
    write(data, journal(data.key));
    return { key: data.key, revision: data.revision, next, ...result };
  });
}

function changePlan(input, operation) {
  return changeJournal(input, operation, (data, history, now) => {
    const previous = data.draftPlan;
    const approved = new Map(data.plan?.steps.map((step) => [step.id, step]));
    if (operation === 'draft') {
      check(text(input.note), 'Expected a note for the draft');
      verifyPlan(input.steps, 'proposal', new Set(approved.keys()));
      const previousIds = new Set(previous?.steps.map(({ id }) => id));
      const ids = Object.fromEntries(input.steps.map(({ id }) => [
        id, approved.has(id) || previousIds.has(id) ? id : 'step-' + randomUUID(),
      ]));
      const steps = input.steps.map((step) => {
        const definition = { ...step, id: ids[step.id], dependsOn: step.dependsOn.map((id) => ids[id]) };
        return approved.has(step.id) ? definition : { ...definition, status: initialStepStatus(step, data) };
      });
      preventDroppingReserved(data, previous?.steps ?? [], [...approved.values(), ...steps]);
      data.draftPlan = { steps, proposedAt: now, note: input.note };
      history.note = input.note;
      history.draft = data.draftPlan;
      if (previous) history.previousDraft = previous;
      return { ids, awaitingApproval: true, next: undefined };
    }

    check(text(input.words), 'Expected the director’s words');
    check(previous, 'No draft awaits approval', 'plan.no_draft', {}, 2);
    history.words = input.words;
    history.draft = previous;
    if (operation === 'approve') {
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
      data.plan = { steps, approval: { at: now, words: input.words } };
      history.approval = data.plan.approval;
    } else {
      preventDroppingReserved(data, previous.steps, [...approved.values()]);
    }
    delete data.draftPlan;
  });
}

function findStep(data, id) {
  check(text(id), 'Expected a step ID');
  const step = data.plan?.steps.find((item) => item.id === id) ??
    data.draftPlan?.steps.find((item) => item.id === id);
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

function approveTakes(input) {
  return changeJournal(input, 'approve-takes', (data, history, now) => {
    check(text(input.words) && Array.isArray(input.takes) && input.takes.length > 0,
      'Expected takes and the director’s words');
    const approved = new Map();
    for (const take of input.takes) {
      check(object(take) && text(take.shotId) && text(take.takeId), 'Expected shot and take IDs');
      if (!approved.has(take.shotId)) approved.set(take.shotId, new Set());
      approved.get(take.shotId).add(take.takeId);
    }
    for (const [shotId, takes] of approved) {
      let shot = data.shots.find(({ id }) => id === shotId);
      if (!shot) {
        const related = (data.plan?.steps ?? []).find(({ links }) => links?.shotId === shotId);
        shot = { id: shotId, stage: related?.stage ?? '4', status: 'unknown' };
        data.shots.push(shot);
      }
      shot.approvedTakes ??= [];
      for (const takeId of takes) {
        if (!shot.approvedTakes.some((item) => item.takeId === takeId)) {
          shot.approvedTakes.push({ takeId, at: now, words: input.words });
        }
      }
    }
    history.takes = input.takes;
    history.words = input.words;
    const confirm = (data.plan?.steps ?? []).filter((step) =>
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

function projectKey(identity) {
  return 'project-' + createHash('sha256').update(identity).digest('hex');
}

function newProjectKey(data, all) {
  const plain = projectKey(data.projectId);
  if (!all.some(({ key }) => key === plain) && !fs.existsSync(path.join(folder, plain))
    && !fs.existsSync(path.join(folder, plain + '.json'))) return plain;
  check(data.createdAt, 'A creation date is needed to distinguish this film',
    'project.identity_conflict', { projectId: data.projectId }, 2);
  return projectKey(data.projectId + '\n' + data.createdAt);
}

function write(data, previous) {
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

module.exports = { JournalError, folder, read, projects, save, changePlan, changeStep, approveTakes, acceptLosses, changeJournal, derivePlan, nextStep, validate, withLock, write };
