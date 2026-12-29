const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { spawnSync } = require('node:child_process');
const { join, resolve } = require('node:path');
const { tmpdir } = require('node:os');
const { setupRecord, timestamp } = require('./helpers/setup-records.cjs');

const script = resolve(__dirname, '../../.agents/skills/aimovie-start/scripts/setup.cjs');
const testId = 'test-38ce6ee0-b8b1-4fff-856e-fc23e33efe94';
const confirmation = {
  at: timestamp, provenBy: 'tool', studioModelId: 'z_image', testId,
  result: { path: '/setup/test-image.png', sha256: 'a'.repeat(64) },
};

async function fixture(t) {
  const dir = await fs.mkdtemp(join(tmpdir(), 'aimovie-setup-status-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'setup.json');
  return {
    dir, file,
    write: (overrides) => fs.writeFile(file, JSON.stringify(setupRecord(overrides))),
    run(args = ['status'], input) {
      const child = spawnSync(process.execPath, [script, ...args], {
        env: { ...process.env, AIMOVIE_PROGRESS_DIR: dir, AIMOVIE_API_URL: 'http://127.0.0.1:1' },
        encoding: 'utf8', input: input === undefined ? undefined : JSON.stringify(input), timeout: 3000,
      });
      const output = (child.status === 0 ? child.stdout : child.stderr).trim();
      assert.match(output, /\{[^\n]*\}$/, output);
      return { exit: child.status, value: JSON.parse(output.split('\n').at(-1)) };
    },
  };
}

test('first launch is read-only, just launch persists, and unknown input is refused', async (t) => {
  const f = await fixture(t);
  assert.equal(f.run().value.ask, 'first_launch');
  assert.equal(f.run().value.ask, 'first_launch');
  assert.deepEqual(await fs.readdir(f.dir), []);
  assert.equal(f.run(['unknown']).value.code, 'input.invalid');
  assert.equal(f.run(['status', '--model', 'video']).value.code, 'input.invalid');
  assert.equal(f.run(['answer'], { answer: 'just_launch', words: 'Cloud only', extra: true }).value.code,
    'input.invalid');
  assert.deepEqual(f.run(['answer'], { answer: 'just_launch', words: 'Cloud only' }).value, { saved: true });
  assert.equal(f.run().value.ask, null);
});

test('a started record asks to continue until the director declines', async (t) => {
  const f = await fixture(t);
  await f.write({ startedAt: timestamp, models: { image: { confirmation }, video: {} } });
  const result = f.run().value;
  assert.equal(result.ask, 'continue');
  assert.equal(result.models.image.confirmed, true);
  assert.equal(result.models.video.confirmed, false);
  assert.equal(f.run(['answer'], { answer: 'decline_continue', words: 'Later' }).exit, 0);
  assert.equal(f.run().value.ask, null);
  assert.equal(f.run(['answer'], { answer: 'video_plays', value: true, words: 'yes' }).value.code,
    'answer.not_asked');
});

test('an unavailable engine says nothing about confirmed files until a known path actually changes', async (t) => {
  const f = await fixture(t);
  const folder = join(f.dir, 'ComfyUI');
  const model = join(f.dir, 'z_image_turbo_bf16.safetensors');
  await fs.mkdir(folder);
  await fs.writeFile(join(folder, 'main.py'), '');
  await fs.writeFile(model, 'ok');
  const stat = await fs.stat(model);
  const file = { name: 'z_image_turbo_bf16.safetensors', path: model, size: stat.size,
    modifiedAt: stat.mtime.toISOString(), at: timestamp, expectedSha256: 'b'.repeat(64), checksum: 'match' };
  await f.write({ startedAt: timestamp, completedAt: timestamp, engine: { folder },
    files: [file], models: { image: { confirmation }, video: { confirmation: {
      ...confirmation, studioModelId: 'ltx_video_2_3',
    } } } });
  assert.equal(f.run().value.complete, true);
  assert.equal(f.run(['answer'], { answer: 'engine_installed', value: false, words: 'No' }).value.code,
    'answer.not_asked');
  await fs.unlink(model);
  assert.equal(f.run().value.ask, 'recheck');
  assert.deepEqual(f.run().value.changed, ['image']);
  assert.equal(f.run().value.models.image.removal.reason, 'file_missing');
  assert.equal(f.run(['answer'], { answer: 'decline_recheck', model: 'image', words: 'Later' }).exit, 0);
  assert.equal(f.run().value.ask, null);
  await fs.rm(folder, { recursive: true });
  const missing = f.run().value;
  assert.ok(missing.changed.includes('video'));
  assert.equal(missing.models.video.removal.reason, 'engine_missing');
});

test('explicitly confirming the engine is absent clears both confirmations', async (t) => {
  const f = await fixture(t);
  await f.write({ startedAt: timestamp, completedAt: timestamp,
    models: { image: { confirmation }, video: { confirmation } } });
  assert.deepEqual(f.run(['answer'], { answer: 'engine_installed', value: false, words: 'Not installed' }).value,
    { saved: true });
  assert.deepEqual(f.run().value.changed, ['image', 'video']);
  await fs.writeFile(f.file, 'broken');
  assert.equal(f.run().value.code, 'record.damaged');
});
