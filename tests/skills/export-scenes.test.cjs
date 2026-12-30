const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const { existsSync, readdirSync } = require('node:fs');
const { readFile, writeFile } = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');
const { flowFilm, localFilm } = require('./helpers/film.cjs');
const { at, planSceneId } = require('./helpers/journals.cjs');
const { setupRecord } = require('./helpers/setup-records.cjs');
const { studioRepository } = require('./helpers/repository.cjs');

const noTools = ['ffmpeg', 'ffprobe'].some((binary) => spawnSync(binary, ['-version']).status !== 0)
  && 'FFmpeg and ffprobe are required for file checks';
const render = 'render_timeline_api_timeline__project_id__render_post';
const output = '/assets/forest/renders/film.mp4';
const skip = (flowStep, number) => ({ flowStep, extent: number ? 'scene' : 'film', at, words: 'Skip it',
  ...(number ? { scene: { planSceneId: planSceneId(number) } } : {}) });
const leftOut = (number) => ({ scene: { planSceneId: planSceneId(number) }, at, words: 'Without it' });
const names = (scenes) => scenes.map(({ name }) => name);

// Two seconds of each shot, one after another, cut from its take or its frame.
function putInEdit(film, shotIds, field = (shot) => shot.video_takes[0]?.path ?? shot.frame_image_path) {
  film.fake.timelines.set('forest', { fps: 24, format: { aspectRatio: '16:9', width: 160, height: 90 }, audioTracks: [],
    videoTracks: [{ id: 'v', clips: shotIds.map((id, index) => ({ id: 'clip-' + id, name: 'Clip ' + id, startTime: index * 2,
      sourceUrl: field(film.shot(id)), trimInSeconds: 0, trimOutSeconds: 2, width: 160, height: 90 })) }] });
}

async function rendered(film, seconds) {
  const file = path.join(film.fake.progressDir, 'fixture.mp4');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=160x90:r=24', '-t', String(seconds),
    '-pix_fmt', 'yuv420p', file]);
  film.fake.media.set(output, await readFile(file));
  film.fake.respond(render, () => ({ job_id: 'render-1', status: 'completed', video_url: output }));
}

const nothingChanged = ({ fake }) => assert.ok(fake.requests.every(({ method }) => ['GET', 'HEAD'].includes(method)));

test('the finished film waits for every planned scene and names what each one lacks', async (t) => {
  const film = await flowFilm(t, { upTo: 8 });
  putInEdit(film, []);
  const open = await film.fails('export.scenes_not_ready', ['export', 'film']);
  assert.deepEqual([names(open.unfinished), open.empty, open.notInEdit, open.leftOutInEdit], [['Forest', 'River'], [], [], []]);
  assert.deepEqual(open.unfinished[0].missing.map(({ flowStep }) => flowStep), [9]);
  assert.equal(open.exitCode, 2);
  nothingChanged(film);
});

test('a scene whose every step was skipped has nothing to show', async (t) => {
  const film = await flowFilm(t, { upTo: 6, journal: { flow: { skips: [7, 8, 9].map((step) => skip(step)) } } });
  const { unfinished, empty } = await film.fails('export.scenes_not_ready', ['export', 'film']);
  assert.deepEqual([unfinished, names(empty)], [[], ['Forest', 'River']]);
  const draft = await film.fails('export.nothing_ready', ['export', 'draft']);
  assert.deepEqual([draft.missing, names(draft.empty)], [[], ['Forest', 'River']]);
  nothingChanged(film);
});

test('a ready scene must be in the edit, and a scene left out must not', async (t) => {
  const film = await flowFilm(t, { journal: { flow: { leftOutScenes: [leftOut(2)] } } });
  putInEdit(film, ['s2-1']);
  const details = await film.fails('export.scenes_not_ready', ['export', 'film']);
  assert.deepEqual([names(details.notInEdit), names(details.leftOutInEdit)], [['Forest'], ['River']]);
  const { scenes } = await film.ok(['export', 'check']);
  assert.deepEqual([names(scenes.ready), names(scenes.notInEdit), names(scenes.leftOut)], [['Forest'], ['Forest'], ['River']]);
  nothingChanged(film);
});

test('a scene with a skipped video step stays in the film with its frames', { skip: noTools }, async (t) => {
  const film = await flowFilm(t, { upTo: 8, journal: { flow: { skips: [skip(9)] } } });
  putInEdit(film, ['s1-1', 's2-1']);
  await rendered(film, 4);
  const done = await film.ok(['export', 'film']);
  assert.deepEqual([done.position.flowStep, done.nextMove, done.finished.map(({ flowStep }) => flowStep)], [null, null, [10]]);
  const { finishedExport } = (await film.read()).flow;
  assert.deepEqual({ ...finishedExport, at: 0 }, { file: output, sceneIds: ['s1', 's2'], provenBy: 'tool', at: 0 });
  await film.ok(['call', 'create_scene'], { body: { name: 'Lake' } }, ['--plan-scene', 'none']);
  assert.equal((await film.review()).position.flowStep, null);
});

test('a file that does not match the edit leaves the last step open', { skip: noTools }, async (t) => {
  const film = await flowFilm(t);
  putInEdit(film, ['s1-1', 's2-1']);
  await rendered(film, 1);
  await film.fails('export.mismatch', ['export', 'film']);
  assert.equal((await film.read()).flow.finishedExport, undefined);
  assert.equal((await film.review()).position.flowStep, 10);
});

test('a scene planned after the export opens the last step again', { skip: noTools }, async (t) => {
  const film = await flowFilm(t, { journal: { flow: { leftOutScenes: [leftOut(2)] } } });
  putInEdit(film, ['s1-1']);
  await rendered(film, 2);
  assert.equal((await film.ok(['export', 'film'])).position.flowStep, null);
  const folder = path.join(film.fake.progressDir, film.key);
  const file = path.join(folder, readdirSync(folder).find((name) => name.endsWith('.json')));
  const saved = JSON.parse(await readFile(file, 'utf8'));
  saved.plan.scenes.push({ id: planSceneId(3), name: 'Lake', references: [], sceneId: 's3' });
  await writeFile(file, JSON.stringify(saved));
  film.fake.scenes.get('forest').set('s3', { id: 's3', project_id: 'forest', name: 'Lake' });
  film.fake.shots.get('forest').set('s3-1', { ...film.shot('s1-1'), id: 's3-1', scene_id: 's3', assets: [] });
  const { position } = await film.review();
  // Its own steps come first, and the export is no longer finished.
  assert.deepEqual([position.flowStep, position.scene.name], [7, 'Lake']);
  await film.ok(['no-references'], { scene_id: 's3', words: 'None' });
  film.write('skip', { key: film.key, revision: (await film.read()).revision, words: 'Skip',
    steps: [8, 9].map((flowStep) => ({ flowStep, scene: { sceneId: 's3' } })) });
  const after = (await film.review()).position;
  assert.deepEqual([after.flowStep, after.needs.map(({ reason }) => reason)], [10, ['scene_not_exported']]);
});

test('a draft holds the ready scenes only and finishes nothing', { skip: noTools }, async (t) => {
  const film = await flowFilm(t);
  film.shot('s2-1').video_takes = [];
  putInEdit(film, ['s1-1']);
  await rendered(film, 2);
  const draft = await film.ok(['export', 'draft']);
  assert.deepEqual([draft.draft, names(draft.leftOutScenes), draft.position.flowStep], [true, ['River'], 9]);
  const saved = await film.read();
  assert.deepEqual([saved.flow.finishedExport, saved.flow.skips ?? []], [undefined, []]);
  const { after } = saved.history.findLast(({ operation }) => operation === 'render_timeline');
  assert.deepEqual([after.draft, after.leftOutSceneIds], [true, ['s2']]);
});

test('a draft with clips of an unfinished scene is refused, and the edit stays as it is', async (t) => {
  const film = await flowFilm(t);
  film.shot('s2-1').video_takes = [];
  putInEdit(film, ['s1-1', 's2-1']);
  const out = path.join(film.fake.progressDir, 'film.edl');
  for (const request of [[['export', 'draft']], [['export', 'edl'], {}, ['--out', out]], [['export', 'xml'], {}, ['--out', out]]]) {
    const { clips } = await film.fails('export.draft_holds_unready', ...request);
    assert.deepEqual(clips, [{ clipId: 'clip-s2-1', name: 'Clip s2-1',
      scene: { planSceneId: planSceneId(2), sceneId: 's2', name: 'River' } }]);
  }
  assert.equal(existsSync(out), false);
  nothingChanged(film);
});

test('a clip belongs to the shot it names, even if another shot shares its file', async (t) => {
  const film = await flowFilm(t, { upTo: 8, journal: { flow: { skips: [skip(9)] } } });
  film.shot('s2-1').frame_image_path = film.shot('s1-1').frame_image_path;
  putInEdit(film, ['s1-1', 's2-1']);
  film.fake.timelines.get('forest').videoTracks[0].clips[1].sourceId = 's2-1';
  assert.deepEqual((await film.ok(['export', 'check'])).scenes.notInEdit, []);
});

test('without a ready scene there is no draft', async (t) => {
  const film = await flowFilm(t, { upTo: 7 });
  const { missing } = await film.fails('export.nothing_ready', ['export', 'draft']);
  assert.deepEqual(missing.map(({ flowStep, scene }) => [flowStep, scene.name]), [[8, 'Forest'], [9, 'Forest'], [8, 'River'], [9, 'River']]);
  nothingChanged(film);
});

test('a draft must show at least one ready scene', async (t) => {
  const film = await flowFilm(t);
  const title = { id: 'title', name: 'Title', startTime: 0, sourceUrl: '/assets/forest/images/title.png', trimInSeconds: 0, trimOutSeconds: 2 };
  film.fake.media.set('/assets/forest/images/title.png', Buffer.from('title'));
  for (const clips of [[], [title]]) {
    putInEdit(film, []);
    film.fake.timelines.get('forest').videoTracks[0].clips = clips;
    const { missing, empty, notInEdit } = await film.fails('export.nothing_ready', ['export', 'draft']);
    assert.deepEqual([missing, empty, names(notInEdit)], [[], [], ['Forest', 'River']]);
  }
  nothingChanged(film);
});

test('an audio clip of a ready scene does not provide its picture', async (t) => {
  const film = await flowFilm(t);
  putInEdit(film, ['s1-1']);
  const timeline = film.fake.timelines.get('forest');
  timeline.audioTracks = [{ id: 'voice', clips: timeline.videoTracks[0].clips }];
  const title = '/assets/forest/images/title.png';
  film.fake.media.set(title, Buffer.from('title'));
  timeline.videoTracks[0].clips = [{ id: 'title', sourceUrl: title, startTime: 0, trimOutSeconds: 2 }];
  const { notInEdit } = await film.fails('export.nothing_ready', ['export', 'draft']);
  assert.deepEqual(names(notInEdit), ['Forest', 'River']);
  nothingChanged(film);
});

test('every export that writes a file waits for the film prerequisites', async (t) => {
  const film = await flowFilm(t, { record: setupRecord() });
  putInEdit(film, ['s1-1', 's2-1']);
  const out = path.join(film.fake.progressDir, 'film.edl');
  for (const mode of ['draft', 'edl', 'xml', 'film']) {
    const refusal = await film.fails('flow.step_missing', ['export', mode], {}, ['--out', out]);
    assert.deepEqual(refusal.missing.map(({ flowStep }) => flowStep), [2], mode);
  }
  assert.equal(existsSync(out), false);
  assert.ok((await film.ok(['export', 'check'])).scenes);
  nothingChanged(film);
});

test('a draft that could not be written is not reported as written', { skip: noTools }, async (t) => {
  const film = await flowFilm(t);
  putInEdit(film, ['s1-1', 's2-1']);
  await rendered(film, 4);
  const out = path.join(film.fake.progressDir, 'missing', 'draft.mp4');
  const { file, reason, exitCode } = await film.fails('export.not_saved', ['export', 'draft'], {}, ['--out', out]);
  assert.deepEqual([file, exitCode], [output, 1]);
  assert.match(reason, /ENOENT/);
  // The render is over, so nothing holds the edit back.
  assert.deepEqual((await film.read()).reservations ?? [], []);
  const saved = path.join(film.fake.progressDir, 'draft.mp4');
  assert.equal((await film.ok(['export', 'draft'], {}, ['--out', saved])).file, saved);
  assert.ok(existsSync(saved));
});

test('an editing file follows the draft and leaves the last step open', async (t) => {
  const film = await flowFilm(t);
  putInEdit(film, ['s1-1', 's2-1']);
  film.fake.respond('export_edl_api_export__project_id__edl_get', () => Buffer.from('TITLE: Forest\n'));
  const made = await film.ok(['export', 'edl'], {}, ['--out', path.join(film.fake.progressDir, 'film.edl')]);
  assert.equal(made.position.flowStep, 10);
  assert.equal((await film.read()).flow.finishedExport, undefined);
});

test('export and download fall back to the film folder when Git would track the output', async (t) => {
  const repo = await studioRepository(t);
  const film = await flowFilm(t);
  putInEdit(film, ['s1-1', 's2-1']);
  film.fake.respond('export_edl_api_export__project_id__edl_get', () => Buffer.from('TITLE: Forest\n'));
  const options = { env: { AIMOVIE_ROOT: repo.root } };
  const folder = path.join(film.fake.progressDir, film.key, 'files');
  const handoff = await film.ok(['export', 'edl'], {}, ['--out', path.join(repo.root, 'forest.edl')], options);
  assert.equal(handoff.file, path.join(folder, 'forest.edl'));
  const download = await film.ok(['download'], { url: film.shot('s1-1').video_takes[0].path },
    ['--out', path.join(repo.root, 'take.mp4')], options);
  assert.equal(download.file, path.join(folder, 'take.mp4'));
  assert.equal(await readFile(handoff.file, 'utf8'), 'TITLE: Forest\n');
  assert.equal(await readFile(download.file, 'utf8'), film.shot('s1-1').video_takes[0].path);
  assert.equal(repo.status(), '');
});

test('a rendered draft copied locally also follows the film destination policy', { skip: noTools }, async (t) => {
  const repo = await studioRepository(t);
  const film = await flowFilm(t);
  putInEdit(film, ['s1-1', 's2-1']);
  await rendered(film, 4);
  const result = await film.ok(['export', 'draft'], {}, ['--out', path.join(repo.root, 'draft.mp4')],
    { env: { AIMOVIE_ROOT: repo.root } });
  assert.equal(result.file, path.join(film.fake.progressDir, film.key, 'files', 'draft.mp4'));
  assert.ok(existsSync(result.file));
  assert.equal(repo.status(), '');
});

// The studio keeps the name of an uploaded file, and the edit holds it as it is or encoded for an address.
const readyFiles = ['ready.mp4', 'Річка 1.mp4', 'Річка 1.mp4'.normalize('NFD')].map((name) => '/assets/forest/videos/' + name);

test('ready material handed over for a shot counts as its clip, whatever its name', async (t) => {
  for (const file of readyFiles) {
    for (const url of [file, encodeURI(file), 'http://localhost:8001' + encodeURI(file)]) {
      const film = await flowFilm(t, { upTo: 8, journal: { flow: { leftOutScenes: [leftOut(2)] },
        shots: [{ id: 's1-1', stage: '4', status: 'done', readyMaterial: { path: file, at, words: 'Use mine' } }] } });
      film.fake.media.set(file, Buffer.from('ready'));
      putInEdit(film, ['s1-1'], () => url);
      const { scenes } = await film.ok(['export', 'check']);
      assert.deepEqual([names(scenes.ready), scenes.notInEdit], [['Forest'], []], url);
    }
  }
});

test('a frame with any file name ties its clip to its scene', async (t) => {
  const film = await flowFilm(t, { upTo: 8, journal: { flow: { skips: [skip(9)] } } });
  film.shot('s1-1').frame_image_path = '/assets/forest/images/Мій лис.png';
  film.fake.media.set('/assets/forest/images/Мій лис.png', Buffer.from('fox'));
  putInEdit(film, ['s1-1', 's2-1']);
  assert.deepEqual((await film.ok(['export', 'check'])).scenes.notInEdit, []);
});

test('earlier steps of the film and a film started earlier hold the finished film back', async (t) => {
  const film = await flowFilm(t, { upTo: 4 });
  assert.deepEqual((await film.fails('flow.step_missing', ['export', 'film'])).missing.map(({ flowStep }) => flowStep), [5]);
  const earlier = await localFilm(t, { journal: { flow: undefined } });
  for (const mode of ['film', 'draft']) assert.ok((await earlier.fails('flow.intake_needed', ['export', mode])).intake);
  assert.ok((await earlier.ok(['export', 'check'])).scenes);
  nothingChanged(earlier);
});

const frameClip = (film, id) => ({ body: { videoTracks: [{ id: 'v', clips: [{ id: 'clip-' + id, sourceId: id, startTime: 0,
  sourceUrl: film.shot(id).frame_image_path }] }], audioTracks: [] } });
const steps = ({ missing }) => missing.map(({ flowStep }) => flowStep);

test('a scene whose video step is settled enters the edit, also before its storyboard is approved', async (t) => {
  const film = await flowFilm(t, { upTo: 7, journal: { flow: { skips: [skip(9, 1)] } } });
  for (const [id, scene] of [['s1-1', 's1'], ['s2-1', 's2']]) {
    const frame = '/assets/forest/shots/' + id + '.png';
    film.fake.shots.get('forest').set(id, { id, scene_id: scene, project_id: 'forest', name: id, frame_image_path: frame, video_takes: [] });
    film.fake.media.set(frame, Buffer.from(id));
  }
  assert.deepEqual(steps(await film.fails('flow.step_missing', ['call', 'save_timeline'], frameClip(film, 's2-1'))), [8, 9]);
  await film.ok(['call', 'save_timeline'], frameClip(film, 's1-1'));
  const { scenes } = await film.ok(['export', 'check']);
  assert.deepEqual([names(scenes.ready), scenes.notInEdit], [['Forest'], []]);
  // The edit does not settle the storyboard.
  assert.equal((await film.review()).position.flowStep, 8);
});

test('the edit takes ready material only from a ready scene', async (t) => {
  for (const file of readyFiles) {
    const film = await flowFilm(t, { upTo: 8, shotsPerScene: 2, journal: { flow: { skips: [skip(9, 2)] },
      shots: [{ id: 's1-1', stage: '4', status: 'done', readyMaterial: { path: file, at, words: 'Use mine' } }] } });
    film.fake.media.set(file, Buffer.from('ready'));
    const clip = { body: { videoTracks: [{ id: 'v', clips: [{ id: 'ready', sourceId: file.split('/').at(-1), startTime: 0,
      sourceUrl: file }] }], audioTracks: [] } };
    assert.deepEqual(steps(await film.fails('flow.step_missing', ['call', 'save_timeline'], clip)), [9], file);
    nothingChanged(film);
    film.fake.timelines.set('forest', clip.body);
    assert.deepEqual((await film.fails('export.draft_holds_unready', ['export', 'draft'])).clips.map(({ clipId }) => clipId), ['ready']);
  }
});

test('the finished film never holds an unready scene from outside the plan', async (t) => {
  const film = await flowFilm(t);
  film.fake.scenes.get('forest').set('s3', { id: 's3', project_id: 'forest', name: 'Lake' });
  film.fake.shots.get('forest').set('s3-1', { ...film.shot('s1-1'), id: 's3-1', scene_id: 's3', assets: [], video_takes: [],
    frame_image_path: '/assets/forest/lake.png' });
  film.fake.media.set('/assets/forest/lake.png', Buffer.from('lake'));
  putInEdit(film, ['s1-1', 's2-1', 's3-1']);
  const { unready, unfinished } = await film.fails('export.scenes_not_ready', ['export', 'film']);
  const clips = [{ clipId: 'clip-s3-1', name: 'Clip s3-1', scene: { sceneId: 's3', name: 'Lake' } }];
  assert.deepEqual([unready, unfinished], [clips, []]);
  assert.deepEqual((await film.ok(['export', 'check'])).scenes.unready, clips);
  nothingChanged(film);
});
