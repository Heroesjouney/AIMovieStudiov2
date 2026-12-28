#!/usr/bin/env node
'use strict';
// Start only the studio backend on 127.0.0.1:8001, or reuse a healthy one.
const {spawn} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const {setTimeout: sleep} = require('node:timers/promises');
const {findPython} = require('./python.cjs');

const root = path.resolve(process.env.AIMOVIE_ROOT || path.join(__dirname,'../../../..'));
const backend = path.join(root,'backend');
const runtime = path.join(__dirname,'..','runtime');
const url = 'http://127.0.0.1:8001/health';

// Returns null when nothing is listening; throws when something else answers.
async function health() {
  let response;
  try {
    response = await fetch(url,{redirect:'manual',signal:AbortSignal.timeout(2000)});
  } catch (error) {
    if (error.cause?.code === 'ECONNREFUSED') return null;
    throw Error('Port 8001 is occupied but not answering. Check the existing service.');
  }
  const result = await response.json().catch(()=>null);
  if (result?.service !== 'AI Movie Studio 2' || result.status !== 'healthy')
    throw Error('Unexpected service on port 8001');
  return result;
}
async function main() {
  const running = await health();
  if (running) return {reused:true,health:running};
  if (!fs.existsSync(path.join(backend,'main.py'))) throw Error('Studio installation missing. Check AIMOVIE_ROOT.');
  const python = findPython(root,'fastapi, uvicorn');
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
    if (failure) throw Error('Backend exited ('+failure+'). See '+log);
    // A server that is still starting may accept the connection and time out.
    const ready = await health().catch(error=>{
      if (error.message.startsWith('Unexpected')) throw error;
      return null;
    });
    if (ready) return {reused:false,pid:server.pid,health:ready,log};
  }
  throw Error('Backend readiness timed out (pid '+server.pid+'). See '+log);
}
main().then(result=>console.log(JSON.stringify(result)),error=>{
  console.error(error.message);
  process.exitCode = 1;
});
