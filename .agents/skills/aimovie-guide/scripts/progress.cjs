'use strict';

const fs = require('node:fs');
const { isDeepStrictEqual } = require('node:util');
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');

const folder = process.env.AIMOVIE_PROGRESS_DIR || path.resolve(process.env.AIMOVIE_ROOT || path.join(__dirname, '../../../..'), 'AIMovieProgress');
const keyPattern = /^(draft-[a-f0-9-]{36}|project-[a-f0-9]{64})$/;
const stages = ['1', '2', '3', '4', '5'];
const states = ['unknown', 'pending', 'active', 'blocked', 'done', 'skipped'];
const jobStates = ['unknown', 'pending', 'in_queue', 'processing', 'completed', 'failed', 'partial_failure', 'cancelled'];
const fields = ['projectId', 'createdAt', 'name', 'goal', 'next', 'blockers', 'stages', 'scenes', 'shots', 'generations'];
const text = value => typeof value === 'string' && value.trim().length > 0;
function check(condition, message) {
  if (!condition) throw new Error(message);
}

function validate(project) {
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
}

function read(key) {
  check(keyPattern.test(key), 'Invalid key');
  const file = path.join(folder, key + '.json');
  check(fs.lstatSync(file).isFile(), 'Expected a regular JSON file');
  const data = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  validate(data);
  return { ...data, key, revision: data.revision ?? 0 };
}

function projects() {
  if (!fs.existsSync(folder)) return [];
  return fs.readdirSync(folder).filter(file => file.endsWith('.json') && keyPattern.test(file.slice(0, -5)))
    .map(file => read(file.slice(0, -5)));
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
  const { key, revision, source, note, changes, verified } = input;
  check(['studio', 'local', 'user', 'plan'].includes(source) && text(note), 'Expected source and note');
  check(changes && Object.keys(changes).every(field => fields.includes(field)), 'Unknown field in changes');
  check(verified === undefined || (typeof verified === 'boolean' && source === 'studio'), 'Only studio can verify');
  check(key === undefined || keyPattern.test(key), 'Invalid key');
  check(!('stages' in changes) || (changes.stages && typeof changes.stages === 'object' && !Array.isArray(changes.stages)), 'Invalid stages');
  const all = projects();
  const current = key ? read(key) : {
    projectId: null, name: '', goal: '', next: '', blockers: [], scenes: [], shots: [],
    generations: [], stages: Object.fromEntries(stages.map(id => [id, 'unknown'])),
    history: [], revision: 0, verifiedAt: null
  };
  check(revision === current.revision, 'Stale revision. Read again and reconcile changes');
  const data = { ...current, ...changes };
  if (current.projectId) check(data.projectId === current.projectId, 'Cannot change project ID');
  if (current.createdAt) check(data.createdAt === current.createdAt, 'Different studio project creation date');
  if (data.projectId) {
    check(!all.some(item => item.key !== key && item.projectId === data.projectId), 'Project already exists. Read its key');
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
  data.history = [...current.history, { at: now, source, note, changes }];
  data.revision++;
  data.key = key || (data.projectId
    ? 'project-' + createHash('sha256').update(data.projectId).digest('hex')
    : 'draft-' + randomUUID());
  const file = path.join(folder, data.key + '.json');
  check(key || !fs.existsSync(file), 'File already exists');
  const temp = file + '.' + randomUUID() + '.tmp';
  try {
    fs.writeFileSync(temp, JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
    validate(JSON.parse(fs.readFileSync(temp, 'utf8')));
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
  return { key: data.key, revision: data.revision, stage: data.stage, next: data.next };
}

function save(input) {
  fs.mkdirSync(folder, { recursive: true });
  const lock = path.join(folder, '.write.lock');
  const fd = fs.openSync(lock, 'wx');
  try {
    fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, at: new Date().toISOString() }));
    return update(input);
  } finally {
    fs.closeSync(fd);
    fs.unlinkSync(lock);
  }
}

try {
  const [action, key] = process.argv.slice(2);
  let output;
  if (action === 'list') {
    output = projects().map(({ key, projectId, name, stage, stages, next, updatedAt, verifiedAt, revision }) =>
      ({ key, projectId, name, stage, stages, next, updatedAt, verifiedAt, revision }));
  } else if (action === 'read') {
    output = read(key);
  } else if (action === 'save') {
    output = save(JSON.parse(fs.readFileSync(0, 'utf8').replace(/^\uFEFF/, '')));
  } else {
    throw new Error('Use list, read KEY or save with JSON on stdin');
  }
  console.log(JSON.stringify(output, null, 2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}

