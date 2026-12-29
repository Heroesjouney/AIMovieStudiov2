const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { randomUUID } = require('node:crypto');
const { startFakeEngine } = require('./helpers/fake-engine.cjs');
const { readEngine } = require('../../.agents/skills/aimovie-start/scripts/engine.cjs');
const rules = require('../../.agents/skills/aimovie-start/scripts/setup-rules.cjs');

const load = () => require('../../.agents/skills/aimovie-start/scripts/setup.cjs');
const started = '2026-12-28T18:00:00.000Z';
const result = { path: '/assets/generated/test.png', sha256: 'a'.repeat(64) };

async function fixture(t, model = 'image', state = 'running') {
  const directory = await fs.mkdtemp(join(tmpdir(), 'aimovie-test-status-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const id = 'test-' + randomUUID();
  const engineId = 'engine-job';
  const job = { status: null, history: {}, queue: { queue_running: [[0, engineId]], queue_pending: [[1, 'other']] } };
  const requests = [];
  const item = { model, studioModelId: model === 'image' ? 'z_image' : 'ltx_video_2_3', usedAt: started };
  await rules.updateRecord((record) => {
    const consentId = 'consent-' + randomUUID();
    record.consents.push({ id: consentId, kind: 'test', at: started, words: 'Run the test', items: [item] });
    record.testProject = { id: 'setup', name: 'Setup Test', requestedAt: started, createdAt: started };
    record.models[model].test = { id, consentId, state, startedAt: started,
      ...(state === 'running' ? { engineJobId: engineId, studioJobId: 'studio-job', waitFrom: started } : {}) };
    if (model === 'video') record.models.image.confirmation = { at: started, studioModelId: 'z_image',
      testId: 'test-' + randomUUID(), provenBy: 'tool', result };
  }, directory);
  const options = {
    directory, now: () => new Date('2026-12-28T18:30:01.000Z'),
    services: async () => ({
      observed: { state: job.silent ? 'not_responding' : 'running', scope: 'local',
        async request(resource, request) {
          requests.push({ resource, request });
          if (resource.startsWith('/history/')) return job.history;
          if (resource === '/queue') return job.queue;
          if (resource === '/api/jobs/engine-job/cancel') {
            job.queue.queue_running = [];
            return { cancelled: true };
          }
          assert.fail(resource);
        },
      },
      studio: { request: async (resource) => resource === '/api/projects/setup'
        ? { id: 'setup', created_at: started } : job.status },
    }),
    prove: async () => job.proof ?? null,
  };
  return { directory, options, engineId, job, requests };
}

test('silent engines preserve running tests, wait moves the period, and stale starts are unknown', async (t) => {
  const { testStatus, testWait } = load();
  const live = await fixture(t);
  live.job.silent = true;
  const status = await testStatus(live.options);
  assert.equal(status.state, 'running');
  assert.equal(status.waitingLimitReached, true);
  assert.equal((await testWait(live.options)).waitingLimitReached, false);
  assert.equal((await testStatus((await fixture(t, 'image', 'starting')).options)).state, 'unknown');
});

test('a verified file confirms the image, while a lost studio job or engine failure does not', async (t) => {
  const { testStatus } = load();
  const good = await fixture(t);
  good.job.history[good.engineId] = { status: { completed: true, status_str: 'success' } };
  good.job.status = { status: 'completed', image_paths: [result.path] };
  good.job.proof = { ...result, file: '/tmp/test.png', opens: true };
  assert.equal((await testStatus(good.options)).state, 'succeeded');
  assert.equal(rules.readRecord(good.directory).models.image.confirmation.result.path, result.path);

  const lost = await fixture(t, 'video');
  lost.job.history[lost.engineId] = { status: { completed: true, status_str: 'success' } };
  lost.job.status = { status: 'failed', error_message: 'Job not found' };
  assert.equal((await testStatus(lost.options)).state, 'failed');
  assert.ok(rules.readRecord(lost.directory).models.image.confirmation);

  const bad = await fixture(t);
  bad.job.history[bad.engineId] = { status: { status_str: 'error',
    messages: [['execution_error', { exception_message: 'out of memory (https://example.test/?secret=hidden)' }]] } };
  const failure = await testStatus(bad.options);
  assert.equal(failure.state, 'failed');
  assert.match(failure.cause, /memory/);
  assert.doesNotMatch(failure.cause, /hidden/);
});

test('an unreadable video awaits an explicit playback answer', async (t) => {
  const { testStatus, answerVideo } = load();
  const f = await fixture(t, 'video');
  f.job.history[f.engineId] = { status: { completed: true, status_str: 'success' } };
  f.job.status = { status: 'completed', video_url: '/assets/setup/test.mp4' };
  f.job.proof = { path: '/assets/setup/test.mp4', sha256: 'b'.repeat(64), file: '/tmp/test.mp4', opens: false };
  assert.equal((await testStatus(f.options)).state, 'awaiting_director');
  await answerVideo({ value: true, words: 'The clip plays' }, f.options);
  assert.equal(rules.readRecord(f.directory).models.video.confirmation.provenBy, 'director');
  assert.ok(rules.readRecord(f.directory).completedAt);
});

test('cancel uses only the test job id and leaves the other queue item available', async (t) => {
  const { testCancel } = load();
  const f = await fixture(t);
  const status = await testCancel(f.options);
  assert.equal(status.state, 'stopped');
  assert.deepEqual(f.job.queue.queue_pending, [[1, 'other']]);
  assert.deepEqual(f.requests.filter(({ request }) => request?.method === 'POST').map(({ resource }) => resource),
    ['/api/jobs/engine-job/cancel']);
});

test('a job that finishes between the two engine reads is collected instead of failed', async (t) => {
  const { testStatus } = load();
  const f = await fixture(t);
  const { observed, studio } = await f.options.services();
  let reads = 0;
  const request = async (resource) => {
    const finished = reads++ > 0; // The job ends right after the first read, whichever that is.
    if (resource === '/queue') return { queue_running: finished ? [] : [[0, f.engineId]], queue_pending: [] };
    return finished ? { [f.engineId]: { status: { completed: true, status_str: 'success' } } } : {};
  };
  f.job.status = { status: 'completed', image_paths: [result.path] };
  f.job.proof = { ...result, file: '/tmp/test.png', opens: true };
  const services = async () => ({ observed: { ...observed, request }, studio });
  assert.equal((await testStatus({ ...f.options, services })).state, 'succeeded');
});

test('a finished video is found by its saved take after the first studio reply was lost', async (t) => {
  const { testStatus } = load();
  for (const status of [
    { status: 'completed', video_url: 'http://127.0.0.1:8188/view?filename=a.mp4' },
    { status: 'failed', error_message: 'Job not found' },
  ]) {
    const f = await fixture(t, 'video');
    await rules.updateRecord((record) => {
      Object.assign(record.models.video.test, { shotId: 'shot-1', takeId: 'take-1' });
    }, f.directory);
    f.job.history[f.engineId] = { status: { completed: true, status_str: 'success' } };
    const { observed } = await f.options.services();
    const take = { id: 'take-1', path: '/assets/setup/shots/shot-1/take-1.mp4' };
    const timeouts = [];
    const studio = { async request(resource, options) {
      if (resource === '/api/projects/setup') return { id: 'setup', created_at: started };
      if (resource === '/api/shots/setup/shot-1') return { id: 'shot-1', video_takes: [{ id: 'other', path: '/x' }, take] };
      timeouts.push(options?.timeout);
      return status;
    } };
    const report = await testStatus({ ...f.options, services: async () => ({ observed, studio }),
      prove: async (model, resource) => ({ path: resource, sha256: 'c'.repeat(64), file: '/tmp/a.mp4', opens: true }) });
    assert.equal(report.state, 'succeeded', status.status);
    assert.equal(report.result.path, take.path);
    assert.ok(timeouts[0] >= 60_000, 'collecting a video needs more than the usual limit');
  }
});

test('an engine error keeps its cleaned text, and an empty one stays unknown', async (t) => {
  const { testStatus } = load();
  const cause = async (exception_message) => {
    const f = await fixture(t);
    f.job.history[f.engineId] = { status: { status_str: 'error', messages: [['execution_error', { exception_message }]] } };
    const report = await testStatus(f.options);
    assert.equal(report.state, 'failed');
    return report.cause;
  };
  assert.equal(await cause('Expected all tensors to be on the same device'),
    'Expected all tensors to be on the same device');
  assert.equal(await cause('  '), null);
  const cleaned = await cause('Bad tensor\n at http://10.0.0.5:8188/x?token=abc and 10.0.0.5:8188 in '
    + '/Users/someone/ComfyUI/nodes.py or C:\\Users\\someone\\nodes.py ' + 'x'.repeat(500));
  assert.match(cleaned, /^Bad tensor at /);
  assert.doesNotMatch(cleaned, /10\.0\.0\.5|token|someone|\n/);
  assert.ok(cleaned.length <= 200);
});

test('an engine without the job cancel route stops only the identified waiting or running test', async (t) => {
  const { testCancel } = load();
  const mine = [1, 'engine-job'];
  const other = [2, 'other'];
  for (const [queue, left, interrupts] of [
    [{ queue_running: [other], queue_pending: [mine] }, { queue_running: [other], queue_pending: [] }, 0],
    [{ queue_running: [mine], queue_pending: [other] }, { queue_running: [], queue_pending: [other] }, 1],
  ]) {
    const f = await fixture(t);
    const engine = await startFakeEngine({ queue });
    t.after(engine.stop);
    const observed = await readEngine({ url: engine.url, is_remote: false },
      { probe: async () => ({ folder: engine.cwd, startedAt: Date.now() - 1000 }) });
    const report = await testCancel({ ...f.options, services: async () => ({ observed }) });
    assert.equal(report.state, 'stopped');
    assert.deepEqual(await (await fetch(engine.url + '/queue')).json(), left);
    const sent = (await fs.readFile(engine.log, 'utf8')).trim().split('\n').map((line) => JSON.parse(line));
    assert.deepEqual(sent.filter(({ path }) => path === '/interrupt').map(({ body }) => body),
      Array(interrupts).fill({ prompt_id: 'engine-job' }));
  }
});

test('a test that finishes while an older engine is asked to cancel keeps its real result', async (t) => {
  const { testCancel } = load();
  const f = await fixture(t);
  const { observed, studio } = await f.options.services();
  f.job.status = { status: 'completed', image_paths: [result.path] };
  f.job.proof = { ...result, file: '/tmp/test.png', opens: true };
  const request = async (resource, options) => {
    if (resource.startsWith('/api/jobs/')) throw Object.assign(new Error('missing'), { status: 404 });
    if (options?.method === 'POST') {
      assert.equal(resource, '/queue', 'nothing is interrupted');
      f.job.queue.queue_running = [];
      f.job.history = { [f.engineId]: { status: { completed: true, status_str: 'success' } } };
      return null;
    }
    return observed.request(resource, options);
  };
  assert.equal((await testCancel({ ...f.options, services: async () => ({ observed: { ...observed, request }, studio }) })).state,
    'succeeded');
});

test('an engine that breaks during cancellation leaves the test running', async (t) => {
  const { testCancel } = load();
  const f = await fixture(t);
  const { observed } = await f.options.services();
  const request = async (resource, options) => {
    if (options?.method === 'POST') throw Object.assign(new Error('broken'), { status: 500 });
    return observed.request(resource, options);
  };
  await assert.rejects(testCancel({ ...f.options, services: async () => ({ observed: { ...observed, request } }) }),
    { code: 'engine.not_responding' });
  assert.equal(rules.readRecord(f.directory).models.image.test.state, 'running');
});

const finishedJob = { 'engine-job': { status: { completed: true, status_str: 'success' } } };

// Setup can go on: the final report and a new offer no longer meet a test in progress.
async function assertSettled(f) {
  const { finish, testOffer } = load();
  const report = await finish({ directory: f.directory, studio: { origin: 'http://127.0.0.1:1' } });
  assert.equal(report.models.image.confirmed, true);
  assert.equal(report.models.video.confirmed, false);
  const ready = (studioModelId) => ({ spec: { studioModelId }, files: [], nodes: [], ready: true, verdict: { verdict: 'fits' } });
  const offer = await testOffer(undefined, { directory: f.directory, imageUsable: async () => true,
    inspect: async () => ({ directory: f.directory, state: 'running', observed: { scope: 'local' }, studio: { fresh: true },
      modelFacts: new Map([['image', ready('z_image')], ['video', ready('ltx_video_2_3')]]) }) });
  assert.deepEqual(offer.items.map(({ model }) => model), ['video']);
}

test('a finished job that the studio keeps calling unfinished fails after three reads', async (t) => {
  const { testStatus } = load();
  const f = await fixture(t, 'video');
  f.job.history = finishedJob;
  let reads = 0;
  const { observed } = await f.options.services();
  const studio = { request: async () => { reads++; return { status: 'processing' }; } };
  const report = await testStatus({ ...f.options, collectPause: 1, services: async () => ({ observed, studio }) });
  assert.equal(report.state, 'failed');
  assert.match(report.cause, /ComfyUI finished.*studio/);
  assert.equal(reads, 3);
  await assertSettled(f);
});

test('a result that arrives on a later read is collected as usual', async (t) => {
  const { testStatus } = load();
  const f = await fixture(t);
  f.job.history = finishedJob;
  f.job.proof = { ...result, file: '/tmp/test.png', opens: true };
  const { observed, studio: usual } = await f.options.services();
  let reads = 0;
  const studio = { async request(resource) {
    if (!resource.includes('/status/')) return usual.request(resource);
    return reads++ ? { status: 'completed', image_paths: [result.path] } : { status: 'processing' };
  } };
  assert.equal((await testStatus({ ...f.options, collectPause: 1, services: async () => ({ observed, studio }) })).state,
    'succeeded');
});

test('a finished job behind a broken studio stays running until the director stops it', async (t) => {
  const { testStatus, testCancel } = load();
  const f = await fixture(t, 'video');
  f.job.history = finishedJob;
  const { observed } = await f.options.services();
  for (const answer of [
    async () => { throw new rules.SetupError('studio.request_failed', 'broken', { status: 500 }); },
    async () => ({}),
  ]) {
    const options = { ...f.options, collectPause: 1, services: async () => ({ observed, studio: { request: answer } }) };
    assert.equal((await testStatus(options)).state, 'running');
  }
  const broken = { request: async () => { throw new rules.SetupError('studio.request_failed', 'broken', { status: 500 }); } };
  const report = await testCancel({ ...f.options, collectPause: 1, services: async () => ({ observed, studio: broken }) });
  assert.equal(report.state, 'stopped');
  assert.deepEqual(f.requests.filter(({ request }) => request?.method === 'POST'), [], 'there is nothing left to cancel');
  await assertSettled(f);
});

test('stopping a finished job reports its real result when the studio has it', async (t) => {
  const { testCancel } = load();
  const f = await fixture(t);
  f.job.history = finishedJob;
  f.job.status = { status: 'completed', image_paths: [result.path] };
  f.job.proof = { ...result, file: '/tmp/test.png', opens: true };
  assert.equal((await testCancel(f.options)).state, 'succeeded');
});

test('a stopped image test leaves neither model confirmed, while an unknown one changes nothing', async (t) => {
  const { testCancel, testStatus } = load();
  const confirm = (f, ...confirmed) => rules.updateRecord((record) => {
    for (const model of confirmed) record.models[model].confirmation = { at: started, studioModelId: model,
      testId: 'test-' + randomUUID(), provenBy: 'tool', result };
  }, f.directory);
  const both = await fixture(t);
  await confirm(both, 'image', 'video');
  assert.equal((await testCancel(both.options)).state, 'stopped');
  const { image, video } = rules.readRecord(both.directory).models;
  assert.deepEqual([image.confirmation, image.removal.reason], [undefined, 'test_stopped']);
  assert.deepEqual([video.confirmation, video.removal?.reason, video.removal?.detail], [undefined, 'test_stopped', 'image']);

  const alone = await fixture(t);
  await confirm(alone, 'image');
  await testCancel(alone.options);
  assert.equal(rules.readRecord(alone.directory).models.video.removal, undefined);

  const unknown = await fixture(t, 'image', 'starting');
  await confirm(unknown, 'image', 'video');
  assert.equal((await testStatus(unknown.options)).state, 'unknown');
  assert.ok(rules.modelIds.every((model) => rules.readRecord(unknown.directory).models[model].confirmation));

  const clip = await fixture(t, 'video');
  await confirm(clip, 'video');
  await testCancel(clip.options);
  assert.ok(rules.readRecord(clip.directory).models.image.confirmation);
  assert.equal(rules.readRecord(clip.directory).models.video.confirmation, undefined);
});

test('names, addresses, and tokens leave neither the output nor the record, and ordinary messages stay', async (t) => {
  const { testStatus } = load();
  const f = await fixture(t);
  const before = await fs.readFile(join(f.directory, 'setup.json'), 'utf8');
  const report = async (exception_message) => {
    await fs.writeFile(join(f.directory, 'setup.json'), before);
    f.job.history = { [f.engineId]: { status: { status_str: 'error', messages: [['execution_error', { exception_message }]] } } };
    const status = await testStatus(f.options);
    assert.equal(status.state, 'failed');
    const all = JSON.stringify(status) + await fs.readFile(join(f.directory, 'setup.json'), 'utf8');
    return { cause: status.cause, all: all.replace(/[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}/g, 'id') };
  };
  const secret = /Jane|Doe|Brien|workstation|example|8188|s3cr3t|abcdef/i;
  for (const message of [
    'Cannot open C:\\Users\\Jane Doe\\ComfyUI\\nodes.py now',
    'Cannot open C:\\\\Users\\\\Jane Doe\\\\ComfyUI\\\\nodes.py now',
    "Cannot open 'C:\\Users\\Jane Doe\\my file.py' now",
    'Cannot open "/Users/Jane Doe/ComfyUI/nodes.py" now',
    "Cannot open '/Users/Pat O'Brien/ComfyUI/nodes.py' now",
    'Cannot open /Users/Pat O\'Brien/ComfyUI/nodes.py now',
    'Cannot open /home/Doe, Jane/ComfyUI/nodes.py',
    'Cannot open /Users/Jane Doe',
    'Cannot open file:///Users/Jane Doe/nodes.py now',
    'Cannot open /Volumes/Jane Doe/ComfyUI/nodes.py',
    'Cannot open \\\\workstation\\Jane Doe\\nodes.py',
    'Cannot reach gpu.example.com:8188/prompt now',
    'Cannot reach gpu.example.com now',
    'Cannot reach jane-workstation:8188 now',
    'Cannot reach localhost:8188 now',
    'Cannot reach [fe80::abcdef:1]:8188 now',
    'Cannot reach jane.doe@example.com now',
    'Cannot load model?token=s3cr3t-abcdef now',
    'Cannot load, token=s3cr3t now',
    'Cannot load, api_key: s3cr3t99 now',
    'Cannot load, Authorization: Bearer s3cr3t.abcdef/xyz= now',
    'Cannot load with hf_abcdefGHIJKL1234567890 now',
    'Cannot load ' + 'x'.repeat(150) + ' from /Users/Jane Doe/' + 'folder/'.repeat(30) + 'nodes.py',
  ]) {
    const { cause, all } = await report(message);
    assert.match(cause, /^Cannot /, message);
    assert.doesNotMatch(all, secret, message + ' → ' + cause);
  }
  assert.equal((await report('/Users/Jane Doe/ComfyUI/nodes.py')).cause, null, 'nothing readable remains');
  for (const message of [
    'Expected all tensors to be on the same device, but found cuda:0 and cpu!',
    'The size of tensor a (64) must match the size of tensor b (128) at non-singleton dimension 3',
    "Error in nodes.py:1234: KeyError: 'diffusion_model.weight' and/or 'model'",
    'torch.cuda.CudaError: c10::Error in std::vector, step 3/4, ratio 16:9 at 12:30:45',
    'Unexpected token: hf_transfer is missing in ltx-2.3-22b-distilled-fp8.safetensors',
    "Can't multiply mat1 and mat2 shapes (77x2560 and 4096x320)",
  ]) assert.equal((await report(message)).cause, message);
});
