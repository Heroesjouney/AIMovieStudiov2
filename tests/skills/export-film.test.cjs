const assert = require('node:assert/strict');
const { execFile, spawnSync } = require('node:child_process');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { promisify } = require('node:util');
const test = require('node:test');
const { startFakeStudio } = require('./helpers/fake-studio.cjs');
const { legacyJournal, planStep, projectKey } = require('./helpers/journals.cjs');
const { mkdir, writeFile } = require('node:fs/promises');

const haveMediaTools = ['ffmpeg', 'ffprobe'].every((binary) => spawnSync(binary, ['-version']).status === 0);
const toolsRequired = haveMediaTools ? false : 'FFmpeg and ffprobe are required for file checks';
const studio = path.join(__dirname, '../../.agents/skills/aimovie-cli/scripts/studio.cjs');
const progress = path.join(__dirname, '../../.agents/skills/aimovie-guide/scripts/progress.cjs');
const date = '2026-12-28T12:00:00Z';
const project = { id: 'forest', name: 'Forest', created_at: date };
const key = projectKey(project.id);
const stepId = 'step-00000000-0000-4000-8000-000000000001';
const inputPath = '/assets/forest/input.mp4';
const outputPath = '/assets/forest/renders/film.mp4';
const render = 'render_timeline_api_timeline__project_id__render_post';

async function fixture(t, { missing = false, duration = null, gap = false, accepted = false, sound = false, finished = false } = {}) {
  const fake = await startFakeStudio();
  t.after(() => fake.stop());
  fake.projects.set(project.id, project);
  const folder = path.join(fake.progressDir, key);
  await mkdir(folder);
  await writeFile(path.join(folder, 'film.json'), JSON.stringify(legacyJournal({
    key, projectId: project.id, createdAt: date,
    plan: { approval: { at: date, words: 'Approved' }, steps: [planStep(stepId, [], {
      status: finished ? 'done' : 'todo', criterion: { check: 'export_matches', text: 'Check the export' },
      ...(accepted ? { acceptedLosses: [{ kind: 'gap', detail: 'Picture gap from 0s to 1s', at: date, words: 'Accept the gap' }] } : {}),
    })] },
  })));
  fake.timelines.set(project.id, { fps: 24, format: { aspectRatio: '16:9', width: 160, height: 90 }, audioTracks: [], videoTracks: [
    { id: 'v', clips: [{ id: 'c', sourceUrl: inputPath, sourceType: 'upload', startTime: gap ? 1 : 0,
      trimInSeconds: 0, trimOutSeconds: 2, width: 160, height: 90 }] },
  ] });
  if (!missing) fake.media.set(inputPath, Buffer.from('source'));
  if (duration !== null) {
    const file = path.join(fake.progressDir, 'fixture.mp4');
    await promisify(execFile)('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=160x90:r=24',
      ...(sound ? ['-f', 'lavfi', '-i', 'sine=r=48000'] : []),
      '-t', String(duration), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', file]);
    fake.media.set(outputPath, await readFile(file));
  }
  fake.respond(render, () => ({ job_id: 'render-1', status: 'pending' }));
  fake.respond('get_render_status_api_timeline__project_id__render__job_id__get',
    () => ({ job_id: 'render-1', status: 'completed', video_url: outputPath }));
  const run = (mode, limit = '3') => fake.run(studio, ['export', mode, '--project', project.id, '--session', 'one', '--interval', '0.01', '--timeout', limit]);
  const resume = async () => {
    const [{ id }] = (await read()).reservations;
    return fake.run(studio, ['resume', '--json', JSON.stringify({ project_id: project.id, reservation_id: id }),
      '--session', 'one', '--interval', '0.01', '--timeout', '3']);
  };
  const read = async () => JSON.parse((await fake.run(progress, ['read', key])).stdout);
  return { fake, run, read, resume };
}

test('film refuses a missing source or unaccepted loss before rendering', async (t) => {
  const missing = await fixture(t, { missing: true });
  const refused = await missing.run('film');
  assert.equal(refused.code, 2, refused.stderr);
  assert.equal(JSON.parse(refused.stderr).code, 'export.not_ready');
  assert.equal(missing.fake.count(render), 0);

  const gap = await fixture(t, { gap: true });
  const gapRefused = await gap.run('film');
  assert.equal(gapRefused.code, 2, gapRefused.stderr);
  assert.equal(JSON.parse(gapRefused.stderr).code, 'export.losses_not_accepted');
  assert.equal(gap.fake.count(render), 0);
});

test('film closes the step only for a verified output; a draft keeps it open', { skip: toolsRequired }, async (t) => {
  const good = await fixture(t, { duration: 2.5 });
  const done = await good.run('film');
  assert.equal(done.code, 0, done.stderr);
  assert.equal(JSON.parse(done.stdout).step.status, 'done');
  assert.equal((await good.read()).plan.steps[0].links.path, outputPath);
  assert.equal((await good.read()).reservations.length, 0);

  const draft = await fixture(t, { duration: 2, missing: true });
  const result = await draft.run('draft');
  assert.equal(result.code, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).draft, true);
  assert.equal((await draft.read()).plan.steps[0].status, 'todo');
});

test('even an accepted gap cannot close an export that is more than half a second short', { skip: toolsRequired }, async (t) => {
  const env = await fixture(t, { duration: 2, gap: true, accepted: true });
  const result = await env.run('film');
  assert.equal(result.code, 1, result.stderr);
  const failure = JSON.parse(result.stderr);
  assert.equal(failure.code, 'export.mismatch');
  assert.equal(failure.details.file, outputPath);
  assert.equal((await env.read()).plan.steps[0].status, 'todo');
});

const renderStatus = 'get_render_status_api_timeline__project_id__render__job_id__get';
const renderDone = { job_id: 'render-1', status: 'completed', video_url: outputPath };

async function timedOut(t, mode, options) {
  const env = await fixture(t, options);
  env.fake.respond(renderStatus, () => ({ job_id: 'render-1', status: 'processing' }));
  const waiting = await env.run(mode, '0.5');
  assert.equal(waiting.code, 0, waiting.stderr);
  assert.equal(JSON.parse(waiting.stdout).outcome, 'in_progress');
  env.fake.respond(renderStatus, () => renderDone);
  return env;
}

test('a resumed film is verified before its step closes', { skip: toolsRequired }, async (t) => {
  const good = await timedOut(t, 'film', { duration: 2 });
  const done = await good.resume();
  assert.equal(done.code, 0, done.stderr);
  const result = JSON.parse(done.stdout);
  assert.equal(result.step.status, 'done');
  assert.equal(result.actual.width, 160);
  const saved = await good.read();
  assert.equal(saved.plan.steps[0].links.path, outputPath);
  assert.deepEqual(saved.reservations, []);
  assert.equal(good.fake.count(render), 1);

  const short = await timedOut(t, 'film', { duration: 1 });
  const failure = await short.resume();
  assert.equal(failure.code, 1, failure.stderr);
  assert.equal(JSON.parse(failure.stderr).code, 'export.mismatch');
  assert.equal((await short.read()).plan.steps[0].status, 'todo');
});

test('a resumed film notices an edit changed while it rendered', { skip: toolsRequired }, async (t) => {
  const env = await timedOut(t, 'film', { duration: 2 });
  env.fake.timelines.get(project.id).videoTracks[0].clips[0].trimOutSeconds = 2.2;
  const failure = JSON.parse((await env.resume()).stderr);
  assert.equal(failure.code, 'export.mismatch');
  assert.deepEqual(failure.details.differences.map(({ field }) => field), ['edit']);
});

test('a resumed draft stays a draft', { skip: toolsRequired }, async (t) => {
  const env = await timedOut(t, 'draft', { duration: 2 });
  const result = JSON.parse((await env.resume()).stdout);
  assert.equal(result.draft, true);
  assert.equal(result.step.status, 'todo');
  assert.deepEqual((await env.read()).reservations, []);
});

for (const sound of [false, true]) {
  test('an export with a sound track ' + (sound ? 'passes with sound' : 'fails without sound'), { skip: toolsRequired }, async (t) => {
    const env = await fixture(t, { duration: 2, sound });
    env.fake.media.set('/assets/forest/voice.wav', Buffer.from('voice'));
    env.fake.timelines.get(project.id).audioTracks = [{ id: 'a', clips: [
      { id: 'voice', sourceUrl: '/assets/forest/voice.wav', startTime: 0, trimInSeconds: 0, trimOutSeconds: 2 }] }];
    const result = await env.run('film');
    if (sound) return assert.equal(JSON.parse(result.stdout).step.status, 'done', result.stderr);
    const failure = JSON.parse(result.stderr);
    assert.equal(failure.code, 'export.mismatch');
    assert.deepEqual(failure.details.differences.map(({ field }) => field), ['sound']);
  });
}

test('losses accepted for a finished film still hold when it is exported again', async (t) => {
  const env = await fixture(t, { gap: true, accepted: true, finished: true });
  const check = JSON.parse((await env.run('check')).stdout);
  assert.deepEqual(check.accepted, check.losses);
  assert.equal(check.losses.length, 1);
  env.fake.respond(renderStatus, () => ({ job_id: 'render-1', status: 'processing' }));
  const again = await env.run('film', '0.5');
  assert.equal(again.code, 0, again.stderr);
  assert.equal(env.fake.count(render), 1);
});
