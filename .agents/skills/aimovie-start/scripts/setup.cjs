'use strict';

const fs = require('node:fs');
const path = require('node:path');
const rules = require('./setup-rules.cjs');
const engine = require('./engine.cjs');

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
    ['just_launch', []], ['decline_continue', []], ['decline_recheck', ['model']],
    ['engine_installed', ['value']], ['video_plays', ['value']],
  ]).get(input.answer);
  if (!extra || !rules.text(input.words)) throw inputError('Expected an answer and the director’s words.');
  const keys = ['answer', 'words', ...extra];
  if (Object.keys(input).length !== keys.length || keys.some((key) => !Object.hasOwn(input, key))
      || (extra.includes('model') && !rules.modelIds.includes(input.model))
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

function confirmationChanges(record) {
  if (!record || !rules.modelIds.some((model) => record.models[model].confirmation)) return [];
  const sources = rules.readSources();
  const folder = record.engine?.folder;
  const engine = folder && fileFacts(path.join(folder, 'main.py'))?.missing ? 'missing' : 'unchecked';
  const files = new Map(record.files.map((file) => [file.path, fileFacts(file.path)]));
  return rules.assessConfirmationChanges(record, sources, { engine, files });
}

async function status() {
  const record = rules.readRecord();
  if (confirmationChanges(record).length === 0) return rules.statusFromRecord(record);
  return rules.updateRecord((latest) => {
    const now = new Date().toISOString();
    for (const change of confirmationChanges(latest)) {
      rules.removeConfirmation(latest, change.model, change.reason, change.detail, now);
    }
    return rules.statusFromRecord(latest);
  });
}


const workflowDirectory = path.resolve(__dirname, '../../../../backend/core/workflows');
const comfyInstall = 'https://docs.comfy.org/installation';
const comfyUpdate = 'https://docs.comfy.org/installation/update_comfyui';
const modelFolders = {
  unet: { api: 'diffusion_models', names: ['diffusion_models', 'unet'] },
  clip: { api: 'text_encoders', names: ['text_encoders', 'clip'] },
};

function engineFolderState(record, observed) {
  if (observed.state === 'running') return 'running';
  const folder = record?.engine?.folder;
  if ((folder && fileFacts(path.join(folder, 'main.py'))?.missing) || record?.engine?.installed?.value === false) {
    return 'missing';
  }
  return 'not_responding';
}

function configuredRoots(config, folder) {
  const configured = rules.absolute(config.models_dir) ? config.models_dir : null;
  const roots = [configured, folder ? path.join(folder, 'models') : null,
    ...(Array.isArray(config.extra_model_dirs) ? config.extra_model_dirs.filter(rules.absolute) : [])];
  return [...new Set(roots.filter(Boolean))];
}

function folderChoices(config, roots, folder) {
  const names = modelFolders[folder]?.names ?? [folder];
  const folders = roots.flatMap((root) => names.map((name) => path.join(root, name)));
  if (folder === 'checkpoints' && rules.absolute(config.checkpoints_dir)) folders.unshift(config.checkpoints_dir);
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

async function collectCheck(model, options = {}) {
  const directory = options.directory ?? rules.progressDirectory();
  const record = rules.readRecord(directory);
  const sources = rules.readSources();
  const specs = sources.models.filter(({ id }) => !model || id === model);
  const studio = await engine.readStudio(options.studio);
  const [observed, projects] = await Promise.all([
    engine.readEngine(studio.engine, { docker: studio.docker, ...options.engine }),
    studio.request('/api/projects/'),
  ]);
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
  const locations = new Map(folders.map((name) => [name, existingDirectories(folderChoices(studio.engine, roots, name))]));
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
  if (observed.scope === 'local' && !roots.length) {
    settings.push({ name: 'ComfyUI models folder', current: null, needed: 'The local ComfyUI models folder',
      where: 'Open a project, then Settings → ComfyUI.' });
  }
  return { directory, studio, sources, observed, folder, state, projects, modelFacts, settings,
    volumes: freeSpace([...locations.values()].flat()) };
}

function saveCheck(latest, context, now) {
  latest.startedAt ??= now;
  delete latest.launchChoice;
  latest.refusals = [];
  const { observed, sources, state } = context;
  const prior = latest.engine?.folder;
  if (observed.folder && observed.scope === 'local') {
    if (prior && observed.folder !== prior) {
      for (const id of rules.modelIds) rules.removeConfirmation(latest, id, 'engine_moved', observed.folder, now);
    }
    const { installed, ...saved } = latest.engine ?? {};
    latest.engine = { ...saved, folder: observed.folder };
  }
  const files = new Map(latest.files.map((file) => [file.path, fileFacts(file.path)]));
  for (const change of rules.assessConfirmationChanges(latest, sources, {
    engine: prior && state === 'missing' ? 'missing' : 'unchecked', files,
  })) {
    rules.removeConfirmation(latest, change.model, change.reason, change.detail, now);
  }
  return latest;
}

async function check(model, options) {
  const context = await collectCheck(model, options);
  const now = new Date().toISOString();
  const record = await rules.updateRecord((latest) => saveCheck(latest, context, now), context.directory);
  const { studio, observed, state, projects, modelFacts, settings, volumes } = context;
  const models = Object.fromEntries([...modelFacts].map(([id, facts]) => [id, {
    ...facts.verdict, confirmed: Boolean(record.models[id].confirmation), ready: facts.ready,
    nodes: facts.nodes, files: facts.files.map((file) => file.report),
  }]));
  return {
    scope: observed.scope,
    ...(observed.scope === 'local' ? {} : { scopeReasons: observed.scopeReasons }),
    engine: { state, folder: record.engine?.folder ?? null, tokenSet: observed.tokenSet,
      askInstalled: state === 'not_responding' && observed.scope !== 'remote'
        && !record.engine?.folder && !record.engine?.installed,
      ...(state === 'missing' ? { purpose: 'ComfyUI runs the local models.', instructions: comfyInstall } : {}) },
    models, volumes, settings, restartNeeded: studio.restartNeeded,
    hasProject: Array.isArray(projects) && projects.length > 0,
    ...rules.nextStep({ scope: observed.scope, engine: state, settings, restartNeeded: studio.restartNeeded, models }),
  };
}

function readModelOption(args) {
  if (!args.length) return undefined;
  if (args.length === 2 && args[0] === '--model' && rules.modelIds.includes(args[1])) return args[1];
  throw inputError('Expected an optional --model image or --model video.');
}

async function main(args) {
  const [command] = args;
  if (command === 'check') return check(readModelOption(args.slice(1)));
  if (args.length !== 1) throw inputError('Expected one setup command.');
  switch (command) {
    case 'status':
      return status();
    case 'answer': {
      const input = readAnswer(await jsonInput());
      return rules.updateRecord((record) => rules.saveAnswer(record, input, new Date().toISOString()));
    }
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

module.exports = { main, check, readStudio: engine.readStudio };
