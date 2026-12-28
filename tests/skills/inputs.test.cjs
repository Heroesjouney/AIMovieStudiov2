const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const { startFakeStudio } = require('./helpers/fake-studio.cjs');

const studio = path.join(__dirname, '../../.agents/skills/aimovie-cli/scripts/studio.cjs');
const project = { id: 'forest', name: 'Forest', created_at: '2026-12-28T12:00:00Z' };

async function fixture(t) {
  const fake = await startFakeStudio({
    drivers: { image: [
      { driver_id: 'qwen_image_edit', category: 'local', max_reference_images: 3 },
      { driver_id: 'flux2_kontext', category: 'local', max_reference_images: 5 },
    ], video: [{ driver_id: 'ltx_video_2_3', category: 'local' }] },
    comfyConfig: { url: 'http://127.0.0.1:8188' },
  });
  t.after(() => fake.stop());
  fake.projects.set(project.id, project);
  const run = (args, payload, extra = []) => fake.run(studio, [...args, '--json', JSON.stringify(payload), ...extra]);
  return { fake, run };
}

function refused(result, code) {
  assert.equal(result.code, 2, result.stderr);
  const failure = JSON.parse(result.stderr.trim().split('\n').at(-1));
  assert.equal(failure.code, code);
  return failure.details;
}

test('storyboard reference limits are evaluated before a shot exists', async (t) => {
  const { fake, run } = await fixture(t);
  const sceneId = 'scene';
  fake.scenes.set(project.id, new Map([[sceneId, {
    id: sceneId, establishing_frame_path: '/assets/establish.png',
    reference_assets: [{ asset_id: 'char', image_path: '/assets/char.png' }],
  }]]));
  const reply = await run(['shot'], {
    project_id: project.id, scene_id: sceneId, body: {
      prompt: 'Forest', reference_image_paths: ['/assets/char.png', '/assets/road.png', '/assets/tree.png'],
    },
  }, ['--session', 'one', '--submit-only']);
  const details = refused(reply, 'generation.references_exceed_model');
  assert.equal(details.limit, 3);
  assert.equal(details.references.length, 4);
  assert.deepEqual(details.models, ['flux2_kontext']);
  assert.equal(fake.count('create_shot_api_shots__post'), 0);
  assert.equal(fake.count('generate_shot_frame_api_shots_frame_post'), 0);
});

test('a continuation reselects the approved visual source before sending the new job', async (t) => {
  const { fake, run } = await fixture(t);
  const shot = {
    id: 'prior', project_id: project.id, last_frame_path: '/assets/forest/shots/prior/last_frame.png',
    video_takes: [{ id: 'selected', path: '/assets/selected.mp4', selected: true },
      { id: 'rejected', path: '/assets/rejected.mp4', selected: false }],
  };
  fake.shots.set(project.id, new Map([[shot.id, shot]]));
  fake.media.set(shot.last_frame_path, Buffer.from('rejected'));
  const result = await run(['clip'], {
    project_id: project.id, continue_from: shot.id, body: { prompt: 'The camera follows' },
  }, ['--session', 'one', '--submit-only']);
  assert.equal(result.code, 0, result.stderr);
  const selected = fake.requests.findIndex((request) => request.operationId === 'select_video_take_api_shots_video_take_select_post');
  const submitted = fake.requests.findIndex((request) => request.operationId === 'generate_shot_video_api_shots_video_post');
  assert.ok(selected >= 0 && selected < submitted);
  assert.equal(fake.requests[selected].query.take_id, 'selected');
  assert.equal(fake.requests[submitted].body.first_frame_path, shot.last_frame_path);
  assert.equal(fake.media.get(shot.last_frame_path).toString(), 'selected');
  shot.video_takes.forEach((take) => { take.selected = false; });
  shot.video_clip_path = null;
  refused(await run(['clip'], {
    project_id: project.id, continue_from: shot.id, body: { prompt: 'Continue' },
  }, ['--session', 'two', '--submit-only']), 'generation.no_selected_take');
  assert.equal(fake.count('generate_shot_video_api_shots_video_post'), 1);
});

test('a colliding Cyrillic name is refused without calling create_project', async (t) => {
  const { fake, run } = await fixture(t);
  fake.projects.set('untitled', { ...project, id: 'untitled', name: 'Ліс' });
  const result = await run(['call', 'create_project'], { body: { name: 'Річка' } });
  const details = refused(result, 'project.identity_conflict');
  assert.deepEqual({ project_id: details.project_id, existing_name: details.existing_name },
    { project_id: 'untitled', existing_name: 'Ліс' });
  assert.equal(fake.count('create_project_api_projects__post'), 0);
});
