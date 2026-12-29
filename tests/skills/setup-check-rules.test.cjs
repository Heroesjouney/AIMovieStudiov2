const { test } = require('node:test');
const assert = require('node:assert/strict');
const rules = require('../../.agents/skills/aimovie-start/scripts/setup-rules.cjs');

test('memory verdicts identify the evidence or the missing fact', () => {
  for (const [model, platform, needed, available, verdict, reason] of [
    ['image', 'linux', 8, 10, 'fits', null],
    ['image', 'linux', 8, 7, 'does_not_fit', 'memory_too_small'],
    ['image', 'linux', null, 10, 'not_proven', 'need_not_established'],
    ['image', 'linux', 8, null, 'not_proven', 'memory_unknown'],
    ['video', 'darwin', 8, 10, 'not_proven', 'apple_computer'],
  ]) {
    assert.deepEqual(rules.memoryVerdict(model, platform, needed, available), {
      verdict, reason, memory: { needed, available },
    });
  }
});

test('file state preserves the difference between silent, unknown, unverified, and damaged', () => {
  const entry = { name: 'fake.safetensors', purpose: 'Draws', access: 'open', size: 5, sha256: 'a'.repeat(64) };
  const disk = { path: '/models/fake.safetensors', size: 5, modifiedAt: '2026-12-28T00:00:00Z' };
  const verified = { ...disk, checksum: 'match', expectedSha256: entry.sha256 };
  for (const [observed, expected] of [
    [{}, 'not_checked'],
    [{ seen: false }, 'missing'],
    [{ partial: true, seen: false }, 'partial'],
    [{ disk: { ...disk, size: 4 } }, 'mismatch'],
    [{ disk, seen: true }, 'not_compared'],
    [{ disk, checked: verified, seen: true }, 'installed'],
    [{ disk, checked: { ...verified, checksum: 'mismatch' } }, 'mismatch'],
    [{ disk, checked: verified, seen: false }, 'not_seen'],
    [{ disk, seen: false }, 'not_seen'],
    [{ disk, checked: verified }, 'installed'],
    [{ disk: { ...disk, size: 4 }, seen: false }, 'mismatch'],
    [{ disk, checked: { ...verified, checksum: 'mismatch' }, seen: false }, 'mismatch'],
  ]) assert.equal(rules.fileReport(entry, observed).state, expected);
  assert.equal(rules.fileReport({ ...entry, access: 'account' }, {}).blocked, 'account');
  assert.equal(rules.fileReport({ ...entry, access: 'terms' }, {}).blocked, 'terms');
  assert.equal(rules.fileReport({ name: entry.name }, {}).blocked, 'no_entry');
  assert.equal(rules.fileReport({ ...entry, sha256: null }, {
    disk, checked: { ...verified, expectedSha256: null, checksum: 'not_published' },
  }).checksum, 'not_published');
  assert.equal(rules.fileReport(entry, { disk, seen: false }).path, disk.path);
});

test('node checks distinguish an unanswered engine and report only nodes needing attention', () => {
  const nodes = [{ type: 'A' }, { type: 'B', purpose: 'Reads', instructions: 'https://example.test' }];
  assert.deepEqual(rules.missingNodes(nodes, ['A']), [{ ...nodes[1], state: 'missing' }]);
  assert.deepEqual(rules.missingNodes(nodes, null), nodes.map((node) => ({ ...node, state: 'not_checked' })));
});

test('the first unconfirmed step follows the contract priority', () => {
  const file = (state, blocked = null) => ({ state, blocked });
  const model = (files, other = {}) => ({ files, nodes: [], ready: false, confirmed: false, ...other });
  const cases = [
    [{ scope: 'remote' }, 'stop'],
    [{ settings: [{}] }, 'setting'],
    [{ restartNeeded: true }, 'setting'],
    [{ scope: 'unconfirmed', engine: 'not_responding', settings: [{}] }, 'setting'],
    [{ scope: 'unconfirmed', engine: 'not_responding' }, 'attention'],
    [{ scope: 'unconfirmed', engine: 'missing', settings: [{}] }, 'attention'],
    [{ scope: 'remote', settings: [{}] }, 'stop'],
    [{ engine: 'missing' }, 'attention'],
    [{ models: { image: model([file('mismatch')]), video: model([file('not_compared')]) } }, 'attention', 'video'],
    [{ models: { image: model([file('missing', 'terms')]), video: model([file('missing')]) } }, 'attention'],
    [{ models: { image: model([file('missing', 'terms')]), video: model([file('missing')]) }, videoAllowed: true },
      'attention', 'video'],
    [{ models: { video: model([], { ready: true }) }, imageConfirmed: true }, 'test'],
    [{ models: { video: model([file('missing')]) }, imageConfirmed: true, videoAllowed: true }, 'download_list'],
    [{ models: { video: model([], { ready: true }) } }, 'attention'],
    [{ models: { image: model([file('not_compared'), file('missing')]) } }, 'compare'],
    [{ models: { image: model([file('not_seen'), file('not_compared'), file('missing')]) } }, 'attention'],
    [{ models: { image: model([file('partial')], { resumable: true }) } }, 'download_resume'],
    [{ models: { image: model([file('missing')]) } }, 'download_list'],
    [{ models: { image: model([], { ready: true }) } }, 'test'],
    [{ models: { image: model([], { ready: true, confirmed: true }) } }, 'finish'],
  ];
  for (const [facts, nextStep, continueWith] of cases) {
    assert.deepEqual(rules.nextStep({ scope: 'local', engine: 'running', models: {}, ...facts }),
      { nextStep, ...(continueWith ? { continueWith } : {}) });
  }
});

test('a file that the engine does not see is withheld instead of downloaded a second time', () => {
  const file = (name, state, blocked = null) => ({ item: { name, model: 'image' }, state, blocked });
  for (const blocked of [null, 'account']) {
    const { items, withheld } = rules.downloadSelection({
      image: [file('old', 'not_seen', blocked), file('fresh', 'missing'), file('unread', 'not_compared')],
    }, true);
    assert.deepEqual(items, []);
    assert.deepEqual(withheld, [{ model: 'image', reason: 'not_seen', files: [{ name: 'old', blocked }] }]);
  }
});
