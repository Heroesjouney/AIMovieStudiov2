const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const skills = path.join(__dirname, '../../.agents/skills');
const read = (file) => fs.readFileSync(path.join(skills, file), 'utf8');
const cliFiles = ['aimovie-cli/SKILL.md', 'aimovie-cli/references/api.md', 'aimovie-cli/references/editor.md'];
const sources = ['aimovie-cli/scripts/studio.cjs', 'aimovie-cli/scripts/start.cjs',
  'aimovie-cli/scripts/storyboard.cjs', 'aimovie-guide/scripts/progress.cjs', 'aimovie-guide/scripts/journal.cjs']
  .map(read).join('\n');
const schema = require('../../.agents/skills/aimovie-cli/references/openapi.json');
const { operationClasses } = require('../../.agents/skills/aimovie-cli/scripts/policy.cjs');

function verifyExamples(file, contents) {
  for (const [, json] of contents.matchAll(/```json\s*\n([\s\S]*?)```/g)) {
    assert.doesNotThrow(() => JSON.parse(json), file);
  }
  for (const [, json] of contents.matchAll(/`(\{[^\n`]+\})`/g)) {
    if (json.startsWith('{"')) assert.doesNotThrow(() => JSON.parse(json), file + ' ' + json);
  }
}

test('CLI references use guarded commands, valid operations, options, and error codes', () => {
  const operations = new Set(Object.entries(schema.paths).flatMap(([url, methods]) => {
    const delimiter = url.startsWith('/api/') ? '_api_' + url.split('/')[2] + '_'
      : url === '/health' ? '_health_get' : '__get';
    return Object.values(methods).map(({ operationId }) => operationId.split(delimiter)[0]);
  }));
  for (const file of cliFiles) {
    const text = read(file);
    assert.doesNotMatch(text, /\b(?:call|job) (?:render_timeline|export_edl|export_xml)\b/, file);
    verifyExamples(file, text);
    for (const [, name] of text.matchAll(/`(?:call|job) ([a-z][a-z_]+)\b/g)) {
      assert.ok(operations.has(name) && operationClasses[name], file + ' ' + name);
    }
    for (const [, code] of text.matchAll(/`((?:input|journal|project|plan|step|consent|reservation|operation|generation|export|studio)\.[a-z_]+)`/g)) {
      assert.ok(sources.includes("'" + code + "'"), file + ' ' + code);
    }
    for (const [, option] of text.matchAll(/`--([a-z-]+)(?:\s[^`]*)?`/g)) {
      assert.ok(sources.includes("'" + option + "'") || sources.includes('flags.' + option), file + ' --' + option);
    }
  }
  const overview = read(cliFiles[0]);
  for (const command of ['review', 'confirm', 'export']) {
    assert.ok(sources.includes("command === '" + command + "'"));
    assert.ok(overview.includes('`' + command), command + ' is explained by the CLI skill');
  }
  assert.match(overview, /up to three times/);
  assert.match(read(cliFiles[1]), /"model_id":"qwen_image_edit"/);
  assert.match(read(cliFiles[2]), /sound is excluded.*relink/is);
});

module.exports = { verifyExamples };

test('guide instructions preserve the director handoff and use saved plan transitions', () => {
  const files = ['aimovie-guide/SKILL.md', 'aimovie-guide/references/progress.md',
    'aimovie-guide/references/generation.md', 'aimovie-guide/references/production.md'];
  const guide = read(files[0]);
  assert.match(guide, /`review --project P`/);
  assert.match(guide, /aimovie-director[\s\S]*one per shot[\s\S]*story order/);
  assert.match(guide, /`outsidePlan`/);
  const progress = read(files[1]);
  assert.match(progress, /director's own words/);
  for (const command of ['draft', 'approve', 'reject', 'step', 'approve-takes', 'accept-losses', 'consent', 'release', 'link-project', 'other-film']) {
    assert.ok(progress.includes('`' + command + '`'), command);
    assert.ok(sources.includes("'" + command + "'"), command);
  }
  for (const file of files) {
    const text = read(file);
    verifyExamples(file, text);
    assert.doesNotMatch(text, /\bresumeFile\b|--submit-only --out|stages\s*=\s*@|next\s*=\s*'/, file);
  }
  assert.match(read(files[3]), /`export_matches`/);
});

test('help lists every command and option, and the contract lists every error code', () => {
  const { execFileSync } = require('node:child_process');
  const help = execFileSync(process.execPath, [path.join(skills, 'aimovie-cli/scripts/studio.cjs'), 'help'], { encoding: 'utf8' });
  const contract = fs.readFileSync(path.join(__dirname, '../../docs/features/aimovie-skills-polish/contracts/cli.md'), 'utf8');
  for (const command of ['review', 'confirm', 'export check', 'film', 'draft', 'edl', 'xml', 'call', 'job', 'resume', 'finish',
    'shot', 'clip', 'regenerate', 'duplicate', 'link', 'breakdown', 'timeline', 'previs', 'capture', 'overview', 'routes',
    'schema', 'download', 'presets', 'sample', 'health', '--session', '--step', '--once', '--submit-only', '--preview']) {
    assert.ok(help.includes(command), command);
  }
  assert.doesNotMatch(help, /call: --out FILE for EDL/);
  const studioSources = ['aimovie-cli/scripts/studio.cjs', 'aimovie-cli/scripts/storyboard.cjs', 'aimovie-cli/scripts/start.cjs',
    'aimovie-guide/scripts/journal.cjs', 'aimovie-guide/scripts/progress.cjs'].map(read).join('\n');
  const listed = contract.slice(contract.indexOf('## 6. Error codes'), contract.indexOf('## 7.'));
  for (const [, code] of studioSources.matchAll(/'((?:input|journal|project|plan|step|consent|reservation|operation|generation|export|studio)\.[a-z_]*[a-z])'/g)) {
    assert.ok(listed.includes('`' + code + '`'), code);
  }
});
