const assert = require('node:assert/strict');
const test = require('node:test');
const { filmPlan, flowJournal, journalWorkspace, legacyJournal, planStep } = require('./helpers/journals.cjs');
const { passedRecord } = require('./helpers/setup-records.cjs');

const call = async (env, command, input) => env.run([command], input).result;

test('drafts persist separately and approval assigns IDs, follows dependencies, and computes stages', async (t) => {
  const env = await journalWorkspace(t, { catalogue: true });
  await env.setup(passedRecord());
  const { key } = flowJournal();
  await env.fixture(flowJournal({ plan: undefined }));
  const proposed = await call(env, 'draft', {
    key, revision: 1, note: 'First plan', models: { image: 'z_image', video: 'ltx_video_2_3' },
    scenes: [{ id: 'forest', name: 'Forest' }], steps: [planStep('scene'), planStep('frame', ['scene'], { stage: '3' })],
  });
  assert.equal(proposed.code, 0, proposed.stderr);
  const { ids } = proposed.value;
  assert.match(ids.scene, /^step-[a-f\d-]{36}$/);
  const waiting = (await env.run(['read', key]).result).value;
  assert.equal(waiting.plan, undefined);
  assert.deepEqual(waiting.draftPlan.steps[1].dependsOn, [ids.scene]);
  const approved = await call(env, 'approve', { key, revision: 2, words: 'Go ahead' });
  assert.equal(approved.value.next.id, ids.scene);
  const journal = (await env.run(['read', key]).result).value;
  assert.equal(journal.draftPlan, undefined);
  assert.deepEqual(journal.stages, { 1: 'pending', 2: 'skipped', 3: 'pending', 4: 'skipped', 5: 'skipped' });
  assert.equal(journal.plan.approval.words, 'Go ahead');
});

test('faulty drafts name criteria, missing dependencies, self-dependencies, cycles and order', async (t) => {
  const env = await journalWorkspace(t);
  const journal = legacyJournal();
  const file = await env.fixture(journal);
  const original = await env.readFile(file, 'utf8');
  for (const [fault, steps] of [
    ['missing_criterion', [planStep('a', [], { criterion: null })]],
    ['missing_dependency', [planStep('a', ['missing'])]],
    ['self_dependency', [planStep('a', ['a'])]],
    ['circular_dependency', [planStep('a', ['c']), planStep('b', ['a']), planStep('c', ['b'])]],
    ['wrong_order', [planStep('a', ['b']), planStep('b')]],
  ]) {
    const reply = await call(env, 'draft', { key: journal.key, revision: 1, note: 'Faulty', steps });
    assert.equal(reply.code, 2, reply.stderr);
    const failure = JSON.parse(reply.stderr);
    assert.equal(failure.code, 'plan.invalid');
    assert.ok(failure.details.faults.some(({ reason }) => reason === fault), fault);
    assert.equal(await env.readFile(file, 'utf8'), original);
  }
});

test('plan changes retain live progress and refuse to drop a reserved step', async (t) => {
  const env = await journalWorkspace(t, { catalogue: true });
  const ids = Array.from({ length: 7 }, (_, index) => 'step-00000000-0000-4000-8000-' + String(index).padStart(12, '0'));
  const [blocked, active, done, skipped, recheck, unknown, todo] = ids;
  await env.setup(passedRecord());
  const base = flowJournal({
    plan: {
      ...filmPlan(), approval: { at: '2026-01-01', words: 'Go ahead' },
      steps: ['blocked', 'in_progress', 'done', 'skipped', 'needs_recheck', 'unknown_result', 'todo'].map((status, i) =>
        planStep(ids[i], [], { status, ...(status === 'done' ? { links: { shotId: 'shot' } } : {}) })),
    },
    reservations: [{
      id: 'reservation-00000000-0000-4000-8000-000000000000', stepId: active,
      session: 'test', operation: 'generate_shot_video', startedAt: '2026-01-01',
      objects: [{ type: 'shot', id: 'opening' }],
    }],
  });
  await env.fixture(base);
  const definition = (entry) => planStep(entry.id, entry.dependsOn, { criterion: entry.criterion });
  const previous = base.plan.steps.map(definition);
  const common = { key: base.key, revision: 1, note: 'New order' };
  const first = await call(env, 'draft', { ...common, steps: previous.filter((step) => step.id !== active) });
  assert.equal(first.code, 0, first.stderr);
  const refusal = await call(env, 'approve', { key: base.key, revision: 2, words: 'Approved' });
  assert.equal(JSON.parse(refusal.stderr).code, 'plan.step_reserved');
  const order = [unknown, blocked, active, done, skipped, recheck, todo];
  const second = await call(env, 'draft', { ...common, revision: 2, steps: order.map((id) => previous.find((step) => step.id === id)) });
  assert.equal(second.code, 0, second.stderr);
  const approved = await call(env, 'approve', { key: base.key, revision: 3, words: 'Approved' });
  assert.equal(approved.value.next.id, unknown);
  const journal = (await env.run(['read', base.key]).result).value;
  assert.deepEqual(journal.plan.steps.map(({ id }) => id), order);
  assert.deepEqual(journal.plan.steps[3].links, { shotId: 'shot' });
  assert.equal(journal.plan.steps[3].status, 'done');
  assert.ok(journal.history.find((event) => event.operation === 'draft' && event.previousDraft));
  const last = await call(env, 'draft', { ...common, revision: 4, steps: previous });
  assert.equal(last.code, 0, last.stderr);
  const rejected = await call(env, 'reject', { key: base.key, revision: 5, words: 'Keep the order' });
  assert.equal(rejected.value.next.id, unknown);
  const result = (await env.run(['read', base.key]).result).value;
  assert.equal(result.draftPlan, undefined);
  assert.equal(result.history.at(-1).operation, 'reject');
});

test('revising a draft keeps the progress of its steps', async (t) => {
  const env = await journalWorkspace(t);
  const [done, blocked, changed] = ['a', 'b', 'c'].map((digit) => 'step-00000000-0000-4000-8000-' + digit.repeat(12));
  const at = '2026-01-01';
  const proof = { links: { shotId: 'shot' }, fingerprint: { at, result: { shot: 'one' }, inputs: {} } };
  const { key } = legacyJournal();
  await env.fixture(legacyJournal({ key, draftPlan: { proposedAt: at, note: 'First', steps: [
    planStep(done, [], { status: 'done', confirmation: { at, words: 'Good' }, ...proof }),
    planStep(blocked, [done], { status: 'blocked', obstacle: { text: 'No lamp', at } }),
    planStep(changed, [], { status: 'done', ...proof }),
  ] } }));
  const revised = await call(env, 'draft', { key, revision: 1, note: 'Second', steps: [
    planStep(done, [], { action: 'New words', notes: 'Keep the fog' }), planStep(blocked, [done]),
    planStep(changed, [], { criterion: { text: 'The scene is saved', check: 'scene_saved' } }), planStep('new', [blocked]),
  ] });
  assert.equal(revised.code, 0, revised.stderr);
  const { draftPlan } = (await env.run(['read', key]).result).value;
  assert.deepEqual(draftPlan.steps.map(({ status }) => status), ['done', 'blocked', 'needs_recheck', 'todo']);
  assert.deepEqual(draftPlan.steps[0], planStep(done, [], { action: 'New words', notes: 'Keep the fog', status: 'done',
    confirmation: { at, words: 'Good' }, ...proof }));
  assert.equal(draftPlan.steps[1].obstacle.text, 'No lamp');
});
