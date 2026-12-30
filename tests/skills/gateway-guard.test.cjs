const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { readdirSync, readFileSync } = require('node:fs');
const { writeFile } = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');
const { flowFilm } = require('./helpers/film.cjs');

const repo = path.resolve(__dirname, '../..');
const hook = path.join(repo, '.agents/hooks/studio-gateway.cjs');
const cli = 'node ./.agents/skills/aimovie-cli/scripts/studio.cjs';

test('every request of the gateway names it, and keeps the content type of the call', async (t) => {
  const film = await flowFilm(t);
  const file = path.join(film.fake.progressDir, 'lamp.png');
  await writeFile(file, 'lamp');
  await film.ok(['call', 'update_scene'], { path: { scene_id: 's1' }, body: { description: 'Fog' } });
  await film.ok(['call', 'upload_image'], { form: { file } });
  const { requests } = film.fake;
  for (const { method, path: url, client } of requests) assert.equal(client, 'studio-cli', method + ' ' + url);
  const types = requests.filter(({ method }) => ['PUT', 'POST'].includes(method))
    .map(({ contentType }) => contentType.split(';')[0]);
  assert.deepEqual(types, ['application/json', 'multipart/form-data']);
});

test('the interface names itself in its one way to the API', () => {
  const source = readFileSync(path.join(repo, 'frontend/src/lib/api.ts'), 'utf8');
  const apiFetch = source.slice(source.indexOf('async function apiFetch('), source.indexOf('// Types'));
  assert.match(apiFetch, /new Headers\(init\?\.headers\)/);
  assert.match(apiFetch, /headers\.set\("X-AIMovie-Client", "studio-ui"\)/);
  assert.deepEqual(callsOf('fetch', source).filter((call) => call !== ''), ['input, { ...init, headers }']);
});

// The arguments of every call of a function, up to its closing bracket.
function callsOf(name, source) {
  return [...source.matchAll(new RegExp('\\b' + name + '\\(', 'g'))].map(({ index }) => {
    const from = source.indexOf('(', index);
    let depth = 0;
    let at = from;
    do {
      depth += { '(': 1, ')': -1 }[source[at]] ?? 0;
      at += 1;
    } while (depth && at < source.length);
    return source.slice(from + 1, at - 1);
  });
}

test('no other part of the interface sends a change on its own', () => {
  const folder = path.join(repo, 'frontend/src');
  const files = readdirSync(folder, { recursive: true }).filter((file) => /\.[jt]sx?$/.test(file));
  assert.ok(files.length > 20);
  for (const file of files) {
    const source = readFileSync(path.join(folder, file), 'utf8');
    // A prepared request can hold a change that the call of fetch does not show.
    assert.doesNotMatch(source, /XMLHttpRequest|sendBeacon|\baxios\b|\bnew Request\(/, file);
    if (file === path.join('lib', 'api.ts')) continue;
    // With options, a request can be a change. It belongs in api.ts, which names the interface.
    for (const call of callsOf('fetch', source)) assert.match(call.trim(), /^(?:`[^`]*`|'[^']*'|"[^"]*"|[\w.]+)$/, file + ': ' + call);
  }
});

function decide(tool_name, tool_input) {
  const run = spawnSync(process.execPath, [hook], { encoding: 'utf8', cwd: repo,
    input: JSON.stringify({ hook_event_name: 'PreToolUse', cwd: repo, tool_name, tool_input }) });
  assert.ok([0, 2].includes(run.status), run.stderr);
  if (run.status === 2) assert.match(run.stderr, /studio\.cjs/);
  return run.status === 2 ? 'refused' : 'allowed';
}

test('the hook refuses changes sent past the gateway', () => {
  for (const command of [
    'curl -X POST http://localhost:8001/api/projects/ -d \'{"name":"Lake"}\'',
    'curl --request DELETE "http://127.0.0.1:3000/api/scenes/forest/s1"',
    'curl -sS -d @body.json http://localhost:8188/prompt',
    'curl -F file=@fox.png http://localhost:8001/api/assets/upload',
    'curl --json \'{}\' localhost:8001/api/projects/',
    'Invoke-RestMethod -Method Post -Uri http://localhost:8001/api/projects/ -Body $body',
    'python3 - <<EOF\nimport requests\nurl = "http://localhost:8001/api/projects/"\nrequests.post(url, json={})\nEOF',
    'node -e "fetch(\'http://localhost:8001/api/projects/\', { method: \'POST\' })"',
    cli + ' films && curl -XDELETE http://localhost:8001/api/projects/forest',
    'rm backend/assets/forest/scenes.json',
    'echo "{}" > backend/assets/forest/scenes.json',
    'cp fox.png backend/assets/forest/images/fox.png',
    'cd backend/assets/forest && rm scenes.json',
    'sed -i "" "s/a/b/" ./backend/assets/forest/shots.json',
  ]) assert.equal(decide('Bash', { command }), 'refused', command);
  for (const command of [
    'Remove-Item -Recurse .\\backend\\assets\\forest',
    'Set-Content -Path "backend\\assets\\forest\\scenes.json" -Value "{}"',
  ]) assert.equal(decide('PowerShell', { command }), 'refused', command);
  for (const tool of ['Write', 'Edit']) {
    assert.equal(decide(tool, { file_path: path.join(repo, 'backend/assets/forest/scenes.json') }), 'refused', tool);
  }
  assert.equal(decide('Write', { file_path: 'backend/core/../assets/forest/scenes.json' }), 'refused');
});

test('the hook lets reads, health checks, and the skills through', () => {
  for (const command of [
    'curl -s http://localhost:8001/health',
    'curl http://localhost:8001/api/projects/ | jq .',
    'curl -I http://localhost:3000',
    'curl -sf -o /dev/null http://localhost:8188/system_stats || echo down',
    'git commit -m "refuse POST to http://localhost:8001"',
    'curl http://127.0.0.1:8188/system_stats',
    cli + ' call create_scene --project demo --input - <<\'JSON\'\n{"body":{"name":"POST http://localhost:8001"}}\nJSON',
    cli + ' call delete_scene --project demo --base http://127.0.0.1:8001 --json \'{"path":{"scene_id":"s1"}}\'',
    'node ./.agents/skills/aimovie-cli/scripts/start.cjs',
    'curl -X POST https://example.test/api/projects/ -d x',
    'ls backend/assets/forest',
    'cp backend/assets/forest/images/fox.png /tmp/fox.png',
    'git status --short',
    'cd backend && python main.py serve --port 8001',
  ]) assert.equal(decide('Bash', { command }), 'allowed', command);
  assert.equal(decide('Write', { file_path: path.join(repo, 'backend/app.py') }), 'allowed');
  assert.equal(decide('Read', { file_path: path.join(repo, 'backend/assets/forest/scenes.json') }), 'allowed');
});

test('the hook recognizes ordinary programs that write into the stored files', () => {
  // The project as Git Bash and WSL name it.
  const bare = repo.replace(/\\/g, '/').replace(/^[a-z]:/i, '');
  for (const command of [
    'ffmpeg -y -i /tmp/in.mov -c:v libx264 backend/assets/forest/videos/river.mp4',
    'curl -sL -o backend/assets/forest/images/fox.png https://example.test/fox.png',
    'curl -sLo backend/assets/forest/images/fox.png https://example.test/fox.png',
    'curl --output=backend/assets/forest/images/fox.png https://example.test/fox.png',
    'cd backend/assets/forest/images && curl -O https://example.test/fox.png',
    'wget -P backend/assets/forest/images https://example.test/fox.png',
    'tar -xzf film.tgz -C backend/assets',
    'tar xf film.tar --directory backend/assets/forest',
    'cd backend/assets && tar xf /tmp/film.tar',
    'unzip film.zip -d backend/assets/forest',
    'for file in a.json b.json; do rm backend/assets/forest/$file; done',
    'for file in backend/assets/forest/*.json; do rm "$file"; done',
    'folder=backend/assets/forest; rm "$folder/scenes.json"',
    'if true; then rm backend/assets/forest/scenes.json; fi',
    'bash -c "rm backend/assets/forest/scenes.json"',
    'bash -lc "rm \\"backend/assets/forest/scenes.json\\""',
    "sh -c 'cd backend && rm -r assets/forest'",
    'bash -c "curl -d {} http://localhost:8001/api/projects/"',
    'bash <<EOF\nrm backend/assets/forest/scenes.json\nEOF',
    'rm -rf backend', 'rm -rf ./backend/', 'rm -rf backend/*', 'rm -rf backend/ass*', 'mv backend old', 'rm -rf .',
    'find backend/assets -name "*.json" -delete',
    'find backend/assets -name "*.json" -exec rm {} \\;',
    'find backend/assets -type f -exec sed -i "" s/a/b/ {} +',
    'find /tmp/new -type f -exec cp {} backend/assets/forest/ \\;',
    `rm "/c${bare}/backend/assets/forest/scenes.json"`,
    `cd "/c${bare}/backend" && rm assets/forest/scenes.json`,
    `rm "/mnt/c${bare}/backend/assets/forest/scenes.json"`,
  ]) assert.equal(decide('Bash', { command }), 'refused', command);
  for (const command of [
    'Get-ChildItem ".\\docs\\"; Remove-Item ".\\backend\\assets\\forest\\scenes.json"',
    'Remove-Item -Recurse ".\\backend\\assets\\forest\\"',
    'Remove-Item -Recurse backend',
    'Invoke-WebRequest https://example.test/fox.png -OutFile backend\\assets\\forest\\images\\fox.png',
    'Expand-Archive film.zip -DestinationPath .\\backend\\assets\\forest',
    '$folder = ".\\backend\\assets\\forest"; Remove-Item "$folder\\scenes.json"',
  ]) assert.equal(decide('PowerShell', { command }), 'refused', command);
  assert.equal(decide('Write', { file_path: '/c' + bare + '/backend/assets/forest/scenes.json' }), 'refused');
});

test('the hook recognizes ComfyUI and the studio on any port', () => {
  for (const command of [
    'curl -d @flow.json http://127.0.0.1:8000/prompt',
    'curl -X POST http://localhost:8189/interrupt',
    'curl -F image=@fox.png http://192.168.1.20:9000/upload/image',
    'curl -X POST http://engine.example.test:8188/prompt -d @flow.json',
    'curl -X DELETE http://localhost:8010/api/scenes/forest/s1',
    'base=http://localhost:8010; curl -X DELETE $base/api/scenes/forest/s1',
  ]) assert.equal(decide('Bash', { command }), 'refused', command);
  for (const command of [
    'curl http://127.0.0.1:8000/system_stats',
    'curl -X POST http://localhost:5000/api/orders -d x',
    'curl -X POST https://example.test/prompt -d x',
  ]) assert.equal(decide('Bash', { command }), 'allowed', command);
});

test('the hook lets harmless commands through that only look like a change', () => {
  for (const command of [
    'gh pr create --title "Guard" --body "The studio refuses POST to http://localhost:8001/api/projects/"',
    'gh pr create --body "$(cat <<\'EOF\'\nThe "guard" refuses\nPOST http://localhost:8001; it stays\nEOF\n)"',
    'find backend/assets -name "*.json" -exec wc -c {} +',
    'find backend/assets -name "*.json" -exec cat {} \\;',
    'find backend -name __pycache__ -exec rm -r {} +',
    'rm -rf backend/__pycache__ backend/*.pyc',
    'rm -rf frontend/.next', 'mkdir -p backend', 'touch backend/app.py', 'mv /tmp/notes.md .', 'mv /tmp/app.py backend/',
    'ffmpeg -i backend/assets/forest/videos/river.mp4 /tmp/river.mov',
    'ffmpeg -i /tmp/river.mov -attach backend/assets/forest/notes.txt -metadata:s:t mimetype=text/plain /tmp/preview.mkv',
    'ffprobe -v error backend/assets/forest/videos/river.mp4',
    'tar -czf /tmp/film.tgz -C backend/assets forest',
    'unzip -l backend/assets/forest/film.zip',
    'curl -s http://localhost:8001/assets/forest/images/fox.png -o /tmp/fox.png',
    'for file in backend/assets/forest/*.json; do wc -c "$file"; done',
    'bash -c "ls backend/assets/forest"',
    'grep -o name backend/assets/forest/scenes.json',
    'node --test tests/skills/*.test.cjs',
  ]) assert.equal(decide('Bash', { command }), 'allowed', command);
  for (const command of ['Get-ChildItem ".\\backend\\assets\\"; Get-Content ".\\docs\\a.md"', 'Remove-Item "$env:TEMP\\film"']) {
    assert.equal(decide('PowerShell', { command }), 'allowed', command);
  }
});

test('a health read followed by a documentation read remains harmless', () => {
  const command = 'curl -s http://localhost:8001/health && sed -n /POST/p docs/idea-brief.md';
  assert.equal(decide('Bash', { command }), 'allowed');
});

const patch = (...files) => ['*** Begin Patch', ...files.flatMap((file) => [file, '@@', '-a', '+b']), '*** End Patch'].join('\n');

test('the hook reads the files of a Codex patch', () => {
  for (const files of [
    ['*** Update File: backend/app.py', '*** Update File: backend/assets/forest/scenes.json'],
    ['*** Add File: ' + path.join(repo, 'backend/assets/forest/new.json')],
    ['*** Delete File: backend/assets/forest/scenes.json'],
    ['*** Update File: scenes.json\n*** Move to: backend/assets/forest/scenes.json'],
  ]) assert.equal(decide('apply_patch', { command: patch(...files) }), 'refused', files.join());
  assert.equal(decide('apply_patch', { command: patch('*** Update File: docs/backend-assets.md') }), 'allowed');
});

test('input that the hook cannot read passes with a warning, because the studio still refuses', () => {
  for (const input of ['not JSON', '[]', '{"tool_name":"Bash","tool_input":{"cmd":["rm"]}}', '{"tool_name":"apply_patch","tool_input":{}}']) {
    const run = spawnSync(process.execPath, [hook], { input, encoding: 'utf8' });
    assert.equal(run.status, 0, input);
    assert.match(JSON.parse(run.stdout).systemMessage, /could not read/, input);
  }
});

const settings = (file) => JSON.parse(readFileSync(path.join(repo, file), 'utf8')).hooks.PreToolUse[0];
const direct = JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'curl -X POST http://localhost:8001/api/projects/' } });

test('Claude Code runs the shared hook for shell commands and file edits', () => {
  const { matcher, hooks: [{ command, args }] } = settings('.claude/settings.json');
  assert.deepEqual(matcher.split('|'), ['Bash', 'PowerShell', 'Write', 'Edit', 'NotebookEdit']);
  const run = spawnSync(command, args.map((arg) => arg.replace('${CLAUDE_PROJECT_DIR}', repo)), { input: direct });
  assert.equal(run.status, 2);
});

test('Codex runs the shared hook for shell commands and patches, from any folder of the project', () => {
  const { matcher, hooks: [{ command }] } = settings('.codex/hooks.json');
  for (const tool of ['Bash', 'apply_patch']) assert.match(tool, new RegExp(matcher));
  const run = spawnSync(command, { input: direct, shell: true, cwd: path.join(repo, 'docs') });
  assert.equal(run.status, 2);
});

test('the CLI skill says what to do after the refusal of the studio', () => {
  const row = readFileSync(path.join(repo, '.agents/skills/aimovie-cli/SKILL.md'), 'utf8').split('\n')
    .find((line) => line.includes('`gateway.required`'));
  assert.ok(row);
  assert.match(row, /call OPERATION/);
  assert.match(row, /reload/);
});
