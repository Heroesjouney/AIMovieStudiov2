'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
const { performance } = require('node:perf_hooks');
const { setTimeout: delay } = require('node:timers/promises');

const modelIds = ['image', 'video'];
const finalStates = ['succeeded', 'failed', 'stopped', 'unknown'];
const offerKinds = ['download', 'test', 'deletion'];
const text = (value) => typeof value === 'string' && value.trim().length > 0;
const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const utc = (value) => typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(value)
  && Number.isFinite(Date.parse(value));
const absolute = (value) => text(value) && path.isAbsolute(value);
// A path inside the repository, always written with '/'.
const repositoryPath = (value) => text(value) && !value.includes('\\') && !path.posix.isAbsolute(value)
  && !path.win32.isAbsolute(value) && path.posix.normalize(value) === value && !value.split('/').includes('..');
const integer = (value) => Number.isSafeInteger(value) && value >= 0;
const digest = (value) => typeof value === 'string' && /^[a-f\d]{64}$/i.test(value);
const namedId = (prefix) => (value) => text(value) && new RegExp(
  '^' + prefix + '-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$', 'i').test(value);
const modelId = (value) => modelIds.includes(value);
const oneOf = (...values) => (value) => values.includes(value);

class SetupError extends Error {
  constructor(code, message, details = {}, exitCode = 1) {
    super(message);
    this.code = code;
    this.details = details;
    this.exitCode = exitCode;
  }
}

function assert(condition, field) {
  if (!condition) throw new TypeError('Invalid setup field: ' + field);
}

function fields(value, required, optional = {}) {
  assert(object(value), 'expected object');
  for (const [key, check] of Object.entries(required)) assert(check(value[key]), key);
  for (const [key, check] of Object.entries(optional)) {
    if (Object.hasOwn(value, key)) assert(check(value[key]), key);
  }
}

function rows(list, field, key, check) {
  assert(Array.isArray(list), field);
  const seen = new Set();
  for (const row of list) {
    check(row);
    if (key) {
      const identity = typeof key === 'function' ? key(row) : row[key];
      assert(!seen.has(identity), field + ' duplicate item');
      seen.add(identity);
    }
  }
}

function httpsUrl(value) {
  if (!text(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.hash;
  } catch {
    return false;
  }
}

function validateItem(item, kind) {
  const optional = { usedAt: utc };
  if (kind === 'download') {
    fields(item, { name: text, size: (value) => integer(value) && value > 0,
      source: httpsUrl, destination: absolute }, optional);
  } else if (kind === 'test') {
    fields(item, { model: modelId, studioModelId: text }, optional);
  } else {
    fields(item, { projectId: text, createdAt: text, name: text, contents: Array.isArray }, optional);
    rows(item.contents, 'contents', (entry) => JSON.stringify([entry.type, entry.id]), (entry) => {
      fields(entry, { type: oneOf('scene', 'shot', 'asset', 'take', 'file'), id: text, sha256: digest });
    });
  }
}

function validateOffer(entry, accepted) {
  const prefix = accepted ? 'consent' : 'offer';
  fields(entry, {
    id: namedId(prefix), kind: oneOf(...offerKinds), at: utc, items: (value) => Array.isArray(value) && value.length > 0,
    ...(accepted ? { words: text } : {}),
  });
  const key = { download: 'name', test: 'model', deletion: 'projectId' }[entry.kind];
  rows(entry.items, 'items', key, (item) => {
    validateItem(item, entry.kind);
    assert(accepted || item.usedAt === undefined, 'offer item usedAt');
  });
}

function validateModel(state, model, consents) {
  fields(state, {}, { confirmation: object, removal: object, test: object });
  assert(!state.confirmation || !state.removal, 'confirmation and removal');
  if (state.removal) {
    fields(state.removal, { at: utc, detail: text, reason: oneOf(
      'file_missing', 'file_changed', 'engine_missing', 'engine_moved', 'test_failed', 'test_stopped',
    ) });
  }
  if (state.confirmation) {
    fields(state.confirmation, { at: utc, studioModelId: text, testId: namedId('test'),
      provenBy: oneOf('tool', 'director'), result: object });
    assert(model === 'video' || state.confirmation.provenBy === 'tool', 'image proof');
    fields(state.confirmation.result, { path: text, sha256: digest });
  }
  const test = state.test;
  if (!test) return;
  fields(test, { id: namedId('test'), consentId: namedId('consent'), startedAt: utc,
    state: oneOf('starting', 'running', 'awaiting_director', ...finalStates) }, {
    shotId: text, studioJobId: text, engineJobId: text, takeId: text, waitFrom: utc, cause: text, endedAt: utc,
  });
  const consent = consents.get(test.consentId);
  assert(consent?.kind === 'test' && consent.items.some((item) => item.model === model && item.usedAt), 'test consent');
  assert(finalStates.includes(test.state) === Boolean(test.endedAt), 'test endedAt');
  assert(test.state !== 'running' || (test.engineJobId && test.waitFrom), 'running test');
  assert(!test.cause || test.state === 'failed', 'test cause');
  assert(model === 'video' || (!test.takeId && test.state !== 'awaiting_director'), 'image test fields');
}

function validateDownload(download, consents) {
  fields(download, { id: namedId('download'), consentId: namedId('consent'), startedAt: utc,
    files: Array.isArray }, { endedAt: utc, process: object });
  const consent = consents.get(download.consentId);
  assert(consent?.kind === 'download', 'download consent');
  if (download.process) fields(download.process, { pid: (pid) => integer(pid) && pid > 0, startedAt: text });
  rows(download.files, 'download files', 'name', (file) => {
    fields(file, { name: text, partialPath: absolute, source: httpsUrl,
      size: (size) => integer(size) && size > 0, receivedBytes: integer,
      state: oneOf('waiting', 'downloading', 'verifying', 'interrupted', 'damaged') }, {
      reason: oneOf('connection_lost', 'stopped', 'process_died', 'no_space', 'size_mismatch',
        'checksum_mismatch', 'name_taken', 'source_refused', 'host_not_allowed'),
    });
    assert(file.receivedBytes <= file.size, 'receivedBytes');
    assert(!['interrupted', 'damaged'].includes(file.state) || file.reason, 'download reason');
  });
}

function validateRecord(record) {
  fields(record, { createdAt: utc, updatedAt: utc, models: object }, {
    startedAt: utc, completedAt: utc, launchChoice: object, refusals: Array.isArray,
    engine: object, files: Array.isArray, offers: Array.isArray, consents: Array.isArray,
    download: object, testProject: object, studioCheck: object, confirmedModels: Array.isArray, leftFiles: Array.isArray,
  });
  if (record.launchChoice) fields(record.launchChoice, { at: utc, words: text });
  if (record.engine) {
    fields(record.engine, {}, { folder: absolute, installed: object });
    assert(!record.engine.folder || !record.engine.installed, 'engine folder and installed');
    if (record.engine.installed) {
      fields(record.engine.installed, { value: (value) => typeof value === 'boolean', at: utc, words: text });
    }
  }
  assert(Object.keys(record.models).length === modelIds.length && modelIds.every((id) => Object.hasOwn(record.models, id)),
    'models');
  rows(record.refusals ?? [], 'refusals', null, (refusal) => {
    fields(refusal, { kind: oneOf('continue', 'recheck'), at: utc, words: text });
    if (refusal.kind === 'recheck') {
      fields(refusal, { model: modelId, removedAt: utc });
      assert(record.models[refusal.model]?.removal?.at === refusal.removedAt, 'refusal removal');
    }
  });
  rows(record.files ?? [], 'files', 'name', (file) => {
    fields(file, { name: text, path: absolute, size: integer, modifiedAt: utc, at: utc,
      expectedSha256: (value) => value === null || digest(value),
      checksum: oneOf('match', 'mismatch', 'not_published') });
    assert((file.expectedSha256 === null) === (file.checksum === 'not_published'), 'checksum');
  });
  rows(record.offers ?? [], 'offers', 'kind', (offer) => validateOffer(offer, false));
  rows(record.consents ?? [], 'consents', 'id', (consent) => validateOffer(consent, true));
  const consents = new Map((record.consents ?? []).map((entry) => [entry.id, entry]));
  for (const model of modelIds) validateModel(record.models[model], model, consents);
  const tests = Object.values(record.models).flatMap((model) => model.test ? [model.test] : []);
  assert(tests.filter((test) => !finalStates.includes(test.state)).length <= 1, 'active tests');
  if (record.download) validateDownload(record.download, consents);
  if (record.testProject) {
    fields(record.testProject, { name: text, requestedAt: utc }, { id: text, createdAt: text });
    assert(Boolean(record.testProject.id) === Boolean(record.testProject.createdAt), 'test project identity');
  }
  if (record.studioCheck) {
    fields(record.studioCheck, {}, { passedAt: utc, skip: object });
    assert(record.studioCheck.passedAt || record.studioCheck.skip, 'studio check result');
    if (record.studioCheck.skip) fields(record.studioCheck.skip, { at: utc, words: text });
  }
  rows(record.confirmedModels ?? [], 'confirmedModels', 'modelId', (entry) => {
    fields(entry, { modelId: text, at: utc, operation: text });
  });
  rows(record.leftFiles ?? [], 'leftFiles', 'path', (entry) => {
    fields(entry, { path: repositoryPath, at: utc, words: text });
  });
  return record;
}

function progressDirectory() {
  return path.resolve(process.env.AIMOVIE_PROGRESS_DIR ||
    path.join(process.env.AIMOVIE_ROOT || path.resolve(__dirname, '../../../..'), 'AIMovieProgress'));
}

function readRecord(directory = progressDirectory()) {
  const file = path.join(directory, 'setup.json');
  try {
    assert(fs.lstatSync(file).isFile(), 'regular record file');
    const record = validateRecord(JSON.parse(fs.readFileSync(file, 'utf8')));
    return { refusals: [], files: [], offers: [], consents: [], ...record };
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw new SetupError('record.damaged', 'Could not read the setup record.', { file }, 1);
  }
}

function processExists(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code !== 'ESRCH';
  }
}

function removeLockEntry(lock, entry) {
  try {
    fs.unlinkSync(path.join(lock, entry));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  try {
    fs.rmdirSync(lock);
  } catch (error) {
    if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(error.code)) throw error;
  }
}

async function acquireLock(directory) {
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const lock = path.join(directory, '.setup.lock');
  const candidate = fs.mkdtempSync(path.join(directory, '.setup-lock-'));
  const owner = process.pid + '-' + randomUUID();
  let pid;
  try {
    fs.writeFileSync(path.join(candidate, owner), '', { flag: 'wx', mode: 0o600 });
    const deadline = performance.now() + 5000;
    do {
      try {
        fs.renameSync(candidate, lock);
        return () => removeLockEntry(lock, owner);
      } catch (error) {
        if (!['EEXIST', 'ENOTEMPTY', 'EPERM', 'EACCES'].includes(error.code)) throw error;
      }
      let entries;
      try {
        entries = fs.readdirSync(lock);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        continue;
      }
      const [entry] = entries;
      const ownerMatch = /^(\d+)-[a-f\d-]{36}$/i.exec(entry ?? '');
      pid = ownerMatch ? Number(ownerMatch[1]) : undefined;
      if (entries.length === 1 && pid > 0 && !processExists(pid)) removeLockEntry(lock, entry);
      if (!entries.length) {
        try { fs.rmdirSync(lock); } catch (error) {
          if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(error.code)) throw error;
        }
      }
      await delay(15 + Math.random() * 15);
    } while (performance.now() < deadline);
    throw new SetupError('record.locked', 'Another process is writing the setup record.', { lock, pid });
  } finally {
    fs.rmSync(candidate, { recursive: true, force: true });
  }
}

async function updateRecord(mutate, directory = progressDirectory()) {
  const release = await acquireLock(directory);
  let temporary;
  try {
    const now = new Date().toISOString();
    const record = readRecord(directory) ?? {
      createdAt: now, updatedAt: now, models: { image: {}, video: {} },
      refusals: [], files: [], offers: [], consents: [],
    };
    const result = mutate(record);
    assert(!result || typeof result.then !== 'function', 'synchronous record updater');
    record.updatedAt = now;
    validateRecord(record);
    temporary = path.join(directory, '.setup-' + randomUUID() + '.tmp');
    fs.writeFileSync(temporary, JSON.stringify(record, null, 2) + '\n', { flag: 'wx', mode: 0o600, flush: true });
    fs.renameSync(temporary, path.join(directory, 'setup.json'));
    return result;
  } finally {
    try {
      if (temporary) fs.rmSync(temporary, { force: true });
    } finally {
      release();
    }
  }
}

module.exports = { SetupError, validateRecord, progressDirectory, readRecord, updateRecord,
  modelIds, finalStates, text, object, utc, absolute, integer, digest, httpsUrl, assert, fields, rows, oneOf };

const fileName = (value) => typeof value === 'string' && /^[\w.-]+\.safetensors$/.test(value);
const directoryName = (value) => text(value) && /^[\w-]+$/.test(value);
const positive = (value) => integer(value) && value > 0;

function validateSources(data) {
  try {
    fields(data, { hosts: Array.isArray, models: Array.isArray });
    const hosts = new Set(data.hosts);
    assert(hosts.size > 0 && hosts.size === data.hosts.length, 'source hosts');
    for (const host of hosts) {
      assert(text(host) && /^[a-z0-9]+(?:[a-z0-9.-]*[a-z0-9])?$/.test(host)
        && new URL('https://' + host).hostname === host, 'source host');
    }
    const files = new Set();
    const models = [];
    rows(data.models, 'source models', 'id', (model) => {
      fields(model, { id: modelId, studioModelId: text, workflow: (value) => text(value)
        && /^[\w-]+\.json$/.test(value), memory: object, files: Array.isArray, nodes: Array.isArray });
      fields(model.memory, { bytes: (value) => value === null || positive(value), note: text });
      rows(model.nodes, 'add-on nodes', 'type', (node) => {
        fields(node, { type: text, purpose: text, instructions: httpsUrl });
      });
      const incomplete = [];
      rows(model.files, 'source files', 'name', (file) => {
        fields(file, { name: fileName }, {
          purpose: text, folder: directoryName, size: positive, sha256: (value) => value === null || digest(value),
          license: object, access: oneOf('open', 'account', 'terms'), source: object, checkedAt: utc,
        });
        if (file.license) {
          fields(file.license, { name: text, url: httpsUrl }, { additional: Array.isArray });
          rows(file.license.additional ?? [], 'additional licenses', 'url', (license) => {
            fields(license, { name: text, url: httpsUrl });
          });
        }
        if (file.source) {
          fields(file.source, { revision: text, url: (value) => httpsUrl(value)
            && hosts.has(new URL(value).hostname) && !new URL(value).search });
        }
        assert(!files.has(file.name), 'duplicate source file');
        files.add(file.name);
        const required = ['purpose', 'folder', 'size', 'sha256', 'license', 'access', 'source', 'checkedAt'];
        if (required.some((key) => !Object.hasOwn(file, key))) incomplete.push(file.name);
      });
      models.push({ ...model, incomplete });
    });
    return { ...data, models };
  } catch {
    throw new SetupError('sources.invalid', 'Could not validate the approved source list.');
  }
}

function readSources(file = path.resolve(__dirname, '../references/sources.json')) {
  try {
    return validateSources(JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch {
    throw new SetupError('sources.invalid', 'Could not read the approved source list.');
  }
}

function workflowFacts(workflow) {
  const nodes = new Set();
  const files = [];
  for (const definition of Object.values(workflow)) {
    if (!text(definition?.class_type) || !object(definition.inputs)) continue;
    const node = definition.class_type;
    nodes.add(node);
    for (const [input, name] of Object.entries(definition.inputs)) {
      if (typeof name === 'string' && /\.(safetensors|ckpt|pth|pt|bin|gguf)$/i.test(name)) {
        files.push({ name, node, input });
      }
    }
  }
  return { nodes: [...nodes], files };
}

Object.assign(module.exports, { validateSources, readSources, workflowFacts });

function removeConfirmation(record, model, reason, detail, at) {
  const state = record.models[model];
  if (!state.confirmation) return false;
  delete state.confirmation;
  state.removal = { at, reason, detail };
  record.refusals = record.refusals.filter((refusal) => refusal.kind !== 'recheck' || refusal.model !== model);
  return true;
}

// New facts about a confirmed model's file end its confirmation in the same write.
function saveFileFacts(record, model, file) {
  const prior = record.files.find(({ name }) => name === file.name);
  if (file.checksum === 'mismatch'
    || (prior && ['path', 'size', 'modifiedAt'].some((field) => prior[field] !== file[field]))) {
    removeConfirmation(record, model, 'file_changed', file.name, file.at);
  }
  record.files = record.files.filter(({ name }) => name !== file.name);
  record.files.push(file);
}

function statusFromRecord(record) {
  const states = record?.models ?? { image: {}, video: {} };
  const complete = modelIds.every((model) => Boolean(states[model].confirmation));
  const changed = record?.completedAt ? modelIds.filter((model) => {
    const removal = states[model].removal;
    return removal && !record.refusals.some((refusal) => refusal.kind === 'recheck'
      && refusal.model === model && refusal.removedAt === removal.at);
  }) : [];
  let ask = null;
  if (!record?.launchChoice && !complete) {
    if (changed.length > 0) ask = 'recheck';
    else if (!record?.startedAt && !record?.completedAt) ask = 'first_launch';
    else if (!record.completedAt && !record.refusals.some((refusal) => refusal.kind === 'continue')) ask = 'continue';
  }
  const models = Object.fromEntries(modelIds.map((model) => {
    const { confirmation, removal } = states[model];
    return [model, {
      confirmed: Boolean(confirmation),
      ...(confirmation ? { confirmedAt: confirmation.at } : {}),
      ...(removal ? { removal } : {}),
    }];
  }));
  const tests = Object.values(states).flatMap((state) => state.test ? [state.test] : []);
  const test = tests.find((entry) => !finalStates.includes(entry.state))
    ?? tests.sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))[0];
  const download = record?.download;
  return { ask, complete, models, changed,
    download: !download ? 'none' : download.endedAt ? (download.files[0]?.state ?? 'completed') : 'running',
    test: test?.state ?? 'none' };
}

function assessConfirmationChanges(record, sources, facts) {
  const changes = [];
  for (const model of modelIds) {
    if (!record.models[model].confirmation) continue;
    if (facts.engine === 'missing') {
      changes.push({ model, reason: 'engine_missing', detail: record.engine.folder });
      continue;
    }
    const names = new Set(sources.models.find((entry) => entry.id === model)?.files.map((file) => file.name));
    for (const file of record.files) {
      if (!names.has(file.name)) continue;
      const observed = facts.files.get(file.path);
      if (!observed) continue;
      const reason = observed.missing ? 'file_missing'
        : observed.size !== file.size || observed.modifiedAt !== file.modifiedAt ? 'file_changed' : null;
      if (reason) {
        changes.push({ model, reason, detail: file.name });
        break;
      }
    }
  }
  return changes;
}

function saveAnswer(record, input, at) {
  const { answer, words, model, value } = input;
  const notAsked = () => new SetupError('answer.not_asked', 'This answer was not requested.', {}, 2);
  switch (answer) {
    case 'just_launch':
      record.launchChoice = { at, words };
      break;
    case 'decline_continue':
      record.refusals = record.refusals.filter((entry) => entry.kind !== 'continue');
      record.refusals.push({ kind: 'continue', at, words });
      break;
    case 'decline_recheck': {
      const removal = record.models[model].removal;
      if (!removal) throw notAsked();
      record.refusals = record.refusals.filter((entry) => entry.model !== model);
      record.refusals.push({ kind: 'recheck', model, removedAt: removal.at, at, words });
      break;
    }
    case 'engine_installed':
      if (record.engine?.folder) throw notAsked();
      record.engine = { ...record.engine, installed: { value, at, words } };
      if (!value) {
        for (const id of modelIds) removeConfirmation(record, id, 'engine_missing', 'ComfyUI', at);
      }
      break;
    default:
      throw notAsked();
  }
  return { saved: true };
}

Object.assign(module.exports, { removeConfirmation, saveFileFacts, statusFromRecord, assessConfirmationChanges, saveAnswer });

function memoryVerdict(model, platform, needed, available) {
  const memory = { needed: needed ?? null, available: available ?? null };
  if (model === 'video' && platform === 'darwin') {
    return { verdict: 'not_proven', reason: 'apple_computer', memory };
  }
  if (memory.needed === null) return { verdict: 'not_proven', reason: 'need_not_established', memory };
  if (memory.available === null) return { verdict: 'not_proven', reason: 'memory_unknown', memory };
  if (available < needed) return { verdict: 'does_not_fit', reason: 'memory_too_small', memory };
  return { verdict: 'fits', reason: null, memory };
}

function fileReport(entry, { disk, checked, partial, seen } = {}) {
  const authorized = positive(entry.size) && Object.hasOwn(entry, 'sha256') && entry.access;
  const blocked = !authorized ? 'no_entry' : entry.access === 'open' ? null : entry.access;
  const base = { name: entry.name, purpose: entry.purpose ?? null, size: entry.size ?? null, blocked };
  if (!disk) {
    return { ...base, state: partial ? 'partial' : seen === false ? 'missing' : 'not_checked' };
  }
  if (!authorized) return { ...base, state: 'not_checked' };
  if (disk.size !== entry.size) return { ...base, state: 'mismatch' };
  const current = checked && checked.path === disk.path && checked.size === disk.size
    && checked.modifiedAt === disk.modifiedAt && checked.expectedSha256 === entry.sha256;
  if (current && checked.checksum === 'mismatch') return { ...base, state: 'mismatch', checksum: 'mismatch' };
  // Named before a comparison, so that a large file is not read in vain.
  if (seen === false) return { ...base, state: 'not_seen', path: disk.path };
  if (!current) return { ...base, state: 'not_compared' };
  return { ...base, state: 'installed', checksum: checked.checksum };
}

function missingNodes(declarations, reported) {
  const present = reported && new Set(reported);
  return declarations.filter(({ type }) => !present?.has(type))
    .map((node) => ({ ...node, state: present ? 'missing' : 'not_checked' }));
}

function modelStep(model) {
  if (model.confirmed) return 'finish';
  if (model.nodes.length > 0 || model.files.some(({ state, blocked }) =>
    ['mismatch', 'not_seen', 'not_checked'].includes(state) || (blocked && !['installed', 'not_compared'].includes(state)))) {
    return 'attention';
  }
  if (model.files.some(({ state }) => state === 'not_compared')) return 'compare';
  if (model.resumable) return 'download_resume';
  if (model.files.some(({ state }) => state === 'missing' || state === 'partial')) return 'download_list';
  return model.ready ? 'test' : 'attention';
}

function nextStep({ scope, engine, settings = [], restartNeeded = false, models,
  imageConfirmed = Boolean(models.image?.confirmed), videoAllowed = imageConfirmed }) {
  if (scope === 'remote') return { nextStep: 'stop' };
  // A wrong address explains the silence, so the setting comes before the engine.
  if (engine !== 'missing' && settings.length) return { nextStep: 'setting' };
  // An unanswered engine first needs attention even if its local identity could not be read.
  if (engine !== 'running') return { nextStep: 'attention' };
  if (scope !== 'local') return { nextStep: 'stop' };
  if (restartNeeded) return { nextStep: 'setting' };
  const candidates = modelIds.filter((id) => models[id]).map((id) => [id, modelStep(models[id])]);
  const pending = candidates.filter(([, step]) => step !== 'finish');
  if (!pending.length) return { nextStep: 'finish' };
  const blocked = pending.some(([, step]) => step === 'attention');
  const withheld = { test: !imageConfirmed, download_list: !videoAllowed };
  const available = pending.find(([id, step]) => step !== 'attention' && !(id === 'video' && withheld[step]));
  if (blocked) return { nextStep: 'attention', ...(available ? { continueWith: available[0] } : {}) };
  return { nextStep: available?.[1] ?? 'attention' };
}

Object.assign(module.exports, { memoryVerdict, fileReport, missingNodes, nextStep });

const consentFields = {
  download: ['name', 'size', 'source', 'destination'],
  test: ['model', 'studioModelId'],
  deletion: ['projectId', 'createdAt', 'name', 'contents'],
};

function consentItem(kind, item) {
  return Object.fromEntries(consentFields[kind].map((field) => [field, structuredClone(item[field])]));
}

function storeOffer(record, kind, items, at) {
  record.offers = record.offers.filter((offer) => offer.kind !== kind);
  if (!items.length) return null;
  const offer = { id: 'offer-' + randomUUID(), kind, at, items: items.map((item) => consentItem(kind, item)) };
  record.offers.push(offer);
  return offer;
}

function acceptOffer(record, id, words, at) {
  if (!text(words)) throw new SetupError('input.invalid', 'The director’s words are required.');
  const current = record.offers.find((offer) => offer.id === id);
  if (!current) throw new SetupError('consent.offer_changed', 'The offer is no longer current.', {}, 2);
  const consent = { id: 'consent-' + randomUUID(), kind: current.kind, at, words,
    items: structuredClone(current.items) };
  record.offers = record.offers.filter((offer) => offer.id !== id);
  record.consents.push(consent);
  return { consentId: consent.id, kind: consent.kind };
}

function sortedContents(item) {
  return item.contents.map(({ type, id, sha256 }) => JSON.stringify([type, id, sha256])).sort();
}

function changedFields(kind, agreed, current) {
  return consentFields[kind].filter((field) => field === 'contents'
    ? JSON.stringify(sortedContents(agreed)) !== JSON.stringify(sortedContents(current))
    : agreed[field] !== current[field]);
}

// An agreement given before the latest attempt of a model must not start a repeat of it.
function consentSpent(record, consent, item) {
  if (item.usedAt) return true;
  const latest = consent.kind === 'test' ? record.models[item.model].test : null;
  return Boolean(latest && Date.parse(consent.at) <= Date.parse(latest.startedAt));
}

function matchConsent(record, kind, items, { satisfied = () => false } = {}) {
  const key = consentFields[kind][0];
  const candidates = record.consents.filter((consent) => consent.kind === kind).reverse();
  let usedUp = false;
  let closest = null;
  for (const consent of candidates) {
    const unused = consent.items.filter((entry) => !consentSpent(record, consent, entry));
    const active = unused.filter((entry) => !satisfied(entry));
    if (items.length && items.every((item) => consent.items.some((entry) =>
      consentSpent(record, consent, entry) && changedFields(kind, entry, item).length === 0))) usedUp = true;
    const pool = [...active];
    const changes = [];
    for (const item of items) {
      const index = pool.findIndex((entry) => entry[key] === item[key]);
      if (index < 0) {
        changes.push({ [key]: item[key], fields: [key] });
        continue;
      }
      const [entry] = pool.splice(index, 1);
      const fields = changedFields(kind, entry, item);
      if (fields.length) changes.push({ [key]: item[key], fields });
    }
    if (kind !== 'test') {
      changes.push(...pool.map((entry) => ({ [key]: entry[key], fields: [key] })));
    }
    if (!changes.length && items.length) return { consent };
    if (changes.length && (!closest || changes.length < closest.length)) closest = changes;
  }
  if (usedUp) return { reason: 'used_up' };
  if (!candidates.length) return { reason: 'none_recorded' };
  return { reason: 'changed', changes: closest ?? [] };
}

function videoDownloadsAllowed(record, models) {
  if (record?.models.image.confirmation) return true;
  if (['failed', 'stopped', 'unknown'].includes(record?.models.image.test?.state)) return false;
  return modelIds.every((model) => models.get(model)?.verdict.verdict === 'fits');
}

function downloadSelection(models, videoAllowed) {
  const items = [];
  const withheld = [];
  for (const model of modelIds) {
    const files = models[model];
    if (!files) continue;
    const outstanding = files.filter(({ state }) => state !== 'installed');
    const restricted = outstanding.filter(({ blocked }) => blocked);
    const mismatched = outstanding.filter(({ state }) => state === 'mismatch');
    const unseen = outstanding.filter(({ state }) => state === 'not_seen');
    const comparisons = restricted.filter(({ state }) => state === 'not_compared');
    const missingBlocked = restricted.filter(({ state }) => !['not_compared', 'mismatch', 'not_seen'].includes(state));
    const downloadFiles = outstanding.filter(({ state, blocked }) => !blocked && ['missing', 'partial'].includes(state));
    let reason;
    let named = [];
    if (mismatched.length) {
      reason = 'mismatch';
      named = mismatched;
    } else if (unseen.length) {
      reason = 'not_seen';
      named = unseen;
    } else if (missingBlocked.length) {
      reason = 'blocked_file';
      named = missingBlocked;
    } else if (comparisons.length) {
      reason = 'not_compared';
      named = comparisons;
    } else if (model === 'video' && !videoAllowed && downloadFiles.length) {
      reason = 'image_first';
    }
    if (reason) {
      withheld.push({ model, reason, files: named.map(({ item, blocked }) => ({ name: item.name, blocked })) });
    } else {
      items.push(...downloadFiles.map(({ item }) => item));
    }
  }
  return { items, withheld };
}

function downloadSpace(items) {
  const totals = new Map();
  for (const { volume, free, size, received = 0 } of items) {
    const entry = totals.get(volume) ?? { path: volume, free: free ?? null, size: 0, received: 0 };
    if (free == null || entry.free === null) entry.free = null;
    else entry.free = Math.min(entry.free, free);
    entry.size += size;
    entry.received += Math.min(Math.max(received, 0), size);
    totals.set(volume, entry);
  }
  return [...totals.values()].map(({ path, free, size, received }) => {
    const needed = size + Math.ceil(size / 10) - received;
    return { path, free, needed, missing: free === null ? null : Math.max(0, needed - free) };
  });
}

Object.assign(module.exports, { storeOffer, acceptOffer, consentSpent, matchConsent, videoDownloadsAllowed,
  downloadSelection, downloadSpace, changedFields });

function activeTest(record) {
  return modelIds.map((model) => ({ model, test: record?.models[model].test }))
    .find(({ test }) => test && !finalStates.includes(test.state));
}

function testSelection(record, facts, imageAvailable, chosen) {
  const image = record?.models.image;
  const video = record?.models.video;
  const imageFirst = !image?.confirmation || (!video?.confirmation && !imageAvailable);
  const bothFit = !['failed', 'stopped', 'unknown'].includes(image?.test?.state)
    && modelIds.every((id) => facts.get(id)?.ready && facts.get(id).verdict.verdict === 'fits');
  const items = [];
  const withheld = [];
  for (const model of modelIds) {
    if (chosen && model !== chosen) continue;
    const current = facts.get(model);
    const confirmed = record?.models[model].confirmation;
    if (confirmed && (model === 'video' || !imageFirst)) continue;
    if (model === 'video' && imageFirst && (!bothFit || chosen || !items.some((item) => item.model === 'image'))) {
      withheld.push({ model, reason: 'image_first' });
    } else if (!current?.ready) {
      withheld.push({ model, reason: 'not_ready' });
    } else {
      items.push({ model, studioModelId: current.spec.studioModelId,
        reason: confirmed ? 'test_image_gone' : 'not_confirmed' });
    }
  }
  return { items, withheld };
}

function matchingProject(saved, project) {
  return Boolean(saved?.id && saved.id === project.id && saved.createdAt === project.created_at);
}

function emptyRecoveryProject(saved, project) {
  if (!saved || saved.id || project.name !== saved.name || project.asset_count !== 0 || project.shot_count !== 0) return false;
  const created = project.created_at;
  const utcCreated = typeof created === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?$/.test(created)
    ? created + 'Z' : created;
  return Date.parse(utcCreated) >= Date.parse(saved.requestedAt);
}

Object.assign(module.exports, { activeTest, testSelection, matchingProject, emptyRecoveryProject });

function latestTest(record) {
  return activeTest(record) ?? modelIds.map((model) => ({ model, test: record?.models[model].test }))
    .filter(({ test }) => test).sort((a, b) => Date.parse(b.test.startedAt) - Date.parse(a.test.startedAt))[0];
}

function setTestOutcome(record, model, test, outcome, at) {
  const { state, cause, result, provenBy } = outcome;
  test.state = state;
  if (finalStates.includes(state)) test.endedAt = at;
  if (state === 'failed' && cause) test.cause = cause;
  if (result) test.result = result;
  if (outcome.words) test.playback = { at, words: outcome.words };
  if (state === 'failed' || state === 'stopped') {
    const reason = state === 'failed' ? 'test_failed' : 'test_stopped';
    removeConfirmation(record, model, reason, model, at);
    // The video is made from a confirmed test image, so it does not stay confirmed without one.
    if (model === 'image') removeConfirmation(record, 'video', reason, 'image', at);
  }
  if (state === 'succeeded') {
    const modelState = record.models[model];
    const studioModelId = record.consents.find(({ id }) => id === test.consentId).items
      .find((item) => item.model === model).studioModelId;
    modelState.confirmation = { at, studioModelId, testId: test.id, provenBy,
      result: { path: result.path, sha256: result.sha256 } };
    delete modelState.removal;
    record.refusals = record.refusals.filter((item) => item.model !== model);
    if (modelIds.every((id) => record.models[id].confirmation)) record.completedAt ??= at;
  }
}

Object.assign(module.exports, { latestTest, setTestOutcome });

function canonicalProjectData(value) {
  if (Array.isArray(value)) return value.map(canonicalProjectData);
  if (!object(value)) return value;
  return Object.fromEntries(Object.keys(value).sort().filter((key) =>
    !['created_at', 'updated_at', 'createdAt', 'updatedAt'].includes(key))
    .map((key) => [key, canonicalProjectData(value[key])]));
}

function projectRow(type, row, id = row.id) {
  assert(text(id), 'project content identity');
  return { type, id, name: row.name ?? row.path ?? id,
    sha256: createHash('sha256').update(JSON.stringify(canonicalProjectData(row))).digest('hex') };
}

function finalReport(record) {
  const models = Object.fromEntries(modelIds.map((id) => {
    const model = record?.models[id];
    return [id, model?.confirmation ? { confirmed: true } : { confirmed: false,
      reason: model?.removal?.reason ?? (model?.test?.state === 'failed' ? 'test_failed'
        : model?.test?.state === 'stopped' ? 'test_stopped' : 'not_confirmed') }];
  }));
  const unavailable = modelIds.filter((id) => !models[id].confirmed);
  return { complete: unavailable.length === 0, models, deletion: null,
    nextSkill: { propose: 'aimovie-guide', alternative: 'aimovie-tutor', unavailable } };
}

Object.assign(module.exports, { projectRow, finalReport });

// The first pass and the first skip stay for good. A later problem is reported, never stored here.
function passCheck(record, at) {
  if (record.studioCheck?.passedAt) return false;
  record.studioCheck = { ...record.studioCheck, passedAt: at };
  return true;
}

function skipCheck(record, words, at) {
  if (record.studioCheck) return false;
  record.studioCheck = { skip: { at, words } };
  return true;
}

// Only a result made by an engine on this computer may be passed here.
function confirmModel(record, id, operation, at) {
  if (record.confirmedModels?.some((entry) => entry.modelId === id)) return false;
  (record.confirmedModels ??= []).push({ modelId: id, at, operation });
  return true;
}

function leaveFiles(record, paths, words, at) {
  record.leftFiles ??= [];
  for (const file of paths) {
    if (!record.leftFiles.some((entry) => entry.path === file)) record.leftFiles.push({ path: file, at, words });
  }
}

// Models that have already produced a result here. The caller reads the generation rows from the journals.
function confirmedHere(record, generations = []) {
  const confirmed = new Set((record?.confirmedModels ?? []).map((entry) => entry.modelId));
  for (const model of modelIds) {
    const { confirmation, test } = record?.models[model] ?? {};
    if (confirmation) confirmed.add(confirmation.studioModelId);
    if (test?.state === 'succeeded') {
      const consent = record.consents.find(({ id }) => id === test.consentId);
      confirmed.add(consent.items.find((item) => item.model === model).studioModelId);
    }
  }
  for (const row of generations) if (row.status === 'completed' && text(row.modelId)) confirmed.add(row.modelId);
  return confirmed;
}

Object.assign(module.exports, { passCheck, skipCheck, confirmModel, leaveFiles, confirmedHere });
