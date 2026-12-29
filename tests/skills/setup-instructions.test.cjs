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
