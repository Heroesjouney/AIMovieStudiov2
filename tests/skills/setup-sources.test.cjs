const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { join, resolve } = require('node:path');
const { sourceList: buildSourceList } = require('./helpers/setup-records.cjs');

const rules = () => require('../../.agents/skills/aimovie-start/scripts/setup-rules.cjs');
const workflows = resolve(__dirname, '../../backend/core/workflows');

function sourceList() {
  const list = buildSourceList();
  for (const model of list.models) {
    model.workflow = model.id === 'image' ? 'z_image.json' : 'ltx_video_2_3_flf2v.json';
    model.memory.note = 'Fixture';
    for (const file of model.files) file.purpose = 'Fixture model weights';
  }
  return list;
}

test('each approved file and loader matches the bundled workflows', () => {
  const { readSources, workflowFacts } = rules();
  const list = readSources();
  assert.equal(list.models.flatMap((model) => model.files).length, 5);
  for (const model of list.models) {
    const workflow = JSON.parse(fs.readFileSync(join(workflows, model.workflow), 'utf8'));
    const facts = workflowFacts(workflow);
    assert.deepEqual([...new Set(facts.files.map((file) => file.name))].sort(), model.files.map((file) => file.name).sort());
    assert.ok(facts.nodes.includes(model.id === 'image' ? 'UNETLoader' : 'LTXAVTextEncoderLoader'));
    for (const node of model.nodes) assert.ok(facts.nodes.includes(node.type));
  }
  assert.deepEqual(workflowFacts({
    '1': { class_type: 'VAELoader', inputs: { vae_name: 'renamed.safetensors' } },
  }).files, [{ name: 'renamed.safetensors', node: 'VAELoader', input: 'vae_name' }]);
});

test('sources reject unsafe values and leave incomplete entries unavailable', () => {
  const { validateSources } = rules();
  for (const patch of [
    { name: '../fake.safetensors' }, { name: 'fake.ckpt' }, { size: -1 }, { sha256: '123' },
    { access: 'private' }, { folder: '../vae' }, { checkedAt: 'tomorrow' },
    { license: { name: 'fixture', url: 'http://example.test' } },
    { source: { url: 'http://example.test/x', revision: 'fixture-v1' } },
    { source: { url: 'https://other.test/x', revision: 'fixture-v1' } },
  ]) {
    const list = sourceList();
    Object.assign(list.models[0].files[0], patch);
    assert.throws(() => validateSources(list), { code: 'sources.invalid' });
  }
  const list = sourceList();
  delete list.models[0].files[0].sha256;
  list.models[1].files[0].sha256 = null;
  const result = validateSources(list);
  assert.deepEqual(result.models[0].incomplete, ['fake_image.safetensors']);
  assert.deepEqual(result.models[1].incomplete, []);
});
