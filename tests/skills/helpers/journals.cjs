const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { mkdtemp, mkdir, readFile, rm, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
const { passedRecord } = require('./setup-records.cjs');
const { studioDrivers } = require('./models.cjs');

const script = join(__dirname, '../../../.agents/skills/aimovie-guide/scripts/progress.cjs');

function legacyJournal(overrides = {}) {
  return {
    key: 'draft-' + randomUUID(), projectId: null, name: 'Night Forest',
    goal: '', next: '', blockers: [], scenes: [], shots: [], generations: [],
    stages: { 1: 'active', 2: 'unknown', 3: 'unknown', 4: 'unknown', 5: 'unknown' },
    revision: 1, history: [{ source: 'user', note: 'Started the film' }], ...overrides,
  };
}

const at = '2026-12-29T10:00:00.000Z';
const id = (kind, number) => 'plan-' + kind + '-00000000-0000-4000-8000-' + String(number).padStart(12, '0');
const planSceneId = (number) => id('scene', number);
const planReferenceId = (number) => id('reference', number);

// A plan as this version approves it, with main models, scenes, and references.
function filmPlan(overrides = {}) {
  return {
    approval: { at, words: 'Go ahead' },
    models: { image: 'z_image', video: 'ltx_video_2_3' },
    references: [{ id: planReferenceId(1), name: 'Fox', type: 'character', assetId: 'fox' }],
    scenes: [
      { id: planSceneId(1), name: 'Forest', references: [planReferenceId(1)], sceneId: 's1' },
      { id: planSceneId(2), name: 'River', references: [] },
    ],
    steps: [{ ...planStep('step-00000000-0000-4000-8000-000000000001'), status: 'todo' }],
    ...overrides,
  };
}

// A film that is in the flow, with an approved idea and plan.
function flowJournal(overrides = {}) {
  const { flow, ...rest } = overrides;
  return legacyJournal({
    key: projectKey('forest'), projectId: 'forest', createdAt: '2026-12-28T12:00:00Z',
    plan: filmPlan(),
    flow: { openedAt: at, idea: { description: 'A quiet night fable', at, words: 'Yes, that is it' }, ...flow },
    ...rest,
  });
}

// Journals as the previous version saved them.
function previousJournals() {
  const film = (name, overrides) => legacyJournal({
    name, key: projectKey(name), projectId: name, createdAt: '2026-12-01T12:00:00Z', ...overrides,
  });
  const { approval, steps } = filmPlan();
  return {
    draft: legacyJournal(),
    withPlan: film('with-plan', { plan: { approval, steps } }),
    withDraftPlan: film('with-draft-plan', { draftPlan: { proposedAt: at, note: 'First plan', steps } }),
    withoutPlan: film('without-plan', {
      scenes: [{ id: 's1', stage: '2', status: 'done' }],
      shots: [{ id: 'one', stage: '4', status: 'active', approvedTakes: [{ takeId: 'take', at, words: 'Good' }] }],
    }),
    withoutDate: film('without-date', { createdAt: undefined }),
  };
}

function projectKey(id) {
  return 'project-' + createHash('sha256').update(id).digest('hex');
}

function fixtureSequence() {
  return Array.from({ length: 20 }, (_, index) => legacyJournal({
    key: projectKey('film-' + index), projectId: 'film-' + index, name: 'Film ' + index,
    generations: Array.from({ length: 500 }, (_, id) => ({
      id: String(id), status: 'completed', type: 'video',
    })),
  }));
}

async function journalWorkspace(t, { catalogue = false } = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'aimovie-journals-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const studio = catalogue ? await require('./fake-studio.cjs').startFakeStudio({ drivers: studioDrivers }) : null;
  if (studio) t.after(studio.stop);
  const fixture = async (journal, nested = true) => {
    const folder = nested ? join(directory, journal.key) : directory;
    await mkdir(folder, { recursive: true });
    const filename = join(folder, nested ? 'film.json' : journal.key + '.json');
    await writeFile(filename, JSON.stringify(journal));
    return filename;
  };
  const setup = (record) => writeFile(join(directory, 'setup.json'), JSON.stringify(record));
  function run(args, input, preload) {
    const options = preload ? ['--require', preload] : [];
    const child = spawn(process.execPath, [...options, script, ...args], {
      env: { ...process.env, AIMOVIE_PROGRESS_DIR: directory, ...(studio ? { AIMOVIE_URL: studio.url } : {}) },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const result = new Promise((resolve, reject) => {
      let stdout = '';
      let stderr = '';
      child.on('error', reject);
      child.stdout.setEncoding('utf8').on('data', (chunk) => { stdout += chunk; });
      child.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk; });
      child.stdin.on('error', (error) => { if (error.code !== 'EPIPE') reject(error); });
      child.on('close', (code, signal) => resolve({
        code, signal, stderr, stdout, value: stdout.trim() ? JSON.parse(stdout) : undefined,
      }));
    });
    child.stdin.end(input === undefined ? '' : JSON.stringify(input));
    return { child, result };
  }
  return { directory, fixture, run, setup, readFile };
}

// One film on a computer whose studio check has passed, unless the test says otherwise.
async function journalFilm(t, journal = flowJournal(), record = passedRecord()) {
  const env = await journalWorkspace(t, { catalogue: true });
  await env.setup(record);
  await env.fixture(journal);
  const { key } = journal;
  const read = async () => (await env.run(['read', key]).result).value;
  const send = async (command, input) =>
    env.run([command], { key, revision: (await read()).revision, ...input }).result;
  return {
    read,
    async ok(command, input) {
      const reply = await send(command, input);
      assert.equal(reply.code, 0, reply.stderr);
      return reply.value;
    },
    // A refusal must leave the journal as it was.
    async fails(command, input, code) {
      const before = await read();
      const reply = await send(command, input);
      assert.notEqual(reply.code, 0, reply.stdout);
      const error = JSON.parse(reply.stderr.trim().split('\n').at(-1));
      assert.equal(error.code, code, reply.stderr);
      assert.equal(reply.code, code === 'input.invalid' ? 1 : 2);
      assert.deepEqual(await read(), before);
      return error.details;
    },
  };
}

function planStep(id, dependsOn = [], overrides = {}) {
  return {
    id, stage: '1', action: 'Finish ' + id, dependsOn,
    criterion: { text: 'The director confirmed the step', check: 'director_confirmed' },
    ...overrides,
  };
}

module.exports = {
  at, filmPlan, fixtureSequence, flowJournal, journalFilm, journalWorkspace, legacyJournal, planReferenceId, planSceneId,
  planStep, previousJournals, projectKey,
};
