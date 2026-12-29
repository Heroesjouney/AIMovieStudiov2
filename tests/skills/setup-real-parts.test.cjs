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

test('result files are opened for real before a model is confirmed', { skip: !has('ffmpeg', '-version') }, async (t) => {
  const root = await folder(t, 'aimovie-real-media-');
  const before = process.env.AIMOVIE_ROOT;
  process.env.AIMOVIE_ROOT = root;
  t.after(() => {
    if (before === undefined) delete process.env.AIMOVIE_ROOT;
    else process.env.AIMOVIE_ROOT = before;
  });
  const assets = join(root, 'backend/assets/generated');
  await fs.mkdir(assets, { recursive: true });
  const good = join(assets, 'good.png');
  assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=64x64', '-frames:v', '1', good]).status, 0);
  const picture = await fs.readFile(good);
  await fs.writeFile(join(assets, 'broken.png'), picture.subarray(0, 60));
  await fs.writeFile(join(assets, 'clip.mp4'), 'a clip');
  await fs.writeFile(join(root, 'backend/secret.png'), picture);
  await fs.symlink(join(root, 'backend/secret.png'), join(assets, 'linked.png'));

  for (const [model, name, lastFrame, state] of [
    ['image', 'good.png', null, 'succeeded'],
    ['image', 'broken.png', null, 'failed'],
    ['image', 'absent.png', null, 'failed'],
    ['image', 'linked.png', null, 'failed'],
    ['image', '../../secret.png', null, 'failed'],
    ['video', 'clip.mp4', '/assets/generated/good.png', 'succeeded'],
    ['video', 'clip.mp4', null, 'awaiting_director'],
  ]) {
    const studio = await startFakeStudio();
    t.after(studio.stop);
    const client = await app.readStudio({ origin: studio.url });
    const send = (method, resource, body) => client.request(resource, { method, body });
    const project = await send('POST', '/api/projects/', { name: 'AI Movie Studio Setup Test' });
    const shot = await send('POST', '/api/shots/', { project_id: project.id, name: 'Setup video test' });
    if (lastFrame) await send('PUT', '/api/shots/' + project.id + '/' + shot.id, { last_frame_path: lastFrame });
    const resource = '/assets/generated/' + name;
    studio.respond('check_status_api_generate_status__job_id__get',
      () => ({ status: 'completed', image_paths: [resource] }));
    studio.respond('check_video_status_api_shots_video_status__job_id__get',
      () => ({ status: 'completed', video_url: resource }));
    const at = new Date().toISOString();
    const consentId = 'consent-' + randomUUID();
    await rules.updateRecord((record) => {
      record.consents.push({ id: consentId, kind: 'test', at, words: 'Yes', items: [
        { model, studioModelId: model === 'image' ? 'z_image' : 'ltx_video_2_3', usedAt: at }] });
      record.testProject = { id: project.id, name: project.name, requestedAt: at, createdAt: project.created_at };
      record.models[model].test = { id: 'test-' + randomUUID(), consentId, state: 'running', startedAt: at,
        waitFrom: at, engineJobId: 'engine-job', studioJobId: 'studio-job',
        ...(model === 'video' ? { shotId: shot.id } : {}) };
    }, studio.progressDir);
    const request = async (path) => path === '/queue' ? { queue_running: [], queue_pending: [] }
      : { 'engine-job': { status: { completed: true, status_str: 'success' } } };
    const report = await app.testStatus({ directory: studio.progressDir,
      services: async () => ({ studio: client, observed: { state: 'running', scope: 'local', request } }) });
    assert.equal(report.state, state, name + ' ' + lastFrame);
    if (model === 'image') {
      const saved = (await client.request('/api/shots/' + project.id)).filter((row) => row.frame_image_path);
      assert.deepEqual(saved.map((row) => [row.frame_image_path, Boolean(row.hidden)]),
        state === 'succeeded' ? [[resource, false]] : []);
    }
  }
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
