const { spawn } = require('node:child_process');
const { mkdtemp, mkdir, readFile, rm, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { randomUUID, createHash } = require('node:crypto');

const script = join(__dirname, '../../../.agents/skills/aimovie-guide/scripts/progress.cjs');

function legacyJournal(overrides = {}) {
  return {
    key: 'draft-' + randomUUID(), projectId: null, name: 'Night Forest',
    goal: '', next: '', blockers: [], scenes: [], shots: [], generations: [],
    stages: { 1: 'active', 2: 'unknown', 3: 'unknown', 4: 'unknown', 5: 'unknown' },
    revision: 1, history: [{ source: 'user', note: 'Started the film' }], ...overrides,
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

async function journalWorkspace(t) {
  const directory = await mkdtemp(join(tmpdir(), 'aimovie-journals-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const fixture = async (journal, nested = true) => {
    const folder = nested ? join(directory, journal.key) : directory;
    await mkdir(folder, { recursive: true });
    const filename = join(folder, nested ? 'film.json' : journal.key + '.json');
    await writeFile(filename, JSON.stringify(journal));
    return filename;
  };
  function run(args, input, preload) {
    const options = preload ? ['--require', preload] : [];
    const child = spawn(process.execPath, [...options, script, ...args], {
      env: { ...process.env, AIMOVIE_PROGRESS_DIR: directory },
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
  return { directory, fixture, run, readFile };
}

function planStep(id, dependsOn = [], overrides = {}) {
  return {
    id, stage: '1', action: 'Finish ' + id, dependsOn,
    criterion: { text: 'The director confirmed the step', check: 'director_confirmed' },
    ...overrides,
  };
}

module.exports = { fixtureSequence, journalWorkspace, legacyJournal, projectKey, planStep };
