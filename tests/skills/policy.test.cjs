const assert = require('node:assert/strict');
const { existsSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const schema = require('../../.agents/skills/aimovie-cli/references/openapi.json');

function policy() {
  const file = path.join(__dirname, '../../.agents/skills/aimovie-cli/scripts/policy.cjs');
  assert.ok(existsSync(file), 'operation policy must be available');
  return require(file);
}

test('every OpenAPI operation has exactly one class and every generation has a local default', () => {
  const { classify, fixedModels, kindOfWork, operationClasses } = policy();
  const names = Object.entries(schema.paths).flatMap(([url, methods]) => {
    const suffix = url.startsWith('/api/') ? '_api_' + url.split('/')[2] + '_'
      : url === '/health' ? '_health_get' : '__get';
    return Object.values(methods).map(({ operationId }) => operationId.split(suffix)[0]);
  });
  assert.equal(new Set(names).size, names.length);
  assert.deepEqual(Object.keys(operationClasses).sort(), names.sort());
  assert.equal(classify('unlisted').kind, 'unknown');
  assert.ok(Object.keys(fixedModels).every((operation) => operationClasses[operation] === 'generation'));
  for (const [operation, kind] of Object.entries(operationClasses)) {
    if (kind === 'generation' || kind === 'longTake') {
      assert.equal(typeof kindOfWork(operation, { sound: 'voice' }), 'string', operation);
    }
  }
});

test('only audited models on loopback are free', () => {
  const { isFree } = policy();
  const local = { url: 'http://[::1]:8188', is_remote: false };
  const model = 'qwen_image';
  const drivers = { image: [{ driver_id: model, category: 'local' }] };
  assert.equal(isFree(model, drivers, local), true);
  for (const config of [
    { url: 'http://comfy.example:8188' },
    { ...local, is_remote: true },
    { url: 'http://localhost.example:8188' },
    { url: 'http://127.example:8188' },
    { url: 'https://localhost@comfy.example:8188' },
    { url: 'file://localhost/' },
    {},
  ]) assert.equal(isFree(model, drivers, config), false);
  assert.equal(isFree(model, [{ driver_id: model, category: 'cloud' }], local), false);
  for (const id of ['krea2', 'fish_speech', 'custom_workflow']) {
    assert.equal(isFree(id, [{ driver_id: id, category: 'local' }], local), false);
  }
});

test('a generation that would replace the existing frame names the loss', () => {
  const { classify } = policy();
  const expected = '/assets/forest/old.png';
  const result = classify('generate_shot_frame', { frame_image_path: expected }, {});
  assert.equal(result.kind, 'generation');
  assert.ok(result.losses.some((loss) => JSON.stringify(loss).includes(expected)));
  assert.equal(classify('update_shot', { frame_image_path: expected }, { description: 'New text' }).kind, 'safe');
  assert.equal(classify('update_shot', { frame_image_path: expected }, { frame_image_path: null }).kind, 'loss');
  assert.equal(classify('update_scene', { establishing_frame_path: expected }, { establishing_frame_path: '/new.png' }).kind, 'safe');
});

test('timeline additions are safe only when existing clips remain in place and the new clips fit', () => {
  const { classify } = policy();
  const clip = (id, startTime) => ({ id, startTime, sourceUrl: '/' + id, trimInSeconds: 0, trimOutSeconds: 2 });
  const edit = (...clips) => ({ videoTracks: [{ id: 'video', clips }], audioTracks: [] });
  const original = edit(clip('a', 0), clip('b', 4));
  for (const operation of ['save_timeline', 'save_timeline_post']) {
    assert.equal(classify(operation, original, edit(clip('a', 0), clip('c', 2), clip('b', 4))).kind, 'safe');
    for (const after of [
      edit(clip('a', 0), clip('c', 1), clip('b', 4)),
      edit(clip('a', 0), clip('c', 4), clip('b', 6)),
      edit(clip('a', 0), { ...clip('b', 4), trimInSeconds: 1 }),
      edit(clip('a', 0)),
    ]) assert.equal(classify(operation, original, after).kind, 'loss');
  }
});

test('uploads that replace a file or start captioning are not unconditionally safe', () => {
  const { captionedOperations, classify, operationClasses } = policy();
  assert.deepEqual([...captionedOperations].sort(), ['save_generated_image', 'upload_asset']);
  for (const operation of ['upload_audio_reference', 'upload_foley_video']) {
    assert.equal(operationClasses[operation], 'dependent');
    assert.equal(classify(operation, undefined, {}).kind, 'safe');
    assert.equal(classify(operation, { id: 'voice.wav', file: '/assets/f/voice.wav' }, {}).kind, 'loss');
  }
});
