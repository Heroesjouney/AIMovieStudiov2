'use strict';

const fs = require('node:fs/promises');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const path = require('node:path');
const { SetupError, text, object } = require('./setup-rules.cjs');

const exec = promisify(execFile);
const defaultTimeout = 10_000;
const defaultRoot = path.resolve(__dirname, '../../../..');

function parseAddress(value) {
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password
      || url.search || url.hash || url.pathname !== '/') return null;
    return url;
  } catch {
    return null;
  }
}

function loopback(url) {
  return ['127.0.0.1', '[::1]', 'localhost'].includes(url?.hostname);
}

function localOrigin(url) {
  if (['localhost', 'host.docker.internal'].includes(url.hostname)) {
    url = new URL(url);
    url.hostname = '127.0.0.1';
  }
  return url.origin;
}

function portOf(url) {
  return Number(url.port || (url.protocol === 'https:' ? 443 : 80));
}

async function run(program, args, options) {
  try {
    const result = await exec(program, args, { timeout: 1400, maxBuffer: 128 * 1024,
      env: { ...process.env, LC_ALL: 'C' }, ...options });
    return result.stdout.trim();
  } catch {
    return null;
  }
}

async function listeningPids(port) {
  if (!['darwin', 'linux'].includes(process.platform) || !Number.isInteger(port)) return [];
  const output = await run('lsof', ['-nP', '-iTCP:' + port, '-sTCP:LISTEN', '-Fp']);
  const ids = new Set((output ?? '').split('\n').filter((line) => /^p\d+$/.test(line)).map((line) => Number(line.slice(1))));
  return [...ids];
}

async function listeningPid(port) {
  const ids = await listeningPids(port);
  return ids.length === 1 ? ids[0] : null;
}

// With --reload the server and the worker it started hold the same socket. The worker has read the settings.
async function studioPid(port) {
  const ids = await listeningPids(port);
  if (ids.length !== 2) return ids.length === 1 ? ids[0] : null;
  const parents = await Promise.all(ids.map((pid) => run('ps', ['-p', String(pid), '-o', 'ppid='])));
  const worker = ids.findIndex((_, index) => Number(parents[index]) === ids[1 - index]);
  return worker < 0 ? null : ids[worker];
}

async function processStart(pid) {
  if (!Number.isSafeInteger(pid) || pid < 1) return null;
  const value = await run('ps', ['-p', String(pid), '-o', 'lstart=']);
  const startedAt = value ? Date.parse(value) : NaN;
  return Number.isFinite(startedAt) ? startedAt : null;
}

async function processDirectory(pid) {
  if (process.platform === 'linux') return fs.realpath('/proc/' + pid + '/cwd').catch(() => null);
  const output = await run('lsof', ['-a', '-p', String(pid), '-d', 'cwd', '-Fn']);
  return output?.split('\n').find((line) => line.startsWith('n/'))?.slice(1) ?? null;
}

async function launchedScript(pid, cwd) {
  if (process.platform === 'linux') {
    const buffer = await fs.readFile('/proc/' + pid + '/cmdline').catch(() => null);
    const args = buffer?.toString().split('\0');
    const first = args?.[1];
    return first && path.basename(first) === 'main.py' ? path.resolve(cwd, first) : null;
  }
  const command = await run('ps', ['-ww', '-p', String(pid), '-o', 'command=']);
  const main = path.join(cwd, 'main.py');
  // macOS exposes the command as a string. Accept only a recognizable first script argument.
  if (/^\S*(?:python[\d.]*|Python)\s+(?:\.\/)?main\.py(?:\s|$)/.test(command ?? '')) return main;
  if (command?.includes(' ' + main)
      && /^\S*(?:python[\d.]*|Python)$/.test(command.slice(0, command.indexOf(' ' + main)))
      && /^(?:\s|$)/.test(command.slice(command.indexOf(' ' + main) + main.length + 1))) return main;
  return null;
}

async function probeComfy(port) {
  const pid = await listeningPid(port);
  if (!pid) return null;
  const [cwd, executable, startedAt] = await Promise.all([
    processDirectory(pid), run('ps', ['-p', String(pid), '-o', 'comm=']), processStart(pid),
  ]);
  if (!cwd || !startedAt || !/(?:^|\/)(?:python[\d.]*|Python)$/.test(executable ?? '')) return null;
  const main = await launchedScript(pid, cwd);
  if (!main) return null;
  try {
    const folder = await fs.realpath(path.dirname(main));
    const [entry, routes] = await Promise.all([
      fs.readFile(main, 'utf8'), fs.readFile(path.join(folder, 'server.py'), 'utf8'),
    ]);
    if (!/\b(?:import comfy|from comfy)\b/.test(entry) || !/\bclass PromptServer\b/.test(routes)) return null;
    if (await listeningPid(port) !== pid || await processStart(pid) !== startedAt) return null;
    return { folder, startedAt, pid };
  } catch {
    return null;
  }
}

async function requestJson(origin, resource, { timeout = defaultTimeout, token, method = 'GET', body, empty = false } = {}) {
  const url = new URL(resource, origin);
  if (url.origin !== origin) throw new Error('Unexpected request origin');
  const headers = { accept: 'application/json' };
  if (token) headers.authorization = 'Bearer ' + token;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const response = await fetch(url, { method, headers, redirect: 'error', signal: AbortSignal.timeout(timeout),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  if (!response.ok) throw Object.assign(new Error('Request failed'), { status: response.status });
  return empty ? null : response.json();
}

function settingsFreshness(startedAt, modifiedAt) {
  const known = Number.isFinite(startedAt) && Number.isFinite(modifiedAt);
  return {
    fresh: known && startedAt > modifiedAt,
    restartNeeded: known && startedAt <= modifiedAt,
  };
}

async function backendFacts(root, origin) {
  const cwd = root;
  const id = await run('docker', ['compose', 'ps', '-q', 'backend'], { cwd });
  if (/^[a-f\d]{12,64}$/.test(id ?? '') && portOf(new URL(origin)) === 8001) {
    const published = await run('docker', ['port', id, '8001/tcp'], { cwd });
    if (published?.includes('127.0.0.1:8001')) {
      const startedAt = Date.parse(await run('docker', ['inspect', '--format', '{{.State.StartedAt}}', id], { cwd }));
      return { docker: true, startedAt: Number.isFinite(startedAt) ? startedAt : null };
    }
  }
  const pid = await studioPid(portOf(new URL(origin)));
  const directory = pid ? await processDirectory(pid) : null;
  const backend = await fs.realpath(path.join(root, 'backend')).catch(() => null);
  return { docker: false, startedAt: directory && directory === backend ? await processStart(pid) : null };
}

async function readStudio({ origin = process.env.AIMOVIE_URL ?? 'http://127.0.0.1:8001',
  timeout = defaultTimeout, root = process.env.AIMOVIE_ROOT || defaultRoot } = {}) {
  const url = parseAddress(origin);
  if (!loopback(url)) throw new SetupError('studio.unexpected_service', 'The studio address is not local.', {}, 2);
  const base = localOrigin(url);
  let contract;
  try {
    contract = await requestJson(base, '/openapi.json', { timeout });
  } catch (error) {
    if (error.status || error instanceof SyntaxError) {
      throw new SetupError('studio.unexpected_service', 'Another program answered at the studio address.', {}, 2);
    }
    throw new SetupError('studio.unavailable', 'The studio did not answer.');
  }
  const operation = contract?.paths?.['/api/settings/comfy-config']?.get?.operationId;
  if (contract?.info?.title !== 'AI Movie Studio 2' || !operation?.startsWith('get_comfy_config_')) {
    throw new SetupError('studio.unexpected_service', 'Another program answered at the studio address.', {}, 2);
  }
  const request = async (resource, options) => {
    try {
      return await requestJson(base, resource, { timeout, ...options });
    } catch (error) {
      throw new SetupError('studio.request_failed', 'The studio request failed.',
        Number.isInteger(error.status) ? { status: error.status } : {});
    }
  };
  const [config, runtime, modifiedAt] = await Promise.all([
    request('/api/settings/comfy-config'),
    backendFacts(root, base),
    fs.stat(path.join(root, 'backend/assets/settings.json')).then(
      (stat) => stat.mtimeMs, (error) => error.code === 'ENOENT' ? 0 : null),
  ]);
  if (!object(config)) throw new SetupError('studio.request_failed', 'The studio settings could not be read.');
  const engine = {
    url: config.url, is_remote: config.is_remote, models_dir: config.models_dir,
    checkpoints_dir: config.checkpoints_dir, extra_model_dirs: config.extra_model_dirs,
  };
  Object.defineProperty(engine, 'auth_token', { value: typeof config.auth_token === 'string' ? config.auth_token : '' });
  return { engine, docker: runtime.docker, ...settingsFreshness(runtime.startedAt, modifiedAt), request };
}

async function readEngine(settings, { docker = false, probe = probeComfy, timeout = defaultTimeout } = {}) {
  const url = parseAddress(settings.url);
  // Inside a container, a loopback address names the container itself.
  const permitted = docker ? url?.hostname === 'host.docker.internal' : loopback(url);
  const reasons = [];
  if (!permitted) reasons.push('address');
  if (settings.is_remote !== false) reasons.push('marked_remote');
  const tokenSet = text(settings.auth_token);
  const report = { scope: 'unconfirmed', scopeReasons: reasons, state: 'not_responding',
    folder: null, tokenSet, memory: null };
  if (!permitted || settings.is_remote === true) {
    if (docker && loopback(url) && settings.is_remote !== true) {
      return { ...report, neededAddress: url.protocol + '//host.docker.internal:' + portOf(url) };
    }
    return { ...report, scope: url || settings.is_remote === true ? 'remote' : 'unconfirmed' };
  }
  const origin = localOrigin(url);
  const identification = await probe(portOf(url));
  if (!identification?.folder || !Number.isFinite(identification.startedAt)) reasons.push('program');
  const request = (resource, options) => requestJson(origin, resource, {
    timeout, ...options, token: reasons.length === 0 ? settings.auth_token : undefined,
  });
  let stats;
  try {
    stats = await request('/system_stats');
  } catch {
    // A live TCP socket alone tells us nothing about the engine's files or nodes.
  }
  if (!text(stats?.system?.comfyui_version) || !Array.isArray(stats?.devices)) return report;
  const memory = stats.devices.map((device) => device?.vram_total)
    .filter((bytes) => Number.isSafeInteger(bytes) && bytes > 0);
  return {
    ...report, state: 'running', scope: reasons.length ? 'unconfirmed' : 'local',
    folder: reasons.length ? null : identification.folder,
    memory: memory.length ? Math.max(...memory) : null, request,
  };
}

module.exports = { readStudio, readEngine, settingsFreshness, processStart, probeComfy };
