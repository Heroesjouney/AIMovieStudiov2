'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
const { spawn } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const rules = require('./setup-rules.cjs');
const engine = require('./engine.cjs');
const { readModels } = require('./models.cjs');

function inputError(message) {
  return new rules.SetupError('input.invalid', message);
}

async function jsonInput() {
  const chunks = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > 1024 * 1024) throw inputError('The input is too large.');
    chunks.push(chunk);
  }
  let input;
  try {
    input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw inputError('Expected one JSON object on standard input.');
  }
  if (!rules.object(input)) throw inputError('Expected one JSON object on standard input.');
  return input;
}

function readAnswer(input) {
  const extra = new Map([
    ['engine_installed', ['value']], ['engine_folder', ['path']],
  ]).get(input.answer);
  if (!extra || !rules.text(input.words)) throw inputError('Expected an answer and the director’s words.');
  const keys = ['answer', 'words', ...extra];
  if (Object.keys(input).length !== keys.length || keys.some((key) => !Object.hasOwn(input, key))
      || (extra.includes('path') && !rules.absolute(input.path))
      || (extra.includes('value') && typeof input.value !== 'boolean')) {
    throw inputError('The fields do not match this answer.');
  }
  return input;
}

function fileFacts(file) {
  try {
    const stat = fs.statSync(file);
    return stat.isFile() ? { size: stat.size, modifiedAt: stat.mtime.toISOString() } : { missing: true };
  } catch (error) {
    return ['ENOENT', 'ENOTDIR'].includes(error.code) ? { missing: true } : null;
  }
}

async function status(directory = rules.progressDirectory()) {
  const record = rules.readRecord(directory);
  const life = await downloadLife(record?.download, actualProcessIdentity);
  return { ...rules.checkState(record), download: downloadView(record, life).state };
}

async function skipCheck(input, directory = rules.progressDirectory()) {
  if (Object.keys(input).length !== 1 || !rules.text(input.words)) throw inputError('Expected the director’s words.');
  const saved = rules.checkState(rules.readRecord(directory));
  if (saved.check !== 'needed') return { check: saved.check };
  return rules.updateRecord((record) => {
    rules.skipCheck(record, input.words, new Date().toISOString());
    return { check: rules.checkState(record).check };
  }, directory);
}

const workflowDirectory = path.resolve(__dirname, '../../../../backend/core/workflows');
const comfyInstall = 'https://docs.comfy.org/installation';
const modelFolders = {
  unet: { api: 'diffusion_models', names: ['diffusion_models', 'unet'] },
  clip: { api: 'text_encoders', names: ['text_encoders', 'clip'] },
  text_encoders: { api: 'text_encoders', names: ['text_encoders', 'clip'] },
};

function engineFolderState(record, observed) {
  if (observed.state === 'running') return 'running';
  if (observed.scope === 'remote') return 'not_responding';
  const folder = record?.engine?.folder;
  if ((folder && fileFacts(path.join(folder, 'main.py'))?.missing) || record?.engine?.installed?.value === false) {
    return 'missing';
  }
  return 'not_responding';
}

// The running engine certainly reads its own folder. The studio's setting may still name an older install.
function configuredRoots(config, folder) {
  const configured = rules.absolute(config.models_dir) ? config.models_dir : null;
  const roots = [folder ? path.join(folder, 'models') : null, configured,
    ...(Array.isArray(config.extra_model_dirs) ? config.extra_model_dirs.filter(rules.absolute) : [])];
  return [...new Set(roots.filter(Boolean))];
}

function folderChoices(config, roots, folder, engineFolder) {
  const names = modelFolders[folder]?.names ?? [folder];
  const folders = roots.flatMap((root) => names.map((name) => path.join(root, name)));
  if (folder === 'checkpoints' && rules.absolute(config.checkpoints_dir)) {
    folders.splice(engineFolder ? names.length : 0, 0, config.checkpoints_dir);
  }
  return [...new Set(folders)];
}

function existingDirectories(choices) {
  const found = new Set();
  for (const folder of choices) {
    try {
      const resolved = fs.realpathSync(folder);
      if (fs.statSync(resolved).isDirectory()) found.add(resolved);
    } catch {
      // An unreadable directory cannot be a known destination.
    }
  }
  return [...found];
}

function freeSpace(folders) {
  const volumes = new Map();
  for (const folder of folders) {
    try {
      const stat = fs.statSync(folder, { bigint: true });
      if (volumes.has(stat.dev)) continue;
      const space = fs.statfsSync(folder, { bigint: true });
      let root = folder;
      while (path.dirname(root) !== root && fs.statSync(path.dirname(root), { bigint: true }).dev === stat.dev) {
        root = path.dirname(root);
      }
      const free = Number(space.bsize * space.bavail);
      volumes.set(stat.dev, { path: root, free: Number.isSafeInteger(free) ? free : null });
    } catch {
      // Free space is unknown for this volume.
    }
  }
  return [...volumes.values()];
}

function readEngine(studio, record, options) {
  return engine.readEngine(studio.engine, { docker: studio.docker, folder: record?.engine?.folder, ...options.engine });
}

async function collectCheck(model, options = {}) {
  const directory = options.directory ?? rules.progressDirectory();
  const record = rules.readRecord(directory);
  const studio = await engine.readStudio(options.studio);
  const observed = await readEngine(studio, record, options);
  return inspectFiles(model, { directory, record, studio, observed, sources: options.sources ?? rules.readSources() });
}

// What each approved file of the starter models looks like to the studio, the disk, and the engine.
async function inspectFiles(model, { directory, record, sources, studio, observed }) {
  const specs = sources.models.filter(({ id }) => !model || id === model);
  const folder = observed.folder ?? record?.engine?.folder ?? null;
  const state = engineFolderState(record, observed);
  const roots = configuredRoots(studio.engine, folder);
  const papers = specs.map((spec) => {
    const workflow = JSON.parse(fs.readFileSync(path.join(workflowDirectory, spec.workflow), 'utf8'));
    return { spec, facts: rules.workflowFacts(workflow) };
  });
  const folders = [...new Set(specs.flatMap(({ files }) => files.filter(({ folder }) => folder).map(({ folder }) => folder)))];
  const fileReplies = await Promise.all(folders.map((name) =>
    observed.request?.('/models/' + encodeURIComponent(modelFolders[name]?.api ?? name)).catch(() => null)));
  const listed = new Map(folders.map((name, index) => [name, Array.isArray(fileReplies[index]) ? fileReplies[index] : null]));
  const locations = new Map(folders.map((name) => [name, existingDirectories(folderChoices(studio.engine, roots, name, folder))]));
  const modelFacts = new Map();
  for (const { spec, facts } of papers) {
    const entries = new Map(spec.files.map((file) => [file.name, file]));
    const files = [...new Set(facts.files.map(({ name }) => name))].map((name) => {
      const entry = entries.get(name);
      const approved = entry && !spec.incomplete.includes(name) ? entry : { name, purpose: entry?.purpose };
      const directories = locations.get(entry?.folder) ?? [];
      const copies = directories.map((folder) => {
        const file = path.join(folder, name);
        return { ...fileFacts(file), path: file };
      }).filter((info) => info.size !== undefined);
      const disk = copies.length === 1 ? copies[0] : null;
      const checked = record?.files.find((file) => file.name === name);
      const partial = record?.download?.files.some((file) => file.name === name
        && fileFacts(file.partialPath)?.size !== undefined);
      const names = listed.get(entry?.folder);
      const seen = names ? names.includes(name) : undefined;
      const report = rules.fileReport(approved, { disk, checked, partial, seen });
      return { entry: approved, report, seen, disk, directories };
    });
    const verdict = rules.memoryVerdict(spec.id, process.platform, spec.memory.bytes, observed.memory);
    modelFacts.set(spec.id, { files, verdict });
  }
  const settings = [];
  if (observed.neededAddress) {
    settings.push({ name: 'ComfyUI address', current: studio.engine.url, needed: observed.neededAddress,
      where: 'Open a project, then Settings → ComfyUI.' });
  }
  if (observed.scope === 'local' && !existingDirectories(roots).length) {
    settings.push({ name: 'ComfyUI models folder', current: studio.engine.models_dir || null, needed: 'The local ComfyUI models folder',
      where: 'Open a project, then Settings → ComfyUI.' });
  }
  const unseen = [...modelFacts.values()].flatMap(({ files }) => files)
    .filter(({ report }) => report.state === 'not_seen').map(({ disk }) => disk.path);
  const [own] = observed.folder ? existingDirectories([path.join(observed.folder, 'models')]) : [];
  const [configured] = rules.absolute(studio.engine.models_dir) ? existingDirectories([studio.engine.models_dir]) : [];
  if (own && configured && own !== configured && unseen.some((file) => file.startsWith(configured + path.sep))) {
    settings.push({ name: 'ComfyUI models folder', current: studio.engine.models_dir, needed: own,
      where: 'Open a project, then Settings → ComfyUI.' });
  }
  return { directory, studio, sources, observed, state, modelFacts, settings,
    folders: [...new Set([...locations.values()].flat())] };
}

// Each limit covers one stage. Together with a request that is still open they stay under 60 seconds.
const checkLimits = { studio: 15_000, engine: 18_000, models: 12_000 };

async function within(limit, work, late) {
  let timer;
  try {
    return await Promise.race([work, new Promise((resolve, reject) => {
      timer = setTimeout(() => late instanceof Error ? reject(late) : resolve(late), limit);
    })]);
  } finally {
    clearTimeout(timer);
  }
}

// Results saved in the journals of all films on this computer.
function savedGenerations(directory) {
  const journal = require('../../aimovie-guide/scripts/journal.cjs');
  return path.resolve(journal.folder) === directory ? journal.projects().flatMap(({ generations }) => generations ?? []) : [];
}

const asksFolder = ({ state, folder, scopeReasons, late }) => state === 'running' && !folder && !late
  && scopeReasons.length === 1 && scopeReasons[0] === 'program';

function engineQuestion(record, observed, state) {
  if (asksFolder(observed)) return 'folder';
  const silent = state === 'not_responding' && observed.scope !== 'remote' && !observed.neededAddress;
  return silent && !record?.engine?.folder && !record?.engine?.installed ? 'installed' : null;
}

function studioProblem({ code }) {
  return code === 'studio.unexpected_service'
    ? { code, message: 'Another program answers at the address of the studio.', fix: 'Close that program, then start the studio.' }
    : { code: 'studio.unavailable', message: 'The studio did not answer.', fix: 'Start the studio server and check again.' };
}

function engineProblem(observed, state) {
  if (state === 'missing') {
    return { code: 'engine.missing', message: 'ComfyUI, which runs the local models, is not installed.',
      fix: 'Install ComfyUI and start it: ' + comfyInstall };
  }
  return { code: 'engine.not_responding', message: 'ComfyUI did not answer.',
    fix: observed.neededAddress ? 'Change the ComfyUI address in the studio settings to ' + observed.neededAddress + '.'
      : observed.scope === 'remote' ? 'Start ComfyUI on the other computer, or correct its address in the studio settings.'
        : 'Start ComfyUI and check again.' };
}

function saveCheck(record, observed, passed, at) {
  if (observed.state === 'running' && record.engine?.installed) delete record.engine.installed;
  if (observed.folder && observed.scope === 'local') record.engine = { ...record.engine, folder: observed.folder };
  if (passed) rules.passCheck(record, at);
}

// The disks of the models folders and of the studio itself, where films are saved.
function diskSpace(folders, options) {
  const root = options.studio?.root ?? (process.env.AIMOVIE_ROOT || path.resolve(__dirname, '../../../..'));
  const volumes = (options.space ?? freeSpace)([...folders, ...existingDirectories([root])]);
  return volumes.length ? volumes : null;
}

// Looks at the studio and the engine without changing either. A problem is part of the result.
async function check(options = {}) {
  const directory = path.resolve(options.directory ?? rules.progressDirectory());
  const limits = options.limits ?? checkLimits;
  const record = rules.readRecord(directory);
  let studio;
  try {
    studio = await within(limits.studio, engine.readStudio(options.studio), new rules.SetupError('studio.unavailable', 'Too slow.'));
  } catch (error) {
    if (!(error instanceof rules.SetupError)) throw error;
    return { check: rules.checkState(record).check, passed: false, studio: { state: 'not_responding' },
      engine: { state: 'not_checked', scope: 'unconfirmed', folder: record?.engine?.folder ?? null, ask: null },
      models: null, graphicsMemory: null, volumes: diskSpace([], options), problems: [studioProblem(error)],
      settings: [], restartNeeded: null, hasProject: null };
  }
  const read = (resource) => within(limits.engine, studio.request(resource).catch(() => null), null);
  const silent = { state: 'not_responding', scope: 'unconfirmed', scopeReasons: [], folder: null, memory: null };
  const [observed, projects, drivers] = await Promise.all([
    within(limits.engine, readEngine(studio, record, { engine: { remote: true, identifyWithin: limits.engine * 0.75, ...options.engine } }), silent),
    read('/api/projects/'), read('/api/generate/drivers'),
  ]);
  const [files, catalogue] = await Promise.all([
    within(limits.models, inspectFiles(undefined,
      { directory, record, studio, observed, sources: options.sources ?? rules.readSources() }), null),
    drivers && within(limits.models, readModels({ drivers, comfyConfig: studio.engine, engine: observed, record,
      generations: options.generations?.() ?? savedGenerations(directory) }), null),
  ]);
  const state = engineFolderState(record, observed);
  const passed = state === 'running';
  const now = new Date().toISOString();
  const saved = await rules.updateRecord((latest) => {
    saveCheck(latest, observed, passed, now);
    return { ...rules.checkState(latest), folder: latest.engine?.folder ?? null };
  }, directory);
  const ask = engineQuestion(record, observed, state);
  return {
    check: saved.check, passed, studio: { state: 'running' },
    engine: { state, scope: observed.scope, folder: ask === 'folder' || observed.scope === 'remote' ? null : saved.folder, ask },
    models: catalogue && catalogue.models.filter(({ local }) => local)
      .map(({ modelId, name, installed, confirmed }) => ({ modelId, name, installed, confirmed })),
    graphicsMemory: observed.memory ? { total: observed.memory } : null,
    volumes: diskSpace(files?.folders ?? [], options),
    problems: passed ? [] : [engineProblem(observed, state)],
    settings: files?.settings ?? [], restartNeeded: studio.restartNeeded,
    hasProject: Array.isArray(projects) ? projects.length > 0 : null,
  };
}

// The folder is saved only when it is the one that the answering program runs from.
async function answerFolder(input, options) {
  const directory = options.directory ?? rules.progressDirectory();
  const record = rules.readRecord(directory);
  const studio = await engine.readStudio(options.studio);
  if (!asksFolder(await readEngine(studio, record, options))) {
    throw new rules.SetupError('answer.not_asked', 'The folder of ComfyUI was not asked for.', {}, 2);
  }
  const { folder, folderReason } = await readEngine(studio, { engine: { folder: input.path } }, options);
  if (!folder) {
    throw new rules.SetupError('engine.folder_not_verified', 'This is not the folder of the ComfyUI that answers.',
      { reason: folderReason ?? 'not_proven' }, 2);
  }
  return rules.updateRecord((latest) => {
    latest.engine = { folder };
    return { saved: true };
  }, directory);
}

async function answer(input, options = {}) {
  const given = readAnswer(input);
  if (given.answer === 'engine_folder') return answerFolder(given, options);
  return rules.updateRecord((record) => rules.saveAnswer(record, given, new Date().toISOString()),
    options.directory ?? rules.progressDirectory());
}

function readModelOption(args, required = false) {
  if (!args.length && !required) return undefined;
  if (args.length === 2 && args[0] === '--model' && rules.modelIds.includes(args[1])) return args[1];
  throw inputError('Expected --model image or --model video.');
}


function requireLocal(context) {
  const { observed, state } = context;
  if (observed.scope === 'remote' || observed.neededAddress || (state === 'running' && observed.scope !== 'local')) {
    throw new rules.SetupError('engine.not_local', 'Local generation could not be confirmed.',
      { facts: observed.scopeReasons }, 2);
  }
  if (state === 'missing') throw new rules.SetupError('engine.missing', 'ComfyUI is missing.',
    { purpose: 'Runs the local generation models.', instructions: comfyInstall }, 2);
  if (state !== 'running') throw new rules.SetupError('engine.not_responding', 'ComfyUI is not responding.', {}, 2);
}

function volumeAt(folder) {
  const volumes = freeSpace([folder]);
  return volumes[0] ?? { path: folder, free: null };
}

function downloadPlan(context, chosen) {
  const files = Object.fromEntries([...context.modelFacts].filter(([id]) => !chosen || id === chosen)
    .map(([model, facts]) => [model, facts.files.map(({ entry, report, directories }) => ({
      ...report,
      item: { model, name: entry.name, size: entry.size, source: entry.source?.url, purpose: entry.purpose,
        // Folders come in a fixed order: the engine's own root first, and the current folder name before the old one.
        destination: directories.length ? path.join(directories[0], entry.name) : null,
        license: entry.license, checksumPublished: entry.sha256 !== null },
    }))]));
  return rules.downloadSelection(files);
}

function partialFor(record, item) {
  return record.download?.files.find((file) => file.name === item.name && file.source === item.source
    && file.size === item.size && path.dirname(file.partialPath) === path.dirname(item.destination));
}

async function plannedSpace(record, items, storage) {
  return rules.downloadSpace(await Promise.all(items.map(async (item) => {
    if (!item.destination) throw new rules.SetupError('download.destination_unknown',
      'The model folder could not be found.', { file: item.name }, 2);
    const volume = await storage(path.dirname(item.destination));
    const partial = partialFor(record, item);
    const received = partial && partial.state !== 'damaged' ? fileFacts(partial.partialPath)?.size : 0;
    return { ...item, free: volume.free, volume: volume.path, received: received ?? 0 };
  })));
}

function installedItem(context, agreed) {
  return [...context.modelFacts.values()].some(({ files }) => files.some(({ entry, disk, report }) =>
    report.state === 'installed' && entry.name === agreed.name && entry.size === agreed.size
    && entry.source?.url === agreed.source && disk?.path === agreed.destination));
}

function saveConsent(input, directory = rules.progressDirectory()) {
  if (!rules.object(input) || Object.keys(input).length !== 2 || !rules.text(input.words)
    || !/^offer-[a-f0-9-]{36}$/i.test(input.offerId ?? '')) {
    throw inputError('Expected offerId and the director’s words.');
  }
  return rules.updateRecord((record) => rules.acceptOffer(record, input.offerId, input.words,
    new Date().toISOString()), directory);
}

async function downloadList(chosen, options = {}) {
  const context = await (options.inspect ?? collectCheck)(undefined, options);
  requireLocal(context);
  const record = rules.readRecord(context.directory);
  const { items, withheld } = downloadPlan(context, chosen);
  const volumes = await plannedSpace(record ?? {}, items, options.storage ?? volumeAt);
  return rules.updateRecord((latest) => {
    const { consent } = rules.matchConsent(latest, items,
      { satisfied: (item) => installedItem(context, item) });
    const enough = volumes.every(({ missing }) => missing === 0);
    const offer = rules.storeOffer(latest, consent || !enough ? [] : items, new Date().toISOString());
    return { offerId: offer?.id ?? null, fit: context.modelFacts.get(chosen).verdict, items, withheld, volumes,
      totalSize: items.reduce((total, item) => total + item.size, 0), consentCovers: Boolean(consent) };
  }, context.directory);
}

async function actualProcessIdentity(pid) {
  const startedAt = await engine.processStart(pid);
  return startedAt ? String(startedAt) : null;
}

async function downloadLife(download, identity) {
  if (!download || download.endedAt) return 'ended';
  if (download.process) {
    return await identity(download.process.pid) === download.process.startedAt ? 'live' : 'ended';
  }
  return Date.now() - Date.parse(download.startedAt) < 10_000 ? 'starting' : 'ended';
}

function downloadView(record, life) {
  const download = record?.download;
  if (!download) return { state: 'none', files: [], completed: [], receivedBytes: 0, totalSize: 0 };
  const consent = record.consents.find(({ id }) => id === download.consentId);
  const completed = record.files.filter((file) => consent.items.some((item) =>
    item.usedAt && item.name === file.name && item.destination === file.path))
    .map(({ name, size, checksum }) => ({ name, size, checksum }));
  const files = download.files.map(({ name, size, state, reason, receivedBytes }) => {
    const died = life === 'ended' && !download.endedAt && !['damaged', 'interrupted'].includes(state);
    return { name, size, state: died ? 'interrupted' : state, receivedBytes,
      ...(died ? { reason: 'process_died' } : reason ? { reason } : {}) };
  });
  const state = life !== 'ended' ? 'running'
    : download.endedAt && !files.length && !consent.items.some((item) => !item.usedAt) ? 'finished' : 'stopped';
  return { state, downloadId: download.id,
    receivedBytes: files.reduce((total, file) => total + file.receivedBytes, 0)
      + completed.reduce((total, file) => total + file.size, 0),
    totalSize: consent.items.reduce((total, file) => total + file.size, 0),
    files, completed };
}

async function downloadStatus({ directory = rules.progressDirectory(), processIdentity = actualProcessIdentity } = {}) {
  const record = rules.readRecord(directory);
  return downloadView(record, await downloadLife(record?.download, processIdentity));
}

function spawnDownload(id, directory) {
  const runtime = path.resolve(__dirname, '../runtime');
  const log = path.join(runtime, id + '.log');
  fs.mkdirSync(runtime, { recursive: true, mode: 0o700 });
  const fd = fs.openSync(log, 'wx', 0o600);
  try {
    const child = spawn(process.execPath, [path.join(__dirname, 'download.cjs'), id], {
      env: { ...process.env, AIMOVIE_PROGRESS_DIR: directory }, detached: true, stdio: ['ignore', fd, fd],
      windowsHide: true,
    });
    const failure = new Promise((resolve) => {
      child.on('exit', (code) => resolve(code ? new Error('Download exited.') : null));
      child.on('error', resolve);
    });
    child.unref();
    return { log, failure };
  } finally {
    fs.closeSync(fd);
  }
}

function chooseDownload(context, record) {
  // Each model is agreed on its own. An agreement of the older setup may cover both.
  const full = downloadPlan(context);
  const plans = [...rules.modelIds.map((model) => downloadPlan(context, model)), full];
  let reasons = { reason: 'none_recorded' };
  for (const plan of plans) {
    if (!plan.items.length) continue;
    const matched = rules.matchConsent(record, plan.items, { satisfied: (item) => installedItem(context, item) });
    if (matched.consent) return { ...plan, consent: matched.consent };
    const closer = matched.reason === 'changed' && reasons.reason === 'changed'
      && matched.changes.length < reasons.changes.length;
    if (reasons.reason === 'none_recorded' || matched.reason === 'used_up' || closer) reasons = matched;
  }
  const withheld = full.withheld.find(({ reason }) => reason === 'mismatch')
    ?? full.withheld.find(({ reason }) => reason === 'not_seen')
    ?? full.withheld.find(({ reason }) => reason === 'blocked_file');
  if (withheld && !full.items.length) {
    const code = { mismatch: 'file.mismatch', not_seen: 'model.not_ready', blocked_file: 'download.file_blocked' }[withheld.reason];
    throw new rules.SetupError(code, 'The requested model files are not available for download.',
      { files: withheld.files }, 2);
  }
  throw new rules.SetupError('consent.required', 'The exact file list must be agreed first.',
    { reasons: [reasons.reason], ...(reasons.changes ? { changes: reasons.changes } : {}) }, 2);
}

async function downloadStart(options = {}) {
  const directory = options.directory ?? rules.progressDirectory();
  const identity = options.processIdentity ?? actualProcessIdentity;
  const old = rules.readRecord(directory);
  const life = await downloadLife(old?.download, identity);
  if (life !== 'ended') return downloadView(old, life);
  const context = await (options.inspect ?? collectCheck)(undefined, options);
  requireLocal(context);
  if (!old?.consents.length) throw new rules.SetupError('consent.required', 'No download has been agreed.',
    { reasons: ['none_recorded'] }, 2);
  const plan = chooseDownload(context, old);
  const volumes = await plannedSpace(old, plan.items, options.storage ?? volumeAt);
  if (volumes.some(({ missing }) => missing !== 0)) throw new rules.SetupError('download.not_enough_space',
    'There is not enough verified free space.', { volumes }, 2);
  const created = await rules.updateRecord((record) => {
    if (record.download?.id !== old.download?.id || record.download?.endedAt !== old.download?.endedAt
      || record.download?.process?.pid !== old.download?.process?.pid) return null;
    const current = chooseDownload(context, record);
    if (current.consent.id !== plan.consent.id) throw new rules.SetupError('consent.required', 'The offer changed.', {}, 2);
    const now = new Date().toISOString();
    for (const item of current.consent.items) {
      if (!item.usedAt && installedItem(context, item)) item.usedAt = now;
    }
    const files = current.items.map((item) => partialFor(record, item) ?? {
      name: item.name, size: item.size, source: item.source, state: 'waiting', receivedBytes: 0,
      partialPath: item.destination + '.aimovie-' + randomUUID() + '.part',
    });
    record.download = { id: 'download-' + randomUUID(), consentId: current.consent.id, startedAt: now, files };
    return record.download.id;
  }, directory);
  if (!created) return downloadStatus(options);

  let log;
  try {
    const launched = (options.launch ?? spawnDownload)(created, directory);
    log = launched.log;
    let failed = false;
    launched.failure.then((error) => { failed = Boolean(error); });
    const deadline = Date.now() + 10_000;
    while (!failed && Date.now() < deadline) {
      const record = rules.readRecord(directory);
      if (record.download?.id !== created || record.download.endedAt || record.download.process) {
        return downloadView(record, await downloadLife(record.download, identity));
      }
      await delay(40);
    }
  } catch {
    // Persist the failed start below so the next attempt can reuse the same consent.
  }
  await rules.updateRecord((record) => {
    if (record.download?.id === created && !record.download.process && !record.download.endedAt) {
      record.download.endedAt = new Date().toISOString();
    }
  }, directory);
  throw new rules.SetupError('download.start_failed', 'The download process did not report its start.', { log });
}

async function downloadStop(options = {}) {
  const directory = options.directory ?? rules.progressDirectory();
  const identity = options.processIdentity ?? actualProcessIdentity;
  const record = rules.readRecord(directory);
  const download = record?.download;
  const life = await downloadLife(download, identity);
  if (life === 'ended') return downloadView(record, life);
  if (life === 'starting') {
    await rules.updateRecord((latest) => {
      if (latest.download?.id === download.id && !latest.download.process && !latest.download.endedAt) {
        latest.download.endedAt = new Date().toISOString();
        for (const file of latest.download.files) Object.assign(file, { state: 'interrupted', reason: 'stopped' });
      }
    }, directory);
  }
  const current = rules.readRecord(directory)?.download;
  if (current?.id !== download.id || await downloadLife(current, identity) !== 'live') return downloadStatus(options);
  try {
    (options.signal ?? process.kill)(current.process.pid, 'SIGTERM');
  } catch (error) {
    if (error.code !== 'ESRCH') throw error;
  }
  const deadline = Date.now() + 10_000;
  do {
    const view = await downloadStatus(options);
    if (view.state !== 'running' || view.downloadId !== download.id) return view;
    await delay(40);
  } while (Date.now() < deadline);
  return downloadStatus(options);
}


function sameFile(before, after) {
  return before.ino === after.ino && before.dev === after.dev && before.size === after.size
    && before.mtimeMs === after.mtimeMs && before.ctimeMs === after.ctimeMs && after.isFile();
}

async function hashFile(handle) {
  const digest = createHash('sha256');
  for await (const bytes of handle.createReadStream({ autoClose: false, start: 0 })) digest.update(bytes);
  return digest.digest('hex');
}

async function compare(chosen, options = {}) {
  const context = await (options.inspect ?? collectCheck)(chosen, options);
  const files = [];
  const progress = options.report ?? ((message) => process.stderr.write(message + '\n'));
  for (const [model, { files: candidates }] of context.modelFacts) {
    for (const { disk, entry } of candidates) {
      if (!disk || !Object.hasOwn(entry, 'sha256')) continue;
      // Model files are often links to a shared store. Read the file that the link names.
      const target = await fs.promises.realpath(disk.path).catch(() => null);
      if (!target) continue;
      const before = await fs.promises.lstat(target).catch(() => null);
      if (!before?.isFile()) continue;
      const latest = rules.readRecord(context.directory);
      if (before.size !== entry.size) {
        const differs = !latest?.models[model].confirmation || await rules.updateRecord((record) => {
          const now = fileFacts(disk.path);
          if (now?.size === undefined || now.size === entry.size) return false;
          rules.removeConfirmation(record, model, 'file_changed', entry.name, new Date().toISOString());
          return true;
        }, context.directory);
        if (differs) files.push({ name: entry.name, checksum: 'mismatch' });
        continue;
      }
      const cached = latest?.files.find((file) => file.name === entry.name && file.path === disk.path
        && file.size === before.size && file.modifiedAt === before.mtime.toISOString()
        && file.expectedSha256 === entry.sha256);
      if (cached) {
        files.push({ name: entry.name, checksum: cached.checksum });
        continue;
      }
      let checksum = 'not_published';
      if (entry.sha256 !== null) {
        const handle = await fs.promises.open(target, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW)
          .catch((error) => { if (!['ENOENT', 'ELOOP'].includes(error.code)) throw error; return null; });
        if (!handle) continue;
        let timer;
        try {
          if (!sameFile(before, await handle.stat())) continue;
          const message = 'Comparing ' + entry.name;
          progress(message);
          timer = setInterval(() => progress(message), 9000);
          timer.unref();
          const actual = await (options.hash ?? hashFile)(handle, entry);
          if (!sameFile(before, await handle.stat())) continue;
          checksum = actual === entry.sha256.toLowerCase() ? 'match' : 'mismatch';
        } finally {
          if (timer) clearInterval(timer);
          await handle.close();
        }
      }
      const saved = await rules.updateRecord((record) => {
        let current;
        try {
          if (fs.realpathSync(disk.path) !== target) return false;
          current = fs.lstatSync(target);
        } catch { return false; }
        if (!sameFile(before, current)) return false;
        rules.saveFileFacts(record, model, { name: entry.name, path: disk.path, size: before.size,
          modifiedAt: before.mtime.toISOString(), expectedSha256: entry.sha256,
          checksum, at: new Date().toISOString() });
        return true;
      }, context.directory);
      if (saved) files.push({ name: entry.name, checksum });
    }
  }
  return { files };
}

async function main(args) {
  const [command] = args;
  if (command === 'compare') return compare(readModelOption(args.slice(1)));
  if (command === 'download') {
    const [, action, ...options] = args;
    if (action === 'list') return downloadList(readModelOption(options, true));
    if (options.length) throw inputError('This download command takes no options.');
    if (action === 'start') return downloadStart();
    if (action === 'status') return downloadStatus();
    if (action === 'stop') return downloadStop();
    throw inputError('Expected download list, start, status, or stop.');
  }
  if (args.length !== 1) throw inputError('Expected one setup command.');
  switch (command) {
    case 'consent':
      return saveConsent(await jsonInput());
    case 'status':
      return status();
    case 'check':
      return check();
    case 'skip-check':
      return skipCheck(await jsonInput());
    case 'answer':
      return answer(await jsonInput());
    default:
      throw inputError('Unknown setup command.');
  }
}

if (require.main === module) {
  main(process.argv.slice(2)).then(
    (result) => process.stdout.write(JSON.stringify(result) + '\n'),
    (error) => {
      const known = error instanceof rules.SetupError;
      process.exitCode = known ? error.exitCode : 1;
      const output = known
        ? { code: error.code, message: error.message, details: error.details }
        : { code: 'setup.failed', message: 'The setup command failed.', details: {} };
      process.stderr.write(JSON.stringify(output) + '\n');
    },
  );
}

module.exports = { main, status, check, checkLimits, skipCheck, answer, collectCheck, saveConsent, compare,
  downloadList, downloadStart, downloadStatus, downloadStop };
