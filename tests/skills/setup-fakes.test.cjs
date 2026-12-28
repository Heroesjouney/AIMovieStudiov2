const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { get } = require('node:https');
const { createHash } = require('node:crypto');

test('a separate engine process exposes its scripted facts and job outcomes', async (t) => {
  const { startFakeEngine } = require('./helpers/fake-engine.cjs');
  const engine = await startFakeEngine({ nodes: { Loader: { input: {} } }, jobs: {
    failed: { status: { status_str: 'error' } },
  } });
  t.after(engine.stop);
  assert.ok((await fs.stat(engine.main)).isFile());
  assert.notEqual(engine.pid, process.pid);
  for (const [path, expected] of [
    ['/object_info/Loader', { Loader: { input: {} } }],
    ['/history/failed', { failed: { status: { status_str: 'error' } } }],
    ['/history/lost', {}],
    ['/queue', { queue_running: [], queue_pending: [] }],
  ]) {
    assert.deepEqual(await (await fetch(engine.url + path)).json(), expected);
  }
  const silent = await startFakeEngine({ mode: 'hang' });
  t.after(silent.stop);
  await assert.rejects(fetch(silent.url + '/system_stats', { signal: AbortSignal.timeout(150) }),
    { name: 'TimeoutError' });
  assert.equal((await fs.readFile(silent.log, 'utf8')).includes('/system_stats'), true);

  const foreign = await startFakeEngine({ mode: 'foreign' });
  t.after(foreign.stop);
  assert.equal(foreign.main, null);
  assert.equal((await fetch(foreign.url + '/system_stats')).status, 404);

  const stopped = await startFakeEngine({ mode: 'silent' });
  t.after(stopped.stop);
  await assert.rejects(fetch(stopped.url + '/system_stats'));
});

function read(source, path, range) {
  return new Promise((resolve, reject) => {
    const request = get(source.url + path, { ca: source.ca, headers: { ...(range && { Range: range }) } }, (response) => {
      const data = [];
      response.on('data', (chunk) => data.push(chunk));
      response.on('error', reject);
      response.on('end', () => resolve({ response, data: Buffer.concat(data).toString() }));
    });
    request.on('error', reject);
  });
}

test('the local file source supports ranges and scripted failures', async (t) => {
  const { startFileSource } = require('./helpers/file-source.cjs');
  const source = await startFileSource({
    '/file': { data: 'abcdef' },
    '/cut': { data: 'abcdef', cutAt: 4 },
    '/ignore': { data: 'abcdef', ignoreRange: true },
    '/damaged': { data: 'abcdef', damaged: true },
    '/redirect': { redirect: 'https://example.test/file' },
    '/401': { status: 401 },
    '/403': { status: 403 },
  });
  t.after(source.stop);
  const last = await read(source, '/file', 'bytes=2-');
  assert.equal(last.response.statusCode, 206);
  assert.equal(last.response.headers['content-range'], 'bytes 2-5/6');
  assert.equal(last.data, 'cdef');
  await assert.rejects(read(source, '/cut'));
  assert.equal((await read(source, '/ignore', 'bytes=2-')).data, 'abcdef');
  assert.notEqual((await read(source, '/damaged')).data, 'abcdef');
  assert.equal((await read(source, '/redirect')).response.headers.location, 'https://example.test/file');
  for (const status of [401, 403]) assert.equal((await read(source, '/' + status)).response.statusCode, status);
  assert.deepEqual(source.requests[0], { path: '/file', range: 'bytes=2-' });
});

test('record and source builders start clean and accept partial overrides', () => {
  const { setupRecord, sourceList } = require('./helpers/setup-records.cjs');
  const record = setupRecord({ launchChoice: { words: 'Just launch', at: '2026-12-28T00:00:00Z' } });
  assert.deepEqual(Object.keys(record.models), ['image', 'video']);
  assert.equal(record.launchChoice.words, 'Just launch');
  record.consents.push({});
  assert.deepEqual(setupRecord().consents, []);
  const data = Buffer.alloc(2048);
  const list = sourceList({ data });
  assert.equal(list.models[0].files[0].size, data.length);
  assert.equal(list.models[0].files[0].sha256, createHash('sha256').update(data).digest('hex'));
});
