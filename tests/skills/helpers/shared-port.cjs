const { fork } = require('node:child_process');
const { once } = require('node:events');
const http = require('node:http');

// Start a studio lookalike whose port is held by two processes. With "worker", the second one is a child
// of the first, as with a reloading server. With "stranger", they only share the socket through this test.
async function startSharedPort(cwd, relation) {
  const children = [];
  const start = (role) => {
    const child = fork(__filename, [role], { cwd, stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
    children.push(child);
    return child;
  };
  const stop = async () => {
    for (const child of children) {
      if (child.exitCode !== null || child.signalCode !== null) continue;
      const exited = once(child, 'exit');
      child.kill();
      await exited;
    }
  };
  try {
    if (relation === 'worker') {
      const [ready] = await once(start('parent'), 'message');
      return { ...ready, stop };
    }
    const server = http.createServer();
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    for (let index = 0; index < 2; index++) {
      const child = start('serve');
      child.send('listen', server);
      await once(child, 'message');
    }
    await new Promise((resolve) => server.close(resolve));
    return { port, stop };
  } catch (error) {
    await stop();
    throw error;
  }
}

function answer(request, response) {
  const body = request.url === '/openapi.json'
    ? { info: { title: 'AI Movie Studio 2' }, paths: {
      '/api/settings/comfy-config': { get: { operationId: 'get_comfy_config_test' } } } }
    : { url: 'http://127.0.0.1:8188', is_remote: false };
  response.setHeader('content-type', 'application/json');
  response.end(JSON.stringify(body));
}

if (require.main === module) {
  if (process.argv[2] === 'serve') {
    process.once('message', (message, handle) => {
      http.createServer(answer).listen(handle, () => process.send({ pid: process.pid }));
    });
    process.on('disconnect', () => process.exit());
  } else {
    const server = http.createServer(answer);
    server.listen(0, '127.0.0.1', async () => {
      const worker = fork(__filename, ['serve'], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
      worker.send('listen', server);
      await once(worker, 'message');
      process.send({ port: server.address().port, parent: process.pid, worker: worker.pid });
    });
  }
}

module.exports = { startSharedPort };
