const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { randomUUID, createHash } = require('node:crypto');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { startFileSource } = require('./helpers/file-source.cjs');
const rules = require('../../.agents/skills/aimovie-start/scripts/setup-rules.cjs');

const load = () => require('../../.agents/skills/aimovie-start/scripts/download.cjs');

async function fixture(t, behavior) {
  const directory = await fs.realpath(await fs.mkdtemp(join(tmpdir(), 'aimovie-transfer-')));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const data = Buffer.alloc(8192, 'x');
  const route = { data, ...behavior };
  const server = await startFileSource({ '/pinned': route });
  t.after(server.stop);
  const id = 'download-' + randomUUID();
  const consentId = 'consent-' + randomUUID();
  const name = 'model.safetensors';
  const source = server.url + '/pinned';
  const destination = join(directory, name);
  const partialPath = join(directory, name + '.aimovie-' + randomUUID() + '.part');
  const at = new Date().toISOString();
  const size = data.length;
  const item = { name, source, size, destination };
  const sha256 = createHash('sha256').update(data).digest('hex');
  const sources = { hosts: ['127.0.0.1'], models: [{ id: 'image', incomplete: [],
    files: [{ name, size, sha256, access: 'open', source: { url: source } }] }] };
  const plan = () => ({ id, consentId, startedAt: at, files: [
    { name, size, source, partialPath, state: 'waiting', receivedBytes: 0 },
  ] });
  await rules.updateRecord((record) => {
    record.consents.push({ id: consentId, words: 'Yes', at, kind: 'download', items: [item] });
    record.download = plan();
  }, directory);
  const run = (options = {}) => load().runDownload(id, { directory, sources, ca: server.ca, identity: "fixture", ...options });
  const retry = async () => rules.updateRecord((record) => {
    const [file] = record.download.files;
    record.download = { ...plan(), files: [file] };
  }, directory);
  return { route, server, directory, destination, partialPath, sources, item, run, retry };
}

test('twenty interrupted transfers never publish a partial file and retry from the actual byte', async (t) => {
  const f = await fixture(t, { cutAt: 128 });
  for (let attempt = 0; attempt < 20; attempt++) {
    await f.run();
    const record = rules.readRecord(f.directory);
    assert.equal(record.download.files[0].state, 'interrupted');
    assert.deepEqual(record.files, []);
    await assert.rejects(fs.stat(f.destination), { code: 'ENOENT' });
    const size = (await fs.stat(f.partialPath)).size;
    await f.retry();
    if (attempt === 19) delete f.route.cutAt;
    await f.run({ signal: attempt < 19 ? AbortSignal.abort() : undefined });
    if (attempt < 19) {
      assert.equal((await fs.stat(f.partialPath)).size, size);
      await f.retry();
    } else {
      assert.equal(f.server.requests.at(-1).range, size ? 'bytes=' + size + '-' : null);
    }
  }
  assert.deepEqual(await fs.readFile(f.destination), f.route.data);
  assert.equal(rules.readRecord(f.directory).files[0].checksum, 'match');
});

for (const [behavior, reason] of [
  [{ damaged: true }, 'checksum_mismatch'],
  [{ redirect: 'https://unlisted.example.test/file' }, 'host_not_allowed'],
  [{ status: 403 }, 'source_refused'],
]) {
  test('a transfer refuses ' + reason + ' without publishing a file', async (t) => {
    const f = await fixture(t, behavior);
    await f.run();
    assert.equal(rules.readRecord(f.directory).download.files[0].reason, reason);
    await assert.rejects(fs.stat(f.destination), { code: 'ENOENT' });
    assert.equal(f.server.requests.length, 1);
  });
}

test('disk space, consent, and an existing final file are checked before requesting bytes', async (t) => {
  const f = await fixture(t, {});
  await f.run({ freeSpace: () => 1 });
  assert.equal(rules.readRecord(f.directory).download.files[0].reason, 'no_space');
  await f.retry();
  await fs.writeFile(f.destination, 'keep');
  await f.run();
  assert.equal(rules.readRecord(f.directory).download.files[0].reason, 'name_taken');
  assert.equal(await fs.readFile(f.destination, 'utf8'), 'keep');
  await f.retry();
  await rules.updateRecord((record) => { record.consents[0].items[0].usedAt = new Date().toISOString(); }, f.directory);
  await assert.rejects(f.run(), { code: 'consent.required' });
  assert.deepEqual(f.server.requests, []);
});

test('a new download of a confirmed model file removes the confirmation in the same write', async (t) => {
  const f = await fixture(t);
  const at = '2026-12-28T00:00:00.000Z';
  await rules.updateRecord((record) => {
    record.models.image.confirmation = { at, provenBy: 'tool', studioModelId: 'z_image', testId: 'test-' + randomUUID(),
      result: { path: '/assets/generated/x.png', sha256: 'a'.repeat(64) } };
    record.files.push({ name: f.item.name, path: f.destination, size: f.item.size, modifiedAt: at, at,
      expectedSha256: f.sources.models[0].files[0].sha256, checksum: 'match' });
  }, f.directory);
  await f.run();
  const record = rules.readRecord(f.directory);
  assert.equal(record.files.length, 1);
  assert.equal(record.models.image.confirmation, undefined);
  assert.equal(record.models.image.removal.reason, 'file_changed');
});

test('a disk without hard links still publishes a verified file and never overwrites a name', async (t) => {
  for (const code of ['ENOTSUP', 'EPERM']) {
    const link = t.mock.method(fs, 'link', async () => { throw Object.assign(new Error('no links'), { code }); });
    const f = await fixture(t);
    await f.run();
    assert.equal(rules.readRecord(f.directory).download.files.length, 0, code);
    assert.equal((await fs.stat(f.destination)).size, f.item.size);
    await assert.rejects(fs.stat(f.partialPath), { code: 'ENOENT' });

    const taken = await fixture(t);
    link.mock.mockImplementation(async () => {
      await fs.writeFile(taken.destination, 'mine');
      throw Object.assign(new Error('no links'), { code });
    });
    await taken.run();
    assert.equal(rules.readRecord(taken.directory).download.files[0].reason, 'name_taken');
    assert.equal(await fs.readFile(taken.destination, 'utf8'), 'mine');
    assert.equal((await fs.stat(taken.partialPath)).size, taken.item.size);

    const broken = await fixture(t);
    link.mock.mockImplementation(async () => { throw Object.assign(new Error('no links'), { code }); });
    const rename = t.mock.method(fs, 'rename', async () => { throw Object.assign(new Error('failed'), { code: 'EIO' }); });
    await broken.run();
    rename.mock.restore();
    await assert.rejects(fs.stat(broken.destination), { code: 'ENOENT' }, 'no empty placeholder stays behind');
    link.mock.restore();
  }
});

test('the worker itself refuses an agreed file whose source needs an account or accepted terms', async (t) => {
  for (const access of ['account', 'terms']) {
    const f = await fixture(t);
    f.sources.models[0].files[0].access = access;
    await assert.rejects(f.run(), { code: 'consent.required' });
    assert.equal(f.server.requests.length, 0, access);
  }
});
