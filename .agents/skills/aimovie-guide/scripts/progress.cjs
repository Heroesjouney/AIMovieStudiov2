'use strict';

const fs = require('node:fs');
const { JournalError, projects, read, save } = require('./journal.cjs');

try {
  const [action, key, ...extra] = process.argv.slice(2);
  let output;
  if (action === 'list' && key === undefined) {
    output = projects().map(({ key, projectId, name, stage, stages, next, updatedAt, verifiedAt, revision }) =>
      ({ key, projectId, name, stage, stages, next, updatedAt, verifiedAt, revision }));
  } else if (action === 'read' && key && !extra.length) {
    output = read(key);
  } else if (action === 'save' && key === undefined) {
    output = save(JSON.parse(fs.readFileSync(0, 'utf8').replace(/^\uFEFF/, '')));
  } else {
    throw new JournalError('input.invalid', 'Use list, read KEY or save with JSON on stdin');
  }
  console.log(JSON.stringify(output, null, 2));
} catch (error) {
  const code = error instanceof JournalError ? error.code : 'input.invalid';
  console.error(JSON.stringify({ code, message: error.message, details: error.details ?? {} }));
  process.exitCode = error.exitCode ?? 1;
}
