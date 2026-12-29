const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { spawnSync } = require('node:child_process');
const { join, resolve } = require('node:path');
const { tmpdir } = require('node:os');
const { passedRecord, previousRecords, setupRecord, skippedRecord, timestamp } = require('./helpers/setup-records.cjs');

const script = resolve(__dirname, '../../.agents/skills/aimovie-start/scripts/setup.cjs');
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

test('status is read-only and says that the check is needed until it passed or was skipped', async (t) => {
  const f = await fixture(t);
  const needed = { check: 'needed', passedAt: null, skippedAt: null, download: 'none' };
  assert.deepEqual(f.run().value, needed);
  assert.deepEqual(await fs.readdir(f.dir), []);
  for (const [name, record] of Object.entries(previousRecords())) {
    await fs.writeFile(f.file, JSON.stringify(record));
    assert.deepEqual(f.run().value, needed, name);
    assert.deepEqual(JSON.parse(await fs.readFile(f.file, 'utf8')), record, name);
  }
  await fs.writeFile(f.file, JSON.stringify(passedRecord()));
  assert.deepEqual(f.run().value, { ...needed, check: 'passed', passedAt: timestamp });
  await fs.writeFile(f.file, JSON.stringify(skippedRecord()));
  assert.deepEqual(f.run().value, { ...needed, check: 'skipped', skippedAt: timestamp });
  await fs.writeFile(f.file, 'broken');
  assert.equal(f.run().value.code, 'record.damaged');
});

test('a skip needs the words of the director, and unknown input is refused', async (t) => {
  const f = await fixture(t);
  for (const [args, input] of [
    [['unknown']], [['status', '--model', 'video']], [['check', '--model', 'image']],
    [['test', 'offer']], [['test', 'start']], [['test', 'status']], [['test', 'wait']], [['test', 'cancel']],
    [['finish']], [['remove-test-project']], [['download', 'list']], [['download', 'list', '--model', 'sound']],
    [['answer'], { answer: 'video_plays', value: true, words: 'Yes' }],
    [['skip-check'], {}], [['skip-check'], { words: ' ' }], [['skip-check'], { words: 'Skip', extra: true }],
    [['answer'], { answer: 'just_launch', words: 'Cloud only' }],
    [['answer'], { answer: 'decline_continue', words: 'Later' }],
    [['answer'], { answer: 'decline_recheck', model: 'image', words: 'Later' }],
    [['answer'], { answer: 'engine_folder', path: 'ComfyUI', words: 'Here' }],
    [['answer'], { answer: 'engine_installed', value: true, words: 'Yes', extra: true }],
  ]) assert.equal(f.run(args, input).value.code, 'input.invalid', JSON.stringify([args, input]));
  assert.deepEqual(await fs.readdir(f.dir), []);
  assert.deepEqual(f.run(['skip-check'], { words: 'Skip the check' }).value, { check: 'skipped' });
  assert.equal(f.run().value.check, 'skipped');
});

test('whether the engine is installed is not asked when its folder is known', async (t) => {
  const f = await fixture(t);
  await f.write({ engine: { folder: join(f.dir, 'ComfyUI') } });
  assert.equal(f.run(['answer'], { answer: 'engine_installed', value: false, words: 'No' }).value.code, 'answer.not_asked');
});
