'use strict';

const fs = require('node:fs');
const { JournalError, setupTestProject, projects, read, save, changePlan, changeStep, approveTakes, acceptLosses, recordConsent, releaseReservation, linkProject, otherFilm } = require('./journal.cjs');

const writes = new Map([
  ['save', save],
  ...['draft', 'approve', 'reject'].map((action) => [action, (input) => changePlan(input, action)]),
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
