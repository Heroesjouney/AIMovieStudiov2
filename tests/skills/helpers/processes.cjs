const { spawn } = require('node:child_process');

// Runs a script with JSON on its input and reads the JSON it answers with.
function runProcess(args, env, input) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.on('error', reject);
    child.stdout.setEncoding('utf8').on('data', (chunk) => { stdout += chunk; });
    child.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk; });
    child.stdin.on('error', (error) => { if (error.code !== 'EPIPE') reject(error); });
    child.on('close', (code) => {
      const last = stderr.trim().split('\n').at(-1);
      resolve({ code, stdout, stderr, value: stdout.trim() ? JSON.parse(stdout) : undefined,
        error: last.startsWith('{') ? JSON.parse(last) : undefined });
    });
    child.stdin.end(input === undefined ? '' : JSON.stringify(input));
  });
}

module.exports = { runProcess };
