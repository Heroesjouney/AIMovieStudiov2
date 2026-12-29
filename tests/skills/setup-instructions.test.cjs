const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { tmpdir } = require('node:os');
const { spawnSync } = require('node:child_process');

const repo = path.resolve(__dirname, '../..');
const skill = path.join(repo, '.agents/skills/aimovie-start');
const read = (file) => fs.readFileSync(file, 'utf8');
const contract = read(path.join(repo, 'docs/features/aimovie-first-setup/contracts/cli.md'));
const rows = (body) => [...body.matchAll(/^\| `([^`]+)` \|/gm)].map((match) => match[1]);

test('every contract command is documented and recognized by the CLI', (t) => {
  const guide = read(path.join(skill, 'references/setup.md'));
  const section = (body, delimiter) => body.split(delimiter)[1].split(/^## /m)[0];
  const expected = rows(section(contract, '## 2. Commands'));
  assert.deepEqual(rows(section(guide, '## Command reference')), expected);
  const directory = fs.mkdtempSync(path.join(tmpdir(), 'aimovie-setup-docs-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  for (const command of expected) {
    const args = command.replace(' [--model M]', '').split(' ');
    const input = command === 'answer' ? { answer: 'just_launch', words: 'Just launch' }
      : command === 'consent' ? { offerId: 'offer-00000000-0000-4000-8000-000000000001', words: 'Yes' } : undefined;
    const run = spawnSync(process.execPath, [path.join(skill, 'scripts/setup.cjs'), ...args], {
      env: { ...process.env, AIMOVIE_PROGRESS_DIR: directory, AIMOVIE_URL: 'http://127.0.0.1:1' },
      input: input ? JSON.stringify(input) : '', encoding: 'utf8', timeout: 4000,
    });
    assert.notEqual(run.status, null, command);
    assert.doesNotMatch(run.stderr, /"code":"input\.invalid"/, command);
  }
});

test('the startup skill asks first and gives the director words for every error', () => {
  const guide = read(path.join(skill, 'references/setup.md'));
  const start = read(path.join(skill, 'SKILL.md'));
  const codes = rows(contract.split('## 10. Error codes')[1].split('## 11.')[0]);
  assert.deepEqual(rows(guide.split('## Error codes')[1]), codes);
  assert.ok(start.indexOf('first_launch') < start.indexOf('## Start and verify'));
  assert.match(start, /references\/setup\.md/);
  assert.match(start, /Ukrainian/);
  assert.ok(fs.lstatSync(path.join(repo, '.claude/skills/aimovie-start')).isSymbolicLink());
  for (const state of ['continue', 'recheck', 'not_checked', 'not_proven', 'awaiting_director',
    'download_resume', 'image_first', 'studio_unavailable']) assert.ok(guide.includes('`' + state + '`'), state);
});

test('the guidance names the next action where the director could get stuck', () => {
  const guide = read(path.join(skill, 'references/setup.md'));
  const start = read(path.join(skill, 'SKILL.md'));
  const line = (body, ...words) => body.split('\n').some((row) => words.every((word) => word.test(row)));
  assert.ok(line(guide, /`mismatch`/, /move (it|the file)/i, /`check`/), 'AC-10b: the director can move the file');
  assert.ok(line(guide, /`record\.damaged`/, /rename/i, /`details\.file`/, /agree/i), 'damaged record recovery');
  assert.ok(line(start, /`record\.damaged`/, /references\/setup\.md/), 'the start skill leads to the recovery');
  assert.ok(line(guide, /test image/i, /one new image (test|attempt)/i, /both models/i), 'AC-14b: offer one new attempt');
  assert.ok(line(guide, /`awaiting_director`/, /open the test project/i), 'a place to play the video');
  assert.ok(line(start, /setup/i, /`check`/, /where ComfyUI is installed/i), 'AC-06: the check asks about the engine first');
});

test('every code and reason that the tool can print is documented in both places', () => {
  const guide = read(path.join(skill, 'references/setup.md'));
  const documented = rows(contract.split('## 10. Error codes')[1].split('## 11.')[0]);
  const printed = ['setup', 'setup-rules', 'engine', 'download'].flatMap((name) =>
    [...read(path.join(skill, 'scripts', name + '.cjs')).matchAll(/'([a-z]+\.[a-z_]+)'/g)].map((match) => match[1]))
    .filter((code) => !/\.(json|cjs|lock|py|exe)$/.test(code));
  assert.ok(printed.includes('setup.failed') && printed.includes('engine.not_local'));
  for (const code of new Set(printed)) assert.ok(documented.includes(code), code);
  for (const reason of ['studio_unavailable', 'contents_unreadable']) {
    assert.ok(guide.includes('`' + reason + '`'), reason);
    assert.ok(contract.includes('`' + reason + '`'), reason);
  }
});

test('the director hears about uncertainty, free space, and the risk of repeating a test', () => {
  const guide = read(path.join(skill, 'references/setup.md'));
  const paragraph = (heading, ...words) => guide.split('## ' + heading)[1].split(/^## /m)[0].split('\n')
    .some((row) => words.every((word) => word.test(row)));
  assert.ok(paragraph('Checking the computer', /`not_proven`/, /not guaranteed.*ask whether/i), 'AC-04: success is not guaranteed');
  assert.ok(paragraph('Checking the computer', /free space/i, /`volumes`/, /every check/i, /unknown/i), 'AC-03: free space');
  assert.ok(paragraph('Testing and finishing', /`test_image_gone`/, /before asking/i, /fail\w* or (is )?stopped/i, /both/i),
    'a repeated image test can end both confirmations');
});
