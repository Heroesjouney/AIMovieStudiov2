const assert = require('node:assert/strict');
const test = require('node:test');
const path = require('node:path');

const helperPath = path.join(__dirname, 'helpers', 'fake-studio.cjs');
const start = async (t) => {
  const { existsSync } = require('node:fs');
  assert.ok(existsSync(helperPath), 'the fake studio helper must be available');
  const fake = await require(helperPath).startFakeStudio();
  t.after(() => fake.stop());
  return fake;
};

async function request(fake, method, pathname, body) {
  const response = await fetch(fake.url + pathname, {
    method,
    ...(body === undefined ? {} : {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  });
  return { status: response.status, body: await response.json() };
}

test('the fake serves the checked-in API and logs unknown requests', async (t) => {
  const fake = await start(t);
  const schema = require('../../.agents/skills/aimovie-cli/references/openapi.json');
  assert.deepEqual((await request(fake, 'GET', '/openapi.json')).body, schema);
  assert.equal((await request(fake, 'GET', '/health')).status, 200);
  assert.equal((await request(fake, 'GET', '/missing')).status, 404);
  assert.equal(fake.requests.at(-1).path, '/missing');
  assert.equal(fake.requests.at(-1).operationId, null);
  await fake.stop();
  await assert.rejects(fetch(fake.url + '/health'));
});

test('the fake materializes each finished video only on polling and updates the last frame', async (t) => {
  const fake = await start(t);
  const project = (await request(fake, 'POST', '/api/projects/', { name: 'Night Forest' })).body;
  const shot = (await request(fake, 'POST', '/api/shots/', { project_id: project.id })).body;
  const getShot = async () => (await request(fake, 'GET', `/api/shots/${project.id}/${shot.id}`)).body;
  const submit = async () => (await request(fake, 'POST', '/api/shots/video', {
    project_id: project.id, shot_id: shot.id, model_id: 'local',
  })).body.job_id;
  const poll = (id) => request(fake, 'GET', `/api/shots/video/status/${id}?model_id=local`);

  fake.scriptJob([{ status: 'processing' }, { status: 'completed' }]);
  const first = await submit();
  assert.equal((await getShot()).video_takes.length, 0);
  assert.equal((await poll(first)).body.status, 'processing');
  assert.equal((await poll(first)).body.status, 'completed');
  await poll(first);
  const firstShot = await getShot();
  const readLastFrame = async () => {
    const response = await fetch(fake.url + firstShot.last_frame_path);
    assert.equal(response.status, 200);
    return response.text();
  };
  const firstFrame = await readLastFrame();
  assert.equal(firstShot.video_takes.length, 1);

  fake.scriptJob([{ status: 'completed' }]);
  await poll(await submit());
  const secondShot = await getShot();
  assert.equal(secondShot.video_takes.length, 2);
  assert.notEqual(await readLastFrame(), firstFrame);
  const selection = new URLSearchParams({
    project_id: project.id, shot_id: shot.id, take_id: firstShot.video_takes[0].id,
  });
  assert.equal((await request(fake, 'POST', '/api/shots/video/take/select?' + selection)).status, 200);
  assert.equal(await readLastFrame(), firstFrame);

  const lost = await submit();
  fake.restart();
  assert.deepEqual((await poll(lost)).body, { status: 'failed', error: 'Job not found' });
  assert.equal((await getShot()).video_takes.length, 2);
  assert.equal(fake.count('generate_shot_video_api_shots_video_post'), 3);
});

test('a skill subprocess gets the fake URL and an isolated progress directory', async (t) => {
  const fake = await start(t);
  const printEnvironment = ['-e', 'console.log(JSON.stringify([process.env.AIMOVIE_URL, process.env.AIMOVIE_PROGRESS_DIR])); console.error("diagnostic"); process.exitCode = 3;'];
  const [first, second] = await Promise.all([
    fake.run(printEnvironment[0], printEnvironment.slice(1)),
    fake.run(printEnvironment[0], printEnvironment.slice(1)),
  ]);
  assert.equal(first.code, 3);
  assert.equal(first.stderr.trim(), 'diagnostic');
  const [url, progressDir] = JSON.parse(first.stdout);
  assert.equal(url, fake.url);
  assert.equal(progressDir, fake.progressDir);
  assert.equal(JSON.parse(second.stdout)[1], progressDir);
  assert.notEqual(progressDir, process.env.AIMOVIE_PROGRESS_DIR);
});

test('a job is only known to the driver that runs it', async (t) => {
  const fake = await start(t);
  const poll = async (id, model) => (await request(fake, 'GET', `/api/generate/status/${id}?model_id=${model}`)).body.status;
  const sheet = (await request(fake, 'POST', '/api/generate/turnaround-sheet', { project_id: 'film', asset_id: 'hero' })).body;
  assert.equal(await poll(sheet.job_id, 'qwen_multiangle'), 'failed');
  assert.equal(await poll(sheet.job_id, 'qwen_image_edit'), 'processing');
  const image = (await request(fake, 'POST', '/api/generate/image?prompt=Fog&model_id=flux2')).body;
  assert.equal(await poll(image.job_id, 'qwen_image'), 'failed');
  assert.equal(await poll(image.job_id, 'flux2'), 'processing');
});

test('a local film can start a free generation without consent', async (t) => {
  const { localFilm } = require('./helpers/film.cjs');
  const film = await localFilm(t);
  film.fake.shots.set(film.project.id, new Map([['opening', { id: 'opening', project_id: film.project.id, video_takes: [] }]]));
  const reply = await film.run(['job', 'generate_shot_video'], { body: { shot_id: 'opening', prompt: 'Fog' } }, ['--submit-only']);
  assert.equal(reply.code, 0, reply.stderr);
  assert.equal(JSON.parse(reply.stdout).outcome, 'in_progress');
  assert.equal((await film.read()).reservations.length, 1);
});
