const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { createHash } = require('node:crypto');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const rules = require('../../.agents/skills/aimovie-start/scripts/setup-rules.cjs');

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const load = () => require('../../.agents/skills/aimovie-start/scripts/setup.cjs');

test('compare caches match, mismatch, and size-only results without changing the files', async (t) => {
  const { compare } = load();
  const directory = await fs.mkdtemp(join(tmpdir(), 'aimovie-compare-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const files = [];
  for (const [kind, data, sha] of [
    ['match', 'hello', digest('hello')], ['mismatch', 'bogus', digest('hello')],
    ['not_published', 'hello', null], ['size_mismatch', 'longer', digest('hello')],
  ]) {
    const path = join(directory, kind + '.safetensors');
    await fs.writeFile(path, data);
    files.push({ entry: { name: kind + '.safetensors', size: 5, sha256: sha },
      disk: { path }, data, before: (await fs.stat(path)).mtimeMs });
  }
  const context = { directory, modelFacts: new Map([['image', { files }]]) };
  let reads = 0;
  const options = { inspect: async () => context, report: () => {},
    hash: async (handle) => { reads++; return digest(await handle.readFile()); } };
  const first = await compare('image', options);
  assert.deepEqual(first.files.map(({ checksum }) => checksum), ['match', 'mismatch', 'not_published', 'mismatch']);
  assert.equal(reads, 2);
  assert.deepEqual(await compare('image', options), first);
  assert.equal(reads, 2);
  for (const file of files) {
    assert.equal(await fs.readFile(file.disk.path, 'utf8'), file.data);
    assert.equal((await fs.stat(file.disk.path)).mtimeMs, file.before);
  }
  files[0].entry.sha256 = digest('wrong');
  await compare('image', options);
  assert.equal(reads, 3);
  assert.equal(rules.readRecord(directory).files.find(({ name }) => name === files[0].entry.name).checksum, 'mismatch');
});

test('a change during streaming is not saved and earlier files survive an interruption', async (t) => {
  const { compare } = load();
  const directory = await fs.mkdtemp(join(tmpdir(), 'aimovie-compare-change-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const files = [];
  for (const name of ['first', 'changed', 'interrupted']) {
    const path = join(directory, name + '.safetensors');
    await fs.writeFile(path, 'ok');
    files.push({ entry: { name, size: 2, sha256: digest('ok') }, disk: { path } });
  }
  const options = { inspect: async () => ({ directory, modelFacts: new Map([['image', { files }]]) }),
    report: () => {},
    hash: async (handle, file) => {
      if (file.name === 'interrupted') throw new Error('interrupted test');
      if (file.name === 'changed') await fs.appendFile(files[1].disk.path, 'changed');
      return digest(await handle.readFile());
    } };
  await assert.rejects(compare('image', options), /interrupted test/);
  assert.deepEqual(rules.readRecord(directory).files.map(({ name }) => name), ['first']);
});
