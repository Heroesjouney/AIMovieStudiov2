'use strict';

const fs = require('node:fs');
const path = require('node:path');
const exec = require('node:util').promisify(require('node:child_process').execFile);
const { JournalError, setupTestProject, projects, read, save, approveIdea, chooseModel, skipSteps, leaveOut, declineTakes,
  chooseReadyMaterial, changePlan, changeStep, approveTakes, acceptLosses, recordConsent, releaseReservation, linkProject,
  otherFilm, modelsForApproval } = require('./journal.cjs');
const { SetupError } = require('../../aimovie-start/scripts/setup-rules.cjs');
const { findFiles, leaveFiles, moveFiles, removeFolder, saveFile, showFolder } = require('./files.cjs');

const film = ['key', 'revision', 'projectId', 'createdAt', 'name'];
const inputFields = {
  save: ['key', 'revision', 'source', 'note', 'changes', 'verified'],
  'approve-idea': ['key', 'revision', 'description', 'words'],
  draft: ['key', 'revision', 'note', 'models', 'scenes', 'references', 'steps'],
  approve: ['key', 'revision', 'words'],
  reject: ['key', 'revision', 'words'],
  model: ['key', 'revision', 'kind', 'modelId', 'words'],
  skip: ['key', 'revision', 'steps', 'words'],
  'leave-out': ['key', 'revision', 'scenes', 'words'],
  'bring-back': ['key', 'revision', 'scenes', 'words'],
  'decline-takes': ['key', 'revision', 'takes', 'words'],
  'ready-material': ['key', 'revision', 'items', 'words'],
  step: ['key', 'revision', 'stepId', 'obstacle', 'skip', 'status', 'links', 'notes'],
  'approve-takes': ['key', 'revision', 'words', 'takes'],
  'accept-losses': ['key', 'revision', 'stepId', 'words', 'losses'],
  consent: [...film, 'kind', 'operation', 'modelId', 'items', 'words'],
  release: ['key', 'revision', 'reservationId', 'finding', 'words'],
  'link-project': [...film, 'words'],
  'other-film': [...film, 'otherKey', 'words'],
  'files save': ['key', 'name', 'kind', 'text', 'source', 'place'],
  'files move': ['key', 'files', 'words'],
  'files leave': ['files', 'words'],
  'files remove-folder': ['key', 'version', 'words'],
};
// Fields of the rows in a list, or of a single object.
const rowFields = {
  draft: { models: ['image', 'video'], scenes: ['id', 'name', 'references'], references: ['id', 'name', 'type'] },
  skip: { steps: ['flowStep', 'extent', 'scene'] },
  'decline-takes': { takes: ['shotId', 'takeId'] },
  'ready-material': { items: ['shotId', 'path'] },
  'approve-takes': { takes: ['shotId', 'takeId'] },
  'accept-losses': { losses: ['kind', 'detail'] },
  consent: { items: ['object', 'loses', 'agreed'] },
};

function checkFields(value, allowed) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const field = Object.keys(value).find((name) => !allowed.includes(name));
  if (field) throw new JournalError('input.invalid', 'Unexpected field ' + field);
}

function checkInput(action, input) {
  // A name only helps to start a new journal. An existing one keeps its own.
  const named = action !== 'link-project' || input?.key === undefined;
  checkFields(input, inputFields[action]?.filter((field) => named || field !== 'name'));
  for (const [field, allowed] of Object.entries(rowFields[action] ?? {})) {
    [input?.[field]].flat().forEach((row) => checkFields(row, allowed));
  }
}

async function approvePlan(input) {
  const selection = modelsForApproval(input);
  const studio = path.join(__dirname, '../../aimovie-cli/scripts/studio.cjs');
  let catalogue;
  try {
    const { stdout } = await exec(process.execPath, [studio, 'models'], {
      timeout: 20_000, maxBuffer: 4 * 1024 * 1024, windowsHide: true,
    });
    ({ models: catalogue } = JSON.parse(stdout));
    if (!Array.isArray(catalogue)) throw new Error('Unexpected catalogue');
  } catch {
    throw new JournalError('studio.unavailable', 'The studio model catalogue could not be read. Try again when the studio answers.');
  }
  for (const [kind, modelId] of Object.entries(selection)) {
    const model = catalogue.find((entry) => entry.modelId === modelId);
    if (!model?.kinds.includes(kind)) {
      throw new JournalError('model.cannot_do', 'The studio does not offer the chosen model for this work', {
        kind, modelId, reason: model ? 'other_kind_of_work' : 'unknown_to_studio',
        models: catalogue.filter(({ kinds }) => kinds.includes(kind)),
      }, 2);
    }
  }
  return changePlan(input, 'approve');
}

const writes = new Map([
  ['save', save],
  ...['draft', 'reject'].map((action) => [action, (input) => changePlan(input, action)]),
  ['approve', approvePlan],
  ['approve-idea', approveIdea],
  ['model', chooseModel],
  ['skip', skipSteps],
  ...['leave-out', 'bring-back'].map((action) => [action, (input) => leaveOut(input, action)]),
  ['decline-takes', declineTakes],
  ['ready-material', chooseReadyMaterial],
  ['step', changeStep],
  ['approve-takes', approveTakes],
  ['accept-losses', acceptLosses],
  ['consent', recordConsent],
  ['release', releaseReservation],
  ['link-project', linkProject],
  ['other-film', otherFilm],
  ['files save', saveFile],
  ['files move', moveFiles],
  ['files leave', leaveFiles],
  ['files remove-folder', removeFolder],
]);
const refreshAfter = new Set(['approve-idea', 'approve', 'approve-takes', 'ready-material']);

async function run([first, ...rest]) {
  const [action, key, ...extra] = first === 'files' ? ['files ' + rest[0], ...rest.slice(1)] : [first, ...rest];
  if (action === 'test-project' && key === undefined) {
    const saved = setupTestProject(true);
    const testProject = saved ? { id: saved.id ?? null, createdAt: saved.createdAt ?? null,
      name: saved.name, requestedAt: saved.requestedAt } : null;
    return { testProject };
  }
  if (action === 'list' && key === undefined) {
    setupTestProject();
    return projects().map(({ key, projectId, name, stage, stages, next, updatedAt, verifiedAt, revision }) =>
      ({ key, projectId, name, stage, stages, next, updatedAt, verifiedAt, revision }));
  }
  if (action === 'read' && key && !extra.length) {
    setupTestProject();
    return read(key);
  }
  if (action === 'files folder' && key && !extra.length) return showFolder(key);
  if (action === 'files find' && key === undefined) return findFiles();
  if (writes.has(action) && key === undefined) {
    const input = JSON.parse(fs.readFileSync(0, 'utf8').replace(/^\uFEFF/, ''));
    checkInput(action, input);
    const result = await writes.get(action)(input);
    return refreshAfter.has(action) ? { ...result, reviewNeeded: true } : result;
  }
  throw new JournalError('input.invalid', 'Use list, read KEY, test-project, files folder KEY, files find, '
    + 'or a write command with JSON on stdin: ' + [...writes.keys()].join(', '));
}

run(process.argv.slice(2)).then((output) => console.log(JSON.stringify(output, null, 2)), (error) => {
  const known = error instanceof JournalError || error instanceof SetupError;
  console.error(JSON.stringify({ code: known ? error.code : 'input.invalid', message: error.message, details: error.details ?? {} }));
  process.exitCode = error.exitCode ?? 1;
});
