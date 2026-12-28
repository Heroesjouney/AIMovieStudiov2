const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { setupRecord } = require('./helpers/setup-records.cjs');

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
