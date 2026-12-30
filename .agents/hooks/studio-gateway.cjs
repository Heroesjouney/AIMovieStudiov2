// Runs before a tool of an AI agent and refuses changes that go past the studio gateway (ADR-0005).
// Claude Code and Codex send the same input: JSON with tool_name and tool_input. Exit code 2 refuses the action,
// and the agent reads the reason from stderr. This prevents accidents; it does not stop a deliberate bypass.
const { readFileSync } = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
const storage = path.join(root, 'backend', 'assets');
const gateway = 'node .agents/skills/aimovie-cli/scripts/studio.cjs call OPERATION';
const reasons = {
  request: 'This sends a change to the studio or to ComfyUI past the studio gateway. Use: ' + gateway,
  storage: 'This changes the studio\'s stored files past the studio gateway. Use: ' + gateway,
};

const address = /(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]):(?:8001|3000|8188)\b/i;
const skillScript = /^node(?:\.exe)?$/i;
const skillPath = /(?:^|\/)\.(?:agents|claude)\/skills\/[^/]+\/scripts\/[^/]+\.cjs$/;
// Programs that only show or store text, so a request inside their arguments is not sent.
const textOnly = new Set(['git', 'grep', 'rg', 'cat', 'echo', 'printf', 'ls', 'head', 'tail', 'find']);
const curlSends = /(?:-X|--request)[\s=]*['"]?(?:POST|PUT|PATCH|DELETE)\b|\s-[A-Za-z]*[dFT](?=[\s'"@{=]|$)|\s--(?:data|form|json|upload-file)/;
const curlReads = /\s(?:-G|--get)\b/;
const codeSends = /\b(?:POST|PUT|PATCH|DELETE)\b|-Method\s+['"]?(?:post|put|patch|delete)\b|\.(?:post|put|patch|delete)\(|--post-(?:data|file)|\b(?:urlopen|Request)\([^)]*data\s*=/;
const codeSendsAnyCase = /-Method\s+['"]?(?:post|put|patch|delete)\b/i;
const codeWrites = /writeFile|appendFile|copyFile|createWriteStream|unlink|rmSync|rmtree|\brm\(|rename|write_text|write_bytes|shutil\.|os\.remove|json\.dump\(|open\([^)]*,\s*(?:mode\s*=\s*)?['"][wax]/;

const changesEveryPath = new Set(['rm', 'rmdir', 'unlink', 'touch', 'mkdir', 'truncate', 'tee', 'mv', 'chmod', 'del', 'erase',
  'rd', 'move', 'ren', 'remove-item', 'ri', 'set-content', 'add-content', 'clear-content', 'out-file', 'new-item', 'ni',
  'move-item', 'mi', 'rename-item', 'tee-object']);
const changesLastPath = new Set(['cp', 'rsync', 'install', 'ln', 'copy', 'copy-item', 'cpi']);

function isStored(file, folder) {
  // The shell fills in the variable later, for example $PWD/backend/assets/forest.
  if (/^\$/.test(file)) return /\/backend\/assets(?:\/|$)/.test(file);
  // Windows and macOS do not tell upper and lower case apart in file names.
  const place = path.relative(storage.toLowerCase(), path.resolve(folder, file).toLowerCase());
  return place === '' || (place.split(path.sep)[0] !== '..' && !path.isAbsolute(place));
}

// Splits a command line into the commands it runs. Each has its words, the files it is redirected to, and the text
// that it gets as a here-document.
function readCommands(line) {
  const commands = [];
  const waiting = [];
  let current;
  let word = null;
  let target = null;
  const start = () => { current = { words: [], writes: [], text: '', input: '' }; };
  const endWord = () => {
    if (word === null) return;
    if (target === 'write') current.writes.push(word);
    else if (target === 'here') waiting.push({ tag: word, command: current });
    else if (target === null) current.words.push(word);
    word = target = null;
  };
  const endCommand = () => {
    endWord();
    target = null;
    if (current.words.length || current.writes.length) commands.push(current);
    start();
  };
  start();
  for (let at = 0; at < line.length; at += 1) {
    const char = line[at];
    if (char === '\n') {
      endCommand();
      while (waiting.length) {
        const { tag, command } = waiting.shift();
        const rest = line.slice(at + 1);
        const end = rest.match(new RegExp('^[ \\t]*' + tag.replace(/[^\w]/g, '\\$&') + '[ \\t]*$', 'm'));
        const length = end ? end.index + end[0].length : rest.length;
        command.input += rest.slice(0, end ? end.index : length);
        at += length;
      }
    } else if (char === "'" || char === '"') {
      let end = at + 1;
      while (end < line.length && line[end] !== char) end += char === '"' && line[end] === '\\' ? 2 : 1;
      word = (word ?? '') + line.slice(at + 1, end).replace(/\\(?=[\w.])/g, '/');
      current.text += line.slice(at, end + 1);
      at = end;
    } else if (char === '\\') {
      // In front of a folder name this is a Windows path; elsewhere it protects the next character.
      const next = line[at + 1] ?? '';
      if (/[\w.]/.test(next)) word = (word ?? '') + '/';
      else {
        if (next !== '\n') word = (word ?? '') + next;
        at += 1;
      }
      current.text += next === '\n' ? ' ' : char;
    } else if (char === '#' && word === null) {
      while (at + 1 < line.length && line[at + 1] !== '\n') at += 1;
    } else if (char === '<' && line[at + 1] === '<' && line[at + 2] !== '<') {
      endWord();
      target = 'here';
      at += line[at + 2] === '-' ? 2 : 1;
    } else if (char === '>') {
      if (/^\d$/.test(word ?? '')) word = null;
      endWord();
      if (line[at + 1] === '>') at += 1;
      if (line[at + 1] === '|') at += 1;
      // 2>&1 joins two outputs and writes no file.
      if (line[at + 1] === '&') while (/[&\d-]/.test(line[at + 1] ?? '')) at += 1;
      else target = 'write';
    } else if (char === '&' && line[at + 1] === '>') {
      endWord();
    } else if (/[;|&()]/.test(char)) {
      endCommand();
    } else if (/\s/.test(char)) {
      endWord();
      current.text += char;
    } else {
      word = (word ?? '') + char;
      current.text += char;
    }
  }
  endCommand();
  return commands;
}

const programOf = (word = '') => word.split('/').at(-1).replace(/\.exe$/i, '').toLowerCase();

// Leaves out what stands in front of the program: variables, sudo, and similar.
function withoutPrefix(words) {
  let from = 0;
  while (/^\w+=/.test(words[from] ?? '') || ['sudo', 'env', 'command', 'time', 'nohup', 'xargs'].includes(words[from])) from += 1;
  return words.slice(from);
}

function writesStorage({ words, writes, text, input }, folder) {
  const stored = (file) => isStored(file, folder);
  if (writes.some(stored)) return true;
  const [first, ...rest] = words;
  const program = programOf(first);
  const files = rest.filter((word) => !word.startsWith('-'));
  if (changesEveryPath.has(program)) return files.some(stored);
  if (changesLastPath.has(program)) {
    const named = rest.findIndex((word) => /^-(?:Destination|t)$/i.test(word));
    const goal = named >= 0 ? rest[named + 1] : files.at(-1);
    return goal !== undefined && stored(goal);
  }
  if (['sed', 'perl'].includes(program)) return rest.some((word) => /^-\w*i|^--in-place/.test(word)) && files.some(stored);
  if (program === 'dd') return rest.some((word) => word.startsWith('of=') && stored(word.slice(3)));
  if (program === 'find') return rest.some((word) => /^-(?:delete|exec|execdir)$/.test(word)) && files.some(stored);
  const code = text + input;
  return /^(?:node|python[\d.]*|py|ruby|bun|deno)$/.test(program) && /backend[\\/]+assets/.test(code) && codeWrites.test(code);
}

function sendsChange({ words, text, input }) {
  const program = programOf(words[0]);
  if (textOnly.has(program)) return false;
  if (program === 'curl' && curlSends.test(text)) return !curlReads.test(text) || /(?:-X|--request)/.test(text);
  return codeSends.test(text + input) || codeSendsAnyCase.test(text);
}

function checkCommand(line, cwd) {
  let folder = cwd;
  const others = [];
  for (const command of readCommands(line)) {
    command.words = withoutPrefix(command.words);
    const [first, second] = command.words;
    if (['cd', 'pushd', 'set-location'].includes(programOf(first)) && second) folder = path.resolve(folder, second);
    if (skillScript.test(first ?? '') && command.words.slice(1).some((word) => skillPath.test(word))) {
      if (command.writes.some((file) => isStored(file, folder))) return reasons.storage;
      continue;
    }
    if (writesStorage(command, folder)) return reasons.storage;
    others.push(command);
  }
  // The address may be kept in a variable, so it and the change may stand in different commands.
  const named = others.some(({ words, text, input }) => !textOnly.has(programOf(words[0])) && address.test(text + input));
  return named && others.some(sendsChange) ? reasons.request : null;
}

const patchedFiles = (patch) => [...patch.matchAll(/^\*\*\* (?:(?:Add|Update|Delete) File|Move to): (.+?)\s*$/gm)].map(([, file]) => file);

function text(value) {
  if (typeof value !== 'string' || !value) throw Error('Unknown input');
  return value;
}

// Gives the reason to refuse the action, or null.
function check({ tool_name: tool, tool_input: input, cwd }) {
  const folder = typeof cwd === 'string' ? cwd : process.cwd();
  const anyStored = (files) => files.some((file) => isStored(file, folder)) ? reasons.storage : null;
  switch (text(tool)) {
    case 'Bash':
    case 'PowerShell':
      return anyStored(patchedFiles(text(input?.command))) ?? checkCommand(input.command, folder);
    case 'apply_patch': return anyStored(patchedFiles(text(input?.command)));
    case 'Write':
    case 'Edit': return anyStored([text(input?.file_path)]);
    case 'NotebookEdit': return anyStored([text(input?.notebook_path)]);
    default: return null;
  }
}

let reason = null;
try {
  reason = check(JSON.parse(readFileSync(0, 'utf8')));
} catch {
  // A changed format of the input must not stop all work. The studio itself still refuses direct changes.
  console.log(JSON.stringify({ systemMessage: 'The studio gateway hook could not read this action, so it was not checked.' }));
}
if (reason) {
  console.error(reason);
  process.exitCode = 2;
}
