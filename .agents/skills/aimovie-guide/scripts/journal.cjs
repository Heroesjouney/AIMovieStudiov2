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
  for (const field of ['plan', 'draftPlan']) {
    if (field in project) check(object(project[field]), 'Invalid ' + field);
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
  const first = stages.find(id => !['done', 'skipped'].includes(data.stages[id]));
  data.stage = first && data.stages[first] !== 'unknown' ? Number(first) : null;
  const now = new Date().toISOString();
  data.updatedAt = now;
  if (verified) data.verifiedAt = now;
  data.history = [...current.history, { at: now, source, note, changes, operation: 'save' }];
  data.revision++;
  data.key = key ?? (data.projectId ? newProjectKey(data, all) : 'draft-' + randomUUID());
  write(data, key ? journal(key) : null);
  return { key: data.key, revision: data.revision, stage: data.stage, next: data.next };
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

module.exports = { JournalError, folder, read, projects, save, validate, withLock, write };
