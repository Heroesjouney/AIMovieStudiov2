const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { existsSync } = require('node:fs');
const { mkdir, writeFile } = require('node:fs/promises');
const path = require('node:path');
const { startFakeStudio } = require('./fake-studio.cjs');
const { storyboardVersion } = require('../../../.agents/skills/aimovie-guide/scripts/flow.cjs');
const { at, filmPlan, flowJournal, legacyJournal, planReferenceId, planSceneId, planStep, projectKey } = require('./journals.cjs');
const { studioDrivers } = require('./models.cjs');
const { passedRecord } = require('./setup-records.cjs');
const { runProcess } = require('./processes.cjs');

const studio = path.join(__dirname, '../../../.agents/skills/aimovie-cli/scripts/studio.cjs');
const progress = path.join(__dirname, '../../../.agents/skills/aimovie-guide/scripts/progress.cjs');
const date = '2026-12-28T12:00:00Z';
const project = { id: 'forest', name: 'Forest', created_at: date };
const key = projectKey(project.id);
const stepId = (number) => 'step-00000000-0000-4000-8000-' + String(number).padStart(12, '0');

const localStudio = { drivers: studioDrivers, comfyConfig: { is_remote: false }, engine: true };
const remoteStudio = { ...localStudio, comfyConfig: { is_remote: true } };

// The models that the usual test film works with. All of them have produced something on this computer before.
const filmModels = { image: 'qwen_image', image_with_references: 'qwen_image_edit', camera_angles: 'qwen_multiangle',
  image_description: 'qwen_vl_caption', video: 'ltx_video_2_3', video_retake: 'ltx_video_2_3', long_take: 'ltx_video_2_3',
  voice: 'chatterbox_tts' };
const workingRecord = () => ({ ...passedRecord(), confirmedModels: [...new Set([...Object.values(filmModels), 'z_image', 'minimax_h3'])]
  .map((modelId) => ({ modelId, at, operation: 'generate_image' })) });

function step(number, check, overrides = {}) {
  return planStep(stepId(number), [], { status: 'todo', criterion: { text: 'Check ' + check, check }, ...overrides });
}

// The film is in the flow, and the director has skipped its earlier steps, so that nothing holds its work back.
const openFlow = () => ({
  openedAt: at, idea: { description: 'A quiet forest', at, words: 'Yes' },
  skips: [5, 6, 7, 8, 9].map((flowStep) => ({ flowStep, extent: 'film', at, words: 'Skip it' })),
  models: Object.entries(filmModels).map(([kind, modelId]) => ({ kind, modelId, at, words: 'This one' })),
});

// Saves the journal of the test film on a computer whose studio check has passed.
// One scene with a frame, which is enough for an export when its video step is skipped.
function readyScene(fake) {
  const frame = '/assets/forest/opening.png';
  fake.media.set(frame, Buffer.from('frame'));
  fake.scenes.set(project.id, new Map([['s1', { id: 's1', project_id: project.id, name: 'Forest' }]]));
  fake.shots.set(project.id, new Map([['opening', { id: 'opening', scene_id: 's1', project_id: project.id, name: 'Opening',
    frame_image_path: frame, video_takes: [] }]]));
}

async function saveFilm(fake, journal) {
  await writeFile(path.join(fake.progressDir, 'setup.json'), JSON.stringify(workingRecord()));
  if (journal === null) return;
  const folder = path.join(fake.progressDir, key);
  await mkdir(folder);
  await writeFile(path.join(folder, 'film.json'), JSON.stringify(legacyJournal({
    key, name: project.name, projectId: project.id, createdAt: date, flow: openFlow(), ...journal,
  })));
}

// A film whose generation runs on this computer. Pass steps to start with a plan, a journal to change what is saved,
// journal: { flow: undefined } for a film started earlier, or journal: null for one without a journal.
async function localFilm(t, { studio: config = localStudio, journal, steps } = {}) {
  const fake = await startFakeStudio(config);
  t.after(() => fake.stop());
  fake.projects.set(project.id, { ...project });
  await saveFilm(fake, journal === null ? null
    : { ...(steps ? { plan: { approval: { at: date, words: 'Approved' }, steps } } : {}), ...journal });
  const run = (command, input = {}, flags = [], options) => fake.run(studio, [...command,
    '--json', JSON.stringify({ project_id: project.id, ...input }),
    '--interval', '0.01', '--timeout', '2',
    ...(flags.includes('--session') ? [] : ['--session', 'one']), ...flags], options);
  const ok = async (...args) => {
    const reply = await run(...args);
    assert.equal(reply.code, 0, reply.stderr);
    return JSON.parse(reply.stdout);
  };
  const fails = async (code, ...args) => {
    const reply = await run(...args);
    assert.notEqual(reply.code, 0, reply.stdout);
    const error = JSON.parse(reply.stderr.trim().split('\n').at(-1));
    assert.equal(error.code, code, reply.stderr);
    return { ...error.details, exitCode: reply.code };
  };
  const read = async () => JSON.parse((await fake.run(progress, ['read', key])).stdout);
  const write = (command, input) => {
    const output = execFileSync(process.execPath, [progress, command], {
      input: JSON.stringify(input), encoding: 'utf8',
      env: { ...process.env, AIMOVIE_PROGRESS_DIR: fake.progressDir }, stdio: ['pipe', 'pipe', 'pipe'],
    });
    return JSON.parse(output);
  };
  const writeOnline = async (command, input) => {
    const reply = await runProcess([progress, command], { ...process.env, AIMOVIE_URL: fake.url,
      AIMOVIE_PROGRESS_DIR: fake.progressDir }, input);
    assert.equal(reply.code, 0, reply.stderr);
    return reply.value;
  };
  // Records the director's agreement to exactly what a refusal named.
  const consent = async (details) => {
    const known = existsSync(path.join(fake.progressDir, key));
    const film = known ? { key, revision: (await read()).revision }
      : { revision: 0, name: project.name, projectId: project.id, createdAt: date };
    return write('consent', { ...film, ...details.consent, words: 'Yes, do it' });
  };
  return { fake, project, key, run, ok, fails, read, write, writeOnline, consent };
}

// A film in the flow with the scenes Forest (s1) and River (s2), whose steps are finished up to `upTo`.
// Everything the steps need exists in the studio: the fox in the library, shots, frames, and takes.
async function flowFilm(t, { upTo = 9, shotsPerScene = 1, journal = {}, record = workingRecord(), studio: config } = {}) {
  const words = 'Good';
  const names = { s1: 'Forest', s2: 'River' };
  const done = (step) => upTo >= step;
  const sceneIds = done(6) ? Object.keys(names) : [];
  const shots = sceneIds.flatMap((sceneId) => Array.from({ length: done(8) ? shotsPerScene : 0 }, (_, index) => {
    const id = sceneId + '-' + (index + 1);
    const folder = '/assets/forest/shots/' + id + '/';
    return { id, scene_id: sceneId, project_id: project.id, name: names[sceneId] + ' ' + (index + 1),
      assets: sceneId === 's1' ? [{ asset_id: 'fox', asset_name: 'Fox' }] : [], frame_image_path: folder + 'frame.png',
      video_takes: done(9) ? [{ id: 'take-' + id, path: folder + 'take.mp4', model_id: 'ltx_video_2_3', selected: true }] : [] };
  }));
  const hash = (file) => createHash('sha256').update(file).digest('hex');
  const sceneRow = (id) => {
    const own = shots.filter((shot) => shot.scene_id === id);
    const version = storyboardVersion(own, Object.fromEntries(own.map(({ frame_image_path: file }) => [file, hash(file)])));
    return { id, stage: '2', status: 'done', ...(id === 's2' ? { noReferences: { at, words } } : {}),
      ...(done(8) ? { storyboard: { approved: true, version, at, words } } : {}) };
  };
  const plan = filmPlan({
    references: [{ id: planReferenceId(1), name: 'Fox', type: 'character', ...(done(7) ? { assetId: 'fox' } : {}) }],
    scenes: Object.entries(names).map(([id, name], index) => ({ id: planSceneId(index + 1), name,
      references: id === 's1' ? [planReferenceId(1)] : [], ...(done(6) ? { sceneId: id } : {}) })),
  });
  const film = await localFilm(t, { studio: config, journal: flowJournal({
    ...(done(5) ? { plan } : { plan: undefined }), scenes: done(7) ? sceneIds.map(sceneRow) : [],
    shots: done(9) ? shots.map(({ id, video_takes: [take] }) =>
      ({ id, stage: '4', status: 'done', approvedTakes: [{ takeId: take.id, at, words }] })) : [],
    ...journal, flow: { ...(done(4) ? {} : { idea: undefined }), ...journal.flow },
  }) });
  const { fake } = film;
  await writeFile(path.join(fake.progressDir, 'setup.json'), JSON.stringify(record));
  const byId = (rows) => new Map(rows.map((row) => [row.id, row]));
  fake.scenes.set(project.id, byId(sceneIds.map((id) => ({ id, project_id: project.id, name: names[id],
    reference_assets: id === 's1' && done(7) ? [{ asset_id: 'fox', asset_name: 'Fox' }] : [], defaults: {} }))));
  fake.shots.set(project.id, byId(shots));
  fake.assets.set(project.id, byId(done(7) ? [{ id: 'fox', project_id: project.id, name: 'Fox', type: 'character',
    primary_image: '/assets/forest/fox.png' }] : []));
  for (const file of [...(done(7) ? ['/assets/forest/fox.png'] : []),
    ...shots.flatMap((shot) => [shot.frame_image_path, ...shot.video_takes.map((take) => take.path)])]) {
    fake.media.set(file, Buffer.from(file));
  }
  const rows = (map) => map.get(project.id);
  return { ...film, scene: (id) => rows(fake.scenes).get(id), shot: (id) => rows(fake.shots).get(id),
    asset: (id) => rows(fake.assets).get(id), review: (input) => film.ok(['review'], input) };
}

module.exports = { readyScene, date, workingRecord, flowFilm, key, localFilm, localStudio, project, remoteStudio, saveFilm, step, stepId };
