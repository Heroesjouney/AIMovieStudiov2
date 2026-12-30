// Runs before a tool of an AI agent and refuses changes that go past the studio gateway (ADR-0005).
// Claude Code and Codex send the same input: JSON with tool_name and tool_input. Exit code 2 refuses the action,
// and the agent reads the reason from stderr. This prevents accidents; it does not stop a deliberate bypass.
const { readFileSync } = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
const gateway = 'node .agents/skills/aimovie-cli/scripts/studio.cjs call OPERATION';
const reasons = {
  request: 'This sends a change to the studio or to ComfyUI past the studio gateway. Use: ' + gateway,
  storage: 'This changes the studio\'s stored files past the studio gateway. Use: ' + gateway,
};

// The usual ports, or on another port an address that only the studio or ComfyUI has.
const addresses = [
  /(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]):(?:8001|3000|8188)\b/i,
  /\/\/[^\s/'"]+:8188\b/,
  /(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|host\.docker\.internal|\b(?:10|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.[\d.]+|[\w-]+\.local)(?::\d+)?\/(?:(?:api\/)?(?:prompt|queue|interrupt|free|history|upload\/(?:image|mask))\b|api\/(?:assets|audio|export|generate|previs|projects|render|scenes|screenplay|settings|shots|timeline)\b)/i,
];
const skillScript = /^node(?:\.exe)?$/i;
const skillPath = /(?:^|\/)\.(?:agents|claude)\/skills\/[^/]+\/scripts\/[^/]+\.cjs$/;
// Programs that only show or store text, so a request inside their arguments is not sent.
const textOnly = new Set(['git', 'gh', 'grep', 'rg', 'cat', 'echo', 'printf', 'ls', 'head', 'tail', 'find']);
const curlSends = /(?:-X|--request)[\s=]*['"]?(?:POST|PUT|PATCH|DELETE)\b|\s-[A-Za-z]*[dFT](?=[\s'"@{=]|$)|\s--(?:data|form|json|upload-file)/;
const curlReads = /\s(?:-G|--get)\b/;
const codeSends = /\b(?:POST|PUT|PATCH|DELETE)\b|-Method\s+['"]?(?:post|put|patch|delete)\b|\.(?:post|put|patch|delete)\(|--post-(?:data|file)|\b(?:urlopen|Request)\([^)]*data\s*=/;
const codeSendsAnyCase = /-Method\s+['"]?(?:post|put|patch|delete)\b/i;
const codeWrites = /writeFile|appendFile|copyFile|createWriteStream|unlink|rmSync|rmtree|\brm\(|rename|write_text|write_bytes|shutil\.|os\.remove|json\.dump\(|open\([^)]*,\s*(?:mode\s*=\s*)?['"][wax]/;

const removes = new Set(['rm', 'rmdir', 'del', 'erase', 'rd', 'remove-item', 'ri']);
const moves = new Set(['mv', 'move', 'ren', 'move-item', 'mi', 'rename-item']);
const changesEveryPath = new Set([...removes, ...moves, 'unlink', 'touch', 'mkdir', 'truncate', 'tee', 'chmod', 'set-content',
  'add-content', 'clear-content', 'out-file', 'new-item', 'ni', 'tee-object']);
const changesLastPath = new Set(['cp', 'rsync', 'install', 'ln', 'copy', 'copy-item', 'cpi']);
const shells = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh']);
const powerShells = new Set(['powershell', 'pwsh']);
// Words that may stand in front of a program.
const prefixes = new Set(['sudo', 'env', 'command', 'time', 'nohup', 'xargs', 'export', 'local',
  'if', 'then', 'elif', 'else', 'while', 'until', 'do', '!', '{']);

// One spelling for all shells: C:\film, /c/film in Git Bash, and /mnt/c/film in WSL become /film.
const plain = (file) => file.replace(/\\/g, '/').replace(/^(?:[a-z]:|\/(?:mnt|cygdrive)\/[a-z](?=\/)|\/[a-z](?=\/))/i, '') || '/';
const resolve = (folder, file) => path.posix.resolve(plain(folder), plain(file));
const storageParts = plain(path.join(root, 'backend', 'assets')).toLowerCase().split('/').filter(Boolean);

const fits = (pattern, name) => pattern === name || (/[*?]/.test(pattern)
  && new RegExp('^' + pattern.replace(/[^\w*?]/g, '\\$&').replace(/\*+/g, '.*').replace(/\?/g, '.') + '$').test(name));

// Tells whether a path is 'inside' the stored files, is a 'parent' folder that holds them, or neither (null).
function placeOf(file, folder) {
  // The shell fills in the variable later, for example $ROOT/backend/assets/forest.
  if (/^\$/.test(file)) return /\/backend\/assets(?:\/|$)/i.test(file) ? 'inside' : /\/backend\/?$/i.test(file) ? 'parent' : null;
  // Windows and macOS do not tell upper and lower case apart in file names.
  const parts = resolve(folder, file).toLowerCase().split('/').filter(Boolean);
  if (!storageParts.every((name, index) => index >= parts.length || fits(parts[index], name))) return null;
  return parts.length >= storageParts.length ? 'inside' : 'parent';
}

const isStored = (file, folder) => placeOf(file, folder) === 'inside';

// Text such as "$(cat <<'EOF' ... EOF)" inside double quotes. It may hold quotes of its own.
const quotedDocument = /\$\(cat <<-?\s*(['"]?)(\w+)\1\n[\s\S]*?\n[ \t]*\2[ \t]*(?=\n|$)/y;

function endOfQuote(line, from, powerShell) {
  const quote = line[from];
  let at = from + 1;
  while (at < line.length && line[at] !== quote) {
    quotedDocument.lastIndex = at;
    const document = quote === '"' && !powerShell && line[at] === '$' ? quotedDocument.exec(line) : null;
    // PowerShell protects a character with ` and takes \ as it is, so a folder may end in \".
    const protectedNext = quote === '"' && line[at] === (powerShell ? '`' : '\\');
    at += document ? document[0].length : protectedNext ? 2 : 1;
  }
  return at;
}

function quotedWord(value, quote, powerShell) {
  if (powerShell) return value.replace(/\\/g, '/');
  return (quote === '"' ? value.replace(/\\(["$`\\])/g, '$1') : value).replace(/\\(?=[\w.])/g, '/');
}

// Splits a command line into the commands it runs. Each has its words, the files it is redirected to, and the text
// that it gets as a here-document.
function readCommands(line, powerShell) {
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
      const end = endOfQuote(line, at, powerShell);
      word = (word ?? '') + quotedWord(line.slice(at + 1, end), char, powerShell);
      current.text += line.slice(at, end + 1);
      at = end;
    } else if (char === '\\' && powerShell) {
      word = (word ?? '') + '/';
      current.text += char;
    } else if (char === '\\' || (char === '`' && powerShell)) {
      // In front of a folder name \ is a Windows path; elsewhere it protects the next character.
      const next = line[at + 1] ?? '';
      if (char === '\\' && /[\w.]/.test(next)) word = (word ?? '') + '/';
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

// Fills in the variables that this command line has set. A loop gives a variable several values, so one word may
// become several. An unknown variable stays as it is.
function expand(word, variables) {
  for (const { 0: whole, 1: braced, 2: bare, index } of word.matchAll(/\$(?:\{(\w+)\}|(\w+))/g)) {
    const values = variables.get(braced ?? bare);
    if (!values) continue;
    const endings = expand(word.slice(index + whole.length), variables);
    return values.flatMap((value) => endings.map((ending) => word.slice(0, index) + value + ending)).slice(0, 200);
  }
  return [word];
}

// Leaves out what stands in front of the program, and remembers the variables that are set there.
function withoutPrefix(words, variables) {
  let from = 0;
  for (; from < words.length; from += 1) {
    const [, name, value] = words[from].match(/^(\w+)=([\s\S]*)$/) ?? [];
    if (name) variables.set(name, expand(value, variables));
    else if (!prefixes.has(words[from])) break;
  }
  const rest = words.slice(from);
  if (rest[0] === 'for' && rest[2] === 'in') {
    variables.set(rest[1], rest.slice(3).flatMap((word) => expand(word, variables)).slice(0, 200));
    return [];
  }
  // PowerShell: $folder = "..."
  if (/^\$\w+$/.test(rest[0] ?? '') && rest[1] === '=') {
    variables.set(rest[0].slice(1), expand(rest[2] ?? '', variables));
    return rest.slice(2);
  }
  return rest.flatMap((word) => expand(word, variables));
}

// The values of an option. The pattern may catch a value that is joined to the option.
const valuesOf = (words, option) => words.flatMap((word, index) => {
  const found = word.match(option);
  return found ? [found[1] || words[index + 1]].filter(Boolean) : [];
});

// The files and folders that a program writes to by an option or a rule of its own.
const ffmpegInputs = /^(?:-i|-attach|-fpre|-filter_complex_script|-filter_script(?::[^\s]+)?)$/;
const outputs = {
  ffmpeg: (rest) => rest.filter((word, index) => !word.startsWith('-') && !ffmpegInputs.test(rest[index - 1] ?? '')),
  curl: (rest) => [...valuesOf(rest, /^(?:-[fgikLnNOqRsSvZ#0-9]*o|--output(?:=|$)|--output-dir(?:=|$))(.*)$/),
    ...(rest.some((word) => /^(?:-[fgikLnNqRsSvZ#0-9]*O|--remote-name)/.test(word)) ? ['.'] : [])],
  wget: (rest) => {
    const files = valuesOf(rest, /^(?:-[cnNqv]*[OP]|--output-document(?:=|$)|--directory-prefix(?:=|$))(.*)$/);
    return files.length ? files : ['.'];
  },
  tar: (rest) => {
    const mode = /^-?[a-z]+$/i.test(rest[0] ?? '') ? rest[0] : '';
    if (/x/.test(mode) || rest.some((word) => /^(?:-[a-zA-Z]*x|--extract$|--get$)/.test(word))) {
      const folders = valuesOf(rest, /^(?:-C|--directory(?:=|$))(.*)$/);
      return folders.length ? folders : ['.'];
    }
    const lists = /t/.test(mode) || rest.includes('--list');
    return lists ? [] : [...(/f$/.test(mode) ? [rest[1]] : []), ...valuesOf(rest.slice(1), /^(?:-[a-zA-Z]*f|--file(?:=|$))(.*)$/)];
  },
  unzip: (rest) => {
    if (rest.some((word) => /^-[a-zA-Z]*[lptvzZ]/.test(word))) return [];
    const folders = valuesOf(rest, /^-d(.*)$/);
    return folders.length ? folders : ['.'];
  },
  zip: (rest) => rest.filter((word) => !word.startsWith('-')).slice(0, 1),
};
const powerShellOutput = /^-(?:OutFile|DestinationPath)$/i;

function findChanges(rest, folder) {
  const at = rest.findIndex((word) => /^-(?:delete|(?:exec|ok)(?:dir)?)$/.test(word));
  if (at < 0) return false;
  const stored = rest.slice(0, at).filter((word) => !word.startsWith('-') && isStored(word, folder));
  if (rest.includes('-delete') && stored.length) return true;
  return rest.some((word, index) => {
    if (!/^-(?:exec|ok)(?:dir)?$/.test(word)) return false;
    const end = rest.findIndex((next, position) => position > index && (next === ';' || next === '+'));
    const words = rest.slice(index + 1, end < 0 ? undefined : end);
    // Without a stored folder {} stays a plain name, because most of what is found lies elsewhere.
    const filled = stored.length ? words.map((part) => part.replaceAll('{}', stored[0])) : words;
    return writesStorage({ words: filled, writes: [], text: '', input: '' }, folder);
  });
}

function writesStorage({ words, writes, text, input }, folder) {
  const stored = (file) => isStored(file, folder);
  if (writes.some(stored)) return true;
  const [first, ...rest] = words;
  const program = programOf(first);
  const files = rest.filter((word) => !word.startsWith('-'));
  if (changesEveryPath.has(program)) {
    // Removing or moving a folder above takes the stored files along. The last path of a move is its goal.
    const taken = removes.has(program) ? files : moves.has(program) ? files.slice(0, -1) : [];
    return files.some(stored) || taken.some((file) => placeOf(file, folder) === 'parent');
  }
  if (changesLastPath.has(program)) {
    const named = rest.findIndex((word) => /^-(?:Destination|t)$/i.test(word));
    const goal = named >= 0 ? rest[named + 1] : files.at(-1);
    return goal !== undefined && stored(goal);
  }
  if (Object.hasOwn(outputs, program) && outputs[program](rest).some((file) => file !== undefined && stored(file))) return true;
  if (valuesOf(rest, powerShellOutput).some(stored)) return true;
  if (['sed', 'perl'].includes(program)) return rest.some((word) => /^-\w*i|^--in-place/.test(word)) && files.some(stored);
  if (program === 'dd') return rest.some((word) => word.startsWith('of=') && stored(word.slice(3)));
  if (program === 'find') return findChanges(rest, folder);
  const code = text + input;
  return /^(?:node|python[\d.]*|py|ruby|bun|deno)$/.test(program) && /backend[\\/]+assets/.test(code) && codeWrites.test(code);
}

function sendsChange({ words, text, input }) {
  const program = programOf(words[0]);
  if (textOnly.has(program)) return false;
  if (program === 'curl' && curlSends.test(text)) return !curlReads.test(text) || /(?:-X|--request)/.test(text);
  return codeSends.test(text + input) || codeSendsAnyCase.test(text);
}

// The command line that a program gets to run in another shell, or null.
function innerLine({ words: [first, ...rest], input }) {
  const program = programOf(first);
  if (program === 'eval') return { line: rest.join(' '), powerShell: false };
  const powerShell = powerShells.has(program);
  if (!powerShell && !shells.has(program)) return null;
  const at = rest.findIndex((word) => powerShell ? /^-c(?:ommand)?$/i.test(word) : /^-[a-z]*c$/.test(word));
  const line = at < 0 ? input : powerShell ? rest.slice(at + 1).join(' ') : rest[at + 1];
  return line ? { line, powerShell } : null;
}

// Collects the commands that may send a request, also from inner shells, and stops at the first change of a stored file.
function changesFiles(line, { folder, variables, powerShell }, others) {
  for (const command of readCommands(line, powerShell)) {
    variables.set('PWD', [folder]);
    command.words = withoutPrefix(command.words, variables);
    command.writes = command.writes.flatMap((file) => expand(file, variables));
    const [first, second] = command.words;
    if (['cd', 'pushd', 'set-location'].includes(programOf(first)) && second) folder = resolve(folder, second);
    if (skillScript.test(first ?? '') && command.words.slice(1).some((word) => skillPath.test(word))) {
      if (command.writes.some((file) => isStored(file, folder))) return true;
      continue;
    }
    if (writesStorage(command, folder)) return true;
    const inner = innerLine(command);
    if (!inner) others.push(command);
    else if (changesFiles(inner.line, { folder, variables: new Map(variables), powerShell: inner.powerShell }, others)) return true;
  }
  return false;
}

function checkCommand(line, folder, powerShell) {
  const others = [];
  if (changesFiles(line, { folder: plain(folder), variables: new Map(), powerShell }, others)) return reasons.storage;
  // Shared variables are already expanded. Both the address and the method belong to the same invocation.
  const changesStudio = others.some((command) => sendsChange(command) && addresses.some((address) =>
    address.test([command.text, command.input, ...command.words].join(' '))));
  return changesStudio ? reasons.request : null;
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
      return anyStored(patchedFiles(text(input?.command))) ?? checkCommand(input.command, folder, tool === 'PowerShell');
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
