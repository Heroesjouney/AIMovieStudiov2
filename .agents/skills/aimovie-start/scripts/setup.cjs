'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
const { spawn, execFile } = require('node:child_process');
const { promisify } = require('node:util');
const execLocal = promisify(execFile);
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
    ['engine_installed', ['value']], ['engine_folder', ['path']], ['video_plays', ['value']],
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
const comfyUpdate = 'https://docs.comfy.org/installation/update_comfyui';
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
  const readable = (resource) => observed.request?.(resource).catch(() => null);
  const folders = [...new Set(specs.flatMap(({ files }) => files.filter(({ folder }) => folder).map(({ folder }) => folder)))];
  const [nodeReply, fileReplies] = await Promise.all([
    readable('/object_info'),
    Promise.all(folders.map((name) => readable('/models/' + encodeURIComponent(modelFolders[name]?.api ?? name)))),
  ]);
  const nodeTypes = rules.object(nodeReply) ? Object.keys(nodeReply) : null;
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
    const declarations = facts.nodes.map((type) => spec.nodes.find((node) => node.type === type)
      ?? { type, purpose: 'This bundled ComfyUI node runs part of the workflow.', instructions: comfyUpdate });
    const nodes = rules.missingNodes(declarations, nodeTypes);
    const verdict = rules.memoryVerdict(spec.id, process.platform, spec.memory.bytes, observed.memory);
    const ready = observed.scope === 'local' && nodeTypes !== null && !nodes.length && files.length > 0
      && files.every(({ report, seen }) => report.state === 'installed' && seen === true);
    modelFacts.set(spec.id, { spec, files, nodes, verdict, ready });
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

// A verified file cannot be called ready while the answering engine did not return its file list.
function shownFile({ report, seen, disk }, state) {
  return state === 'running' && report.state === 'installed' && seen === undefined
    ? { ...report, state: 'not_checked', path: disk?.path } : report;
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

const asksFolder = ({ state, folder, scopeReasons }) => state === 'running' && !folder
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
    within(limits.engine, readEngine(studio, record, { engine: { remote: true, ...options.engine } }), silent),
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
  if (given.answer === 'video_plays') return answerVideo(given, options);
  if (given.answer === 'engine_folder') return answerFolder(given, options);
  return rules.updateRecord((record) => rules.saveAnswer(record, given, new Date().toISOString()),
    options.directory ?? rules.progressDirectory());
}

function readModelOption(args) {
  if (!args.length) return undefined;
  if (args.length === 2 && args[0] === '--model' && rules.modelIds.includes(args[1])) return args[1];
  throw inputError('Expected an optional --model image or --model video.');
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

function downloadPlan(context, record, chosen) {
  const files = Object.fromEntries([...context.modelFacts].filter(([id]) => !chosen || id === chosen)
    .map(([model, facts]) => [model, facts.files.map(({ entry, report, directories }) => ({
      ...report,
      item: { model, name: entry.name, size: entry.size, source: entry.source?.url, purpose: entry.purpose,
        // Folders come in a fixed order: the engine's own root first, and the current folder name before the old one.
        destination: directories.length ? path.join(directories[0], entry.name) : null,
        license: entry.license, checksumPublished: entry.sha256 !== null },
    }))]));
  return rules.downloadSelection(files, rules.videoDownloadsAllowed(record, context.modelFacts));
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
  const { items, withheld } = downloadPlan(context, record, chosen);
  const volumes = await plannedSpace(record ?? {}, items, options.storage ?? volumeAt);
  return rules.updateRecord((latest) => {
    const { consent } = rules.matchConsent(latest, 'download', items,
      { satisfied: (item) => installedItem(context, item) });
    const enough = volumes.every(({ missing }) => missing === 0);
    const offer = rules.storeOffer(latest, 'download', consent || !enough ? [] : items, new Date().toISOString());
    return { offerId: offer?.id ?? null, items, withheld, volumes,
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
  const full = downloadPlan(context, record);
  const plans = [full, ...rules.modelIds.map((model) => downloadPlan(context, record, model))];
  let reasons = { reason: 'none_recorded' };
  for (const plan of plans) {
    if (!plan.items.length) continue;
    const matched = rules.matchConsent(record, 'download', plan.items,
      { satisfied: (item) => installedItem(context, item) });
    if (matched.consent) return { ...plan, consent: matched.consent };
    if (reasons.reason === 'none_recorded' || matched.reason === 'used_up') reasons = matched;
  }
  const withheld = full.withheld.find(({ reason }) => reason === 'mismatch')
    ?? full.withheld.find(({ reason }) => reason === 'not_seen')
    ?? full.withheld.find(({ reason }) => reason === 'blocked_file')
    ?? full.withheld.find(({ reason }) => reason === 'image_first');
  if (withheld && !full.items.length) {
    const code = { mismatch: 'file.mismatch', not_seen: 'model.not_ready', blocked_file: 'download.file_blocked',
      image_first: 'model.image_first' }[withheld.reason];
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


const testName = 'AI Movie Studio Setup Test';
const testImagePrompt = 'A yellow ceramic cup on a blue table in soft window light, still-life photograph.';
const testVideoPrompt = 'A still-life shot of the cup with a slight change in light. Static camera. No speech or music.';
const videoSeconds = 4;
const collectTimeout = 60_000;

function requireTestEngine(context) {
  requireLocal(context);
  if (context.studio.restartNeeded) {
    throw new rules.SetupError('engine.restart_needed', 'Restart the studio server before testing.', {}, 2);
  }
  if (!context.studio.fresh) {
    throw new rules.SetupError('engine.not_local', 'The studio server start time could not be confirmed.',
      { facts: ['studio_start'] }, 2);
  }
}

function segment(value) {
  if (!rules.text(value) || !/^[a-zA-Z0-9_-]+$/.test(value)) throw inputError('Invalid studio identifier.');
  return encodeURIComponent(value);
}

function mediaFile(value, root = process.env.AIMOVIE_ROOT || path.resolve(__dirname, '../../../..')) {
  if (!rules.text(value) || !value.startsWith('/assets/')) return null;
  const parts = value.slice('/assets/'.length).split('/');
  if (!parts.length || parts.some((part) => !/^[\w.-]+$/.test(part) || ['.', '..'].includes(part))) return null;
  const assets = path.join(root, 'backend/assets');
  const filename = path.join(assets, ...parts);
  try {
    const real = fs.realpathSync(filename);
    const prefix = fs.realpathSync(assets) + path.sep;
    return real.startsWith(prefix) && fs.statSync(real).isFile() ? real : null;
  } catch {
    return null;
  }
}

async function imageUsable(confirmation) {
  const file = mediaFile(confirmation?.result.path);
  if (!file) return false;
  const handle = await fs.promises.open(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW).catch(() => null);
  if (!handle) return false;
  try {
    return await hashFile(handle) === confirmation.result.sha256;
  } catch {
    return false;
  } finally {
    await handle.close();
  }
}

function assertNoTest(record) {
  const active = rules.activeTest(record);
  if (active) throw new rules.SetupError('test.in_progress', 'A setup test is already in progress.',
    { testId: active.test.id, model: active.model }, 2);
}

function modelNotReady(context, chosen) {
  const models = [...context.modelFacts].filter(([model]) => !chosen || model === chosen);
  const files = models.flatMap(([, spec]) => spec.files.map((file) => shownFile(file, context.state)))
    .filter((entry) => entry && entry.state !== 'installed');
  const nodes = models.flatMap(([, spec]) => spec.nodes);
  if (files.some((file) => file.state === 'mismatch')) {
    throw new rules.SetupError('file.mismatch', 'A file differs from its approved source.', { files }, 2);
  }
  if (files.some((file) => file.state === 'not_compared') && !files.some((file) => file.state === 'not_seen')) {
    throw new rules.SetupError('file.not_compared', 'Compare the starter file checksums first.', { files }, 2);
  }
  throw new rules.SetupError('model.not_ready', 'No selected model is ready to test.', { files, nodes }, 2);
}

async function testOffer(chosen, options = {}) {
  const context = await (options.inspect ?? collectCheck)(undefined, options);
  requireTestEngine(context);
  const prior = rules.readRecord(context.directory);
  assertNoTest(prior);
  const image = prior?.models.image.confirmation;
  const usable = await (options.imageUsable ?? imageUsable)(image);
  return rules.updateRecord((record) => {
    assertNoTest(record);
    const selection = rules.testSelection(record, context.modelFacts,
      usable && record.models.image.confirmation?.testId === image?.testId, chosen);
    const { items, withheld } = selection;
    if (!items.length && withheld.some((entry) => entry.reason === 'not_ready')) modelNotReady(context, chosen);
    const offer = rules.storeOffer(record, 'test', items, new Date().toISOString());
    return { offerId: offer?.id ?? null, items, videoSeconds, withheld };
  }, context.directory);
}

function chooseTest(record, context, usable) {
  const selected = rules.testSelection(record, context.modelFacts, usable);
  for (const item of selected.items) {
    const match = rules.matchConsent(record, 'test', [item]);
    if (!match.consent) continue;
    if (item.model === 'video') {
      const prior = record.models.image.test;
      const sameImageRequired = match.consent.items.some(({ model }) => model === 'image');
      if (!usable || !record.models.image.confirmation || (sameImageRequired
        && (prior?.state !== 'succeeded' || prior.consentId !== match.consent.id))) {
        throw new rules.SetupError('model.image_first', 'A successful image from this agreement is required.', {}, 2);
      }
    }
    return { item, consent: match.consent };
  }
  if (selected.withheld.some(({ reason }) => reason === 'image_first')
      && record.consents.some((entry) => entry.kind === 'test' && entry.items.some(
        (item) => item.model === 'video' && !rules.consentSpent(record, entry, item)))) {
    throw new rules.SetupError('model.image_first', 'Confirm the test image before the video.', {}, 2);
  }
  if (!selected.items.length && selected.withheld.some(({ reason }) => reason === 'not_ready')) modelNotReady(context);
  const consents = record.consents.filter(({ kind }) => kind === 'test');
  const reason = !consents.length ? 'none_recorded'
    : consents.every((entry) => entry.items.every((item) => rules.consentSpent(record, entry, item))) ? 'used_up' : 'changed';
  throw new rules.SetupError('consent.required', 'Agree to the exact test before starting it.', { reasons: [reason] }, 2);
}

async function updateTest(directory, model, id, mutate) {
  return rules.updateRecord((record) => {
    const test = record.models[model].test;
    if (test?.id !== id) throw new rules.SetupError('test.unknown_result', 'The test identity changed.', {}, 3);
    return mutate(test, record);
  }, directory);
}

async function ensureProject(context, model, testId) {
  const { directory, studio } = context;
  const projects = await studio.request('/api/projects/');
  if (!Array.isArray(projects)) throw new rules.SetupError('test.failed', 'The test project list could not be read.');
  const held = await updateTest(directory, model, testId, (test, record) => {
    const prior = record.testProject;
    const known = projects.find((project) => rules.matchingProject(prior, project));
    if (known) return { saved: prior, found: known };
    const possible = projects.filter((project) => rules.emptyRecoveryProject(prior, project));
    if (possible.length === 1) return { saved: prior, found: possible[0] };
    if (prior && !prior.id && !projects.some(({ name }) => name === prior.name)) return { saved: prior };
    const used = new Set(projects.map(({ name }) => name));
    const name = used.has(testName) ? testName + ' ' + randomUUID().slice(0, 8) : testName;
    record.testProject = { name, requestedAt: new Date().toISOString() };
    return { saved: record.testProject };
  });
  const create = () => studio.request('/api/projects/', { method: 'POST',
    body: { name: held.saved.name, description: 'Temporary project for local setup generation tests.' } });
  const created = held.found ?? await create().catch(async (error) => {
    if (error.details?.status !== 409) throw error;
    // Different names can share one studio identity. Leave that project alone and use another name.
    held.saved = await updateTest(directory, model, testId, (test, record) => {
      record.testProject = { name: testName + ' ' + randomUUID().slice(0, 8), requestedAt: new Date().toISOString() };
      return record.testProject;
    });
    return create();
  });
  if (created.name !== held.saved.name || !rules.text(created.created_at)) {
    throw new rules.SetupError('test.failed', 'The test project could not be identified.');
  }
  segment(created.id);
  return updateTest(directory, model, testId, (test, record) => {
    if (record.testProject?.name !== held.saved.name || record.testProject?.requestedAt !== held.saved.requestedAt) {
      throw new rules.SetupError('test.failed', 'The test project changed during setup.');
    }
    Object.assign(record.testProject, { id: created.id, createdAt: created.created_at });
    return record.testProject;
  });
}

function knownCause(reply) {
  const text = reply?.error_message;
  if (!rules.text(text)) return null;
  if (/out of memory|allocation failed/i.test(text)) return 'The engine ran out of memory.';
  if (/failed to connect|connection|timeout|timed out/i.test(text)) return null;
  if (/not found|no such file/i.test(text)) return 'The studio or engine could not find a required file.';
  return 'The studio or engine refused the test request.';
}

// Folder names may contain spaces and apostrophes, so a path runs up to its last separator.
const pathPart = String.raw`(?:[^\\/:*?"<>|\n']|(?<=\w)'(?=\w))+`;
const privateText = [
  [/\bfile:\/\//gi, ''],
  [/\b[a-z][a-z\d+.-]*:\/\/\S+/gi, '[address]'],
  // Tokens
  [/\bbearer\s+\S+/gi, '[token]'],
  [/\bhf_[a-z\d]{10,}/gi, '[token]'],
  [/\b(?:sk|ghp|gho|github_pat)[-_][\w-]{10,}/gi, '[token]'],
  [/\beyJ[\w-]+\.[\w.-]+/g, '[token]'],
  [/[?&][\w.-]+=\S+/g, '[token]'],
  [/\b(?:[\w-]*(?:token|secret|password|passwd|api[_-]?key)|authorization|signature)["']?(?:\s*=\s*\S+|\s*:\s*(?=\S*\d)["']?[\w.~+/=-]{6,}["']?)/gi, '[token]'],
  // Paths
  [/(["'`])(?:[a-z]:[\\/]|[\\/]{1,2}|~[\\/])(?!["'`])[^"`\n]+?\1(?!\w)/gi, '[path]'],
  [new RegExp(String.raw`(?:\b[a-z]:)?[\\/]+(?:users|home)[\\/]+${pathPart}(?=[:*?"<>|\n]|$)`, 'gi'), '[path]'],
  [new RegExp(String.raw`(?:\b[a-z]:[\\/]+|\\\\+|~[\\/]+|(?<![\w.\]\\/])/(?=[^\s\\/]+/))(?:${pathPart}[\\/]+)*[^\s\\/:'",;()<>|]*`, 'gi'),
    '[path]'],
  // Addresses without a scheme
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[address]'],
  [/\[[\da-f:.%]*:[\da-f:.%]*\]:\d+\S*/gi, '[address]'],
  [/(?<![\w:])(?=[\da-f:]*::)[\da-f]{1,4}(?::[\da-f]{0,4}){2,7}(?![\w:])/gi, '[address]'],
  [/\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?(?:[/?]\S*)?/g, '[address]'],
  [/\blocalhost\b(?::\d+)?(?:[/?]\S*)?/gi, '[address]'],
  [/\b(?:[a-z\d-]+\.)+(?!(?:py|js|json|safetensors|ckpt|pth?|bin|gguf|c|cc|cpp|h|cu|so|dll)\b)[a-z]{2,}:\d{2,5}\b(?:[/?]\S*)?/gi, '[address]'],
  [/\b(?:[a-z\d-]+\.)+(?:com|net|org|edu|gov|lan|internal|io|dev|app|cloud|ua|eu|de|uk)\b(?:[/?]\S*)?/gi, '[address]'],
  [/\b[a-z][\w-]*:\d{2,5}[/?]\S*/gi, '[address]'],
  [/\b[a-z]\w*(?:-\w+)+:\d{4,5}\b/gi, '[address]'],
];

function shortCause(text) {
  // Clean first: a shortened address or path could no longer be recognized.
  const clean = privateText.reduce((result, [pattern, name]) => result.replace(pattern, name), text.slice(0, 4000))
    .replace(/\s+/g, ' ').trim();
  if (!/[\p{L}\d]/u.test(clean.replace(/\[(?:address|path|token)\]/g, ''))) return null;
  return clean.slice(0, 200).trim();
}

// The job ran and failed, so its own error is the cause, even when it is not a familiar one.
function engineCause(message) {
  if (!rules.text(message)) return null;
  if (/out of memory|allocation failed/i.test(message)) return 'The engine ran out of memory.';
  return shortCause(message);
}

// Preparation keeps the usual limit for each request. The submission may use all the time that is left.
function limitStart(studio, begun, options) {
  const readLimit = options.readLimit ?? 10_000;
  const deadline = begun + (options.startLimit ?? 90_000);
  const left = () => Math.max(1, Math.ceil(deadline - performance.now()));
  return {
    request: (resource, request) => studio.request(resource, { ...request, timeout: Math.min(readLimit, left()) }),
    submit(resource, request, sending) {
      if (left() < readLimit) throw new Error('Too little time is left to wait for an answer.');
      sending();
      return studio.request(resource, { ...request, timeout: left() });
    },
  };
}

async function submitTest(context, reserved, project, sending) {
  const { item, image, id } = reserved;
  const { studio, directory } = context;
  const model = item.model;
  if (model === 'image') {
    const params = new URLSearchParams({ prompt: testImagePrompt, model_id: item.studioModelId,
      width: '768', height: '768' });
    return studio.submit('/api/generate/image?' + params, { method: 'POST' }, sending);
  }
  const shot = await studio.request('/api/shots/', { method: 'POST', body: {
    project_id: project.id, name: 'Setup video test', description: 'Local four-second test',
  } });
  segment(shot.id);
  await updateTest(directory, model, id, (test) => { test.shotId = shot.id; });
  return studio.submit('/api/shots/video', { method: 'POST', body: {
    shot_id: shot.id, project_id: project.id, model_id: item.studioModelId, prompt: testVideoPrompt,
    mode: 'i2v', duration_seconds: videoSeconds, first_frame_path: image, last_frame_path: image,
    skip_continuity: true,
  } }, sending);
}

async function testStart(options = {}) {
  const begun = performance.now();
  const context = await (options.inspect ?? collectCheck)(undefined, options);
  const starting = { ...context, studio: limitStart(context.studio, begun, options) };
  requireTestEngine(context);
  const prior = rules.readRecord(context.directory);
  assertNoTest(prior);
  const image = prior?.models.image.confirmation;
  const usable = await (options.imageUsable ?? imageUsable)(image);
  const reserved = await rules.updateRecord((record) => {
    assertNoTest(record);
    if (deletionInProgress(record.testProject)) throw projectChanged();
    const { item, consent } = chooseTest(record, context,
      usable && record.models.image.confirmation?.testId === image?.testId);
    const now = new Date().toISOString();
    const id = 'test-' + randomUUID();
    const agreed = consent.items.find((entry) => entry.model === item.model);
    agreed.usedAt = now;
    record.models[item.model].test = { id, consentId: consent.id, state: 'starting', startedAt: now };
    return { id, item, startedAt: now, image: image?.result.path };
  }, context.directory);
  const model = reserved.item.model;
  let project;
  let reply;
  let failed;
  let sent = false;
  try {
    project = await ensureProject(starting, model, reserved.id);
    const identity = await starting.studio.request('/api/projects/' + segment(project.id));
    if (!rules.matchingProject(project, identity)) throw new rules.SetupError('test.failed', 'The test project changed.');
    reply = await submitTest(starting, reserved, project, () => { sent = true; });
  } catch (error) {
    failed = error;
  }
  const engineJobId = reply?.metadata?.prompt_id;
  const now = new Date().toISOString();
  if (failed || reply?.status === 'failed' || !rules.text(engineJobId) || !rules.text(reply?.job_id)) {
    // Nothing was generated when the request was never sent or was refused. Any other lost answer proves nothing.
    const refused = failed?.details?.status >= 400 && failed.details.status < 500;
    const known = failed ? !sent || refused : reply?.status === 'failed'
      && !/failed to connect|connection|timeout|timed out/i.test(reply.error_message ?? '');
    const cause = !known ? null : !failed ? knownCause(reply)
      : sent ? 'The studio refused the test request.' : 'The studio could not prepare the test project.';
    await updateTest(context.directory, model, reserved.id, (test, record) => {
      rules.setTestOutcome(record, model, test, { state: known ? 'failed' : 'unknown', cause }, now);
    });
    if (known) throw new rules.SetupError('test.failed', 'The test was refused.', { cause });
    throw new rules.SetupError('test.unknown_result', 'The engine job could not be identified.', {}, 3);
  }
  await updateTest(context.directory, model, reserved.id, (test) => {
    Object.assign(test, { state: 'running', waitFrom: now, studioJobId: reply.job_id, engineJobId });
    if (model === 'video' && rules.text(reply.take_id)) test.takeId = reply.take_id;
  });
  return { testId: reserved.id, model, studioModelId: reserved.item.studioModelId, state: 'running',
    startedAt: reserved.startedAt, project: { id: project.id, name: project.name } };
}


function clockNow(options) {
  return options.now?.() ?? new Date();
}

function testView(record, now, observed = 'not_responding') {
  const latest = rules.latestTest(record);
  if (!latest) return { state: 'none' };
  const { model, test } = latest;
  const consent = record.consents.find(({ id }) => id === test.consentId);
  const nextTest = model === 'image' && test.state === 'succeeded'
    && consent.items.some((item) => item.model === 'video' && !rules.consentSpent(record, consent, item)) ? 'video' : null;
  const result = test.result ?? record.models[model].confirmation?.result;
  return { testId: test.id, model, state: test.state, engine: observed,
    elapsedSeconds: Math.max(0, Math.floor((+now - Date.parse(test.startedAt)) / 1000)),
    waitingLimitReached: test.state === 'running' && +now - Date.parse(test.waitFrom) >= 30 * 60_000,
    cause: test.cause ?? null, nextTest,
    ...(result && ['succeeded', 'awaiting_director'].includes(test.state)
      ? { result: { path: result.path, file: result.file ?? mediaFile(result.path) } } : {}) };
}

async function testServices(record, options) {
  if (options.services) return options.services();
  try {
    const studio = await engine.readStudio(options.studio);
    const observed = await readEngine(studio, record, options);
    if (record.engine?.folder && observed.folder && record.engine.folder !== observed.folder) {
      return { studio, observed: { scope: 'unconfirmed', state: 'not_responding' } };
    }
    return { studio, observed };
  } catch (error) {
    if (!(error instanceof rules.SetupError)) throw error;
    return { studio: null, observed: { scope: 'unconfirmed', state: 'not_responding' } };
  }
}

async function jobFacts(observed, test) {
  // The engine moves a job from the queue to the history in one step. Reading the queue first cannot miss it.
  const queue = await observed.request('/queue').catch(() => null);
  const history = await observed.request('/history/' + segment(test.engineJobId)).catch(() => null);
  if (!rules.object(history) || !Array.isArray(queue?.queue_running) || !Array.isArray(queue.queue_pending)) return null;
  const entry = history[test.engineJobId];
  const error = entry?.status?.messages?.find((message) => ['execution_error', 'execution_interrupted'].includes(message[0]));
  return { failed: entry?.status?.status_str === 'error' || Boolean(error),
    cause: error ? engineCause(error[1]?.exception_message) : null,
    complete: entry?.status?.completed === true || entry?.status?.status_str === 'success',
    queued: [...queue.queue_pending, ...queue.queue_running].some((row) => row[1] === test.engineJobId) };
}

async function proveMedia(model, resource, shot) {
  const file = mediaFile(resource);
  if (!file) return null;
  const handle = await fs.promises.open(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW).catch(() => null);
  if (!handle) return null;
  try {
    const before = await handle.stat();
    if (!before.size) return null;
    const sha256 = await hashFile(handle);
    if (!sameFile(before, await fs.promises.stat(file))) return null;
    if (model === 'video') {
      if (!shot?.last_frame_path || !mediaFile(shot.last_frame_path)) return { path: resource, file, sha256, opens: false };
      return { path: resource, file, sha256, opens: true };
    }
    let opens = false;
    try {
      await execLocal('ffmpeg', ['-v', 'error', '-xerror', '-i', file, '-f', 'null', '-'],
        { timeout: 15_000, maxBuffer: 64 * 1024, windowsHide: true });
      opens = true;
    } catch (error) {
      if (error.code === 'ENOENT') {
        try {
          const { findPython } = require('../../aimovie-cli/scripts/python.cjs');
          const root = process.env.AIMOVIE_ROOT || path.resolve(__dirname, '../../../..');
          const python = findPython(root, 'PIL');
          await execLocal(python, ['-c', 'from PIL import Image; import sys; Image.open(sys.argv[1]).load()', file],
            { timeout: 15_000, maxBuffer: 64 * 1024, windowsHide: true });
          opens = true;
        } catch { /* The image could not be verified. */ }
      }
    }
    return { path: resource, file, sha256, opens };
  } finally {
    await handle.close();
  }
}

async function collectTestResult(studio, record, model, test, options) {
  const project = record.testProject;
  const modelId = record.consents.find(({ id }) => id === test.consentId).items.find((item) => item.model === model).studioModelId;
  const endpoint = model === 'image' ? '/api/generate/status/' : '/api/shots/video/status/';
  // The first reply for a finished video also downloads it and reads its frames.
  const reply = await studio.request(endpoint + segment(test.studioJobId) + '?model_id=' + encodeURIComponent(modelId),
    { timeout: collectTimeout });
  const shot = model === 'video' && project?.id && test.shotId
    ? await studio.request('/api/shots/' + segment(project.id) + '/' + segment(test.shotId)).catch(() => null) : null;
  // Only the first finished reply names the saved file. The take in the shot still does afterwards.
  const take = test.takeId && shot?.video_takes?.find(({ id }) => id === test.takeId);
  if (reply?.status === 'failed' && !take) {
    const cause = /job not found|unknown job/i.test(reply.error_message ?? '')
      ? 'The studio no longer knows this job.' : engineCause(reply.error_message);
    return { state: 'failed', cause };
  }
  if (['pending', 'in_queue', 'processing'].includes(reply?.status) && !take) return null;
  if (reply?.status !== 'completed' && !take) throw new Error('The studio gave no readable state.');
  if (!project?.id || !rules.matchingProject(project, await studio.request('/api/projects/' + segment(project.id)))) {
    return { state: 'failed', cause: 'The test project is no longer available.' };
  }
  const resource = model === 'image' ? reply.image_paths?.[0] ?? reply.image_urls?.[0] : take?.path ?? reply.video_url;
  const proof = await (options.prove ?? proveMedia)(model, resource, shot);
  if (!proof || (model === 'image' && !proof.opens)) {
    return { state: 'failed', cause: 'The result file could not be opened.' };
  }
  const result = { path: proof.path, sha256: proof.sha256, file: proof.file };
  if (model === 'image' && !options.prove) {
    const existing = await studio.request('/api/shots/' + segment(project.id));
    const captured = Array.isArray(existing) && existing.find((item) => item.frame_image_path === result.path);
    if (!captured) {
      const reference = await studio.request('/api/shots/', { method: 'POST', body: {
        project_id: project.id, name: 'Setup image test', description: 'Verified local setup image',
      } });
      await studio.request('/api/shots/' + segment(project.id) + '/' + segment(reference.id), {
        method: 'PUT', body: { frame_image_path: result.path },
      });
    }
  }
  return { state: proof.opens ? 'succeeded' : 'awaiting_director', result,
    ...(proof.opens ? { provenBy: 'tool' } : {}) };
}

// ComfyUI has finished. A studio that still calls the job unfinished found no usable file and never will.
async function collectFinished(studio, record, model, test, options) {
  for (let read = 1; ; read++) {
    const outcome = await collectTestResult(studio, record, model, test, options);
    if (outcome) return outcome;
    if (read === 3) return { state: 'failed', cause: 'ComfyUI finished, but the studio found no usable result.' };
    await delay(options.collectPause ?? 2000);
  }
}

async function saveTestOutcome(directory, current, outcome, now) {
  return updateTest(directory, current.model, current.test.id, (test, record) => {
    if (test.state === current.test.state) rules.setTestOutcome(record, current.model, test, outcome, now.toISOString());
    return record;
  });
}

async function testStatus(options = {}) {
  const directory = options.directory ?? rules.progressDirectory();
  const record = rules.readRecord(directory);
  const current = rules.latestTest(record);
  const now = clockNow(options);
  if (!current) return { state: 'none' };
  const { test, model } = current;
  if (test.state === 'starting' && +now - Date.parse(test.startedAt) >= 120_000) {
    return testView(await saveTestOutcome(directory, current, { state: 'unknown' }, now), now);
  }
  if (test.state !== 'running') return testView(record, now);
  const services = await testServices(record, options);
  if (services.observed.state !== 'running' || services.observed.scope !== 'local') return testView(record, now);
  const facts = await jobFacts(services.observed, test);
  if (!facts) return testView(record, now);
  let outcome;
  if (facts.failed) outcome = { state: 'failed', cause: facts.cause };
  else if (facts.complete) {
    try {
      outcome = await collectFinished(services.studio, record, model, test, options);
    } catch (error) {
      if (error.details?.status === 404) outcome = { state: 'failed', cause: 'The studio no longer knows this job.' };
    }
  } else if (!facts.queued) outcome = { state: 'failed', cause: 'The engine no longer knows this job.' };
  const updated = outcome ? await saveTestOutcome(directory, current, outcome, now) : record;
  return testView(updated, now, 'responding');
}

function notRunning() {
  return new rules.SetupError('test.not_running', 'There is no running setup test.', {}, 2);
}

async function testWait(options = {}) {
  const directory = options.directory ?? rules.progressDirectory();
  const now = clockNow(options);
  await rules.updateRecord((record) => {
    const current = rules.activeTest(record);
    if (current?.test.state !== 'running') throw notRunning();
    current.test.waitFrom = now.toISOString();
  }, directory);
  return testStatus(options);
}

// Returns false when the job ended by itself, so that its real result can be reported.
async function cancelJob(observed, test) {
  const id = segment(test.engineJobId);
  try {
    return (await observed.request('/api/jobs/' + id + '/cancel', { method: 'POST' }))?.cancelled === true;
  } catch (error) {
    if (![404, 405].includes(error.status)) throw error;
  }
  // Older engines have no route for one job. Remove it while it waits, or stop it only while it is the one running.
  const send = (resource, body) => observed.request(resource, { method: 'POST', body, empty: true });
  const read = async () => {
    const facts = await jobFacts(observed, test);
    if (!facts) throw new Error('The engine queue could not be read.');
    return facts;
  };
  await send('/queue', { delete: [id] });
  const waiting = await read();
  if (waiting.failed || waiting.complete) return false;
  if (!waiting.queued) return true;
  await send('/interrupt', { prompt_id: id });
  return !(await read()).complete;
}

// Nothing is left to cancel. Without a result to collect, the director's decision ends the test.
async function endFinishedTest(directory, current, observed, options) {
  const view = await testStatus(options);
  if (view.state !== 'running' || !(await jobFacts(observed, current.test))?.complete) return view;
  const now = clockNow(options);
  return testView(await saveTestOutcome(directory, current, { state: 'stopped' }, now), now, 'responding');
}

async function testCancel(options = {}) {
  const directory = options.directory ?? rules.progressDirectory();
  const record = rules.readRecord(directory);
  const current = rules.activeTest(record);
  if (current?.test.state !== 'running') throw notRunning();
  const { observed } = await testServices(record, options);
  if (observed.scope !== 'local' || observed.state !== 'running') {
    throw new rules.SetupError('engine.not_responding', 'The local engine could not be reached to cancel this test.', {}, 2);
  }
  const facts = await jobFacts(observed, current.test);
  if (!facts) throw new rules.SetupError('engine.not_responding', 'The engine queue could not be read.', {}, 2);
  if (facts.failed || facts.complete || !facts.queued) return endFinishedTest(directory, current, observed, options);
  const latest = rules.activeTest(rules.readRecord(directory));
  if (latest?.test.id !== current.test.id || latest.test.state !== 'running') return testStatus(options);
  let cancelled;
  try {
    cancelled = await cancelJob(observed, current.test);
  } catch {
    throw new rules.SetupError('engine.not_responding', 'The engine could not confirm targeted cancellation.', {}, 2);
  }
  if (!cancelled) return endFinishedTest(directory, current, observed, options);
  const now = clockNow(options);
  return testView(await saveTestOutcome(directory, current, { state: 'stopped' }, now), now, 'responding');
}

async function answerVideo(input, options = {}) {
  const directory = options.directory ?? rules.progressDirectory();
  const now = clockNow(options).toISOString();
  return rules.updateRecord((record) => {
    const test = record.models.video.test;
    if (test?.state !== 'awaiting_director' || !test.result) {
      throw new rules.SetupError('answer.not_asked', 'No test video is waiting for this answer.', {}, 2);
    }
    rules.setTestOutcome(record, 'video', test, input.value
      ? { state: 'succeeded', result: test.result, provenBy: 'director', words: input.words }
      : { state: 'failed', cause: 'The director could not play the test video.', words: input.words }, now);
    return { saved: true };
  }, directory);
}


const copiesThatRemain = ['The test image in the studio’s shared generated folder', 'The engine’s own copies'];

function projectChanged() {
  return new rules.SetupError('project.changed', 'The test project changed. Request a new deletion offer.', {}, 2);
}

function sameProjectRecord(a, b) {
  return a?.id && a.id === b?.id && a.createdAt === b.createdAt && a.name === b.name;
}

function deletionInProgress(project) {
  return project?.deletionStartedAt && Date.now() - Date.parse(project.deletionStartedAt) < 120_000;
}

async function projectFiles(projectId, root = process.env.AIMOVIE_ROOT || path.resolve(__dirname, '../../../..')) {
  const assets = await fs.promises.realpath(path.join(root, 'backend/assets')).catch(() => null);
  if (!assets) throw projectChanged();
  const folder = path.join(assets, segment(projectId));
  if (await fs.promises.realpath(folder).catch(() => null) !== folder) throw projectChanged();
  const result = [];
  const pending = [''];
  while (pending.length) {
    const subdirectory = pending.pop();
    const entries = await fs.promises.readdir(path.join(folder, subdirectory), { withFileTypes: true });
    for (const entry of entries) {
      const relative = path.join(subdirectory, entry.name);
      if (entry.isDirectory()) {
        pending.push(relative);
      } else {
        if (!entry.isFile()) throw projectChanged();
        const file = path.join(folder, relative);
        const handle = await fs.promises.open(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
        try {
          const before = await handle.stat();
          const sha256 = await hashFile(handle);
          const after = await fs.promises.lstat(file);
          if (!sameFile(before, after)) throw projectChanged();
          result.push({ type: 'file', id: relative, name: relative, sha256 });
        } finally {
          await handle.close();
        }
      }
    }
  }
  return result;
}

async function projectContents(studio, project, options) {
  const id = segment(project.id);
  const [scenes, shots, assets, files] = await Promise.all([
    studio.request('/api/scenes/' + id), studio.request('/api/shots/' + id),
    studio.request('/api/assets/' + id), (options.projectFiles ?? projectFiles)(project.id),
  ]);
  if (![scenes, shots, assets, files].every(Array.isArray)) throw projectChanged();
  const contents = [
    ...scenes.map((row) => rules.projectRow('scene', row)),
    ...shots.map((row) => rules.projectRow('shot', row)),
    ...assets.map((row) => rules.projectRow('asset', row)),
    ...shots.flatMap((shot) => (shot.video_takes ?? []).map(
      (take) => rules.projectRow('take', take, shot.id + '/' + take.id))),
    ...files,
  ];
  return contents.sort((a, b) => a.type.localeCompare(b.type) || a.id.localeCompare(b.id));
}

async function findIdentity(studio, saved) {
  try {
    return await studio.request('/api/projects/' + segment(saved.id));
  } catch (error) {
    if (error.details?.status === 404) return null;
    throw error;
  }
}

function deletionItem(project, contents) {
  return { projectId: project.id, createdAt: project.created_at, name: project.name, contents };
}

async function finish(options = {}) {
  const directory = options.directory ?? rules.progressDirectory();
  const record = rules.readRecord(directory);
  assertNoTest(record);
  const report = rules.finalReport(record);
  if (!record?.testProject?.id) return report;
  let studio;
  let project;
  let contents;
  try {
    studio = await engine.readStudio(options.studio);
    project = await findIdentity(studio, record.testProject);
    if (!project || !rules.matchingProject(record.testProject, project)) return report;
    contents = await projectContents(studio, project, options);
  } catch (error) {
    const silent = ['studio.unavailable', 'studio.unexpected_service'].includes(error.code)
      || (error.code === 'studio.request_failed' && !error.details.status);
    return { ...report, deletionReason: silent ? 'studio_unavailable' : 'contents_unreadable' };
  }
  const actual = contents.some(({ type, id }) => type !== 'file' || id !== 'project.json');
  const offer = await rules.updateRecord((latest) => {
    assertNoTest(latest);
    if (!sameProjectRecord(latest.testProject, record.testProject) || deletionInProgress(latest.testProject)) return null;
    return rules.storeOffer(latest, 'deletion', actual ? [deletionItem(project, contents)] : [],
      new Date().toISOString());
  }, directory);
  if (!offer) return report;
  const { id, name } = project;
  return { ...report, deletion: { offerId: offer.id, project: { id, name }, contents: contents.map(
    ({ type, id, name }) => ({ type, id, name })), remains: copiesThatRemain } };
}

async function removeTestProject(options = {}) {
  const directory = options.directory ?? rules.progressDirectory();
  const record = rules.readRecord(directory);
  assertNoTest(record);
  const saved = record?.testProject;
  if (!saved?.id) return { deleted: false, alreadyGone: true };
  const studio = await engine.readStudio(options.studio);
  const project = await findIdentity(studio, saved);
  if (!project) {
    await rules.updateRecord((latest) => {
      assertNoTest(latest);
      if (sameProjectRecord(latest.testProject, saved)) delete latest.testProject;
    }, directory);
    return { deleted: false, alreadyGone: true };
  }
  if (!rules.matchingProject(saved, project)) throw projectChanged();
  const available = record.consents.some((entry) => entry.kind === 'deletion' && entry.items.some(
    (item) => !item.usedAt && item.projectId === project.id && item.createdAt === project.created_at));
  if (!available) throw new rules.SetupError('consent.required', 'No unused agreement covers this test project.', {}, 2);
  const contents = await projectContents(studio, project, options);
  const item = deletionItem(project, contents);
  const claimed = await rules.updateRecord((latest) => {
    assertNoTest(latest);
    if (!sameProjectRecord(saved, latest.testProject) || deletionInProgress(latest.testProject)) throw projectChanged();
    const current = rules.matchConsent(latest, 'deletion', [item]).consent;
    if (!current) throw projectChanged();
    const now = new Date().toISOString();
    current.items[0].usedAt = now;
    latest.testProject.deletionStartedAt = now;
    return now;
  }, directory);
  try {
    const current = await findIdentity(studio, saved);
    if (!current || !rules.matchingProject(saved, current)) throw projectChanged();
    const currentContents = await projectContents(studio, current, options);
    const latest = rules.readRecord(directory);
    assertNoTest(latest);
    if (!sameProjectRecord(latest.testProject, saved) || latest.testProject.deletionStartedAt !== claimed
      || rules.changedFields('deletion', item, deletionItem(current, currentContents)).length) throw projectChanged();
    const finalIdentity = await findIdentity(studio, saved);
    if (!finalIdentity || !rules.matchingProject(saved, finalIdentity)) throw projectChanged();
    await studio.request('/api/projects/' + segment(saved.id), { method: 'DELETE' });
  } catch (error) {
    await rules.updateRecord((latest) => {
      if (sameProjectRecord(latest.testProject, saved) && latest.testProject.deletionStartedAt === claimed) {
        delete latest.testProject.deletionStartedAt;
      }
    }, directory);
    throw error;
  }
  await rules.updateRecord((latest) => {
    if (sameProjectRecord(latest.testProject, saved) && latest.testProject.deletionStartedAt === claimed) {
      delete latest.testProject;
    }
  }, directory);
  return { deleted: true, remains: copiesThatRemain };
}

async function main(args) {
  const [command] = args;
  if (command === 'compare') return compare(readModelOption(args.slice(1)));
  if (command === 'test') {
    const [, action, ...options] = args;
    if (action === 'offer') return testOffer(readModelOption(options));
    if (options.length) throw inputError('This test command takes no options.');
    if (action === 'start') return testStart();
    if (action === 'status') return testStatus();
    if (action === 'wait') return testWait();
    if (action === 'cancel') return testCancel();
    throw inputError('Expected test offer, start, status, wait, or cancel.');
  }
  if (command === 'download') {
    const [, action, ...options] = args;
    if (action === 'list') return downloadList(readModelOption(options));
    if (options.length) throw inputError('This download command takes no options.');
    if (action === 'start') return downloadStart();
    if (action === 'status') return downloadStatus();
    if (action === 'stop') return downloadStop();
    throw inputError('Expected download list, start, status, or stop.');
  }
  if (args.length !== 1) throw inputError('Expected one setup command.');
  switch (command) {
    case 'finish':
      return finish();
    case 'remove-test-project':
      return removeTestProject();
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

module.exports = { main, status, check, checkLimits, skipCheck, answer, collectCheck, readStudio: engine.readStudio,
  downloadList, downloadStart, downloadStatus, downloadStop, saveConsent, compare, testOffer, testStart, testStatus, testWait, testCancel, answerVideo, finish, removeTestProject };
