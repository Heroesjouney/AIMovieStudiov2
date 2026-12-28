const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const { startFakeStudio } = require('./helpers/fake-studio.cjs');

const studio = path.join(__dirname, '../../.agents/skills/aimovie-cli/scripts/studio.cjs');
const progress = path.join(__dirname, '../../.agents/skills/aimovie-guide/scripts/progress.cjs');
const pending = ['generate_shot_video_api_shots_video_post', 'create_shot_api_shots__post',
  'delete_shot_api_shots__project_id___shot_id__delete', 'update_shot_api_shots__project_id___shot_id__put'];

async function setup(t) {
  const fake = await startFakeStudio();
  t.after(() => fake.stop());
  const project = { id: 'forest', name: 'Night Forest', created_at: '2026-12-28T12:00:00Z' };
  fake.projects.set(project.id, project);
  fake.shots.set('forest', new Map([['opening', { id: 'opening', name: 'Opening', frame_image_path: '/assets/old.png' }]]));
  return {
    fake, project,
    run: (command, args, extra = []) => fake.run(studio, [...command, '--json', JSON.stringify(args), ...extra]),
  };
}

function refusal(reply, code) {
  assert.equal(reply.code, 2, reply.stderr);
  const error = JSON.parse(reply.stderr.trim().split('\n').at(-1));
  assert.equal(error.code, code);
  return error.details;
}

test('call, job and clip cannot send an unapproved generation or create a shot first', async (t) => {
  const { fake, run } = await setup(t);
  const args = { project_id: 'forest', body: { prompt: 'A misty forest', model_id: 'fal_seedance_2_5' } };
  for (const command of [['call', 'generate_shot_video'], ['job', 'generate_shot_video'], ['clip']]) {
    const input = command[0] === 'clip' ? args : { ...args, body: { ...args.body, shot_id: 'opening' } };
    const details = refusal(await run(command, input), 'consent.required');
    assert.equal(details.consent.modelId, 'fal_seedance_2_5');
    assert.equal(details.mayBeSentAgain, true);
  }
  assert.deepEqual(pending.map(fake.count), [0, 0, 0, 0]);
});

test('deletion and media replacement both require consent naming the current version', async (t) => {
  const { fake, run } = await setup(t);
  const target = { project_id: 'forest', path: { shot_id: 'opening' } };
  const deletion = refusal(await run(['call', 'delete_shot'], target), 'consent.required');
  assert.equal(deletion.consent.kind, 'loss');
  assert.equal(deletion.consent.items[0].object.id, 'opening');
  const replacement = refusal(await run(['call', 'update_shot'], {
    ...target, body: { frame_image_path: '/assets/next.png' },
  }), 'consent.required');
  assert.ok(replacement.consent.items[0].loses.length);
  assert.deepEqual(pending.map(fake.count), [0, 0, 0, 0]);
});

test('approved work requires a session and another session cannot mutate its shot', async (t) => {
  const { fake, project, run } = await setup(t);
  const input = {
    revision: 0, name: project.name, projectId: project.id, createdAt: project.created_at,
    kind: 'paid', operation: 'generate_shot_video', modelId: 'fal_seedance_2_5',
    items: [{ object: { type: 'shot', id: 'opening' }, agreed: 1 }], words: 'Approve one take',
  };
  const source = "require('node:child_process').execFileSync(process.execPath, [" +
    JSON.stringify(progress) + ", 'consent'], {input:" + JSON.stringify(JSON.stringify(input)) + "})";
  const consent = await fake.run('-e', [source]);
  assert.equal(consent.code, 0, consent.stderr);
  const args = { project_id: 'forest', body: { prompt: 'Forest', model_id: 'fal_seedance_2_5', shot_id: 'opening' } };
  refusal(await run(['call', 'generate_shot_video'], args), 'reservation.session_required');
  const started = await run(['call', 'generate_shot_video'], args, ['--session', 'one']);
  assert.equal(started.code, 0, started.stderr);
  const conflict = refusal(await run(['call', 'update_shot'], {
    project_id: 'forest', path: { shot_id: 'opening' }, body: { description: 'New words' },
  }, ['--session', 'two']), 'reservation.conflict');
  assert.equal(conflict.reservation.session, 'one');
  assert.ok(conflict.reservation.startedAt);
  assert.deepEqual(pending.map(fake.count), [1, 0, 0, 0]);
});

test('paid long takes and studio-wide destructive operations are refused before submission', async (t) => {
  const { fake, run } = await setup(t);
  refusal(await run(['call', 'generate_long_take'], {
    project_id: 'forest', body: { shot_id: 'opening', model_id: 'fal_seedance_2_5', prompt: 'Forest' },
  }), 'generation.paid_long_take');
  const details = refusal(await run(['call', 'delete_api_key'], { path: { key_name: 'example' } }), 'operation.unclassified');
  assert.equal(details.doInStudio, true);
  assert.equal(fake.count('generate_long_take_api_shots_long_take_post'), 0);
  assert.equal(fake.count('delete_api_key_api_settings_api_keys__key_name__delete'), 0);
});
