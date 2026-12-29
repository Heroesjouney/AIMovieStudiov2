const assert = require('node:assert/strict');
const test = require('node:test');
const { journalWorkspace, legacyJournal, planStep } = require('./helpers/journals.cjs');

const ids = ['a', 'b', 'c'].map((id) => 'step-00000000-0000-4000-8000-' + id.repeat(12));
const [first, second, exported] = ids;
const approved = (steps, overrides = {}) => legacyJournal({
  plan: { approval: { at: '2026-01-01', words: 'Approved' }, steps },
  ...overrides,
});
const errorCode = ({ stderr }) => JSON.parse(stderr.trim().split('\n').at(-1)).code;
const call = (env, action, input) => env.run([action], input).result;

test('obstacles, skips and reservations determine which step can be advanced', async (t) => {
  const env = await journalWorkspace(t);
  const journal = approved([
    planStep(first, [], { status: 'todo' }),
    planStep(second, [first], { status: 'todo' }),
  ], { reservations: [{
      id: 'reservation-00000000-0000-4000-8000-000000000000', stepId: second,
      session: 'test', operation: 'generate_shot_video', startedAt: '2026-01-01',
      objects: [{ type: 'shot', id: 'opening' }],
    }] });
  await env.fixture(journal);
  const input = { key: journal.key, revision: 1, stepId: first };
  const blocked = await call(env, 'step', { ...input, obstacle: { text: 'Waiting for the frame' } });
  assert.equal(blocked.code, 0, blocked.stderr);
  assert.equal(blocked.value.step.status, 'blocked');
  assert.equal(blocked.value.next, null);
  const open = await call(env, 'step', { ...input, revision: 2, obstacle: null });
  assert.equal(open.value.next.id, first);
  for (const change of [{ skip: { reason: 'Cut from the film' } }, { status: 'done' }, { status: 'unknown_result' }]) {
    assert.equal(errorCode(await call(env, 'step', { ...input, revision: 3, ...change })),
      change.skip ? 'input.invalid' : 'step.invalid_change');
  }
  assert.equal(errorCode(await call(env, 'step', { ...input, revision: 3, stepId: second, status: 'in_progress' })),
    'step.invalid_change');
  const skipped = await call(env, 'step', { ...input, revision: 3, skip: { reason: 'Cut from the film', words: 'Skip it' } });
  assert.equal(skipped.value.step.skip.words, 'Skip it');
  assert.equal(skipped.value.next.id, second);
});

test('one approval records multiple takes, preserves selection, and never closes the step', async (t) => {
  const env = await journalWorkspace(t);
  const journal = approved([
    planStep(first, [], {
      status: 'needs_recheck', links: { shotId: 'shot', takeId: 'take-2' },
      criterion: { text: 'The selected take is approved', check: 'take_approved' },
    }),
    planStep(exported, [first], {
      status: 'todo', criterion: { text: 'Export matches', check: 'export_matches' },
    }),
  ], { shots: [{ id: 'shot', stage: '4', status: 'active', selectedTakeId: 'take-1' }] });
  await env.fixture(journal);
  const key = journal.key;
  const result = await call(env, 'approve-takes', {
    key, revision: 1, words: 'Both work',
    takes: [{ shotId: 'shot', takeId: 'take-1' }, { shotId: 'shot', takeId: 'take-2' }],
  });
  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(result.value.confirm, [first]);
  const blockedSave = (changes) => call(env, 'save', { key, revision: 2, source: 'user', note: 'Change', changes });
  assert.equal(errorCode(await blockedSave({ shots: [{ id: 'shot', approvedTakes: [] }] })), 'journal.field_protected');
  assert.equal(errorCode(await blockedSave({ stages: { 1: 'done' }, next: '' })), 'journal.field_protected');
  const accepted = await call(env, 'accept-losses', {
    key, revision: 2, stepId: exported, words: 'Accept the gap', losses: [{ kind: 'gap', detail: 'At 2s' }],
  });
  assert.deepEqual(accepted.value, { key, revision: 3 });
  const current = (await env.run(['read', key]).result).value;
  assert.equal(current.shots[0].selectedTakeId, 'take-1');
  assert.deepEqual(current.shots[0].approvedTakes.map(({ takeId }) => takeId), ['take-1', 'take-2']);
  assert.equal(current.plan.steps[0].status, 'needs_recheck');
  assert.equal(current.plan.steps[1].acceptedLosses[0].detail, 'At 2s');
  assert.equal(current.history.filter(({ operation }) => operation === 'approve-takes').length, 1);
});

test('a legacy film can still set its manual stage and record export losses in history', async (t) => {
  const env = await journalWorkspace(t);
  const journal = legacyJournal();
  await env.fixture(journal);
  const key = journal.key;
  const saved = await call(env, 'save', {
    key, revision: 1, source: 'local', note: 'Contact sheet', changes: { stages: { 1: 'done' } },
  });
  assert.equal(saved.code, 0, saved.stderr);
  const result = await call(env, 'accept-losses', {
    key, revision: 2, stepId: null, words: 'Keep the draft', losses: [{ kind: 'other', detail: 'Draft quality' }],
  });
  assert.equal(result.code, 0, result.stderr);
  const current = (await env.run(['read', key]).result).value;
  assert.equal(current.stages[1], 'done');
  assert.equal(current.history.at(-1).losses[0].detail, 'Draft quality');
});

for (const withPlan of [false, true]) {
  test('approving a take names its step in a draft ' + (withPlan ? 'beside an approved plan' : 'of an older journal'), async (t) => {
    const env = await journalWorkspace(t);
    const waiting = planStep(first, [], { status: 'needs_recheck', stage: '3', links: { shotId: 'shot', takeId: 'take-1' },
      criterion: { text: 'The take is approved', check: 'take_approved' } });
    const draftPlan = { steps: [waiting], proposedAt: '2026-01-01', note: 'Proposal' };
    const journal = withPlan ? approved([planStep(second, [], { status: 'todo' })], { draftPlan }) : legacyJournal({ draftPlan });
    await env.fixture(journal);
    const result = await call(env, 'approve-takes', { key: journal.key, revision: 1, words: 'Good',
      takes: [{ shotId: 'shot', takeId: 'take-1' }] });
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(result.value.confirm, [first]);
  });
}
