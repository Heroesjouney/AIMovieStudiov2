const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { createHash, randomUUID } = require('node:crypto');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { setTimeout: delay } = require('node:timers/promises');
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

async function confirmedModel(t, name) {
  const directory = await fs.realpath(await fs.mkdtemp(join(tmpdir(), 'aimovie-compare-confirmed-')));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const path = join(directory, name);
  await fs.writeFile(path, 'good!');
  const at = '2026-12-28T00:00:00.000Z';
  const stat = await fs.stat(path);
  await rules.updateRecord((record) => {
    record.startedAt = at;
    record.completedAt = at;
    for (const model of rules.modelIds) {
      record.models[model].confirmation = { at, provenBy: 'tool', studioModelId: model,
        testId: 'test-' + randomUUID(), result: { path: '/assets/generated/x.png', sha256: 'a'.repeat(64) } };
    }
    record.files.push({ name, path, size: 5, modifiedAt: stat.mtime.toISOString(), at,
      expectedSha256: digest('good!'), checksum: 'match' });
  }, directory);
  return { directory, path };
}

test('comparing a replaced file removes the confirmation of its model only', async (t) => {
  const { compare, status } = load();
  const [{ name }] = rules.readSources().models[0].files;
  for (const [bytes, checksum] of [['evil!', 'mismatch'], ['good!', 'match']]) {
    const { directory, path } = await confirmedModel(t, name);
    await fs.writeFile(path, bytes);
    await fs.utimes(path, new Date(), new Date(Date.now() + 5000));
    const files = [{ entry: { name, size: 5, sha256: digest('good!') }, disk: { path } }];
    const result = await compare('image', { report: () => {},
      inspect: async () => ({ directory, modelFacts: new Map([['image', { files }]]) }) });
    assert.deepEqual(result.files, [{ name, checksum }]);
    const report = await status(directory);
    assert.equal(report.models.image.confirmed, false, checksum);
    assert.equal(report.models.image.removal.reason, 'file_changed');
    assert.equal(report.models.video.confirmed, true);
    assert.deepEqual(report.changed, ['image']);
  }
});

test('a linked model file is compared through its link and then counts as installed', {
  skip: process.platform === 'win32',
}, async (t) => {
  const { compare } = load();
  const directory = await fs.mkdtemp(join(tmpdir(), 'aimovie-compare-link-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const path = join(directory, 'linked.safetensors');
  await fs.writeFile(join(directory, 'store.bin'), 'good!');
  await fs.symlink(join(directory, 'store.bin'), path);
  const entry = { name: 'linked.safetensors', size: 5, sha256: digest('good!'), access: 'open' };
  const stat = await fs.stat(path);
  const disk = { path, size: stat.size, modifiedAt: stat.mtime.toISOString() };
  const result = await compare('image', { report: () => {},
    inspect: async () => ({ directory, modelFacts: new Map([['image', { files: [{ entry, disk }] }]]) }) });
  assert.deepEqual(result.files, [{ name: entry.name, checksum: 'match' }]);
  const checked = rules.readRecord(directory).files[0];
  assert.equal(rules.fileReport(entry, { disk, checked, seen: true }).state, 'installed');
});

test('a replacement of another size ends the confirmation of its model only', async (t) => {
  const { compare, finish } = load();
  const [{ name }] = rules.readSources().models[0].files;
  const { directory, path } = await confirmedModel(t, name);
  await fs.writeFile(path, 'another size');
  const files = [{ entry: { name, size: 5, sha256: digest('good!') }, disk: { path } }];
  const options = { report: () => {}, inspect: async () => ({ directory, modelFacts: new Map([['image', { files }]]) }) };
  assert.deepEqual((await compare('image', options)).files, [{ name, checksum: 'mismatch' }]);
  const report = await finish({ directory });
  assert.equal(report.complete, false);
  assert.deepEqual(report.models, { image: { confirmed: false, reason: 'file_changed' }, video: { confirmed: true } });
  const saved = await fs.readFile(join(directory, 'setup.json'), 'utf8');
  assert.deepEqual((await compare('image', options)).files, [{ name, checksum: 'mismatch' }]);
  assert.equal(await fs.readFile(join(directory, 'setup.json'), 'utf8'), saved, 'nothing more to write');
  assert.equal(await fs.readFile(path, 'utf8'), 'another size');
});

test('a confirmation is judged by the file as it is when the record is written', async (t) => {
  const { compare } = load();
  const [{ name }] = rules.readSources().models[0].files;
  const { directory, path } = await confirmedModel(t, name);
  await fs.writeFile(path, 'another size');
  const files = [{ entry: { name, size: 5, sha256: digest('good!') }, disk: { path } }];
  const lock = join(directory, '.setup.lock');
  await fs.mkdir(lock);
  await fs.writeFile(join(lock, process.pid + '-' + randomUUID()), '');
  const compared = compare('image', { report: () => {},
    inspect: async () => ({ directory, modelFacts: new Map([['image', { files }]]) }) });
  await delay(200);
  await fs.writeFile(path, 'good!');
  await fs.rm(lock, { recursive: true });
  assert.deepEqual((await compared).files, []);
  assert.ok(rules.readRecord(directory).models.image.confirmation);
});
