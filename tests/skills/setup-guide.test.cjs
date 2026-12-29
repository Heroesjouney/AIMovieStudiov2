const { test } = require('node:test');
const assert = require('node:assert/strict');
const { writeFile } = require('node:fs/promises');
const { join } = require('node:path');
const { journalWorkspace, legacyJournal } = require('./helpers/journals.cjs');
const { setupRecord, timestamp } = require('./helpers/setup-records.cjs');

const errorOf = ({ stderr }) => JSON.parse(stderr.trim().split('\n').at(-1));
const write = (changes) => ({ source: 'user', note: 'Save film', revision: 0, changes });

test('the test project identity cannot acquire a journal, but the same name or reused id can', async (t) => {
  const { directory, run, fixture } = await journalWorkspace(t);
  const testProject = { name: 'Setup Test', id: 'setup', createdAt: '2026-12-28T00:01:00', requestedAt: timestamp };
  await writeFile(join(directory, 'setup.json'), JSON.stringify(setupRecord({ testProject })));
  assert.deepEqual((await run(['test-project']).result).value, { testProject });
  for (const createdAt of [undefined, testProject.createdAt]) {
    const saved = await run(['save'], write({ name: testProject.name, projectId: testProject.id, createdAt })).result;
    assert.equal(saved.code, 2);
    const error = errorOf(saved);
    assert.equal(error.code, 'project.is_setup_test');
    if (!createdAt) assert.equal(error.details.missing, 'createdAt');
  }
  const draft = legacyJournal();
  await fixture(draft);
  const linked = await run(['link-project'], { key: draft.key, revision: draft.revision,
    projectId: testProject.id, createdAt: testProject.createdAt, words: 'Link it' }).result;
  assert.equal(errorOf(linked).code, 'project.is_setup_test');
  const undated = await run(['link-project'], { key: draft.key, revision: draft.revision,
    projectId: testProject.id, createdAt: null, words: 'Link it' }).result;
  assert.equal(undated.code, 2);
  assert.equal(errorOf(undated).code, 'project.is_setup_test');
  assert.equal(errorOf(undated).details.missing, 'createdAt');
  for (const [projectId, createdAt] of [['another', testProject.createdAt], ['setup', '2026-12-29']]) {
    const saved = await run(['save'], write({ name: testProject.name, projectId, createdAt })).result;
    assert.equal(saved.code, 0, saved.stderr);
  }
});

test('pending creation is returned for filtering, while damage warns without hiding films', async (t) => {
  const { directory, run, fixture } = await journalWorkspace(t);
  assert.deepEqual((await run(['test-project']).result).value, { testProject: null });
  const testProject = { name: 'Setup Test', requestedAt: timestamp };
  const file = join(directory, 'setup.json');
  await writeFile(file, JSON.stringify(setupRecord({ testProject })));
  assert.deepEqual((await run(['test-project']).result).value, { testProject: { ...testProject, id: null, createdAt: null } });
  await writeFile(file, '{');
  const film = legacyJournal();
  await fixture(film);
  assert.equal(errorOf(await run(['test-project']).result).code, 'record.damaged');
  const list = await run(['list']).result;
  assert.equal(list.code, 0, list.stderr);
  assert.match(list.stderr, /record\.damaged/);
  assert.equal(list.value[0].key, film.key);
  assert.equal((await run(['read', film.key]).result).value.name, film.name);
});
