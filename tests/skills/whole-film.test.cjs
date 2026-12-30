const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const { mkdtemp, readFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { startFakeStudio } = require('./helpers/fake-studio.cjs');
const { localStudio } = require('./helpers/film.cjs');
const { legacyJournal, projectKey } = require('./helpers/journals.cjs');
const { runProcess } = require('./helpers/processes.cjs');
const { studioRepository } = require('./helpers/repository.cjs');

const noTools = ['ffmpeg', 'ffprobe'].some((binary) => spawnSync(binary, ['-version']).status !== 0)
  && 'FFmpeg and ffprobe are required for file checks';
const skills = path.join(__dirname, '../../.agents/skills');
const tools = { setup: 'aimovie-start/scripts/setup.cjs', progress: 'aimovie-guide/scripts/progress.cjs',
  studio: 'aimovie-cli/scripts/studio.cjs' };
const words = 'Yes, go on';
const size = { width: 160, height: 90 };

// Runs the real commands as an agent would, with the film folder in a small copy of the studio's repository.
async function computer(t) {
  const repository = await studioRepository(t);
  const fake = await startFakeStudio(localStudio);
  t.after(() => fake.stop());
  const env = { ...process.env, AIMOVIE_ROOT: repository.root, AIMOVIE_PROGRESS_DIR: '', AIMOVIE_URL: fake.url };
  const reply = (tool, command, input) => runProcess([path.join(skills, tools[tool]), ...command], env, input);
  const run = async (tool, command, input) => {
    const result = await reply(tool, command, input);
    assert.equal(result.code, 0, command.join(' ') + ' ' + result.stderr);
    return result.value;
  };
  const common = ['--session', 'one', '--interval', '0.01'];
  const studio = (command, input, flags = []) =>
    run('studio', [...command, ...common, ...flags, ...(input ? ['--input', '-'] : [])], input);
  const refused = async (code, command, input, flags = []) => {
    const result = await reply('studio', [...command, ...common, ...flags, '--input', '-'], input);
    assert.equal(result.error?.code, code, result.stderr || result.stdout);
    return result.error.details;
  };
  // Writes to the journal with its newest revision and the words of the director.
  const record = async (key, command, input) => {
    const { revision } = await run('progress', ['read', key]);
    return run('progress', [command], { key, revision, words, ...input });
  };
  return { ...repository, fake, run, studio, refused, record };
}

// The fake studio answers the next render with a black video of this length.
async function renders(fake, seconds, projectId) {
  const folder = await mkdtemp(path.join(tmpdir(), 'aimovie-render-'));
  const file = path.join(folder, 'film.mp4');
  execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=160x90:r=24', '-t', String(seconds),
    '-pix_fmt', 'yuv420p', file]);
  const video_url = `/assets/${projectId}/renders/film.mp4`;
  fake.media.set(video_url, await readFile(file));
  await rm(folder, { recursive: true });
  fake.respond('render_timeline_api_timeline__project_id__render_post', () => ({ job_id: 'render', status: 'completed', video_url }));
}

test('QG-2: a film goes from the first launch to its finished file, and git sees nothing new', { skip: noTools }, async (t) => {
  const { fake, folder, run, studio, refused, record, status } = await computer(t);
  const place = ({ position: { flowStep, scene } }) => [flowStep, scene?.name ?? null];

  assert.equal((await run('setup', ['status'])).check, 'needed');
  await refused('flow.step_missing', ['project'], { name: 'Night Forest' });
  assert.equal((await run('setup', ['check'])).check, 'passed');
  assert.deepEqual((await studio(['films'])).films, []);

  const made = await studio(['project'], { name: 'Night Forest', description: 'A fox crosses a river' });
  const { key, projectId } = made;
  const film = { project_id: projectId };
  assert.equal(made.folder, folder(key));
  assert.equal((await refused('flow.step_missing', ['clip'], { ...film, body: { prompt: 'Fog' } })).missing[0].flowStep, 4);

  await run('progress', ['files', 'save'], { key, name: 'look/style.md', kind: 'working_file', text: 'Blue nights' });
  await record(key, 'approve-idea', { description: 'A quiet night fable in blue tones' });
  const { models } = await studio(['models', '--project', projectId]);
  assert.equal(models.find(({ modelId }) => modelId === 'z_image').confirmed, false);
  const { revision } = await run('progress', ['read', key]);
  await run('progress', ['draft'], { key, revision, note: 'First plan', models: { image: 'z_image', video: 'ltx_video_2_3' },
    references: [{ id: 'fox', name: 'Fox', type: 'character' }],
    scenes: [{ id: 'forest', name: 'Forest', references: ['fox'] }, { id: 'river', name: 'River', references: [] }],
    steps: [{ id: 'scene', stage: '1', action: 'Save the forest scene', dependsOn: [],
      criterion: { text: 'Scene exists in the studio', check: 'scene_saved' } }] });
  await record(key, 'approve');

  const scenes = {};
  for (const name of ['Forest', 'River']) {
    scenes[name] = (await studio(['call', 'create_scene'], { ...film, body: { name } })).result.id;
  }
  const picture = { status: 'completed', image_urls: [`/assets/${projectId}/new.png`] };
  fake.media.set(picture.image_urls[0], Buffer.from('picture'));
  const fox = { ...film, query: { prompt: 'A fox' }, save: { name: 'Fox', asset_type: 'character' } };
  assert.equal((await refused('model.first_use', ['job', 'generate_image'], fox)).modelId, 'z_image');
  fake.scriptJob([picture]);
  const drawn = await studio(['job', 'generate_image'], fox, ['--first-use-told']);
  assert.equal(drawn.confirmedModel, 'z_image');
  await studio(['link'], { ...film, scene_id: scenes.Forest, asset_id: drawn.result[0].id });
  await studio(['no-references'], { ...film, scene_id: scenes.River, words });

  // The main image model cannot keep the look of the fox, so the director chooses another one for such frames.
  const frame = (name) => ({ ...film, scene_id: scenes[name], name: name + ' 1', body: { prompt: name } });
  assert.equal((await refused('model.cannot_do', ['shot'], frame('Forest'))).kind, 'image_with_references');
  await record(key, 'model', { kind: 'image_with_references', modelId: 'qwen_image_edit' });
  for (const name of ['Forest', 'River']) {
    fake.scriptJob([picture]);
    await studio(['shot'], frame(name), ['--first-use-told']);
    const { found } = await studio(['review', '--project', projectId]);
    const { version } = found.find(({ scene }) => scene.name === name);
    await studio(['storyboard-answer'], { ...film, scene_id: scenes[name], version, approved: true, words });
  }
  const shots = Object.fromEntries([...fake.shots.get(projectId).values()].map((shot) => [shot.name, shot]));
  assert.equal((await studio(['review', '--project', projectId])).position.flowStep, 9);

  fake.scriptJob([{ status: 'completed' }]);
  await studio(['clip'], { ...film, shot_id: shots['Forest 1'].id, body: { prompt: 'The fox runs' } }, ['--first-use-told']);
  const [take] = shots['Forest 1'].video_takes;
  await record(key, 'approve-takes', { takes: [{ shotId: shots['Forest 1'].id, takeId: take.id }] });

  const put = (...sources) => {
    const clips = sources.map(([shot, sourceUrl], index) => ({ id: 'clip-' + index, name: shot.name, sourceId: shot.id,
      sourceUrl, startTime: index * 2, trimInSeconds: 0, trimOutSeconds: 2, ...size }));
    return studio(['call', 'save_timeline'], { ...film, body: { projectId, fps: 24, format: { aspectRatio: '16:9', ...size },
      videoTracks: [{ id: 'v', clips }], audioTracks: [] } });
  };
  const forest = [shots['Forest 1'], take.path];
  await put(forest);
  await renders(fake, 2, projectId);
  assert.deepEqual((await refused('export.scenes_not_ready', ['export', 'film'], film)).unfinished.map(({ name }) => name), ['River']);
  const draft = await studio(['export', 'draft'], film);
  assert.deepEqual([draft.draft, draft.leftOutScenes.map(({ name }) => name), place(draft)], [true, ['River'], [9, 'River']]);

  await record(key, 'skip', { steps: [{ flowStep: 9, scene: { sceneId: scenes.River } }] });
  await put(forest, [shots['River 1'], shots['River 1'].frame_image_path]);
  await renders(fake, 4, projectId);
  const done = await studio(['export', 'film'], film);
  assert.deepEqual([done.finished.map(({ flowStep }) => flowStep), done.position.flowStep, done.nextMove], [[10], null, null]);

  assert.deepEqual((await run('progress', ['files', 'find'])).files, []);
  assert.equal(status(), '');
});

test('a film with a skipped plan asks for its models at work, and leaves nothing in the repository', async (t) => {
  const { fake, run, studio, refused, record, status } = await computer(t);
  await run('setup', ['check']);
  const { key, projectId } = await studio(['project'], { name: 'River' });
  const film = { project_id: projectId };
  await record(key, 'skip', { steps: [{ flowStep: 4 }, { flowStep: 5 }] });
  const scene = (await studio(['call', 'create_scene'], { ...film, body: { name: 'Lake' } })).result.id;
  await record(key, 'skip', { steps: [7, 8].map((flowStep) => ({ flowStep, extent: 'film' })) });
  const clip = { ...film, scene_id: scene, name: 'Lake 1', body: { prompt: 'Calm water' } };
  assert.equal((await refused('model.not_chosen', ['clip'], clip)).kind, 'video');
  assert.equal(fake.shots.get(projectId)?.size ?? 0, 0);
  await record(key, 'model', { kind: 'video', modelId: 'ltx_video_2_3' });
  fake.scriptJob([{ status: 'completed' }]);
  const made = await studio(['clip'], clip, ['--first-use-told']);
  assert.deepEqual([made.confirmedModel, made.nextMove.reason], ['ltx_video_2_3', 'take_not_approved']);
  assert.equal(status(), '');
});

test('a film of the previous version enters the flow without loss, and git sees nothing new', async (t) => {
  const { fake, film: save, run, studio, refused, status } = await computer(t);
  await run('setup', ['check']);
  const createdAt = '2026-12-28T12:00:00Z';
  const old = legacyJournal({ key: projectKey('forest'), name: 'Forest', projectId: 'forest', createdAt, custom: 'Keep me' });
  await save(old);
  fake.projects.set('forest', { id: 'forest', name: 'Forest', created_at: createdAt });
  fake.scenes.set('forest', new Map([['s1', { id: 's1', project_id: 'forest', name: 'Clearing', reference_assets: [] }]]));
  const film = { project_id: 'forest' };
  assert.equal((await studio(['films'])).films[0].state, 'started_earlier');
  await refused('flow.intake_needed', ['clip'], { ...film, scene_id: 's1', body: { prompt: 'Fog' } });
  const { intake } = await studio(['review', '--project', 'forest']);
  const answers = intake.missing.map(({ flowStep }) => ({ flow_step: flowStep, answer: 'skip' }));
  const taken = await studio(['intake'], { ...film, answers, words });
  assert.deepEqual([taken.complete, taken.position.flowStep], [true, 7]);
  const saved = await run('progress', ['read', old.key]);
  assert.equal(saved.custom, 'Keep me');
  assert.deepEqual(saved.history.slice(0, old.history.length), old.history);
  assert.equal(status(), '');
});
