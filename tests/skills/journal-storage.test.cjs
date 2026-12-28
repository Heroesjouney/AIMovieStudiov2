const assert = require('node:assert/strict');
const { readdir, writeFile } = require('node:fs/promises');
const { join } = require('node:path');
const test = require('node:test');
const { performance } = require('node:perf_hooks');
const { fixtureSequence, journalWorkspace, legacyJournal, projectKey } = require('./helpers/journals.cjs');

const saveInput = (changes, key, revision = 0) => ({ source: 'user', note: 'Edited film', key, revision, changes });
const errorCode = ({ stderr }) => JSON.parse(stderr.trim().split('\n').at(-1)).code;

test('the same project ID can belong to different films and duplicate identities are refused', async (t) => {
  const { run } = await journalWorkspace(t);
  const first = await run(['save'], saveInput({ name: 'Forest', projectId: 'forest', createdAt: '2026-01-01' })).result;
  assert.equal(first.value.key, projectKey('forest'));
  const second = await run(['save'], saveInput({ name: 'Forest', projectId: 'forest', createdAt: '2026-01-02' })).result;
  assert.equal(second.code, 0, second.stderr);
  assert.equal(second.value.key, projectKey('forest\n2026-01-02'));
  const duplicate = await run(['save'], saveInput({ name: 'Forest', projectId: 'forest', createdAt: '2026-01-02' })).result;
  assert.equal(duplicate.code, 2);
  assert.equal(errorCode(duplicate), 'project.identity_conflict');
});

test('legacy journals retain unknown fields and history through a rename while damage is reported', async (t) => {
  const { directory, fixture, run, readFile } = await journalWorkspace(t);
  const legacy = legacyJournal({ key: projectKey('forest'), projectId: 'forest', newerPart: { keep: true } });
  const filename = await fixture(legacy, false);
  const oldFile = await readFile(filename, 'utf8');
  assert.deepEqual((await run(['read', legacy.key]).result).value, legacy);
  assert.equal(await readFile(filename, 'utf8'), oldFile);
  const changed = await run(['save'], saveInput({ name: 'Evening Forest' }, legacy.key, 1)).result;
  assert.equal(changed.code, 0, changed.stderr);
  const current = (await run(['read', legacy.key]).result).value;
  assert.deepEqual(current.newerPart, legacy.newerPart);
  assert.deepEqual(current.history[0], legacy.history[0]);
  assert.equal(current.history[1].operation, 'save');

  const bad = legacyJournal();
  const damaged = await fixture({ ...bad, consents: false });
  const result = await run(['read', bad.key]).result;
  assert.equal(errorCode(result), 'journal.damaged');
  const listing = await run(['list']).result;
  assert.deepEqual(listing.value.map(({ key }) => key), [legacy.key]);
  assert.match(listing.stderr, /journal\.damaged/);
  assert.equal(JSON.parse(await readFile(damaged, 'utf8')).consents, false);
  assert.equal((await readdir(directory)).filter((name) => name.endsWith('.json')).length, 0);
});

test('100 parallel and interrupted saves leave old or new complete journals', async (t) => {
  const { directory, fixture, run } = await journalWorkspace(t);
  const journals = Array.from({ length: 10 }, (_, index) => legacyJournal({ name: 'Forest ' + index }));
  await Promise.all(journals.map((journal) => fixture(journal)));
  await writeFile(join(directory, '.write.lock'), JSON.stringify({ pid: 2147483647 }));
  for (let batch = 0; batch < 10; batch++) {
    const successes = await Promise.all(journals.map(async (journal, index) => {
      const save = run(['save'], saveInput({ goal: String(batch) }, journal.key, journal.revision));
      const signalSent = (batch + index) % 9 === 0 && save.child.kill('SIGKILL');
      const result = await save.result;
      if (!signalSent) assert.equal(result.code, 0, result.stderr);
      if (result.code === 0) journal.revision++;
      return result.code === 0;
    }));
    assert.ok(successes.some(Boolean));
  }
  for (const journal of journals) {
    const { value } = await run(['read', journal.key]).result;
    assert.equal(value.revision, journal.revision);
    assert.equal(value.history.length, value.revision);
  }
});

test('a writer interrupted between the two renames leaves the previous data readable', async (t) => {
  const { directory, fixture, run } = await journalWorkspace(t);
  const journal = legacyJournal();
  await fixture(journal);
  const preload = join(directory, 'interrupt.cjs');
  await writeFile(preload, `
    const fs = require('node:fs');
    const original = fs.renameSync;
    fs.renameSync = function (from, to) {
      original(from, to);
      if (from.endsWith('film.json') && to.endsWith('Evening-Forest.json')) {
        process.kill(process.pid, 'SIGKILL');
      }
    };
  `);
  const input = saveInput({ name: 'Evening Forest' }, journal.key, 1);
  assert.equal((await run(['save'], input, preload).result).signal, 'SIGKILL');
  const previous = await run(['read', journal.key]).result;
  assert.deepEqual(previous.value, journal);
  const retry = await run(['save'], input).result;
  assert.equal(retry.code, 0, retry.stderr);
  assert.equal((await run(['read', journal.key]).result).value.name, 'Evening Forest');
});

test('list and save each finish within one second with 20 journals of 500 generations', async (t) => {
  const { fixture, run } = await journalWorkspace(t);
  const journals = fixtureSequence();
  await Promise.all(journals.map((journal) => fixture(journal)));
  const started = performance.now();
  const listed = await run(['list']).result;
  assert.equal(listed.value.length, 20);
  assert.ok(performance.now() - started < 1000);
  const saving = performance.now();
  const saved = await run(['save'], saveInput({ goal: 'Cut the film' }, journals[0].key, 1)).result;
  assert.equal(saved.code, 0, saved.stderr);
  assert.ok(performance.now() - saving < 1000);
});
