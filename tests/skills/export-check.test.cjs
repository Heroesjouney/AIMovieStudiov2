const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');
const { startFakeStudio } = require('./helpers/fake-studio.cjs');
const { readyScene, saveFilm } = require('./helpers/film.cjs');

const studio = path.join(__dirname, '../../.agents/skills/aimovie-cli/scripts/studio.cjs');
const project = { id: 'forest', name: 'Forest', created_at: '2026-12-28T12:00:00Z' };

async function fixture(t) {
  const fake = await startFakeStudio();
  t.after(() => fake.stop());
  fake.projects.set(project.id, project);
  await saveFilm(fake, {});
  const run = (mode, args = []) => fake.run(studio, ['export', mode, '--project', project.id, ...args]);
  const check = async () => {
    const result = await run('check');
    assert.equal(result.code, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  return { fake, run, check };
}

const media = (name) => '/assets/forest/' + name;
const clip = (id, startTime, pathname, props = {}) =>
  ({ id, name: id, startTime, sourceUrl: media(pathname), trimInSeconds: 0, trimOutSeconds: 2, ...props });

test('export check names all losses and unavailable or unapproved clips and sends reads only', async (t) => {
  const { fake, check } = await fixture(t);
  for (const file of ['take.mp4', 'still.png', 'sound.wav', 'uploaded.mp4']) fake.media.set(media(file), Buffer.from(file));
  fake.shots.set(project.id, new Map([['shot', { id: 'shot', name: 'First shot', video_takes: [
    { id: 'take-1', path: media('take.mp4') },
  ] }]]));
  fake.timelines.set(project.id, {
    format: { aspectRatio: '16:9', width: 1920, height: 1080 },
    videoTracks: [{ id: 'picture', clips: [
      clip('one', 1, 'take.mp4', { speed: 2, transitionOut: { type: 'fade' } }),
      clip('two', 1.5, 'still.png', { width: 600, height: 600, trimOutSeconds: null }),
      clip('three', 8, 'missing.mp4'),
      clip('four', 10, 'take.mp4'),
      clip('five', 12, 'uploaded.mp4'),
    ] }],
    audioTracks: [{ id: 'sound', volume: 0.8, clips: [clip('sound', 2, 'sound.wav', { fadeInSeconds: 0.5 })] }],
  });
  const result = await check();
  assert.equal(result.ready, false);
  assert.deepEqual(result.unavailable.map(({ clipId }) => clipId), ['three']);
  assert.deepEqual(result.unapproved.map(({ clipId }) => clipId), ['one', 'four']);
  assert.deepEqual(new Set(result.losses.map(({ kind }) => kind)),
    new Set(['gap', 'overlap', 'speed', 'transition', 'sound_start', 'picture_shape', 'other']));
  assert.deepEqual(result.editorHandoff, { soundIncluded: false, relinkNeeded: true });
  assert.equal(result.edit.width, 1920);
  assert.ok(fake.requests.every(({ method }) => method === 'GET' || method === 'HEAD'));
});

test('handoff returns a local editing file and a list of media to relink', async (t) => {
  const { fake, run } = await fixture(t);
  readyScene(fake);
  fake.timelines.set(project.id, { videoTracks: [{ id: 'v', clips: [clip('one', 0, 'uploaded.mp4')] }], audioTracks: [] });
  fake.media.set(media('uploaded.mp4'), Buffer.from('movie'));
  const contents = 'TITLE: Forest\n';
  fake.respond('export_edl_api_export__project_id__edl_get', () => Buffer.from(contents));
  const out = path.join(fake.progressDir, 'film.edl');
  const result = await run('edl', ['--out', out]);
  assert.equal(result.code, 0, result.stderr);
  const output = JSON.parse(result.stdout);
  assert.deepEqual(output.media, [media('uploaded.mp4')]);
  assert.equal(output.file, out);
  assert.equal(output.soundIncluded, false);
  assert.equal(output.relinkNeeded, true);
  assert.equal(await readFile(out, 'utf8'), contents);
});

test('an empty timeline is never ready', async (t) => {
  const { check } = await fixture(t);
  const result = await check();
  assert.equal(result.ready, false);
});

const { execFileSync, spawnSync } = require('node:child_process');
const noTools = ['ffmpeg', 'ffprobe'].some((binary) => spawnSync(binary, ['-version']).status !== 0)
  && 'FFmpeg and ffprobe are required for file checks';

test('sound inside a video clip is named as lost unless a sound track carries it', { skip: noTools }, async (t) => {
  const { fake, check } = await fixture(t);
  for (const [name, sound] of [['talking.mp4', true], ['silent.mp4', false]]) {
    const file = path.join(fake.progressDir, name);
    execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=160x90:r=24',
      ...(sound ? ['-f', 'lavfi', '-i', 'sine=r=48000'] : []), '-t', '2', '-pix_fmt', 'yuv420p', file]);
    fake.media.set(media(name), await readFile(file));
  }
  const size = { width: 160, height: 90 };
  const timeline = { format: { aspectRatio: '16:9', ...size }, audioTracks: [],
    videoTracks: [{ id: 'v', clips: [clip('talk', 0, 'talking.mp4', size), clip('quiet', 2, 'silent.mp4', size)] }] };
  fake.timelines.set(project.id, timeline);
  const lost = await check();
  assert.deepEqual(lost.losses, [{ kind: 'other', detail: 'talk (talk) has sound in its video file that the export leaves out' }]);
  timeline.audioTracks = [{ id: 'a', clips: [clip('talk-sound', 0, 'talking.mp4')] }];
  assert.deepEqual((await check()).losses, []);
});
