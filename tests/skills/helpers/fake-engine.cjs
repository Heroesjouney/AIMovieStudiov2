const { fork } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const http = require('node:http');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

async function startFakeEngine(facts = {}) {
  const root = await fs.mkdtemp(join(tmpdir(), 'aimovie-engine-'));
  const comfy = !['foreign', 'silent'].includes(facts.mode);
  const cwd = comfy ? join(root, 'ComfyUI') : root;
  const main = comfy ? join(cwd, 'main.py') : null;
  const log = join(root, 'requests.jsonl');
  let child;
  let stopped;
  const stop = () => stopped ??= (async () => {
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit');
      child.kill();
      await exited;
    }
    await fs.rm(root, { recursive: true, force: true });
  })();
  try {
    await fs.mkdir(cwd, { recursive: true });
    if (main) await fs.writeFile(main, '# Fake ComfyUI installation marker\n');
    await fs.writeFile(log, '');
    child = fork(__filename, main ? [main] : [], { cwd, stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
    const port = await new Promise((resolve, reject) => {
      child.once('message', resolve);
      child.once('error', reject);
      child.once('exit', (code) => reject(new Error('Fake engine exited: ' + code)));
      child.send({ facts, log }, (error) => { if (error) reject(error); });
    });
    return { pid: child.pid, url: 'http://127.0.0.1:' + port, main, cwd, log, stop };
  } catch (error) {
    await stop();
    throw error;
  }
}

async function serve({ facts, log }) {
  const jobs = new Map(Object.entries(facts.jobs ?? {}));
  const queue = structuredClone(facts.queue ?? { queue_running: [], queue_pending: [] });
  const nodes = facts.nodes ?? {};
  const server = http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url, 'http://127.0.0.1');
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const body = chunks.length ? JSON.parse(Buffer.concat(chunks)) : null;
      await fs.appendFile(log, JSON.stringify({ method: request.method, path: url.pathname, body }) + '\n');
      if (facts.mode === 'hang') return;
      if (facts.token && request.headers.authorization !== 'Bearer ' + facts.token) return response.writeHead(401).end();
      const [, endpoint, name] = url.pathname.split('/');
      let result;
      if (facts.mode !== 'foreign') {
        switch (endpoint) {
          case 'system_stats':
            result = facts.stats ?? { system: { comfyui_version: 'test' }, devices: [] };
            break;
          case 'object_info':
            result = name ? (Object.hasOwn(nodes, name) ? { [name]: nodes[name] } : {}) : nodes;
            break;
          case 'models': {
            const folders = facts.modelDirs ?? {};
            result = !name ? [...new Set([...Object.keys(facts.files ?? {}), ...Object.keys(folders)])]
              : folders[name] ? await fs.readdir(folders[name]) : facts.files?.[name] ?? [];
            break;
          }
          case 'folder_paths':
            result = facts.folders ?? {};
            break;
          case 'history':
            result = jobs.has(name) ? { [name]: jobs.get(name) } : {};
            break;
          case 'queue':
            if (request.method === 'POST' && Array.isArray(body?.delete)) {
              queue.queue_pending = queue.queue_pending.filter((entry) => !body.delete.includes(entry[1]));
              response.end(); // ComfyUI answers changes with an empty body.
              return;
            }
            result = queue;
            break;
          case 'interrupt':
            // ComfyUI 0.3.76 stops the named job only. Without a name it stops whatever runs.
            for (const [, id] of queue.queue_running) {
              if (body?.prompt_id && body.prompt_id !== id) continue;
              jobs.set(id, { status: { status_str: 'error', messages: [['execution_interrupted', {}]] } });
              queue.queue_running = queue.queue_running.filter((entry) => entry[1] !== id);
            }
            response.end();
            return;
          case 'prompt':
            if (request.method === 'POST') {
              const id = 'fake-prompt-' + (queue.queue_pending.length + 1);
              queue.queue_pending.push([queue.queue_pending.length, id, body?.prompt]);
              result = { prompt_id: id };
            } else {
              result = { exec_info: { queue_remaining: queue.queue_pending.length } };
            }
            break;
          case 'view': {
            const file = facts.media?.[url.searchParams.get('filename')];
            if (file !== undefined) {
              response.end(Buffer.from(file, 'base64'));
              return;
            }
            break;
          }
        }
      }
      response.writeHead(result === undefined ? 404 : 200, { 'content-type': 'application/json' });
      response.end(JSON.stringify(result ?? {}));
    } catch {
      response.writeHead(400).end();
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = server.address().port;
  if (facts.mode === 'silent') await new Promise((resolve) => server.close(resolve));
  process.send(port);
}

if (require.main === module) process.once('message', serve);
module.exports = { startFakeEngine };
