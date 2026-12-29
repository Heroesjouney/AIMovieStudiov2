const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { randomUUID } = require('node:crypto');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { startFakeStudio } = require('./helpers/fake-studio.cjs');
const rules = require('../../.agents/skills/aimovie-start/scripts/setup-rules.cjs');

const app = () => require('../../.agents/skills/aimovie-start/scripts/setup.cjs');

async function fixture(t, proven) {
  const { readStudio } = app();
  const studio = await startFakeStudio();
  t.after(studio.stop);
  const directory = studio.progressDir;
  const client = await readStudio({ origin: studio.url });
  const project = await client.request('/api/projects/', { method: 'POST', body: { name: 'Setup Test' } });
  await client.request('/api/shots/', { method: 'POST', body: { project_id: project.id, name: 'Test shot' } });
  const now = new Date().toISOString();
  await rules.updateRecord((record) => {
    record.testProject = { id: project.id, createdAt: project.created_at, name: project.name, requestedAt: now };
    for (const model of proven) {
      record.models[model].confirmation = { at: now, studioModelId: model, testId: 'test-' + randomUUID(),
        provenBy: 'tool', result: { path: '/assets/generated/' + model, sha256: 'a'.repeat(64) } };
    }
  }, directory);
  const options = { directory, studio: { origin: studio.url }, projectFiles: async () => [] };
  return { studio, client, project, options };
}

test('finish reports progress and offers deletion of the named exact contents', async (t) => {
  const { finish, removeTestProject, saveConsent } = app();
  const { studio, client, project, options } = await fixture(t, ['image']);
  const report = await finish(options);
  assert.equal(report.complete, false);
  assert.deepEqual(report.nextSkill, { propose: 'aimovie-guide', alternative: 'aimovie-tutor', unavailable: ['video'] });
  assert.ok(report.deletion.contents.some(({ name }) => name === 'Test shot'));
  await assert.rejects(removeTestProject(options), { code: 'consent.required' });
  assert.equal(studio.count('delete_project_api_projects__project_id__delete'), 0);
  await saveConsent({ offerId: report.deletion.offerId, words: 'Delete these contents' }, options.directory);
  await client.request('/api/shots/', { method: 'POST', body: { project_id: project.id, name: 'My addition' } });
  await assert.rejects(removeTestProject(options), { code: 'project.changed' });
  assert.equal(studio.count('delete_project_api_projects__project_id__delete'), 0);
  const second = await finish(options);
  assert.ok(second.deletion.contents.some(({ name }) => name === 'My addition'));
  await saveConsent({ offerId: second.deletion.offerId, words: 'Delete the test and my addition' }, options.directory);
  assert.equal((await removeTestProject(options)).deleted, true);
  assert.equal(studio.count('delete_project_api_projects__project_id__delete'), 1);
  const record = rules.readRecord(options.directory);
  assert.equal(record.testProject, undefined);
  assert.equal(record.models.image.confirmation.provenBy, 'tool');
});

test('a recycled project identity is preserved and missing studio still gives a final report', async (t) => {
  const { finish, removeTestProject, saveConsent } = app();
  const { studio, project, options } = await fixture(t, ['image', 'video']);
  const report = await finish(options);
  assert.equal(report.complete, true);
  await saveConsent({ offerId: report.deletion.offerId, words: 'Delete' }, options.directory);
  studio.projects.get(project.id).created_at = '2000-01-01T00:00:00Z';
  await assert.rejects(removeTestProject(options), { code: 'project.changed' });
  assert.equal(studio.count('delete_project_api_projects__project_id__delete'), 0);
  const offline = await finish({ ...options, studio: { origin: 'http://127.0.0.1:1' } });
  assert.equal(offline.deletionReason, 'studio_unavailable');
  assert.equal(offline.complete, true);
});

test('an already missing project is cleared without deleting anything', async (t) => {
  const { removeTestProject } = app();
  const { studio, project, options } = await fixture(t, []);
  studio.projects.delete(project.id);
  assert.deepEqual(await removeTestProject(options), { deleted: false, alreadyGone: true });
  assert.equal(rules.readRecord(options.directory).testProject, undefined);
});

test('a project that cannot be listed safely is told apart from a silent studio', async (t) => {
  const { finish } = app();
  const { studio, project, options } = await fixture(t, ['image']);
  const root = await fs.realpath(await fs.mkdtemp(join(tmpdir(), 'aimovie-finish-')));
  const previous = process.env.AIMOVIE_ROOT;
  process.env.AIMOVIE_ROOT = root;
  t.after(async () => {
    if (previous === undefined) delete process.env.AIMOVIE_ROOT;
    else process.env.AIMOVIE_ROOT = previous;
    await fs.rm(root, { recursive: true, force: true });
  });
  const folder = join(root, 'backend/assets', project.id);
  await fs.mkdir(folder, { recursive: true });
  await fs.writeFile(join(folder, 'project.json'), '{}');
  const real = { ...options, projectFiles: undefined };
  assert.ok((await finish(real)).deletion.offerId);

  await fs.symlink(tmpdir(), join(folder, 'elsewhere'), 'junction');
  const linked = await finish(real);
  assert.equal(linked.deletion, null);
  assert.equal(linked.deletionReason, 'contents_unreadable');
  assert.equal(linked.models.image.confirmed, true);

  const list = 'list_shots_api_shots__project_id__get';
  studio.respond(list, () => { throw new Error('broken'); });
  assert.equal((await finish(options)).deletionReason, 'contents_unreadable');
  assert.ok(studio.count(list) > 0);
  assert.equal((await finish({ ...options, studio: { origin: 'http://127.0.0.1:1' } })).deletionReason, 'studio_unavailable');

  studio.projects.delete(project.id);
  const gone = await finish(options);
  assert.equal(gone.deletion, null);
  assert.equal(gone.deletionReason, undefined);
});
