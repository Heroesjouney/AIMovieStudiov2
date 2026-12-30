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
    for (const [, code] of text.matchAll(/`((?:flow|model|engine|storyboard|scene|take|file|input|journal|project|plan|step|consent|reservation|operation|generation|export|studio)\.[a-z_]+)`/g)) {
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
  const flow = fs.readFileSync(path.join(__dirname, '../../docs/features/aimovie-guided-project/contracts/cli.md'), 'utf8');
  const listed = contract.slice(contract.indexOf('## 6. Error codes'), contract.indexOf('## 7.'))
    + flow.slice(flow.indexOf('## 9. Error codes'), flow.indexOf('## 10.'));
  for (const [, code] of studioSources.matchAll(/'((?:input|journal|project|plan|step|consent|reservation|operation|generation|export|studio)\.[a-z_]*[a-z])'/g)) {
    assert.ok(listed.includes('`' + code + '`'), code);
  }
});

test('the start skill gives a link and reports local generation separately', () => {
  const start = read('aimovie-start/SKILL.md');
  const finish = start.slice(start.indexOf('## Finish for the user'));
  assert.match(finish, /\[Open AI Movie Studio\]\(http:\/\/localhost:3000\)/);
  assert.match(finish, /state whether local generation is available/);
  assert.match(start, /Distinguish “interface ready”, “local generation service ready”, and “generation not yet tested”/);
});

test('the tutor answers in the director’s language with exact names and visible results', () => {
  const tutor = read('aimovie-tutor/SKILL.md');
  assert.match(tutor, /in the user's language, defaulting to Ukrainian/);
  assert.match(tutor, /Verify the relevant button and tab names in the current interface/);
  assert.match(tutor, /Preserve exact English button\/tab labels/);
  assert.match(tutor, /what they should see after each step/);
});

test('keys are entered in the studio settings and never repeated', () => {
  const tutor = read('aimovie-tutor/SKILL.md');
  assert.match(tutor, /Settings → Cloud API Keys/);
  assert.match(tutor, /enter the key directly in the studio/);
  assert.match(tutor, /If they paste a key in chat[^.]*without repeating it/);
  assert.match(read('aimovie-cli/SKILL.md'), /show only whether keys are set/);
});

const guideFiles = ['aimovie-guide/SKILL.md', ...fs.readdirSync(path.join(skills, 'aimovie-guide/references'))
  .filter((name) => name.endsWith('.md')).map((name) => 'aimovie-guide/references/' + name)];
const leading = ['aimovie-start/SKILL.md', ...guideFiles];
const line = (text, ...words) => text.split('\n').some((row) => words.every((word) => word.test(row)));

test('opening the studio leads to a film without the director naming a skill', () => {
  const start = read('aimovie-start/SKILL.md');
  const finish = start.slice(start.indexOf('## Finish for the user'));
  assert.ok(line(finish, /`studio\.cjs films`/, /create the first film/i));
  assert.ok(line(finish, /\(\.\.\/aimovie-guide\/SKILL\.md\)/, /same conversation/, /without (?:the director|them) (?:having to )?nam/i));
  assert.doesNotMatch(start, /New Project/);
});

test('the guide leads from step to step', () => {
  const guide = read('aimovie-guide/SKILL.md');
  for (let number = 1; number <= 10; number++) assert.match(guide, new RegExp('^\\| ' + number + ' \\|', 'm'));
  assert.ok(line(guide, /`nextMove`/, /plain words/, /`ask`/, /`skill`/), 'the next move is followed');
  assert.ok(line(guide, /`decide`/, /`agree`/));
  assert.ok(line(guide, /never .*(?:decision|consent)/i, /`nextMove`|advice/));
  assert.ok(line(guide, /`finished`/, /what is finished/i, /`files find`/), 'AC-02 and AC-24');
  assert.ok(line(guide, /question/i, /answer .*first/i, /current step/i), 'AC-14');
  assert.ok(line(guide, /not now/i, /stop/i));
});

test('the guide names the three duties that no tool can check', () => {
  const duties = read('aimovie-guide/SKILL.md').split('## What no tool can check')[1].split(/^## /m)[0];
  assert.ok(line(duties, /director's own words/, /screenplay/i, /later work/i, /never|not/), 'AC-16');
  assert.ok(line(duties, /film folder/, /by hand/));
  assert.ok(line(duties, /`studio\.cjs`/, /`progress\.cjs`/, /API/, /storage/, /refus/), 'no change past the tool');
  assert.ok(line(duties, /never run `git clean -fdx`/i));
});

test('the leading skills name only commands and codes that exist, and each journal command is explained', () => {
  const tools = sources + read('aimovie-guide/scripts/files.cjs') + ['setup', 'setup-rules', 'engine', 'models', 'download']
    .map((name) => read('aimovie-start/scripts/' + name + '.cjs')).join('\n');
  for (const file of leading) {
    const text = read(file);
    verifyExamples(file, text);
    for (const [, code] of text.matchAll(/`((?:flow|model|engine|storyboard|scene|take|file|input|journal|project|plan|step|consent|reservation|operation|generation|export|studio)\.[a-z_]+)`/g)) {
      if (!/\.cjs$|^(?:studio|project)\.cjs/.test(code)) assert.ok(tools.includes("'" + code + "'"), file + ' ' + code);
    }
    for (const [, target] of text.matchAll(/\]\((?!https?:)([^)#]+)[^)]*\)/g)) {
      assert.ok(fs.existsSync(path.resolve(skills, path.dirname(file), target)), file + ' ' + target);
    }
    assert.doesNotMatch(text, /default (?:image |video )?model|\btest (?:offer|start|generation)\b/i, file);
  }
  const progress = read('aimovie-guide/references/progress.md');
  const usage = read('aimovie-guide/scripts/progress.cjs');
  for (const command of ['approve-idea', 'model', 'skip', 'leave-out', 'bring-back', 'decline-takes', 'ready-material',
    'files folder', 'files save', 'files find', 'files move', 'files leave', 'files remove-folder']) {
    assert.ok(progress.includes('`' + command), command);
    assert.ok(usage.includes(command.split(' ').at(-1)), command);
  }
  const flowGuide = guideFiles.map(read).join('\n');
  for (const code of ['flow.step_missing', 'flow.intake_needed', 'flow.cannot_skip', 'plan.incomplete', 'model.main_in_plan',
    'file.folder_tracked', 'file.folder_changed', 'file.name_taken', 'project.unknown_result', 'storyboard.changed']) {
    assert.ok(flowGuide.includes('`' + code + '`'), code);
  }
});

test('every skill is linked for Claude Code, never copied', () => {
  for (const name of fs.readdirSync(skills).filter((entry) => entry.startsWith('aimovie-'))) {
    const link = path.join(skills, '../../.claude/skills', name);
    assert.ok(fs.lstatSync(link).isSymbolicLink(), name);
    assert.equal(fs.realpathSync(link), fs.realpathSync(path.join(skills, name)));
  }
});

test('each refusal of the gateway has its next action in the CLI skill', () => {
  const texts = cliFiles.map(read).join('\n');
  const contract = fs.readFileSync(path.join(__dirname, '../../docs/features/aimovie-guided-project/contracts/cli.md'), 'utf8');
  const listed = [...contract.split('## 9. Error codes')[1].split('## 10.')[0].matchAll(/^\| `([a-z]+\.[a-z_]+)`/gm)].map(([, code]) => code);
  const gateway = listed.filter((code) => read('aimovie-cli/scripts/studio.cjs').includes("'" + code + "'"));
  assert.ok(gateway.length > 15);
  for (const code of gateway) assert.ok(texts.includes('`' + code + '`'), code);
  for (const option of ['--for', '--scene', '--kind', '--plan-scene', '--plan-reference', '--model', '--first-use-told']) {
    assert.ok(texts.includes('`' + option), option);
  }
  for (const command of ['films', 'project', 'models', 'intake', 'match', 'storyboard-answer', 'no-references']) {
    assert.ok(texts.includes('`' + command), command);
  }
});

test('the director gets a link to whatever was saved', () => {
  const inStudio = /http:\/\/localhost:3000\/project\/PROJECT_ID/;
  assert.ok(line(read(cliFiles[0]), /hands over/, /link/, inStudio), 'material in the studio');
  const files = read('aimovie-guide/references/progress.md').split('## The film\'s files')[1];
  assert.ok(line(files, /link/, /`file`/, /`files save`/, /`filesFolder`/, inStudio), 'working files');
});

test('the work skills use no default model, keep edits quick, and name the current step', () => {
  const files = [...cliFiles, 'aimovie-director/SKILL.md', 'aimovie-director/references/studio.md', 'aimovie-tutor/SKILL.md'];
  for (const file of files) {
    const text = read(file);
    assert.doesNotMatch(text, /call create_project|default (?:image |video )?model|leaving it out selects/i, file);
  }
  const cli = read(cliFiles[0]);
  assert.ok(line(cli, /edit/i, /at once/, /`recheck`/), 'AC-18');
  assert.ok(line(cli, /hands over/, /`usedAtStep`/, /current step/), 'AC-13');
  assert.ok(line(cli, /`found`/, /show/i, /instead of making it again/));
  assert.ok(line(read(cliFiles[1]), /`image_description`/, /without a description/), 'library images');
  assert.ok(line(read(cliFiles[2]), /`export\.scenes_not_ready`/, /`leave-out`/, /`export draft`/), 'AC-20');
  assert.ok(line(read('aimovie-director/SKILL.md'), /`storyboard-answer`/));
  for (const file of ['aimovie-director/SKILL.md', 'aimovie-tutor/SKILL.md']) assert.ok(line(read(file), /current step/), file);
});
