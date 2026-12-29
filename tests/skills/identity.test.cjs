const assert = require('node:assert/strict');
const test = require('node:test');
const { journalWorkspace, legacyJournal, planStep, projectKey } = require('./helpers/journals.cjs');

const date = '2026-12-28T12:00:00Z';
const id = 'step-00000000-0000-4000-8000-000000000001';
const call = (env, action, input) => env.run([action], input).result;

test('linking an older film keeps its folder, history and plan, and reopens done steps', async (t) => {
  const env = await journalWorkspace(t);
  const old = legacyJournal({
    key: projectKey('forest'), projectId: 'forest',
    plan: { approval: { at: date, words: 'Go ahead' }, steps: [planStep(id, [], { status: 'done' })] },
  });
  await env.fixture(old);
  const result = await call(env, 'link-project', {
    key: old.key, revision: 1, projectId: 'forest-copy', createdAt: date, words: 'It is the same film',
  });
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.value.key, old.key);
  assert.deepEqual(result.value.recheck, [id]);
  const linked = (await env.run(['read', old.key]).result).value;
  assert.equal(linked.projectId, 'forest-copy');
  assert.equal(linked.createdAt, date);
  assert.deepEqual(linked.history.slice(0, 1), old.history);
  assert.equal(linked.plan.steps[0].status, 'needs_recheck');
  const another = legacyJournal();
  const before = await env.fixture(another);
  const bytes = await env.readFile(before);
  const conflict = await call(env, 'link-project', {
    key: another.key, revision: 1, projectId: 'forest-copy', createdAt: date, words: 'Link this one too',
  });
  assert.equal(conflict.code, 2, conflict.stderr);
  assert.equal(JSON.parse(conflict.stderr).code, 'project.identity_conflict');
  assert.deepEqual(await env.readFile(before), bytes);
});

test('declaring another film leaves its journal byte-for-byte unchanged and stores one answer', async (t) => {
  const env = await journalWorkspace(t);
  const old = legacyJournal({ key: projectKey('forest'), projectId: 'forest' });
  const other = await env.fixture(old);
  const bytes = await env.readFile(other);
  const first = await call(env, 'other-film', {
    projectId: 'forest', createdAt: date, name: 'Night Forest', revision: 0,
    otherKey: old.key, words: 'This is another Night Forest',
  });
  assert.equal(first.code, 0, first.stderr);
  const { key, revision } = first.value;
  assert.equal(key, projectKey('forest\n' + date));
  const second = await call(env, 'other-film', { key, revision, otherKey: old.key, words: 'Yes, another film' });
  assert.equal(second.code, 0, second.stderr);
  const current = (await env.run(['read', key]).result).value;
  assert.equal(current.otherFilms.length, 1);
  assert.equal(current.otherFilms[0].key, old.key);
  assert.deepEqual(await env.readFile(other), bytes);
});

test('linking a film reopens done steps of its draft too', async (t) => {
  const env = await journalWorkspace(t);
  const old = legacyJournal({ key: projectKey('forest'), projectId: 'forest',
    draftPlan: { proposedAt: date, note: 'Proposal', steps: [planStep(id, [], { status: 'done' })] } });
  await env.fixture(old);
  const result = await call(env, 'link-project', { key: old.key, revision: 1, projectId: 'copy', createdAt: date, words: 'The same film' });
  assert.deepEqual(result.value?.recheck, [id], result.stderr);
  assert.equal((await env.run(['read', old.key]).result).value.draftPlan.steps[0].status, 'needs_recheck');
});

test('journal commands refuse unknown fields and change nothing', async (t) => {
  const env = await journalWorkspace(t);
  const old = legacyJournal();
  const file = await env.fixture(old);
  const bytes = await env.readFile(file);
  const common = { key: old.key, revision: 1 };
  for (const [command, input] of [
    ['draft', { ...common, note: 'Plan', steps: [planStep('a')], step: 1 }],
    ['approve-takes', { ...common, words: 'Good', takes: [{ shotId: 's', takeId: 't', take_id: 't' }] }],
    ['consent', { ...common, kind: 'paid', operation: 'generate_shot_video', modelId: 'm', words: 'Yes',
      items: [{ object: { type: 'shot', id: 's' }, agreed: 1, count: 2 }] }],
    ['release', { ...common, reservation_id: 'r', finding: 'failed', words: 'Yes' }],
    ['link-project', { ...common, projectId: 'p', createdAt: date, words: 'Yes', name: 'Film' }],
    ['save', { ...common, source: 'user', note: 'Goal', changes: { goal: 'A film' }, verify: true }],
  ]) {
    const reply = await call(env, command, input);
    assert.equal(reply.code, 1, command);
    const error = JSON.parse(reply.stderr);
    assert.equal(error.code, 'input.invalid', command);
    assert.match(error.message, /Unexpected field/, command);
  }
  assert.deepEqual(await env.readFile(file), bytes);
});
