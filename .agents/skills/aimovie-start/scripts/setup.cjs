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

async function main(args) {
  const [command] = args;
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

module.exports = { main, readStudio: engine.readStudio };
