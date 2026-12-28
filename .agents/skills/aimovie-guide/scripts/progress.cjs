'use strict';

const fs = require('node:fs');
const { JournalError, projects, read, save, changePlan } = require('./journal.cjs');

try {
  const [action, key, ...extra] = process.argv.slice(2);
  let output;
  if (action === 'list' && key === undefined) {
    output = projects().map(({ key, projectId, name, stage, stages, next, updatedAt, verifiedAt, revision }) =>
      ({ key, projectId, name, stage, stages, next, updatedAt, verifiedAt, revision }));
  } else if (action === 'read' && key && !extra.length) {
    output = read(key);
  } else if (['save', 'draft', 'approve', 'reject'].includes(action) && key === undefined) {
    const input = JSON.parse(fs.readFileSync(0, 'utf8').replace(/^\uFEFF/, ''));
    output = action === 'save' ? save(input) : changePlan(input, action);
  } else {
    throw new JournalError('input.invalid', 'Use list, read KEY, or save, draft, approve, reject with JSON on stdin');
  }
  console.log(JSON.stringify(output, null, 2));
} catch (error) {
  const code = error instanceof JournalError ? error.code : 'input.invalid';
  console.error(JSON.stringify({ code, message: error.message, details: error.details ?? {} }));
  process.exitCode = error.exitCode ?? 1;
}
