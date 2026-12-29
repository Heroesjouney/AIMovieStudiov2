const { execFileSync } = require('node:child_process');
const { mkdtemp, mkdir, readFile, realpath, rm, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { dirname, join } = require('node:path');
const { runProcess } = require('./processes.cjs');

const progress = join(__dirname, '../../../.agents/skills/aimovie-guide/scripts/progress.cjs');

// A small copy of the studio folder: git ignores AIMovieProgress and out, and tracks README.md and code.
// The journals lie where the studio keeps them, so the real rules of git apply to them.
async function studioRepository(t, { git: checkout = true, ignored = ['/AIMovieProgress/', '/out/'] } = {}) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'aimovie-repository-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', ['-C', root, '-c', 'user.name=Test', '-c', 'user.email=test@example.test',
    '-c', 'commit.gpgsign=false', '-c', 'core.quotePath=false', ...args], { encoding: 'utf8' });
  const put = async (file, contents = file) => {
    await mkdir(dirname(join(root, file)), { recursive: true });
    await writeFile(join(root, file), contents);
    return join(root, file);
  };
  await put('.gitignore', ignored.join('\n') + '\n');
  await put('README.md');
  await put('backend/main.py');
  if (checkout) {
    git('init', '-q');
    git('add', '.');
    git('commit', '-q', '-m', 'Studio');
  }
  const folder = (key) => join(root, 'AIMovieProgress', key);
  const run = (args, input, { preload, env } = {}) => runProcess([...(preload ? ['--require', preload] : []), progress, ...args],
    { ...process.env, AIMOVIE_ROOT: root, AIMOVIE_PROGRESS_DIR: '', ...env }, input);
  return {
    root, put, run, folder,
    film: (journal) => put(join('AIMovieProgress', journal.key, 'film.json'), JSON.stringify(journal)),
    text: (file) => readFile(file, 'utf8'),
    status: () => git('status', '--porcelain', '--untracked-files=all'),
  };
}

module.exports = { studioRepository };
