const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const {
  oldTest, passedRecord, previousRecords, setupRecord, skippedRecord, timestamp,
} = require('./helpers/setup-records.cjs');

const script = resolve('.agents/skills/aimovie-start/scripts/setup-rules.cjs');
const rules = () => require(script);

async function temporary(t) {
  const directory = await fs.mkdtemp(join(tmpdir(), 'aimovie-setup-record-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  return directory;
}

test('reading a missing record has no side effects and damage is left untouched', async (t) => {
  const directory = await temporary(t);
  const { readRecord, updateRecord } = rules();
  assert.equal(readRecord(directory), null);
  assert.deepEqual(await fs.readdir(directory), []);
  for (const bytes of ['{', JSON.stringify(setupRecord({ models: { image: {} } }))]) {
    await fs.writeFile(join(directory, 'setup.json'), bytes);
    assert.throws(() => readRecord(directory), { code: 'record.damaged' });
    await assert.rejects(updateRecord(() => assert.fail('mutation ran despite damage'), directory),
      { code: 'record.damaged' });
    assert.equal(await fs.readFile(join(directory, 'setup.json'), 'utf8'), bytes);
  }
});

test('parallel writers preserve newer fields and recover after the owner dies', async (t) => {
  const directory = await temporary(t);
  const { readRecord, updateRecord } = rules();
  await updateRecord((record) => { record.future = { count: 0 }; }, directory);
  const body = `
    const { updateRecord } = require(process.argv[1]);
    (async () => {
      for (let count = 0; count < 10; count++) {
        await updateRecord((record) => { record.future.count++; }, process.argv[2]);
      }
      if (process.argv[3] === 'crash') {
        await updateRecord(() => process.kill(process.pid, 'SIGKILL'), process.argv[2]);
      }
    })().catch((error) => { console.error(error); process.exitCode = 1; });
  `;
  await Promise.all(Array.from({ length: 10 }, async (_, index) => {
    const child = spawn(process.execPath, ['-e', body, script, directory, index % 2 ? 'ok' : 'crash'],
      { stdio: ['ignore', 'ignore', 'inherit'] });
    assert.deepEqual(await once(child, 'exit'), index % 2 ? [0, null] : [null, 'SIGKILL']);
  }));
  assert.equal(readRecord(directory).future.count, 100);
  await updateRecord((record) => { record.future.count++; }, directory);
  assert.equal(readRecord(directory).future.count, 101);
});

test('validation rejects damaged nested objects and broken references', () => {
  const { validateRecord } = rules();
  for (const patch of [
    { createdAt: 'next Wednesday' },
    { testProject: { name: 'Setup test', requestedAt: setupRecord().createdAt, id: 'no-date' } },
    { engine: { folder: './relative' } },
    { refusals: [{ kind: 'recheck', at: setupRecord().createdAt, model: 'audio', words: 'Later' }] },
    { files: [{ name: 'wrong.safetensors' }] },
    { offers: [{ kind: 'test', items: [] }] },
    { consents: [{ kind: 'unknown' }] },
    { download: { id: 'download-38ce6ee0-b8b1-4fff-856e-fc23e33efe94', consentId: 'missing',
      startedAt: setupRecord().createdAt, files: [] } },
    { models: { image: { test: { state: 'running' } }, video: {} } },
  ]) assert.throws(() => validateRecord(setupRecord(patch)), { name: 'TypeError' });
});

const later = '2026-12-29T00:00:00.000Z';
const skip = { at: timestamp, words: 'Skip the check' };

for (const [name, record] of Object.entries(previousRecords())) {
  test(`a record of the previous version keeps every field after a save: ${name}`, async (t) => {
    const directory = await temporary(t);
    await fs.writeFile(join(directory, 'setup.json'), JSON.stringify(record));
    const { readRecord, updateRecord, passCheck } = rules();
    assert.equal(readRecord(directory).studioCheck, undefined);
    await updateRecord((current) => { passCheck(current, later); }, directory);
    const { updatedAt, studioCheck, ...saved } = readRecord(directory);
    const { updatedAt: before, ...old } = record;
    assert.deepEqual(saved, old);
    assert.deepEqual(studioCheck, { passedAt: later });
  });
}

test('the check, confirmed models, and left files are accepted when valid and refused when damaged', () => {
  const { validateRecord } = rules();
  const model = { modelId: 'z_image', at: timestamp, operation: 'generate_image' };
  const file = { path: 'notes/fox.png', at: timestamp, words: 'Leave it' };
  for (const record of [passedRecord(), skippedRecord(), setupRecord({ studioCheck: { passedAt: timestamp, skip } }),
    setupRecord({ confirmedModels: [], leftFiles: [] }), setupRecord({ confirmedModels: [model], leftFiles: [file] }),
  ]) assert.doesNotThrow(() => validateRecord(record));
  for (const patch of [
    { studioCheck: null }, { studioCheck: {} }, { studioCheck: { passedAt: 'today' } },
    { studioCheck: { skip: { at: timestamp, words: ' ' } } }, { studioCheck: { skip: { words: 'Skip' } } },
    { confirmedModels: {} }, { confirmedModels: [{ ...model, modelId: '' }] }, { confirmedModels: [{ ...model, at: 'today' }] },
    { confirmedModels: [{ modelId: 'z_image', at: timestamp }] }, { confirmedModels: [model, model] },
    { leftFiles: {} }, { leftFiles: [{ ...file, words: '' }] }, { leftFiles: [{ path: 'fox.png', words: 'Leave it' }] },
    { leftFiles: [file, file] },
    ...['', '/tmp/fox.png', 'C:/fox.png', 'notes\\fox.png', '../fox.png', 'notes/../fox.png'].map((path) => ({ leftFiles: [{ ...file, path }] })),
  ]) assert.throws(() => validateRecord(setupRecord(patch)), { name: 'TypeError' }, JSON.stringify(patch));
});

test('a passed or skipped check is written once and never removed', () => {
  const { passCheck, skipCheck } = rules();
  const record = setupRecord();
  assert.equal(skipCheck(record, 'Skip the check', timestamp), true);
  assert.equal(skipCheck(record, 'Skip it again', later), false);
  assert.deepEqual(record.studioCheck, { skip });
  assert.equal(passCheck(record, timestamp), true);
  assert.equal(passCheck(record, later), false);
  assert.deepEqual(record.studioCheck, { skip, passedAt: timestamp });
  const passed = passedRecord();
  assert.equal(skipCheck(passed, 'Skip the check', later), false);
  assert.deepEqual(passed.studioCheck, { passedAt: timestamp });
});

test('a confirmed model and a left file keep their first entry', () => {
  const { confirmModel, leaveFiles } = rules();
  const record = setupRecord();
  assert.equal(confirmModel(record, 'z_image', 'generate_image', timestamp), true);
  assert.equal(confirmModel(record, 'z_image', 'generate_shot_frame', later), false);
  assert.deepEqual(record.confirmedModels, [{ modelId: 'z_image', at: timestamp, operation: 'generate_image' }]);
  leaveFiles(record, ['fox.png'], 'Leave it', timestamp);
  leaveFiles(record, ['fox.png', 'owl.png', 'owl.png'], 'Leave both', later);
  assert.deepEqual(record.leftFiles, [
    { path: 'fox.png', at: timestamp, words: 'Leave it' }, { path: 'owl.png', at: later, words: 'Leave both' },
  ]);
});

test('a model is confirmed by each of the four sources and by nothing else', () => {
  const { confirmedHere } = rules();
  const records = previousRecords();
  const list = (...args) => [...confirmedHere(...args)].sort();
  assert.deepEqual(list(null), []);
  assert.deepEqual(list(records.declined, []), []);
  assert.deepEqual(list(setupRecord({ confirmedModels: [{ modelId: 'z_image', at: timestamp, operation: 'generate_image' }] })), ['z_image']);
  const { models: { image: { confirmation } } } = records.finished;
  assert.deepEqual(list(setupRecord({ models: { image: { confirmation }, video: {} } })), ['fake_image'], 'old confirmation');
  assert.deepEqual(list(records.confirmationRemoved), ['fake_image'], 'old test that succeeded');
  assert.deepEqual(list(null, [{ id: 'one', type: 'video', status: 'completed', modelId: 'ltx_video_2_3' },
    { id: 'two', type: 'video', status: 'failed', modelId: 'other' }, { id: 'three', type: 'video', status: 'completed' }]),
  ['ltx_video_2_3'], 'completed row of a journal');
  const failed = oldTest('image', 1, 'failed');
  assert.deepEqual(list(setupRecord({ consents: [failed.consent], models: { image: { test: failed.test }, video: {} } })), []);
});
