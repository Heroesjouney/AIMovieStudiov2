const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const { once } = require('node:events');
const { copyFile, mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } = require('node:fs/promises');
const { createServer } = require('node:http');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const test = require('node:test');

async function fixture(t, { backend = false, foreign = false, occupied = false } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'aimovie-start-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const scripts = join(root, 'cli', 'scripts');
  await mkdir(scripts, { recursive: true });
  const src = join(__dirname, '../../.agents/skills/aimovie-cli/scripts');
  for (const name of ['start.cjs', 'python.cjs']) await copyFile(join(src, name), join(scripts, name));
  if (backend) {
    await mkdir(join(root, 'backend'));
    await writeFile(join(root, 'backend/main.py'), 'unused');
  }
  let address;
  if (foreign) {
    const server = createServer((_request, response) => response.end('foreign service'));
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    address = `http://127.0.0.1:${server.address().port}/health`;
    t.after(() => new Promise((resolve) => server.close(resolve)));
  }
  const preload = join(root, 'fixture.cjs');
  await writeFile(preload, `
    const address = ${JSON.stringify(address)};
    const started = ${JSON.stringify(join(root, 'started'))};
    const healthy = { service: 'AI Movie Studio 2', status: 'healthy' };
    const fetchOriginal = fetch;
    globalThis.fetch = (url, options) => {
      if (address) return fetchOriginal(address, options);
      if (require('node:fs').existsSync(started)) return Response.json(healthy);
      const error = new Error('health probe failed');
      error.cause = { code: ${JSON.stringify(occupied ? 'ETIMEDOUT' : 'ECONNREFUSED')} };
      throw error;
    };
  `);
  const run = (python = join(root, 'missing-python')) => new Promise((resolve, reject) => {
    execFile(process.execPath, ['--require', preload, join(scripts, 'start.cjs')], {
      env: { ...process.env, AIMOVIE_ROOT: root, AIMOVIE_PYTHON: python },
    }, (error, stdout, stderr) => {
      if (error && typeof error.code !== 'number') reject(error);
      else resolve({ code: error?.code ?? 0, stdout, stderr });
    });
  });
  return { root, run, address };
}

function verifyError(result, code, exitCode) {
  assert.equal(result.stdout, '');
  assert.equal(result.code, exitCode, result.stderr);
  assert.equal(result.stderr.trim().split('\n').length, 1);
  const error = JSON.parse(result.stderr);
  assert.equal(error.code, code);
  assert.equal(typeof error.message, 'string');
  return error.details;
}

test('a foreign service keeps listening and the backend is never spawned', async (t) => {
  const env = await fixture(t, { foreign: true });
  verifyError(await env.run(), 'studio.unexpected_service', 2);
  assert.equal(await (await fetch(env.address)).text(), 'foreign service');
  await assert.rejects(readdir(join(env.root, 'cli/runtime')), { code: 'ENOENT' });
});

test('an occupied unresponsive port is reported before starting a backend', async (t) => {
  const env = await fixture(t, { occupied: true });
  verifyError(await env.run(), 'studio.unexpected_service', 2);
  await assert.rejects(readdir(join(env.root, 'cli/runtime')), { code: 'ENOENT' });
});

test('missing backend files and Python are reported separately before anything starts', async (t) => {
  const absent = await fixture(t);
  assert.equal(verifyError(await absent.run(), 'studio.part_missing', 2).part, 'backend');
  const installed = await fixture(t, { backend: true });
  assert.equal(verifyError(await installed.run(), 'studio.part_missing', 2).part, 'python');
  for (const { root } of [absent, installed]) {
    await assert.rejects(readdir(join(root, 'cli/runtime')), { code: 'ENOENT' });
  }
});

test('an exited backend returns its log path', { skip: process.platform === 'win32' }, async (t) => {
  const env = await fixture(t, { backend: true });
  const python = join(env.root, 'python');
  await writeFile(python, '#!/bin/sh\nif [ "$1" = "-c" ]; then exit 0; fi\necho backend-stopped >&2\nexit 7\n', { mode: 0o755 });
  const details = verifyError(await env.run(python), 'studio.start_failed', 1);
  assert.equal((await readdir(join(env.root, 'cli/runtime'))).length, 1);
  assert.ok((await realpath(details.log)).startsWith(join(await realpath(env.root), 'cli/runtime/backend-')));
});

test('an installed studio is started in the background and answers', { skip: process.platform === 'win32' }, async (t) => {
  const env = await fixture(t, { backend: true });
  const python = join(env.root, 'python');
  await writeFile(python, '#!/bin/sh\nif [ "$1" = "-c" ]; then exit 0; fi\necho "$PWD $*" > "' + join(env.root, 'started')
    + '"\nexec sleep 30\n', { mode: 0o755 });
  const result = await env.run(python);
  assert.equal(result.code, 0, result.stderr);
  const { reused, health, pid, log } = JSON.parse(result.stdout);
  t.after(() => process.kill(pid));
  assert.equal(reused, false);
  assert.equal(health.status, 'healthy');
  assert.doesNotThrow(() => process.kill(pid, 0), 'the backend keeps running after the command ends');
  assert.ok((await realpath(log)).startsWith(join(await realpath(env.root), 'cli/runtime/backend-')));
  const [cwd, ...args] = (await readFile(join(env.root, 'started'), 'utf8')).trim().split(' ');
  assert.equal(await realpath(cwd), join(await realpath(env.root), 'backend'));
  assert.deepEqual(args, ['main.py', 'serve', '--host', '127.0.0.1', '--port', '8001']);
});

test('a running studio is reused', async (t) => {
  const env = await fixture(t, { backend: true });
  await writeFile(join(env.root, 'started'), 'already running');
  const result = await env.run();
  assert.equal(result.code, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).reused, true);
  await assert.rejects(readdir(join(env.root, 'cli/runtime')), { code: 'ENOENT' });
});
