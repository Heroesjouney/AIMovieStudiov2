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

module.exports = { setupRecord, sourceList, timestamp };
