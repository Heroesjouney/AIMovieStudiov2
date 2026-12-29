const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const path = require('node:path');
const test = require('node:test');
const { journalWorkspace, legacyJournal } = require('./helpers/journals.cjs');

const journalModule = path.join(__dirname, '../../.agents/skills/aimovie-guide/scripts/journal.cjs');
const object = { type: 'shot', id: 'opening' };
const loss = { type: 'frame', id: '/assets/old.png', sha256: 'a'.repeat(64) };
const operation = 'generate_shot_frame';
const modelId = 'cloud-model';

function reserve(env, input) {
  const source = `try {
    console.log(JSON.stringify(require(${JSON.stringify(journalModule)}).reserve(${JSON.stringify(input)})));
  } catch (error) {
    console.error(JSON.stringify({code:error.code,message:error.message,details:error.details}));
    process.exitCode = error.exitCode ?? 1;
  }`;
  return new Promise((resolve, reject) => execFile(process.execPath, ['-e', source], {
    env: { ...process.env, AIMOVIE_PROGRESS_DIR: env.directory },
  }, (err, stdout, stderr) => {
    if (err && typeof err.code !== 'number') reject(err);
    else resolve({ code: err?.code ?? 0, value: JSON.parse(stdout || stderr) });
  }));
}

test('consent is counted atomically and reservations conflict even across two processes', async (t) => {
  const env = await journalWorkspace(t);
  const { key } = legacyJournal();
  await env.fixture(legacyJournal({ key }));
  const common = { key, revision: 1, kind: 'paid', operation, modelId, items: [{ object, agreed: 2, loses: [loss] }] };
  const missingWords = await env.run(['consent'], { ...common, words: ' ' }).result;
  assert.equal(JSON.parse(missingWords.stderr).code, 'input.invalid');
  const consent = await env.run(['consent'], { ...common, words: 'Two frames' }).result;
  assert.equal(consent.code, 0, consent.stderr);

  const input = { key, kind: 'paid', operation, modelId, object, objects: [object], loses: [loss] };
  const changed = await reserve(env, { ...input, session: 'one', loses: [{ ...loss, sha256: 'b'.repeat(64) }] });
  assert.ok(changed.value.details.reasons.includes('loss_changed'));
  const results = await Promise.all(['one', 'two'].map((session) => reserve(env, { ...input, session })));
  assert.deepEqual(results.map(({ code }) => code).sort(), [0, 2]);
  assert.equal(results.find(({ code }) => code !== 0).value.code, 'reservation.conflict');
  const journal = (await env.run(['read', key]).result).value;
  assert.equal(journal.consents[0].items[0].used, 1);
  assert.equal(journal.reservations.length, 1);
  const attached = await env.run(['release'], {
    key, revision: journal.revision, reservationId: journal.reservations[0].id,
    finding: 'failed', words: 'That session has ended',
  }).result;
  assert.equal(attached.code, 0, attached.stderr);
  const declinedRetry = await reserve(env, { ...input, session: 'three' });
  assert.equal(declinedRetry.value.code, 'consent.required');
  const released = (await env.run(['read', key]).result).value;
  assert.equal(released.consents[0].items[0].used, 1);
  assert.deepEqual(released.reservations, []);
});

test('an older reservation stays active and job records retain no signed links or secrets', () => {
  const { findReservationConflict, cleanJobRecord } = require(journalModule);
  const owner = { id: 'reservation-1', objects: [object], stepId: null, startedAt: '2020-01-01' };
  const found = findReservationConflict({ reservations: [owner] }, { objects: [object], stepId: 'step-5' });
  assert.equal(found, owner);
  const job = cleanJobRecord({
    operation, job_id: 'job-1', model_id: 'frame', api_key: 'personal',
    status_url: 'https://example.test/jobs/1?signature=private',
    input: { body: { authorization: 'personal', description: 'Landscape', files: ['/frames.png'] } },
  });
  assert.equal(job.job_id, 'job-1');
  assert.doesNotMatch(JSON.stringify(job), /personal|signature|private/);
});
