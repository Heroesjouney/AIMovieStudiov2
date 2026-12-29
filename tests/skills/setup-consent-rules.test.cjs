const { test } = require('node:test');
const assert = require('node:assert/strict');
const rules = require('../../.agents/skills/aimovie-start/scripts/setup-rules.cjs');
const { setupRecord, timestamp } = require('./helpers/setup-records.cjs');

const item = { name: 'image.safetensors', size: 100, source: 'https://example.test/pinned/image',
  destination: '/models/image.safetensors' };

test('an exact current offer is accepted only once and with the director’s words', () => {
  const record = setupRecord();
  const offer = rules.storeOffer(record, 'download', [item], timestamp);
  assert.throws(() => rules.acceptOffer(record, offer.id, ' ', timestamp), { code: 'input.invalid' });
  const consent = rules.acceptOffer(record, offer.id, 'Download the image model', timestamp);
  assert.equal(consent.kind, 'download');
  assert.equal(record.consents[0].words, 'Download the image model');
  assert.throws(() => rules.acceptOffer(record, offer.id, 'yes', timestamp), { code: 'consent.offer_changed' });
});

test('all consent kinds recognize changes and exhaustion', () => {
  for (const [kind, original, patches] of [
    ['download', item, { name: 'other.safetensors', size: 101, source: 'https://example.test/other',
      destination: '/elsewhere/image.safetensors' }],
    ['test', { model: 'image', studioModelId: 'z_image' }, { model: 'video', studioModelId: 'other' }],
    ['deletion', { projectId: 'test', createdAt: 'then', name: 'Setup test', contents: [] },
      { projectId: 'other', createdAt: 'now', name: 'Other', contents: [{ type: 'shot', id: 's', sha256: 'b'.repeat(64) }] }],
  ]) {
    const record = setupRecord();
    assert.equal(rules.matchConsent(record, kind, [original]).reason, 'none_recorded');
    const offer = rules.storeOffer(record, kind, [original], timestamp);
    rules.acceptOffer(record, offer.id, 'Yes', timestamp);
    assert.ok(rules.matchConsent(record, kind, [original]).consent);
    for (const [field, value] of Object.entries(patches)) {
      const changed = rules.matchConsent(record, kind, [{ ...original, [field]: value }]);
      assert.equal(changed.reason, 'changed');
      assert.ok(changed.changes.some((change) => change.fields.includes(field)));
    }
    record.consents[0].items[0].usedAt = timestamp;
    assert.equal(rules.matchConsent(record, kind, [original]).reason, 'used_up');
  }
});

test('blocked files withhold their model and memory uncertainty waits for an image', () => {
  const candidate = (name, state, blocked = null, model = 'image') => ({
    item: { ...item, name, model }, state, blocked,
  });
  for (const [state, blocked, reason] of [
    ['missing', 'account', 'blocked_file'], ['missing', 'terms', 'blocked_file'],
    ['not_checked', 'no_entry', 'blocked_file'], ['not_compared', 'account', 'not_compared'],
    ['mismatch', null, 'mismatch'],
  ]) {
    const result = rules.downloadSelection({ image: [candidate('other', state, blocked), candidate('first', 'missing')],
      video: [candidate('video', 'missing', null, 'video')] }, true);
    assert.equal(result.withheld[0].reason, reason);
    assert.deepEqual(result.items.map(({ model }) => model), ['video']);
  }
  const held = rules.downloadSelection({ video: [candidate('video', 'partial', null, 'video')] }, false);
  assert.deepEqual(held.items, []);
  assert.equal(held.withheld[0].reason, 'image_first');
});

test('space accounts for each disk, including the reserve over already received bytes', () => {
  assert.deepEqual(rules.downloadSpace([
    { ...item, volume: '/a', free: 60, received: 40 },
    { ...item, volume: '/b', free: 111 },
  ]), [
    { path: '/a', free: 60, needed: 70, missing: 10 },
    { path: '/b', free: 111, needed: 110, missing: 0 },
  ]);
});

test('a test agreement counts only when it is newer than the latest attempt of the same model', () => {
  const at = (minute) => '2026-12-28T10:0' + minute + ':00.000Z';
  const image = { model: 'image', studioModelId: 'z_image' };
  const video = { model: 'video', studioModelId: 'ltx_video_2_3' };
  const agreed = (minute, items) => {
    const record = setupRecord();
    const offer = rules.storeOffer(record, 'test', items, at(minute));
    rules.acceptOffer(record, offer.id, 'Yes', at(minute));
    return record;
  };
  const attempt = (record, model, minute) => { record.models[model].test = { startedAt: at(minute), state: 'failed' }; };
  for (const [minute, reason] of [[1, 'used_up'], [2, 'used_up'], [3, undefined]]) {
    const record = agreed(minute, [image]);
    attempt(record, 'image', 2);
    const match = rules.matchConsent(record, 'test', [image]);
    assert.equal(match.reason, reason, 'agreed at minute ' + minute);
    assert.equal(Boolean(match.consent), !reason);
  }
  const both = agreed(1, [image, video]);
  attempt(both, 'image', 2);
  assert.ok(rules.matchConsent(both, 'test', [video]).consent, 'only attempts of the video count for the video');
});
