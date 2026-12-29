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
const section = (body, heading) => body.split('\n' + heading)[1].split(/^## /m)[0];
// The guided project replaces the check and adds to the older contract, which still describes downloads.
const guided = section(read(path.join(repo, 'docs/features/aimovie-guided-project/contracts/cli.md')), '## 2. Studio check');
const isCode = (row) => /^[a-z]+\.[a-z_]+$/.test(row);
const codes = [...new Set([...rows(contract.split('## 10. Error codes')[1].split('## 11.')[0]), ...rows(guided.split('### `answer`')[1]).filter(isCode)])];

test('every contract command is documented and recognized by the CLI', (t) => {
  const guide = read(path.join(skill, 'references/setup.md'));
  const table = guided.split('### `status`')[0];
  const current = [...table.matchAll(/^\| (`[^|]+`) \|/gm)].flatMap(([, cell]) => cell.split(', ').map((name) => name.slice(1, -1)));
  const documented = rows(section(guide, '## Command reference'));
  const bare = (command) => command.replace(/ \[?--model M\]?$/, '');
  assert.ok(current.includes('skip-check'));
  for (const command of current) assert.ok(documented.map(bare).includes(bare(command)), command);
  const older = rows(section(contract, '## 2. Commands')).map(bare);
  for (const command of documented.map(bare)) assert.ok([...current.map(bare), ...older].includes(command), command);
  const directory = fs.mkdtempSync(path.join(tmpdir(), 'aimovie-setup-docs-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  for (const command of documented) {
    const args = bare(command).split(' ');
    const input = command === 'answer' ? { answer: 'engine_installed', value: true, words: 'Yes' }
      : command === 'skip-check' ? { words: 'Skip it' }
      : command === 'consent' ? { offerId: 'offer-00000000-0000-4000-8000-000000000001', words: 'Yes' } : undefined;
    const run = spawnSync(process.execPath, [path.join(skill, 'scripts/setup.cjs'), ...args], {
      env: { ...process.env, AIMOVIE_PROGRESS_DIR: directory, AIMOVIE_URL: 'http://127.0.0.1:1' },
      input: input ? JSON.stringify(input) : '', encoding: 'utf8', timeout: 4000,
    });
    assert.notEqual(run.status, null, command);
    assert.doesNotMatch(run.stderr, /"code":"input\.invalid"/, command);
  }
});

test('the startup skill checks without asking and gives the director words for every error', () => {
  const guide = read(path.join(skill, 'references/setup.md'));
  const start = read(path.join(skill, 'SKILL.md'));
  assert.deepEqual(rows(guide.split('## Error codes')[1]).sort(), [...codes].sort());
  assert.ok(start.indexOf('`needed`') > 0 && start.indexOf('`needed`') < start.indexOf('## Start and verify'));
  for (const gone of ['first_launch', 'just_launch', 'decline_continue', 'decline_recheck', 'nextStep']) {
    assert.ok(!guide.includes(gone) && !start.includes(gone), gone);
  }
  assert.match(start, /references\/setup\.md/);
  assert.match(start, /Ukrainian/);
  assert.ok(fs.lstatSync(path.join(repo, '.claude/skills/aimovie-start')).isSymbolicLink());
  for (const state of ['needed', 'passed', 'skipped', 'not_checked', 'unconfirmed', 'installed', 'folder', 'not_proven',
    'awaiting_director', 'image_first', 'studio_unavailable']) assert.ok(guide.includes('`' + state + '`'), state);
});

test('the guidance names the next action where the director could get stuck', () => {
  const guide = read(path.join(skill, 'references/setup.md'));
  const start = read(path.join(skill, 'SKILL.md'));
  const line = (body, ...words) => body.split('\n').some((row) => words.every((word) => word.test(row)));
  assert.ok(line(guide, /`mismatch`/, /move (it|the file)/i, /`download list`/), 'AC-10b: the director can move the file');
  assert.ok(line(guide, /`record\.damaged`/, /rename/i, /`details\.file`/, /agree/i), 'damaged record recovery');
  assert.ok(line(start, /`record\.damaged`/, /references\/setup\.md/), 'the start skill leads to the recovery');
  assert.ok(line(guide, /test image/i, /one new image (test|attempt)/i, /both models/i), 'AC-14b: offer one new attempt');
  assert.ok(line(guide, /`awaiting_director`/, /open the test project/i), 'a place to play the video');
  assert.ok(line(start, /`check`/, /where ComfyUI is installed/i), 'the check asks about the engine first');
  assert.ok(line(guide, /fix it now/i, /skip/i, /`skip-check`/), 'AC-04: the choice after a problem');
});

test('every code and reason that the tool can print is documented in both places', () => {
  const guide = read(path.join(skill, 'references/setup.md'));
  const printed = ['setup', 'setup-rules', 'engine', 'models', 'download'].flatMap((name) =>
    [...read(path.join(skill, 'scripts', name + '.cjs')).matchAll(/'([a-z]+\.[a-z_]+)'/g)].map((match) => match[1]))
    .filter((code) => !/\.(json|cjs|lock|py|exe)$/.test(code));
  assert.ok(printed.includes('setup.failed') && printed.includes('engine.not_local'));
  for (const code of new Set(printed)) assert.ok(codes.includes(code), code);
  for (const reason of ['studio_unavailable', 'contents_unreadable']) {
    assert.ok(guide.includes('`' + reason + '`'), reason);
    assert.ok(contract.includes('`' + reason + '`'), reason);
  }
});

test('the director hears about uncertainty, free space, and the risk of repeating a test', () => {
  const guide = read(path.join(skill, 'references/setup.md'));
  const paragraph = (heading, ...words) => guide.split('## ' + heading)[1].split(/^## /m)[0].split('\n')
    .some((row) => words.every((word) => word.test(row)));
  assert.ok(paragraph('Downloading and checking files', /`not_proven`/, /not guaranteed.*ask whether/i), 'AC-04: success is not guaranteed');
  assert.ok(paragraph('Checking the studio', /free space/i, /`volumes`/, /every check/i, /unknown/i), 'AC-03: free space');
  assert.ok(paragraph('Testing and finishing', /`test_image_gone`/, /before asking/i, /fail\w* or (is )?stopped/i, /both/i),
    'a repeated image test can end both confirmations');
});
