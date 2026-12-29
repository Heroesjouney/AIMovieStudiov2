const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const fs = require('node:fs/promises');
const https = require('node:https');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

async function startFileSource(files) {
  const root = await fs.mkdtemp(join(tmpdir(), 'aimovie-source-'));
  const requests = [];
  let server;
  let stopped;
  const stop = () => stopped ??= (async () => {
    if (server?.listening) {
      const closed = new Promise((resolve) => server.close(resolve));
      server.closeAllConnections();
      await closed;
    }
    await fs.rm(root, { recursive: true, force: true });
  })();
  try {
    await promisify(execFile)('openssl', [
      'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
      '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1',
      '-keyout', 'key.pem', '-out', 'cert.pem',
    ], { cwd: root });
    const [key, ca] = await Promise.all(['key.pem', 'cert.pem'].map((name) => fs.readFile(join(root, name))));
    server = https.createServer({ key, cert: ca }, (request, response) => {
      const path = new URL(request.url, 'https://127.0.0.1').pathname;
      const range = request.headers.range ?? null;
      requests.push({ path, range });
      const entry = files[path];
      if (!entry) return response.writeHead(404).end();
      if (entry.redirect) return response.writeHead(302, { location: entry.redirect }).end();
      if (entry.status) return response.writeHead(entry.status).end();
      const full = Buffer.from(entry.data);
      if (entry.damaged && full.length) full[0] ^= 255;
      let data = full;
      let status = 200;
      const headers = { 'accept-ranges': 'bytes' };
      if (range && !entry.ignoreRange) {
        const bounds = /^bytes=(\d+)-(\d*)$/.exec(range);
        const start = Number(bounds?.[1]);
        const end = Math.min(Number(bounds?.[2] || full.length - 1), full.length - 1);
        if (!bounds || start > end) return response.writeHead(416, { 'content-range': 'bytes */' + full.length }).end();
        status = 206;
        headers['content-range'] = 'bytes ' + start + '-' + end + '/' + full.length;
        data = full.subarray(start, end + 1);
      }
      response.writeHead(status, { ...headers, 'content-length': data.length });
      if (entry.cutAt != null && entry.cutAt < data.length) {
        response.write(data.subarray(0, entry.cutAt), () => response.destroy());
        return;
      }
      response.end(data);
    });
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    return { url: 'https://127.0.0.1:' + server.address().port, ca, requests, stop };
  } catch (error) {
    await stop();
    throw error;
  }
}

module.exports = { startFileSource };
