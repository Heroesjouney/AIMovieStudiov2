const assert = require('node:assert/strict');
const { readdirSync, readFileSync, writeFileSync } = require('node:fs');
const { writeFile } = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');
const { flowFilm } = require('./helpers/film.cjs');
const { filmPlan, planReferenceId, planSceneId } = require('./helpers/journals.cjs');

const changes = ({ fake }) => fake.requests.filter(({ method }) => !['GET', 'HEAD'].includes(method)).length;
const scene = (name, options) => [['call', 'create_scene'], { body: { name, ...options } }];
const links = async (film) => (await film.read()).plan.scenes.map(({ sceneId = null }) => sceneId);
const inWindow = (film, id, name) => film.fake.scenes.get('forest').set(id, { id, project_id: 'forest', name, reference_assets: [], defaults: {} });

// A film with an approved plan and nothing in the studio yet. The plan names the given scenes and references.
function planned(t, names = ['Forest', 'River'], references = ['Fox']) {
  return flowFilm(t, { upTo: 5, journal: { plan: filmPlan({
    references: references.map((name, index) => ({ id: planReferenceId(index + 1), name, type: 'character' })),
    scenes: names.map((name, index) => ({ id: planSceneId(index + 1), name, references: [] })),
  }) } });
}

test('a saved scene is tied to the only plan scene with its name', async (t) => {
  const film = await planned(t);
  const made = await film.ok(...scene('River'));
  assert.equal(made.planScene, planSceneId(2));
  assert.deepEqual(await links(film), [null, made.result.id]);
  assert.deepEqual(made.finished, [{ flowStep: 6, scene: { planSceneId: planSceneId(2), sceneId: made.result.id, name: 'River' } }]);
  const other = await film.ok(...scene('river'));
  assert.equal(other.planScene, null, 'the name must be exactly the same');
  const again = await film.ok(...scene('River'));
  assert.equal(again.planScene, null, 'the entry is taken');
  assert.deepEqual(await links(film), [null, made.result.id]);
});

test('two plan scenes with one name are told apart before anything is saved', async (t) => {
  const film = await planned(t, ['River', 'River']);
  const { candidates, exitCode } = await film.fails('plan.ambiguous_match', ...scene('River'));
  assert.deepEqual([candidates, exitCode], [[1, 2].map((number) => ({ id: planSceneId(number), name: 'River' })), 2]);
  assert.equal(changes(film), 0);
  const named = await film.ok(...scene('Night river'), ['--plan-scene', planSceneId(2)]);
  assert.equal(named.planScene, planSceneId(2));
  const last = await film.ok(...scene('River'));
  assert.equal(last.planScene, planSceneId(1));
});

test('a plan entry named by hand must exist and be free', async (t) => {
  const film = await planned(t);
  const first = await film.ok(...scene('Forest'));
  const before = changes(film);
  const taken = await film.fails('plan.match_refused', ...scene('Woods'), ['--plan-scene', planSceneId(1)]);
  assert.equal(taken.reason, 'already_linked');
  const unknown = await film.fails('plan.match_refused', ...scene('Woods'), ['--plan-scene', planSceneId(9)]);
  assert.equal(unknown.reason, 'not_in_plan');
  await film.fails('input.invalid', ['call', 'update_scene'], { path: { scene_id: first.result.id }, body: { name: 'Woods' } },
    ['--plan-scene', planSceneId(2)]);
  assert.equal(changes(film), before);
});

test('a scene kept outside the plan stays outside, also in later reviews', async (t) => {
  const film = await planned(t);
  const made = await film.ok(...scene('River'), ['--plan-scene', 'none']);
  assert.equal(made.planScene, null);
  assert.deepEqual((await film.review()).outsidePlan.map(({ sceneId }) => sceneId), [made.result.id]);
  assert.deepEqual(await links(film), [null, null]);
});

test('a new scene outside the plan cannot bring references with it', async (t) => {
  const film = await planned(t);
  for (const extra of [{ reference_assets: [{ asset_id: 'fox' }] }, { defaults: { location_id: 'fox' } }]) {
    assert.deepEqual((await film.fails('plan.scene_outside', ...scene('Lake', extra))).scene, { name: 'Lake' });
  }
  assert.equal(changes(film), 0);
  await film.ok(...scene('Lake'));
});

test('a deleted scene that is made again takes over the link', async (t) => {
  const film = await flowFilm(t, { upTo: 7 });
  film.fake.scenes.get('forest').delete('s2');
  const made = await film.ok(...scene('River'));
  assert.equal(made.planScene, planSceneId(2));
  assert.deepEqual(await links(film), ['s1', made.result.id]);
});

test('library items are tied to the references of the plan', async (t) => {
  const film = await planned(t, ['Forest'], ['Fox', 'Lamp', 'Boat']);
  inWindow(film, 's1', 'Forest');
  const file = path.join(film.fake.progressDir, 'fox.png');
  await writeFile(file, 'fox');
  const uploaded = await film.ok(['call', 'upload_asset'], { form: { file, asset_type: 'character', name: 'Fox' } });
  assert.deepEqual([uploaded.planReference, uploaded.usedAtStep], [planReferenceId(1), 7]);
  const lamp = await film.ok(['call', 'create_asset'], { body: { project_id: 'forest', name: 'Old lamp', type: 'prop' } },
    ['--plan-reference', planReferenceId(2)]);
  assert.equal(lamp.planReference, planReferenceId(2));
  film.fake.scriptJob([{ status: 'completed', image_urls: ['/assets/forest/images/new.png'] }]);
  film.fake.media.set('/assets/forest/images/new.png', Buffer.from('boat'));
  const started = await film.ok(['job', 'generate_image'], { query: { prompt: 'A boat' }, save: { name: 'Blue boat', asset_type: 'prop' } },
    ['--submit-only', '--plan-reference', planReferenceId(3)]);
  const drawn = await film.ok(['resume'], { reservation_id: started.reservation.id });
  assert.equal(drawn.planReference, planReferenceId(3));
  assert.deepEqual((await film.read()).plan.references.map(({ assetId }) => assetId), [uploaded.result.id, lamp.result.id, drawn.result[0].id]);
});

test('an imported screenplay is matched scene by scene', async (t) => {
  const film = await planned(t, ['Forest', 'River', 'River']);
  film.fake.respond('import_screenplay_api_screenplay_import_post', () => {
    for (const [id, name] of [['a', 'Forest'], ['b', 'River'], ['c', 'Lake']]) inWindow(film, id, name);
    return { status: 'ok', project_id: 'forest', scenes_created: 3, scene_ids: ['a', 'b', 'c'] };
  });
  const made = await film.ok(['call', 'import_screenplay'], { body: { project_id: 'forest', text: 'INT. FOREST' } });
  assert.deepEqual(made.unmatched, [{ type: 'scene', id: 'b', name: 'River',
    candidates: [2, 3].map((number) => ({ id: planSceneId(number), name: 'River' })) }]);
  assert.deepEqual(await links(film), ['a', null, null]);
  assert.equal(made.revision, (await film.read()).revision, 'the next command can use this revision');
  assert.deepEqual((await film.review()).outsidePlan.map(({ sceneId }) => sceneId), ['b', 'c']);
});

test('a finished import succeeds although another session writes the journal meanwhile', async (t) => {
  for (const writes of [1, 9]) {
    const film = await planned(t, ['Forest', 'River', 'Lake', 'Hill']);
    let left = 0;
    const folder = path.join(film.fake.progressDir, film.key);
    const saved = (change) => {
      const file = path.join(folder, readdirSync(folder).find((name) => name.endsWith('.json')));
      const data = JSON.parse(readFileSync(file, 'utf8'));
      if (change) writeFileSync(file, JSON.stringify({ ...data, ...change }));
      return data;
    };
    film.fake.respond('list_scenes_api_scenes__project_id__get', () => {
      if (left-- > 0) saved({ revision: saved().revision + 1 });
      return [...film.fake.scenes.get('forest').values()];
    });
    film.fake.respond('import_screenplay_api_screenplay_import_post', () => {
      for (const [id, name] of [['a', 'Forest'], ['b', 'River']]) inWindow(film, id, name);
      left = writes;
      return { status: 'ok', project_id: 'forest', scenes_created: 2, scene_ids: ['a', 'b'] };
    });
    const made = await film.ok(['call', 'import_screenplay'], { body: { project_id: 'forest', text: 'INT. FOREST' } });
    assert.equal(made.revision, saved().revision, 'the next command can use this revision');
    left = 0;
    await film.review();
    assert.deepEqual(await links(film), ['a', 'b', null, null], 'the review sets links that the import could not');
  }
});

test('a scene saved in the studio window counts by its result alone', async (t) => {
  const film = await planned(t);
  inWindow(film, 'w1', 'Forest');
  // Work that follows from it does not wait for a review.
  const asked = await film.fails('flow.step_missing', ['clip'], { scene_id: 'w1', body: { prompt: 'Fog' } });
  assert.deepEqual(asked.missing.map(({ flowStep }) => flowStep), [7, 8]);
  const review = await film.review();
  assert.deepEqual([review.scenes[0].sceneId, review.scenes[0].flowStep, review.unmatched, review.outsidePlan], ['w1', 7, [], []]);
  assert.deepEqual(await links(film), ['w1', null]);
  const { revision } = await film.read();
  await film.review();
  assert.equal((await film.read()).revision, revision + 1, 'a second review links nothing');
});

test('several fits by name are listed by the review and settled with match', async (t) => {
  const film = await planned(t, ['River', 'Forest']);
  inWindow(film, 'w1', 'River');
  inWindow(film, 'w2', 'River');
  film.fake.assets.set('forest', new Map([['fox', { id: 'fox', project_id: 'forest', name: 'Red fox', type: 'character' }]]));
  const { unmatched } = await film.review();
  assert.deepEqual(unmatched.map(({ type, id, candidates }) => [type, id, candidates.length]), [['scene', 'w1', 1], ['scene', 'w2', 1]]);
  const matched = await film.ok(['match'], { scenes: [{ plan_scene_id: planSceneId(1), scene_id: 'w2' }],
    references: [{ plan_reference_id: planReferenceId(1), asset_id: 'fox' }] });
  assert.deepEqual(matched.matched, { scenes: [{ planSceneId: planSceneId(1), sceneId: 'w2' }],
    references: [{ planReferenceId: planReferenceId(1), assetId: 'fox' }] });
  assert.deepEqual(matched.finished.map(({ flowStep, scene: { sceneId } }) => [flowStep, sceneId]), [[6, 'w2']]);
  assert.deepEqual([matched.position.flowStep, matched.position.scene.sceneId, matched.nextMove.flowStep], [7, 'w2', 7]);
  assert.equal((await film.read()).plan.references[0].assetId, 'fox');
  assert.equal((await film.read()).history.at(-1).operation, 'match');
});

test('match refuses what is not in the plan, not in the studio, or already linked, and changes nothing', async (t) => {
  const film = await flowFilm(t, { upTo: 7 });
  inWindow(film, 'w1', 'Lake');
  const before = await film.read();
  for (const [reason, input] of [
    ['not_in_plan', { scenes: [{ plan_scene_id: planSceneId(9), scene_id: 'w1' }] }],
    ['not_in_plan', { references: [{ plan_reference_id: planReferenceId(9), asset_id: 'fox' }] }],
    ['not_in_studio', { scenes: [{ plan_scene_id: planSceneId(1), scene_id: 'gone' }] }],
    ['not_in_studio', { references: [{ plan_reference_id: planReferenceId(1), asset_id: 'gone' }] }],
    ['already_linked', { scenes: [{ plan_scene_id: planSceneId(1), scene_id: 'w1' }] }],
  ]) {
    assert.equal((await film.fails('plan.match_refused', ['match'], input)).reason, reason);
  }
  film.fake.scenes.get('forest').delete('s1');
  assert.equal((await film.fails('plan.match_refused', ['match'],
    { scenes: [{ plan_scene_id: planSceneId(1), scene_id: 's2' }] })).reason, 'already_linked');
  await film.fails('input.invalid', ['match'], {});
  assert.deepEqual(await film.read(), before);
  await film.ok(['match'], { scenes: [{ plan_scene_id: planSceneId(1), scene_id: 'w1' }] });
  assert.deepEqual(await links(film), ['w1', 's2']);
});

test('a plan change keeps the approved plan in force and adds the scene that was outside', async (t) => {
  const film = await flowFilm(t, { upTo: 7 });
  const lake = (await film.ok(...scene('Lake'))).result.id;
  const { plan } = await film.read();
  const bare = ({ sceneId, ...row }) => row;
  const step = { id: 'new', stage: '1', action: 'Look', dependsOn: [], criterion: { text: 'Seen', check: 'director_confirmed' } };
  film.write('draft', { key: film.key, revision: (await film.read()).revision, note: 'Add the lake', steps: [step],
    scenes: [...plan.scenes.map(bare), { id: 'lake', name: 'Lake', references: [] }] });
  assert.equal((await film.ok(['call', 'update_scene'], { path: { scene_id: 's1' }, body: { description: 'Fog' } })).outcome, 'done');
  await film.fails('plan.scene_outside', ['shot'], { scene_id: lake, body: { prompt: 'Fog' } });
  await film.writeOnline('approve', { key: film.key, revision: (await film.read()).revision, words: 'Yes, add it' });
  await film.fails('flow.step_missing', ['shot'], { scene_id: lake, body: { prompt: 'Fog' } });
  await film.review();
  assert.deepEqual(await links(film), ['s1', 's2', lake]);
});
