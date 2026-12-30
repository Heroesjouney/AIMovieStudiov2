const assert = require('node:assert/strict');
const { writeFile } = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');
const schema = require('../../.agents/skills/aimovie-cli/references/openapi.json');
const { operationClasses, stepOf } = require('../../.agents/skills/aimovie-cli/scripts/policy.cjs');
const { flowFilm, project } = require('./helpers/film.cjs');
const { setupRecord } = require('./helpers/setup-records.cjs');

// QG-1. The other goals: QG-2 in whole-film.test.cjs, QG-3 in films.test.cjs ("a film with 100 shots…") and
// journal-storage.test.cjs, QG-4 in setup-check.test.cjs.
const operations = Object.entries(schema.paths).flatMap(([url, methods]) => {
  const suffix = url.startsWith('/api/') ? '_api_' + url.split('/')[2] + '_' : url === '/health' ? '_health_get' : '__get';
  return Object.values(methods).map((operation) => ({ ...operation, name: operation.operationId.split(suffix)[0] }));
});
const known = { project_id: 'forest', scene_id: 's1', shot_id: 's1-1', source_shot_id: 's1-1', asset_id: 'fox',
  take_id: 'take-s1-1', filename: 'fox.png', image_url: '/assets/forest/fox.png' };
const changes = ({ fake }) => fake.requests.filter(({ method }) => !['GET', 'HEAD'].includes(method));

// The smallest request that the schema accepts, about things that exist in the film.
function example(schemaPart, name) {
  if (Object.hasOwn(known, name ?? '')) return known[name];
  const part = schemaPart.$ref ? schema.components.schemas[schemaPart.$ref.split('/').at(-1)]
    : schemaPart.anyOf?.[0] ?? schemaPart;
  if (part.enum) return part.enum[0];
  if (part.properties) {
    return Object.fromEntries(Object.entries(part.properties)
      .filter(([field]) => part.required?.includes(field) || Object.hasOwn(known, field))
      .map(([field, value]) => [field, example(value, field)]));
  }
  return { array: [], integer: 1, number: 1, boolean: false, object: {} }[part.type] ?? 'Fog';
}

function requestFor({ operationId, parameters = [], requestBody }, file) {
  const input = { path: {}, query: {} };
  for (const { name, in: place, required, schema: part } of parameters) {
    if (required || Object.hasOwn(known, name)) (input[place] ??= {})[name] = example(part, name);
  }
  const [type, content] = Object.entries(requestBody?.content ?? {})[0] ?? [];
  if (type === 'multipart/form-data') input.form = { ...example(content.schema), file };
  else if (content) input.body = example(content.schema);
  // This one describes its body only as an object.
  if (operationId.startsWith('generate_camera_angles_')) input.body = { shot_id: known.shot_id, angles: ['front'] };
  return input;
}

function commandFor({ name }) {
  if (name === 'render_timeline') return ['export', 'film'];
  return [['generation', 'longTake'].includes(operationClasses[name]) ? 'job' : 'call', name];
}

const flagsFor = ({ name }) => name === 'generate_image' ? ['--for', 'frame', '--scene', 's1']
  : name === 'start_audio_job' ? ['--for', 'sound', '--kind', 'voice'] : [];
// A step for a purpose that is named, as the refused request below does.
const stepFor = ({ name }) => stepOf(name, { purpose: name === 'generate_image' ? 'frame' : 'sound', scene: 's1' });

test('every operation that changes film work has a step', () => {
  for (const { name } of operations) assert.ok(stepFor({ name }), name + ' needs a step in policy.cjs');
});

test('every operation of a later step is refused through the real command, and the studio receives no change', async (t) => {
  // Everything exists in the studio, but the idea and the plan were neither approved nor skipped.
  const film = await flowFilm(t, { journal: { plan: undefined, flow: { idea: undefined } } });
  const file = path.join(film.fake.progressDir, 'lamp.png');
  await writeFile(file, 'lamp');
  // Stored material that nothing uses may be deleted early, so here the edit uses all of it.
  const clips = ['images', 'videos', 'audio', 'audio_references'].map((folder) =>
    ({ id: folder, startTime: 0, sourceUrl: '/assets/forest/' + folder + '/fox.png' }));
  film.fake.timelines.set('forest', { videoTracks: [{ id: 'v', clips }], audioTracks: [] });
  for (const { sourceUrl } of clips) film.fake.media.set(sourceUrl, Buffer.from('used'));
  const saved = await film.read();
  // An editing file waits for a ready scene only, as a draft does (AC-20).
  const later = operations.filter((operation) => stepFor(operation).flowStep > 3 && !/^export_/.test(operation.name));
  assert.ok(later.length > 40);
  for (const operation of later) {
    const [command, name] = commandFor(operation);
    const input = command === 'export' ? {} : requestFor(operation, file);
    const details = await film.fails('flow.step_missing', [command, name], input, flagsFor(operation));
    assert.equal(details.flowStep, stepFor(operation).flowStep, operation.name);
    assert.equal(details.missing[0].flowStep, 4, operation.name);
  }
  assert.deepEqual(changes(film).map(({ operationId }) => operationId), []);
  assert.deepEqual(await film.read(), saved);
});

test('a draft and editing files wait for the first ready scene', async (t) => {
  const film = await flowFilm(t, { upTo: 8 });
  const out = ['--out', path.join(film.fake.progressDir, 'film')];
  for (const [mode, flags] of [['draft', []], ['edl', out], ['xml', out]]) {
    await film.fails('export.nothing_ready', ['export', mode], {}, flags);
  }
  assert.deepEqual(changes(film), []);
});

test('the project itself waits for the studio check, and nothing is stored without a project', async (t) => {
  const waiting = await flowFilm(t, { record: setupRecord() });
  assert.equal((await waiting.fails('flow.step_missing', ['call', 'delete_project'])).missing[0].flowStep, 2);
  assert.equal((await waiting.fails('operation.unclassified', ['call', 'create_project'], { body: { name: 'Lake' } })).useInstead, 'project');
  const film = await flowFilm(t);
  const file = path.join(film.fake.progressDir, 'lamp.png');
  await writeFile(file, 'lamp');
  film.fake.projects.delete(project.id);
  const storing = operations.filter((operation) => stepFor(operation).storing);
  assert.equal(storing.length, 7);
  for (const operation of storing) {
    const reply = await film.run(['call', operation.name], requestFor(operation, file));
    assert.notEqual(reply.code, 0, operation.name);
  }
  assert.deepEqual([...changes(waiting), ...changes(film)], []);
});
