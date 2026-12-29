const { createHash } = require('node:crypto');

const timestamp = '2026-12-28T00:00:00.000Z';

function setupRecord(overrides = {}) {
  return {
    createdAt: timestamp,
    updatedAt: timestamp,
    refusals: [],
    models: { image: {}, video: {} },
    files: [],
    offers: [],
    consents: [],
    ...overrides,
  };
}

const testId = (number) => 'test-00000000-0000-4000-8000-' + String(number).padStart(12, '0');
const consentId = (number) => 'consent-00000000-0000-4000-8000-' + String(number).padStart(12, '0');

// The consent and the finished test that the previous version kept for a model.
function oldTest(model, number, state = 'succeeded') {
  return {
    consent: { id: consentId(number), kind: 'test', at: timestamp, words: 'Try it',
      items: [{ model, studioModelId: 'fake_' + model, usedAt: timestamp }] },
    test: { id: testId(number), consentId: consentId(number), startedAt: timestamp, state, endedAt: timestamp },
  };
}

// Records as the previous version saved them.
function previousRecords() {
  const image = oldTest('image', 1);
  const video = oldTest('video', 2);
  const confirmation = (model, number, provenBy) => ({ at: timestamp, studioModelId: 'fake_' + model,
    testId: testId(number), provenBy, result: { path: '/assets/' + model, sha256: 'a'.repeat(64) } });
  const consents = [image.consent, video.consent];
  return {
    finished: setupRecord({ startedAt: timestamp, completedAt: timestamp, consents, models: {
      image: { confirmation: confirmation('image', 1, 'tool'), test: image.test },
      video: { confirmation: confirmation('video', 2, 'director'), test: video.test },
    }, testProject: { name: 'Setup test', requestedAt: timestamp, id: 'setup_test', createdAt: timestamp } }),
    declined: setupRecord({ launchChoice: { at: timestamp, words: 'Just open it' },
      refusals: [{ kind: 'continue', at: timestamp, words: 'Not now' }] }),
    confirmationRemoved: setupRecord({ startedAt: timestamp, completedAt: timestamp, consents: [image.consent], models: {
      image: { removal: { at: timestamp, reason: 'file_changed', detail: 'fake_image.safetensors' }, test: image.test },
      video: {},
    } }),
  };
}

const passedRecord = () => setupRecord({ studioCheck: { passedAt: timestamp } });
const skippedRecord = () => setupRecord({ studioCheck: { skip: { at: timestamp, words: 'Skip the check' } } });

function sourceList({ data = Buffer.alloc(2048, 42), url = 'https://example.test', overrides = {} } = {}) {
  const origin = new URL(url);
  return {
    hosts: [origin.hostname],
    models: ['image', 'video'].map((id) => ({
      id,
      studioModelId: 'fake_' + id,
      memory: { bytes: null },
      nodes: [],
      files: [{
        name: 'fake_' + id + '.safetensors',
        size: data.length,
        sha256: createHash('sha256').update(data).digest('hex'),
        license: { name: 'Test fixture', url: 'https://example.test/license' },
        access: 'open',
        folder: 'checkpoints',
        source: { url: new URL('/fake_' + id, origin).href, revision: 'fixture-v1' },
        checkedAt: timestamp,
      }],
    })),
    ...overrides,
  };
}

module.exports = { oldTest, passedRecord, previousRecords, setupRecord, skippedRecord, sourceList, timestamp };
