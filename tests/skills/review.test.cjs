const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { mkdir, writeFile } = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');
const { startFakeStudio } = require('./helpers/fake-studio.cjs');
const { legacyJournal, planStep, projectKey } = require('./helpers/journals.cjs');
const { buildFingerprint } = require('../../.agents/skills/aimovie-guide/scripts/journal.cjs');

const script = path.join(__dirname, '../../.agents/skills/aimovie-cli/scripts/studio.cjs');
const ids = ['1', '2', '3'].map((n) => 'step-00000000-0000-4000-8000-' + n.repeat(12));
const date = '2026-01-01T00:00:00Z';
const key = projectKey('film');
const framePath = '/assets/film/frame.png';

function stepsWith(statuses, dependencies) {
  return statuses.map((status, i) => planStep(ids[i], (dependencies?.[i] ?? []).map((j) => ids[j]), { status }));
}

async function fixture(t, changes = {}) {
  const fake = await startFakeStudio();
  t.after(() => fake.stop());
  fake.projects.set('film', { id: 'film', name: 'Forest', created_at: date });
  const folder = path.join(fake.progressDir, key);
  await mkdir(folder);
  await writeFile(path.join(folder, 'forest.json'), JSON.stringify(legacyJournal({
    key, name: 'Forest', projectId: 'film', createdAt: date, verifiedAt: date, ...changes,
  })));
  return fake;
}

async function review(fake, args = { project_id: 'film' }, env) {
  const result = await fake.run(script, ['review', '--json', JSON.stringify(args)], { env });
  assert.equal(result.code, 0, result.stderr);
  return JSON.parse(result.stdout);
}

for (const [statuses, dependencies, expected] of [
  [['done', 'todo', 'todo'], [[], [0], []], 1],
  [['blocked', 'todo', 'todo'], [[], [0], []], 2],
  [['skipped', 'needs_recheck', 'todo'], [[], [0], []], 1],
  [['in_progress', 'unknown_result', 'todo'], [[], [], [0]], 1],
  [['in_progress', 'blocked', 'todo'], [[], [], [0, 1]], null],
]) {
  test('review chooses the next step for ' + statuses.join('/'), async (t) => {
    const fake = await fixture(t, { plan: { approval: { at: date, words: 'Yes' }, steps: stepsWith(statuses, dependencies) } });
    const result = await review(fake);
    assert.equal(result.next?.id ?? null, expected === null ? null : ids[expected]);
    assert.ok(fake.requests.every(({ method, path }) => method === 'GET' && !path.includes('/status/')));
  });
}

test('review works offline by key and retains the last verified date', async (t) => {
  const fake = await fixture(t, { plan: { approval: { at: date, words: 'Yes' }, steps: stepsWith(['done', 'todo']) } });
  const available = await review(fake);
  const url = fake.url;
  const closed = new URL(url);
  closed.port = '1';
  // Use a separate process with the same journal directory and an unreachable loopback endpoint.
  const result = await fake.run(script, ['review', '--base', closed.origin, '--json', JSON.stringify({ key })]);
  assert.equal(result.code, 0, result.stderr);
  const offline = JSON.parse(result.stdout);
  assert.equal(offline.verifiedAt, available.verifiedAt);
  assert.equal(offline.confirmed, false);
  assert.equal(offline.studio, 'unavailable');
  assert.equal(offline.next.id, ids[1]);
});

test('changed media reopens its done step and dependents and groups unapproved takes', async (t) => {
  const [frame, dependant] = stepsWith(['done', 'done'], [[], [0]]);
  frame.links = { shotId: 'opening' };
  frame.criterion.check = 'frame_saved';
  const shot = {
    id: 'opening', frame_image_path: framePath, video_takes: [
      { id: 'approved', path: '/assets/approved.mp4' }, { id: 'pending', path: '/assets/pending.mp4' },
    ],
  };
  frame.fingerprint = buildFingerprint(frame, {
    shot, fileHashes: { [framePath]: createHash('sha256').update('old').digest('hex') },
  });
  const fake = await fixture(t, { plan: { approval: { at: date, words: 'Yes' }, steps: [frame, dependant] },
    shots: [{ id: 'opening', stage: '4', status: 'active', approvedTakes: [{ takeId: 'approved', at: date, words: 'Good' }] }] });
  fake.shots.set('film', new Map([[shot.id, shot]]));
  fake.media.set(framePath, Buffer.from('new'));
  const result = await review(fake);
  assert.deepEqual(result.recheck, ids.slice(0, 2));
  assert.ok(result.differences[0].changed.includes('file:' + framePath));
  assert.deepEqual(result.unapprovedTakes.map(({ takeId }) => takeId), ['pending']);
});

test('reviewing an abandoned ordinary job polls exactly once, without releasing it', async (t) => {
  const reservation = {
    id: 'reservation-00000000-0000-4000-8000-000000000001', stepId: null,
    session: 'abandoned', operation: 'generate_shot_video', modelId: 'ltx_video_2_3', startedAt: date,
    objects: [{ type: 'shot', id: 'opening' }],
    job: { name: 'generate_shot_video', shot_id: 'opening', result: { job_id: 'unknown-job', status: 'processing' } },
  };
  const fake = await fixture(t, { reservations: [reservation] });
  fake.shots.set('film', new Map([['opening', { id: 'opening', video_takes: [] }]]));
  const checked = await review(fake, { project_id: 'film', reservation_id: reservation.id, session_ended: true });
  assert.equal(checked.finding, 'not_found');
  assert.equal(checked.reservation.id, reservation.id);
  assert.equal(fake.count('check_video_status_api_shots_video_status__job_id__get'), 1);
  assert.equal((await review(fake)).revision, 2);
  assert.equal(fake.count('check_video_status_api_shots_video_status__job_id__get'), 1);
});
