const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { startFakeStudio } = require('./helpers/fake-studio.cjs');
const { startFakeEngine } = require('./helpers/fake-engine.cjs');
const rules = require('../../.agents/skills/aimovie-start/scripts/setup-rules.cjs');
const app = require('../../.agents/skills/aimovie-start/scripts/setup.cjs');
const { readEngine } = require('../../.agents/skills/aimovie-start/scripts/engine.cjs');

const has = (program, flag) => spawnSync(program, [flag], { stdio: 'ignore' }).status === 0;
const unix = ['darwin', 'linux'].includes(process.platform);

async function folder(t, name) {
  const root = await fs.realpath(await fs.mkdtemp(join(tmpdir(), name)));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  return root;
}

test('a real Python process is recognized as ComfyUI by its own files only', {
  skip: !unix || !has('python3', '--version'),
}, async (t) => {
  const main = `import json
from http.server import BaseHTTPRequestHandler, HTTPServer
class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        body = json.dumps({"system": {"comfyui_version": "test"}, "devices": []}).encode()
        self.send_response(200)
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)
    def log_message(self, *args): pass
server = HTTPServer(("127.0.0.1", 0), Handler)
print(server.server_port, flush=True)
server.serve_forever()
`;
  const routes = 'class PromptServer: pass\n';
  for (const [entry, server, absolute, scope] of [
    ['import comfy\n' + main, routes, false, 'local'],
    ['import comfy\n' + main, routes, true, 'local'],
    [main, routes, false, 'unconfirmed'],
    ['import comfy\n' + main, 'class Other: pass\n', false, 'unconfirmed'],
  ]) {
    const root = await folder(t, 'aimovie-real-engine-');
    await fs.mkdir(join(root, 'comfy'));
    await fs.writeFile(join(root, 'comfy/__init__.py'), '');
    await fs.writeFile(join(root, 'main.py'), entry);
    await fs.writeFile(join(root, 'server.py'), server);
    const child = spawn('python3', [absolute ? join(root, 'main.py') : 'main.py'],
      { cwd: root, stdio: ['ignore', 'pipe', 'inherit'] });
    try {
      const [port] = await once(child.stdout, 'data');
      const report = await readEngine({ url: 'http://127.0.0.1:' + String(port).trim(), is_remote: false });
      assert.equal(report.state, 'running');
      assert.equal(report.scope, scope);
      assert.equal(report.folder, scope === 'local' ? root : null);
    } finally {
      const exited = once(child, 'exit');
      child.kill();
      await exited;
    }
  }
});

test('a program that is not Python never passes as a local ComfyUI', { skip: !unix }, async (t) => {
  const engine = await startFakeEngine();
  t.after(engine.stop);
  const report = await readEngine({ url: engine.url, is_remote: false });
  assert.equal(report.scope, 'unconfirmed');
  assert.deepEqual(report.scopeReasons, ['program']);
});

test('the real download worker starts on its own and refuses a file outside the approved list', async (t) => {
  const directory = await folder(t, 'aimovie-real-worker-');
  const entry = { name: 'not-approved.safetensors', size: 10, sha256: null, access: 'open',
    source: { url: 'https://example.invalid/not-approved' }, license: { name: 'None', url: 'https://example.invalid/' } };
  const context = { directory, state: 'running', observed: { scope: 'local' }, modelFacts: new Map([
    ['image', { verdict: { verdict: 'fits' }, files: [
      { entry, directories: [directory], report: { state: 'missing', blocked: null } }] }]]) };
  const options = { directory, inspect: async () => context, storage: async () => ({ path: directory, free: 1e9 }) };
  const offer = await app.downloadList('image', options);
  await app.saveConsent({ offerId: offer.offerId, words: 'Yes' }, directory);
  let log;
  await assert.rejects(app.downloadStart(options), (error) => {
    log = error.details.log;
    return error.code === 'download.start_failed';
  });
  t.after(() => fs.rm(log, { force: true }));
  assert.match(await fs.readFile(log, 'utf8'), /consent\.required|agreed download is unavailable/);
  const record = rules.readRecord(directory);
  assert.ok(record.download.endedAt);
  assert.equal(record.consents[0].items[0].usedAt, undefined);
  assert.deepEqual((await fs.readdir(directory)).filter((name) => name.includes('safetensors')), []);
});
