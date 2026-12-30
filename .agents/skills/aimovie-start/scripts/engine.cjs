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

// What the operating system says. Tests replace it to answer as Windows, macOS, or Linux.
const thisComputer = { platform: process.platform, run, files: fs };

async function listeningPids(port, { platform, run }) {
  if (!['darwin', 'linux'].includes(platform) || !Number.isInteger(port)) return [];
  const output = await run('lsof', ['-nP', '-iTCP:' + port, '-sTCP:LISTEN', '-Fp']);
  const ids = new Set((output ?? '').split('\n').filter((line) => /^p\d+$/.test(line)).map((line) => Number(line.slice(1))));
  return [...ids];
}

async function listeningPid(port, system) {
  const ids = await listeningPids(port, system);
  return ids.length === 1 ? ids[0] : null;
}

// With --reload the server and the worker it started hold the same socket. The worker has read the settings.
async function studioPid(port, system) {
  const ids = await listeningPids(port, system);
  if (ids.length !== 2) return ids.length === 1 ? ids[0] : null;
  const parents = await Promise.all(ids.map((pid) => system.run('ps', ['-p', String(pid), '-o', 'ppid='])));
  const worker = ids.findIndex((_, index) => Number(parents[index]) === ids[1 - index]);
  return worker < 0 ? null : ids[worker];
}

async function processStart(pid, system = thisComputer) {
  if (!Number.isSafeInteger(pid) || pid < 1) return null;
  if (system.platform === 'win32') return (await windowsProcesses(String(pid), system))[0]?.startedAt ?? null;
  const value = await system.run('ps', ['-p', String(pid), '-o', 'lstart=']);
  const startedAt = value ? Date.parse(value) : NaN;
  return Number.isFinite(startedAt) ? startedAt : null;
}

// Windows shows these facts about the person's own programs without administrator rights. It does not
// show the folder in which a program was started. The text has no double quotes, which would need escaping.
const windowsFacts = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
function Read-Process($id) { Get-CimInstance Win32_Process -Filter ('ProcessId=' + $id) }
$rows = @(foreach ($id in @(IDS)) {
  $one = Read-Process $id
  if ($one) {
    $above = Read-Process $one.ParentProcessId
    [pscustomobject]@{ pid = $one.ProcessId; parent = $one.ParentProcessId; exe = $one.ExecutablePath
      command = $one.CommandLine; parentExe = $above.ExecutablePath
      startedAt = ([DateTimeOffset]$one.CreationDate).ToUnixTimeMilliseconds() }
  }
})
ConvertTo-Json -Compress -InputObject $rows`;

async function windowsProcesses(ids, { run }) {
  const output = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', windowsFacts.replace('IDS', () => ids)],
    { timeout: 10_000, windowsHide: true });
  try {
    const rows = JSON.parse(output);
    return Array.isArray(rows) ? rows.filter((row) => Number.isInteger(row?.pid) && Number.isFinite(row.startedAt)) : [];
  } catch {
    return [];
  }
}

function windowsListeners(port, system) {
  if (!Number.isInteger(port)) return [];
  return windowsProcesses('Get-NetTCPConnection -State Listen -LocalPort ' + port
    + ' | Select-Object -ExpandProperty OwningProcess -Unique', system);
}

const windowsArguments = (command) => [...(command ?? '').matchAll(/"([^"]*)"|(\S+)/g)].map(([, quoted, plain]) => quoted ?? plain);
// A path such as \ComfyUI still depends on the current drive.
const fullWindowsPath = (value) => /^(?:[a-z]:[\\/]|[\\/]{2}[^\\/])/i.test(value ?? '');
const windowsPython = ({ exe }) => /^python[\d.]*w?\.exe$/i.test(path.win32.basename(exe ?? ''));

// The script that Python was started with, without the options of Python itself.
function windowsScript(command) {
  const args = windowsArguments(command).slice(1);
  while (/^-[a-z]+$/i.test(args[0] ?? '') && !/^-[cm]$/.test(args[0])) args.splice(0, /^-[XW]$/.test(args[0]) ? 2 : 1);
  return args[0] && path.win32.basename(args[0]).toLowerCase() === 'main.py' ? args[0] : null;
}

// Works out the full path only when the program itself shows from where it was started. Otherwise null.
function windowsMain({ exe, command }) {
  const script = windowsScript(command);
  if (!script) return null;
  if (fullWindowsPath(script)) return path.win32.normalize(script);
  if (/^[\\/]/.test(script) || !fullWindowsPath(exe)) return null;
  const program = path.win32.normalize(windowsArguments(command)[0]);
  const folder = path.win32.dirname(exe);
  let start = null;
  if (/^python_embed(?:d)?ed$/i.test(path.win32.basename(folder))) start = path.win32.dirname(folder);
  else if (program.includes('\\') && !path.win32.isAbsolute(program) && !program.startsWith('..')
    && exe.toLowerCase().endsWith('\\' + program.toLowerCase())) start = exe.slice(0, -program.length - 1);
  return start && path.win32.join(start, script);
}

async function processDirectory(pid, { platform, run, files }) {
  if (platform === 'linux') return files.realpath('/proc/' + pid + '/cwd').catch(() => null);
  const output = await run('lsof', ['-a', '-p', String(pid), '-d', 'cwd', '-Fn']);
  return output?.split('\n').find((line) => line.startsWith('n/'))?.slice(1) ?? null;
}

async function launchedScript(pid, cwd, { platform, run, files }) {
  if (platform === 'linux') {
    const buffer = await files.readFile('/proc/' + pid + '/cmdline').catch(() => null);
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

// The real path of a folder whose own files show that it is ComfyUI.
async function comfyFolder(main, { platform, files }) {
  const { dirname, join } = platform === 'win32' ? path.win32 : path;
  try {
    const folder = await files.realpath(dirname(main));
    const [entry, routes] = await Promise.all([
      files.readFile(main, 'utf8'), files.readFile(join(folder, 'server.py'), 'utf8'),
    ]);
    return /\b(?:import comfy|from comfy)\b/.test(entry) && /\bclass PromptServer\b/.test(routes) ? folder : null;
  } catch {
    return null;
  }
}

async function windowsEngine(port, system) {
  const rows = await windowsListeners(port, system);
  return rows.length === 1 && windowsPython(rows[0]) && windowsScript(rows[0].command) ? rows[0] : null;
}

async function probeWindows(port, system) {
  const found = await windowsEngine(port, system);
  const main = found && windowsMain(found);
  const folder = main && await comfyFolder(main, system);
  if (!folder) return null;
  const again = await windowsEngine(port, system);
  if (again?.pid !== found.pid || again.startedAt !== found.startedAt) return null;
  return { folder, startedAt: found.startedAt, pid: found.pid };
}

async function probeComfy(port, system = thisComputer) {
  if (system.platform === 'win32') return probeWindows(port, system);
  const pid = await listeningPid(port, system);
  if (!pid) return null;
  const [cwd, executable, startedAt] = await Promise.all([
    processDirectory(pid, system), system.run('ps', ['-p', String(pid), '-o', 'comm=']), processStart(pid, system),
  ]);
  if (!cwd || !startedAt || !/(?:^|\/)(?:python[\d.]*|Python)$/.test(executable ?? '')) return null;
  const main = await launchedScript(pid, cwd, system);
  const folder = main && await comfyFolder(main, system);
  if (!folder) return null;
  if (await listeningPid(port, system) !== pid || await processStart(pid, system) !== startedAt) return null;
  return { folder, startedAt, pid };
}

const samePath = (one, two, platform) => platform === 'win32'
  ? path.win32.relative(one, two) === '' : path.relative(one, two) === '';

// Checks a folder that the director named against the program that answers. Returns the facts of a probe,
// or {reason}. `request` asks the engine itself, which knows where it keeps its add-on nodes.
async function verifyFolder(named, { port, request, system = thisComputer }) {
  const { isAbsolute, join, normalize } = system.platform === 'win32' ? path.win32 : path;
  const folder = isAbsolute(named) ? await comfyFolder(join(normalize(named), 'main.py'), system) : null;
  if (!folder) return { reason: 'not_comfyui' };
  const found = await probeComfy(port, system);
  if (found) return samePath(found.folder, folder, system.platform) ? found : { reason: 'other_folder' };
  // Only Windows hides the folder of a program that is recognized otherwise.
  const listener = system.platform === 'win32' ? await windowsEngine(port, system) : null;
  if (!listener) return { reason: 'not_proven' };
  const paths = await request('/internal/folder_paths').catch(() => null);
  const nodes = [].concat(paths?.custom_nodes ?? []).filter((value) => text(value) && isAbsolute(value));
  if (!nodes.length) return { reason: 'not_proven' };
  if (!nodes.some((value) => samePath(value, join(folder, 'custom_nodes'), system.platform))) return { reason: 'other_folder' };
  return { folder, startedAt: listener.startedAt, pid: listener.pid };
}

// This tool only reads. It has no way to change the studio or the engine.
async function requestJson(origin, resource, { timeout = defaultTimeout, token } = {}) {
  const url = new URL(resource, origin);
  if (url.origin !== origin) throw new Error('Unexpected request origin');
  const headers = { accept: 'application/json' };
  if (token) headers.authorization = 'Bearer ' + token;
  const response = await fetch(url, { headers, redirect: 'error', signal: AbortSignal.timeout(timeout) });
  if (!response.ok) throw Object.assign(new Error('Request failed'), { status: response.status });
  return response.json();
}

function settingsFreshness(startedAt, modifiedAt) {
  const known = Number.isFinite(startedAt) && Number.isFinite(modifiedAt);
  return {
    fresh: known && startedAt > modifiedAt,
    restartNeeded: known && startedAt <= modifiedAt,
  };
}

// When the studio server started, if this Windows process or the one that started it belongs to this studio.
async function windowsStudioStart(root, port, system) {
  const rows = await windowsListeners(port, system);
  const server = rows.length === 2 ? rows.find((row) => rows.some(({ pid }) => pid === row.parent)) : rows.length === 1 ? rows[0] : null;
  if (!server) return null;
  const inside = (file) => {
    if (!fullWindowsPath(file)) return false;
    const relative = path.win32.relative(root, file);
    return Boolean(relative) && !relative.startsWith('..') && !path.win32.isAbsolute(relative);
  };
  return [server.exe, server.parentExe, windowsScript(server.command)].some(inside) ? server.startedAt : null;
}

async function backendFacts(root, origin, system = thisComputer) {
  const { run } = system;
  const cwd = root;
  const id = await run('docker', ['compose', 'ps', '-q', 'backend'], { cwd });
  if (/^[a-f\d]{12,64}$/.test(id ?? '') && portOf(new URL(origin)) === 8001) {
    const published = await run('docker', ['port', id, '8001/tcp'], { cwd });
    if (published?.includes('127.0.0.1:8001')) {
      const startedAt = Date.parse(await run('docker', ['inspect', '--format', '{{.State.StartedAt}}', id], { cwd }));
      return { docker: true, startedAt: Number.isFinite(startedAt) ? startedAt : null };
    }
  }
  if (system.platform === 'win32') {
    return { docker: false, startedAt: await windowsStudioStart(root, portOf(new URL(origin)), system) };
  }
  const pid = await studioPid(portOf(new URL(origin)), system);
  const directory = pid ? await processDirectory(pid, system) : null;
  const backend = await fs.realpath(path.join(root, 'backend')).catch(() => null);
  return { docker: false, startedAt: directory && directory === backend ? await processStart(pid, system) : null };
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

const isComfy = (stats) => text(stats?.system?.comfyui_version) && Array.isArray(stats?.devices);

function largestMemory({ devices }) {
  const memory = devices.map((device) => device?.vram_total).filter((bytes) => Number.isSafeInteger(bytes) && bytes > 0);
  return memory.length ? Math.max(...memory) : null;
}

// Reads an engine on another computer. The studio's token is never sent there from here, so an engine
// that asks for one has answered, but says nothing else.
async function remoteEngine(url, report, timeout) {
  const request = (resource) => requestJson(url.origin, resource, { timeout });
  try {
    const stats = await request('/system_stats');
    return isComfy(stats) ? { ...report, state: 'running', memory: largestMemory(stats), request } : report;
  } catch (error) {
    return report.tokenSet && [401, 403].includes(error.status) ? { ...report, state: 'running' } : report;
  }
}

// A studio in Docker knows this computer by a name that only works inside the container.
const isDockerHost = (address) => parseAddress(address)?.hostname === 'host.docker.internal';

// Says `late` when the work takes longer than `limit` milliseconds. Without a limit it waits.
async function inTime(work, limit) {
  if (limit === undefined) return { value: await work };
  let timer;
  const late = new Promise((resolve) => { timer = setTimeout(() => resolve({ late: true }), limit); });
  try {
    return await Promise.race([work.then((value) => ({ value })), late]);
  } finally {
    clearTimeout(timer);
  }
}

// `folder` is one that the director named earlier. It is checked again each time it is needed.
// `remote` allows reading an engine on another computer. Everything that downloads stays without it.
// `identifyWithin` limits the search for the program, so that a slow search does not hide an engine that answers.
async function readEngine(settings, { docker = false, system = thisComputer, probe = (port) => probeComfy(port, system),
  verify = verifyFolder, folder, remote = false, timeout = defaultTimeout, identifyWithin } = {}) {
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
    const elsewhere = { ...report, scope: url || settings.is_remote === true ? 'remote' : 'unconfirmed' };
    return remote && url ? remoteEngine(url, elsewhere, timeout) : elsewhere;
  }
  const origin = localOrigin(url);
  const identify = async () => {
    const found = await probe(portOf(url));
    return found?.folder || !folder ? found : verify(folder, { port: portOf(url), system,
      request: (resource) => requestJson(origin, resource, { timeout }) });
  };
  // The first question goes without the token, which only an identified program may get.
  const answer = requestJson(origin, '/system_stats', { timeout }).catch(({ status }) => ({ status }));
  const { value: identification, late = false } = await inTime(identify(), identifyWithin);
  if (!identification?.folder || !Number.isFinite(identification.startedAt)) reasons.push('program');
  const request = (resource, options) => requestJson(origin, resource, {
    timeout, ...options, token: reasons.length === 0 ? settings.auth_token : undefined,
  });
  let stats = await answer;
  if (!isComfy(stats) && tokenSet && !reasons.length) stats = await request('/system_stats').catch(() => null);
  // The token is not sent to a program that was not identified. An engine that asks for it has answered, but says nothing else.
  if (tokenSet && reasons.length && [401, 403].includes(stats?.status)) return { ...report, state: 'running', ...(late ? { late } : {}) };
  // A live TCP socket alone tells us nothing about the engine's files or nodes.
  if (!isComfy(stats)) return report;
  return {
    ...report, state: 'running', scope: reasons.length ? 'unconfirmed' : 'local', ...(late ? { late } : {}),
    folder: reasons.length ? null : identification.folder,
    folderReason: identification?.reason, memory: largestMemory(stats), request,
  };
}

module.exports = { isDockerHost, readStudio, readEngine, settingsFreshness, processStart, probeComfy, verifyFolder, backendFacts };
