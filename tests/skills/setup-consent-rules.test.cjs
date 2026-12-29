const { test } = require('node:test');
const assert = require('node:assert/strict');
const rules = require('../../.agents/skills/aimovie-start/scripts/setup-rules.cjs');
const { setupRecord, timestamp } = require('./helpers/setup-records.cjs');

const item = { name: 'image.safetensors', size: 100, source: 'https://example.test/pinned/image',
  destination: '/models/image.safetensors' };

test('an exact current offer is accepted only once and with the director’s words', () => {
  const record = setupRecord();
  const offer = rules.storeOffer(record, [item], timestamp);
  assert.throws(() => rules.acceptOffer(record, offer.id, ' ', timestamp), { code: 'input.invalid' });
  const consent = rules.acceptOffer(record, offer.id, 'Download the image model', timestamp);
  assert.equal(consent.kind, 'download');
  assert.equal(record.consents[0].words, 'Download the image model');
  assert.throws(() => rules.acceptOffer(record, offer.id, 'yes', timestamp), { code: 'consent.offer_changed' });
});

test('an agreement covers only the exact files, and only once', () => {
  const record = setupRecord();
  assert.equal(rules.matchConsent(record, [item]).reason, 'none_recorded');
  rules.acceptOffer(record, rules.storeOffer(record, [item], timestamp).id, 'Yes', timestamp);
  assert.ok(rules.matchConsent(record, [item]).consent);
  for (const [field, value] of Object.entries({ name: 'other.safetensors', size: 101,
    source: 'https://example.test/other', destination: '/elsewhere/image.safetensors' })) {
    const changed = rules.matchConsent(record, [{ ...item, [field]: value }]);
    assert.equal(changed.reason, 'changed');
    assert.ok(changed.changes.some((change) => change.fields.includes(field)), field);
  }
  record.consents[0].items[0].usedAt = timestamp;
  assert.equal(rules.matchConsent(record, [item]).reason, 'used_up');
});

test('offers and agreements of the older setup stay in the record, but allow nothing', () => {
  const test = { kind: 'test', at: timestamp, items: [{ model: 'image', studioModelId: 'z_image' }] };
  const old = { id: 'offer-00000000-0000-4000-8000-000000000001', ...test };
  const agreed = { id: 'consent-00000000-0000-4000-8000-000000000001', words: 'Test it', ...test };
  const record = setupRecord({ offers: [old], consents: [agreed] });
  assert.throws(() => rules.acceptOffer(record, old.id, 'Yes', timestamp), { code: 'consent.offer_changed' });
  assert.equal(rules.matchConsent(record, [item]).reason, 'none_recorded');
  rules.storeOffer(record, [item], timestamp);
  assert.deepEqual([record.offers[0], record.consents], [old, [agreed]]);
});

test('blocked files withhold only their own model', () => {
  const candidate = (name, state, blocked = null, model = 'image') => ({
    item: { ...item, name, model }, state, blocked,
  });
  for (const [state, blocked, reason] of [
    ['missing', 'account', 'blocked_file'], ['missing', 'terms', 'blocked_file'],
    ['not_checked', 'no_entry', 'blocked_file'], ['not_compared', 'account', 'not_compared'],
    ['mismatch', null, 'mismatch'],
  ]) {
    const result = rules.downloadSelection({ image: [candidate('other', state, blocked), candidate('first', 'missing')],
      video: [candidate('video', 'missing', null, 'video')] });
    assert.equal(result.withheld[0].reason, reason);
    assert.deepEqual(result.items.map(({ model }) => model), ['video']);
  }
  const alone = rules.downloadSelection({ video: [candidate('video', 'partial', null, 'video')] });
  assert.deepEqual([alone.items.length, alone.withheld], [1, []]);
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
