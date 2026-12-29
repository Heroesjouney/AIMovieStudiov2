'use strict';

const fs = require('node:fs');
const { JournalError, setupTestProject, projects, read, save, approveIdea, chooseModel, skipSteps, leaveOut, declineTakes,
  chooseReadyMaterial, changePlan, changeStep, approveTakes, acceptLosses, recordConsent, releaseReservation, linkProject,
  otherFilm } = require('./journal.cjs');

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

const writes = new Map([
  ['save', save],
  ...['draft', 'approve', 'reject'].map((action) => [action, (input) => changePlan(input, action)]),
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
]);

try {
  const [action, key, ...extra] = process.argv.slice(2);
  let output;
  if (action === 'test-project' && key === undefined) {
    const saved = setupTestProject(true);
    const testProject = saved ? { id: saved.id ?? null, createdAt: saved.createdAt ?? null,
      name: saved.name, requestedAt: saved.requestedAt } : null;
    output = { testProject };
  } else if (action === 'list' && key === undefined) {
    setupTestProject();
    output = projects().map(({ key, projectId, name, stage, stages, next, updatedAt, verifiedAt, revision }) =>
      ({ key, projectId, name, stage, stages, next, updatedAt, verifiedAt, revision }));
  } else if (action === 'read' && key && !extra.length) {
    setupTestProject();
    output = read(key);
  } else if (writes.has(action) && key === undefined) {
    const input = JSON.parse(fs.readFileSync(0, 'utf8').replace(/^\uFEFF/, ''));
    checkInput(action, input);
    output = writes.get(action)(input);
  } else {
    throw new JournalError('input.invalid', 'Use list, read KEY, test-project, or a write command with JSON on stdin: ' + [...writes.keys()].join(', '));
  }
  console.log(JSON.stringify(output, null, 2));
} catch (error) {
  const code = error instanceof JournalError || error.code === 'record.damaged' ? error.code : 'input.invalid';
  console.error(JSON.stringify({ code, message: error.message, details: error.details ?? {} }));
  process.exitCode = error.exitCode ?? 1;
}
