const assert = require('node:assert/strict');

// A computer with one ComfyUI folder, whose commands and files answer from plain data.
const comfyFiles = { 'main.py': 'import comfy.utils\n', 'server.py': 'class PromptServer:\n' };
function computer(platform, { folder, files = {}, links = {}, commands }) {
  const separator = platform === 'win32' ? '\\' : '/';
  const same = (file) => platform === 'win32' ? file.replaceAll('/', '\\').toLowerCase() : file;
  const contents = new Map(Object.entries({
    ...(folder ? Object.fromEntries(Object.entries(comfyFiles).map(([name, text]) => [folder + separator + name, text])) : {}),
    ...files,
  }).map(([name, text]) => [same(name), text]));
  const calls = [];
  return {
    platform, calls,
    run: async (program, args) => {
      calls.push([program, ...args]);
      return commands(program, args);
    },
    files: {
      async readFile(file) {
        if (!contents.has(same(file))) throw Object.assign(new Error('Missing'), { code: 'ENOENT' });
        return contents.get(same(file));
      },
      async realpath(file) {
        if (links[file]) return links[file];
        if (folder && same(file) === same(folder)) return folder;
        return file;
      },
    },
  };
}
const started = Date.parse('2026-12-29T08:00:00Z');
const windows = (rows, options = {}) => computer('win32', { ...options, commands: (program, args) => {
  assert.equal(program, 'powershell.exe');
  assert.ok(args.includes('-NoProfile') && args.includes('-NonInteractive'));
  return rows === null ? null : JSON.stringify([].concat(rows));
} });
const row = (command, exe, extra) => ({ pid: 42, parent: 7, exe, command, startedAt: started, listening: true, ...extra });

module.exports = { comfyFiles, computer, row, started, windows };
