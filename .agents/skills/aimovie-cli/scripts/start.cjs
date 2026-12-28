#!/usr/bin/env node
'use strict';
// Start only the studio backend on 127.0.0.1:8001, or reuse a healthy one.
const {spawn} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const {setTimeout: sleep} = require('node:timers/promises');
const {findPython, PythonUnavailable} = require('./python.cjs');

const root = path.resolve(process.env.AIMOVIE_ROOT || path.join(__dirname,'../../../..'));
const backend = path.join(root,'backend');
const runtime = path.join(__dirname,'..','runtime');
const url = 'http://127.0.0.1:8001/health';

class StartError extends Error {
  constructor(code, message, details, exitCode) {
    super(message);
    this.code = code;
    this.details = details;
    this.exitCode = exitCode;
  }
}

const unexpectedService = (message) => new StartError('studio.unexpected_service', message, { port: 8001 }, 2);
const missing = (part, message) => new StartError('studio.part_missing', message, { part }, 2);
const failed = (log, message) => new StartError('studio.start_failed', message, { log }, 1);

// An occupied port can time out while a newly spawned backend is starting.
async function health(starting = false) {
  let response;
  try {
    response = await fetch(url,{redirect:'manual',signal:AbortSignal.timeout(2000)});
  } catch (error) {
    if (error.cause?.code === 'ECONNREFUSED' || starting) return null;
    throw unexpectedService('Port 8001 is occupied but the service did not answer.');
  }
  const result = await response.json().catch(() => null);
  if (result?.service !== 'AI Movie Studio 2') throw unexpectedService('Another service answered on port 8001.');
  if (!response.ok || result.status !== 'healthy') {
    if (starting) return null;
    throw failed(null, 'The studio service on port 8001 did not report that it is ready.');
  }
  return result;
}
async function main() {
  const running = await health();
  if (running) return {reused:true,health:running};
  if (!fs.existsSync(path.join(backend,'main.py'))) {
    throw missing('backend', 'The studio backend files could not be found.');
  }
  let python;
  try {
    python = findPython(root, 'fastapi, uvicorn');
  } catch (error) {
    if (error instanceof PythonUnavailable) {
      throw missing('python', 'A Python environment with the studio dependencies could not be found.');
    }
    throw error;
  }
  fs.mkdirSync(runtime,{recursive:true});
  const log = path.join(runtime,'backend-'+new Date().toISOString().replace(/[:.]/g,'-')+'.log');
  const fd = fs.openSync(log,'wx');
  const server = spawn(python,['main.py','serve','--host','127.0.0.1','--port','8001'],
    {cwd:backend,detached:true,windowsHide:true,stdio:['ignore',fd,fd]});
  fs.closeSync(fd);
  let failure;
  server.on('error',error=>{ failure = error.message; });
  server.on('exit',code=>{ failure ??= 'exit code '+code; });
  server.unref();
  const deadline = Date.now()+60000;
  while (Date.now() < deadline) {
    await sleep(500);
    if (failure) throw failed(log, 'The backend stopped during startup (' + failure + ').');
    // A server that is still starting may accept the connection and time out.
    const ready = await health(true);
    if (ready) return {reused:false,pid:server.pid,health:ready,log};
  }
  throw failed(log, 'The backend did not become ready within 60 seconds.');
}
main().then(result=>console.log(JSON.stringify(result)),error=>{
  const { code, message, details, exitCode } = error instanceof StartError
    ? error : failed(null, 'The backend could not be started: ' + error.message);
  console.error(JSON.stringify({ code, message, details }));
  process.exitCode = exitCode;
});
