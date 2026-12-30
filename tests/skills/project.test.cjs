const assert = require('node:assert/strict');
const { rm, writeFile } = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');
const { flowFilm, localFilm, project } = require('./helpers/film.cjs');
const { flowJournal, planSceneId, projectKey } = require('./helpers/journals.cjs');
const { passedRecord, setupRecord, skippedRecord } = require('./helpers/setup-records.cjs');

const operation = 'create_project_api_projects__post';
const input = { project_id: undefined, name: 'Night Forest', description: 'A fox crosses a river at night' };
const words = 'Yes, make a new project for it';

async function studio(t, record = passedRecord()) {
  const film = await localFilm(t, { journal: null });
  film.fake.projects.clear();
  const setup = path.join(film.fake.progressDir, 'setup.json');
  await (record ? writeFile(setup, JSON.stringify(record)) : rm(setup));
  const films = async () => {
    const reply = await film.fake.run(path.join(__dirname, '../../.agents/skills/aimovie-cli/scripts/studio.cjs'), ['films']);
    return JSON.parse(reply.stdout).films;
  };
  return { ...film, films, created: () => film.fake.count(operation) };
}

async function goneFilm(t, options) {
  const film = await flowFilm(t, options);
  film.fake.projects.clear();
  const { revision } = await film.read();
  return { ...film, again: { project_id: undefined, key: film.key, revision, words } };
}

test('a new film gets its project, journal, and place in the flow together', async (t) => {
  for (const record of [passedRecord(), skippedRecord()]) {
    const { ok, films, fake, created } = await studio(t, record);
    const made = await ok(['project'], input);
    const key = projectKey('night-forest');
    assert.deepEqual(made, { key, revision: 1, projectId: 'night-forest', name: 'Night Forest',
      folder: path.join(fake.progressDir, key), linked: false, finished: [{ flowStep: 3, scene: null }],
      position: { flowStep: 4, scene: null, needs: [{ reason: 'idea_not_approved' }] },
      nextMove: { flowStep: 4, scene: null, skill: 'aimovie-guide', reason: 'idea_not_approved', ask: 'decide' } });
    assert.equal(fake.projects.get('night-forest').description, input.description);
    assert.equal(created(), 1);
    assert.deepEqual((await films()).map((film) => [film.key, film.state]), [[key, 'in_flow']]);
    const review = await ok(['review'], { project_id: 'night-forest' });
    assert.deepEqual([review.state, review.position.flowStep], ['in_flow', 4]);
  }
});

test('nothing is made before the studio check is settled', async (t) => {
  for (const record of [null, setupRecord()]) {
    const { fails, created, films } = await studio(t, record);
    const { flowStep, missing, position } = await fails('flow.step_missing', ['project'], input);
    assert.equal(flowStep, 3);
    assert.deepEqual(missing.map((entry) => [entry.flowStep, entry.canSkip, entry.extents]), [[2, true, ['computer']]]);
    assert.equal(position.flowStep, 2);
    assert.equal(created(), 0);
    assert.deepEqual(await films(), []);
  }
});

test('a film may have any name that no other film has', async (t) => {
  const { fake, ok, fails, films } = await studio(t);
  fake.projects.set('untitled', { ...project, id: 'untitled', name: 'Ліс' });
  const made = await ok(['project'], { ...input, name: 'Річка' });
  assert.deepEqual([made.name, made.projectId], ['Річка', 'untitled_2']);
  const before = await films();
  for (const name of ['Річка', ' ліс ']) {
    const { exitCode, project_id: id, existing_name: taken } = await fails('project.identity_conflict', ['project'], { ...input, name });
    assert.deepEqual([exitCode, id, taken], name === 'Річка' ? [2, 'untitled_2', 'Річка'] : [2, 'untitled', 'Ліс']);
  }
  assert.deepEqual(await films(), before);
  assert.equal(fake.projects.size, 2);
});

test('a silent studio records nothing', async (t) => {
  const { fails, films } = await studio(t);
  assert.equal((await fails('studio.unavailable', ['project'], input, ['--base', 'http://127.0.0.1:1'])).exitCode, 1);
  assert.deepEqual(await films(), []);
});

test('a lost answer is reported as unknown and never sent again', async (t) => {
  for (const answer of [() => { throw new Error('lost'); }, () => Buffer.from('{"id":'), () => ({})]) {
    const { fake, fails, films, created } = await studio(t);
    fake.respond(operation, () => {
      fake.projects.set('night-forest', { ...project, id: 'night-forest', name: 'Night Forest' });
      return answer();
    });
    assert.equal((await fails('project.unknown_result', ['project'], input)).exitCode, 3);
    assert.equal(created(), 1);
    assert.deepEqual((await films()).map(({ key, state }) => [key, state]), [[null, 'started_earlier']]);
  }
});

test('a project that the studio refuses was not made', async (t) => {
  const { fake, fails } = await studio(t);
  fake.respond(operation, () => { throw Object.assign(new Error('Bad name'), { status: 422 }); });
  assert.equal((await fails('studio.request_failed', ['project'], input)).status, 422);
});

test('a project without a saved journal opens as a film started earlier', async (t) => {
  const { fake, fails, films } = await studio(t);
  await writeFile(path.join(fake.progressDir, '.write.lock'), JSON.stringify({ pid: process.pid }));
  const details = await fails('journal.not_recorded', ['project'], input);
  assert.deepEqual([details.exitCode, details.project.projectId, details.reason], [1, 'night-forest', 'journal.locked']);
  assert.deepEqual((await films()).map(({ key, projectId, state }) => [key, projectId, state]),
    [[null, 'night-forest', 'started_earlier']]);
});

test('a deleted project is replaced, and the film keeps its key, folder, plan, and history', async (t) => {
  const done = { status: 'done', links: { sceneId: 's1' } };
  const { plan } = flowJournal();
  const film = await goneFilm(t, { journal: { plan: { ...plan, steps: [{ ...plan.steps[0], ...done }],
    scenes: [{ ...plan.scenes[0], sceneId: 's1' }] } } });
  const before = await film.read();
  const made = await film.ok(['project'], film.again);
  const id = 'night-forest';
  assert.deepEqual([made.key, made.projectId, made.name, made.linked], [film.key, id, 'Night Forest', true]);
  assert.equal(made.folder, path.join(film.fake.progressDir, film.key));
  assert.deepEqual(made.finished, [{ flowStep: 3, scene: null }]);
  assert.deepEqual([made.position.flowStep, made.position.scene.planSceneId], [6, planSceneId(1)]);
  const after = await film.read();
  assert.equal(after.projectId, id);
  assert.equal(after.identityLink.words, words);
  assert.deepEqual(after.plan.scenes, before.plan.scenes);
  assert.equal(after.plan.steps[0].status, 'needs_recheck');
  assert.deepEqual(after.history.slice(0, before.history.length), before.history);
  const entry = after.history.at(-1);
  assert.deepEqual([entry.flowStep, entry.words], [3, words]);
  const review = await film.review({ project_id: id });
  assert.equal(review.state, 'in_flow');
  assert.deepEqual(review.lost.map(({ object }) => object), [{ type: 'scene', id: 's1' }]);
});

test('reading a deleted film leaves nothing that keeps it from getting a new project', async (t) => {
  const film = await goneFilm(t);
  for (const command of [['call', 'list_scenes'], ['call', 'list_images'], ['overview']]) {
    assert.deepEqual((await film.fails('flow.step_missing', command)).missing.map(({ needs }) => needs), [[{ reason: 'project_gone' }]]);
  }
  await film.fails('studio.request_failed', ['call', 'list_scenes'], { project_id: 'mistyped' });
  assert.equal(film.fake.projects.size, 0);
});

test('an empty folder that the studio window made for a deleted film does not stand for its project', async (t) => {
  const film = await goneFilm(t);
  film.fake.projects.set(project.id, { id: project.id, name: project.id });
  for (const map of [film.fake.scenes, film.fake.shots, film.fake.assets]) map.delete(project.id);
  film.fake.media.clear();
  const { stdout } = await film.fake.run(path.join(__dirname, '../../.agents/skills/aimovie-cli/scripts/studio.cjs'), ['films']);
  assert.deepEqual(JSON.parse(stdout).films.map(({ key, state }) => [key, state]), [[film.key, 'project_gone']]);
  assert.equal((await film.review()).state, 'project_gone');
  const made = await film.ok(['project'], { ...film.again, name: 'Forest' });
  assert.deepEqual([made.linked, made.projectId], [true, 'forest']);
  assert.ok(film.fake.projects.get('forest').created_at);
});

test('a folder without a project file that still holds work is never replaced', async (t) => {
  const film = await goneFilm(t);
  film.fake.projects.set(project.id, { id: project.id, name: project.id });
  await film.fails('project.identity_conflict', ['project'], film.again);
  assert.ok(film.fake.scenes.get(project.id).size);
  assert.equal(film.fake.count(operation), 0);
});

test('work in a film whose project was deleted names the project step', async (t) => {
  const film = await goneFilm(t);
  for (const [flowStep, ...request] of [[6, ['call', 'create_scene'], { body: { name: 'Lake' } }],
    [8, ['job', 'generate_shot_frame'], { body: { shot_id: 's1-1', prompt: 'A fox' } }],
    [3, ['export', 'check']]]) {
    const details = await film.fails('flow.step_missing', ...request);
    assert.deepEqual([details.flowStep, details.missing.map((step) => step.flowStep), details.nextMove.reason, details.exitCode],
      [flowStep, [3], 'project_gone', 2], request[0].join(' '));
    assert.equal(details.key, film.key);
  }
  assert.equal(film.fake.projects.size, 0);
});

test('a film whose project still exists gets no second one', async (t) => {
  const film = await goneFilm(t);
  film.fake.projects.set(project.id, { ...project });
  const { key, projectId } = await film.fails('project.identity_conflict', ['project'], film.again);
  assert.deepEqual([key, projectId], [film.key, 'forest']);
  // A different project has taken the ID meanwhile, so the film's own one is gone.
  film.fake.projects.set(project.id, { ...project, created_at: '2027-01-01T00:00:00Z' });
  assert.equal((await film.ok(['project'], film.again)).linked, true);
  assert.equal(film.fake.count(operation), 1);
});

test('a new project for a film needs its revision and the words of the director', async (t) => {
  const film = await goneFilm(t);
  await film.fails('journal.stale_revision', ['project'], { ...film.again, revision: 0 });
  await film.fails('input.invalid', ['project'], { ...film.again, words: ' ' });
  await film.fails('input.invalid', ['project'], { ...input, words });
  await film.fails('input.invalid', ['project'], { project_id: undefined });
  await film.fails('input.invalid', ['project'], { ...film.again, project_id: 'forest' });
  assert.equal(film.fake.count(operation), 0);
});

test('a new film with the name of a saved one is made and returned with the question which film it is', async (t) => {
  const film = await goneFilm(t);
  const before = await film.read();
  const made = await film.ok(['project'], input);
  assert.deepEqual([made.key, made.revision, made.folder, made.position], [null, null, null, null]);
  assert.equal(made.projectId, 'night-forest');
  assert.equal(made.identity.code, 'project.identity_mismatch');
  assert.deepEqual(made.identity.candidates.map(({ key }) => key), [film.key]);
  assert.equal(made.identity.project.projectId, 'night-forest');
  assert.deepEqual(await film.read(), before);
  const { projectId, createdAt, name } = made.identity.project;
  const { key } = film.write('other-film', { projectId, createdAt, name, revision: 0, otherKey: film.key, words: 'A new film' });
  assert.equal(key, projectKey('night-forest'));
});

test('create_project is pointed to the project command', async (t) => {
  const { fails, created } = await studio(t);
  const { useInstead } = await fails('operation.unclassified', ['call', 'create_project'], { project_id: undefined, body: { name: 'Forest' } });
  assert.equal(useInstead, 'project');
  assert.equal(created(), 0);
});
