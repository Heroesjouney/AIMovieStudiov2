const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { existsSync } = require('node:fs');
const { mkdir, writeFile } = require('node:fs/promises');
const path = require('node:path');
const { startFakeStudio } = require('./fake-studio.cjs');
const { legacyJournal, planStep, projectKey } = require('./journals.cjs');

const studio = path.join(__dirname, '../../../.agents/skills/aimovie-cli/scripts/studio.cjs');
const progress = path.join(__dirname, '../../../.agents/skills/aimovie-guide/scripts/progress.cjs');
const date = '2026-12-28T12:00:00Z';
const project = { id: 'forest', name: 'Forest', created_at: date };
const key = projectKey(project.id);
const stepId = (number) => 'step-00000000-0000-4000-8000-' + String(number).padStart(12, '0');

const localStudio = {
  drivers: {
    image: [
      { driver_id: 'qwen_image', category: 'local' },
      { driver_id: 'qwen_image_edit', category: 'local', max_reference_images: 3 },
      { driver_id: 'qwen_multiangle', category: 'local' },
    ],
    video: [{ driver_id: 'ltx_video_2_3', category: 'local' }],
    audio: [{ driver_id: 'chatterbox_tts', category: 'local' }],
  },
  comfyConfig: { url: 'http://127.0.0.1:8188', is_remote: false },
};
const remoteStudio = { ...localStudio, comfyConfig: { url: 'http://render.example:8188', is_remote: true } };

function step(number, check, overrides = {}) {
  return planStep(stepId(number), [], { status: 'todo', criterion: { text: 'Check ' + check, check }, ...overrides });
}

// A film whose generation runs on this computer. Pass a journal to start with a plan or a draft.
async function localFilm(t, { studio: config = localStudio, journal, steps } = {}) {
  const fake = await startFakeStudio(config);
  t.after(() => fake.stop());
  fake.projects.set(project.id, { ...project });
  if (journal || steps) {
    const folder = path.join(fake.progressDir, key);
    await mkdir(folder);
    await writeFile(path.join(folder, 'film.json'), JSON.stringify(legacyJournal({
      key, name: project.name, projectId: project.id, createdAt: date,
      ...(steps ? { plan: { approval: { at: date, words: 'Approved' }, steps } } : {}), ...journal,
    })));
  }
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
  // Records the director's agreement to exactly what a refusal named.
  const consent = async (details) => {
    const known = existsSync(path.join(fake.progressDir, key));
    const film = known ? { key, revision: (await read()).revision }
      : { revision: 0, name: project.name, projectId: project.id, createdAt: date };
    return write('consent', { ...film, ...details.consent, words: 'Yes, do it' });
  };
  return { fake, project, key, run, ok, fails, read, write, consent };
}

module.exports = { date, localFilm, localStudio, remoteStudio, step, stepId };
