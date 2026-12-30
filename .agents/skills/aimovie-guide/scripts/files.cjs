'use strict';

const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const setup = require('../../aimovie-start/scripts/setup-rules.cjs');
const { missingFor } = require('./flow.cjs');
const { check, folder: progressFolder, journalFacts, journalFile, projects, publicReservation, read, refuseMissing,
  setupTestProject, text, withLock } = require('./journal.cjs');

// Working files of a film lie beside its journal, in AIMovieProgress/<key>/files.
//
// Git decides whether a place belongs to the repository. It gets fixed arguments and never runs through a shell.
// Without an answer from git nothing is saved in the studio folder except in the film's own folder.

const root = realPath(process.env.AIMOVIE_ROOT || path.join(__dirname, '../../../..'));
const kinds = {
  image: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'tif', 'tiff', 'heic', 'avif', 'psd'],
  video: ['mp4', 'mov', 'webm', 'mkv', 'avi', 'm4v'],
  sound: ['wav', 'mp3', 'flac', 'm4a', 'aac', 'ogg', 'aif', 'aiff'],
  document: ['md', 'txt', 'pdf', 'doc', 'docx', 'odt', 'rtf', 'pages', 'fountain', 'fdx', 'srt', 'vtt'],
};

// The real place of a path that may not exist yet, so that a link cannot hide where a file would land.
function realPath(file) {
  const resolved = path.resolve(file);
  try {
    return fs.realpathSync.native(resolved);
  } catch (error) {
    const parent = path.dirname(resolved);
    if (error.code !== 'ENOENT' || parent === resolved) throw error;
    return path.join(realPath(parent), path.basename(resolved));
  }
}

function isInside(folder, file) {
  const relative = path.relative(folder, file);
  return relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}

function askGit(...args) {
  // A program that git itself started may point it at another repository.
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
  return execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', env: { ...env, GIT_OPTIONAL_LOCKS: '0' },
    maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'], timeout: 15000, windowsHide: true });
}

// Whether the repository would track a new file there. null means that git did not answer.
function wouldTrack(file) {
  const target = realPath(file);
  if (!isInside(root, target)) return false;
  try {
    askGit('check-ignore', '-q', '--', target);
    return false;
  } catch (error) {
    return error.status === 1 ? true : null;
  }
}

function filmFolder(key) {
  const folder = path.join(progressFolder, key);
  return { folder, filesFolder: path.join(folder, 'files') };
}

function isTracked(key) {
  return wouldTrack(path.join(filmFolder(key).filesFolder, 'any.md'));
}

// The folder must be ignored by git also when AIMOVIE_PROGRESS_DIR has moved it.
function requireUntracked(key) {
  check(isTracked(key) !== true, 'Git would track the film folder. Keep AIMOVIE_PROGRESS_DIR outside the repository',
    'file.folder_tracked', { folder: filmFolder(key).folder }, 2);
}

// Creates the folders of a file one by one. A link among them could lead out of the film.
function prepareFolder(base, parts) {
  fs.mkdirSync(path.dirname(base), { recursive: true });
  let folder = path.dirname(base);
  for (const part of [path.basename(base), ...parts]) {
    folder = path.join(folder, part);
    try {
      fs.mkdirSync(folder);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
    check(fs.lstatSync(folder).isDirectory(), 'The path leads out of the film folder');
  }
  return folder;
}

function filmFile(key, parts) {
  const { folder } = filmFolder(key);
  return path.join(prepareFolder(folder, ['files', ...parts.slice(0, -1)]), parts.at(-1));
}

function outputNeedsFilm(file) {
  return wouldTrack(file) !== false;
}

// A requested export name stays the same when it has to move to the film folder.
function outputFile(file, key) {
  if (!outputNeedsFilm(file)) return file;
  check(text(key), 'Choose a film folder or a place that git will not track', 'file.place_tracked', { file }, 2);
  const parts = nameParts(path.basename(file));
  const target = path.join(filmFolder(key).filesFolder, ...parts);
  check(!outputNeedsFilm(target), 'Git would track the film output', 'file.folder_tracked', { file: target }, 2);
  return filmFile(key, parts);
}

function nameParts(name) {
  const parts = text(name) ? name.split('/') : [];
  // Characters that a file name cannot have on every computer are refused everywhere.
  check(parts.length > 0 && parts.every((part) => part.trim() === part && !/^\.*$/.test(part)
    && !/[\\:*?"<>|\u0000-\u001f]|\.$/.test(part)), 'Invalid file name');
  return parts;
}

function isRegular(file) {
  try {
    return fs.lstatSync(file).isFile();
  } catch {
    return false;
  }
}

function refuseTaken(file, write) {
  try {
    write();
  } catch (error) {
    check(error.code !== 'EEXIST', 'A file with this name exists', 'file.name_taken', { file }, 2);
    throw error;
  }
}

function saveFile(input) {
  const { key, name, kind, text: contents, source, place } = input ?? {};
  check(text(key) && ['working_file', 'screenplay'].includes(kind), 'Expected a film key and a kind of file');
  check((typeof contents === 'string') !== (source !== undefined), 'Expected either text or a source file');
  check(source === undefined || (text(source) && path.isAbsolute(source)), 'Expected the full path of the source');
  check(place === undefined || (text(place) && path.isAbsolute(place)), 'Expected the full path of the place');
  const parts = nameParts(name);
  const journal = read(key);
  const usedAtStep = kind === 'screenplay' ? 6 : null;
  const facts = journalFacts(journal);
  refuseMissing(facts, missingFor(facts, { storing: true }), usedAtStep);

  // The journals lie next to the film folders, so an asked place among them means the film's own folder.
  const asked = place && realPath(place);
  const askedPlaceTracked = asked && !isInside(realPath(progressFolder), asked) ? wouldTrack(path.join(asked, ...parts)) : false;
  const useAsked = asked && askedPlaceTracked === false && !isInside(realPath(progressFolder), asked);
  if (!useAsked) requireUntracked(key);
  let sourceFile;
  if (source !== undefined) {
    try {
      sourceFile = fs.realpathSync.native(source);
      check(fs.statSync(sourceFile).isFile(), 'not a file');
      fs.accessSync(sourceFile, fs.constants.R_OK);
    } catch {
      check(false, 'The source file cannot be read', 'file.not_found', { source });
    }
  }
  const file = useAsked ? path.join(asked, ...parts) : filmFile(key, parts);
  if (useAsked) fs.mkdirSync(path.dirname(file), { recursive: true });
  refuseTaken(file, () => sourceFile ? fs.copyFileSync(sourceFile, file, fs.constants.COPYFILE_EXCL)
    : fs.writeFileSync(file, contents, { flag: 'wx' }));
  return { file, place: useAsked ? 'asked' : 'film_folder', askedPlaceTracked, usedAtStep };
}

function hashFile(file) {
  const hash = createHash('sha256');
  const descriptor = fs.openSync(file, 'r');
  try {
    const buffer = Buffer.allocUnsafe(1 << 20);
    for (let size; (size = fs.readSync(descriptor, buffer, 0, buffer.length, null));) hash.update(buffer.subarray(0, size));
  } finally {
    fs.closeSync(descriptor);
  }
  return hash.digest('hex');
}

// Everything that deleting the film would remove. A link counts as itself and is never followed.
function filmContents(key) {
  const { folder } = filmFolder(key);
  const found = [];
  const visit = (directory) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) visit(file);
      else found.push({ file, hash: entry.isFile() ? hashFile(file) : 'link ' + fs.readlinkSync(file) });
    }
  };
  if (fs.existsSync(folder)) visit(folder);
  // The oldest journals lie beside the folder and not in it.
  const journal = journalFile(key);
  if (!isInside(folder, journal)) found.push({ file: journal, hash: hashFile(journal) });
  const rows = found.map(({ file, hash }) => ({ path: path.relative(folder, file).split(path.sep).join('/'), hash,
    size: fs.lstatSync(file).size })).sort((one, two) => one.path < two.path ? -1 : 1);
  return {
    contents: rows.map(({ path: file, size }) => ({ path: file, size })),
    version: createHash('sha256').update(JSON.stringify(rows.map(({ path: file, hash }) => [file, hash]))).digest('hex'),
  };
}

function showFolder(key) {
  const { name } = read(key);
  return { ...filmFolder(key), name, tracked: isTracked(key), ...filmContents(key) };
}

function removeFolder({ key, version, words }) {
  check(text(key) && text(version) && text(words), 'Expected a film, its version, and the director’s words');
  return withLock(() => {
    const { name, reservations = [] } = read(key);
    check(!reservations.length, 'Work on this film is still reserved', 'reservation.conflict',
      { reservations: reservations.map(publicReservation) }, 2);
    check(filmContents(key).version === version, 'The film folder changed since it was shown', 'file.folder_changed', {}, 2);
    const journal = journalFile(key);
    fs.rmSync(filmFolder(key).folder, { recursive: true, force: true });
    fs.rmSync(journal, { force: true });
    return { removed: true, name };
  });
}

function fileKind(file) {
  const extension = path.extname(file).slice(1).toLowerCase();
  return Object.keys(kinds).find((kind) => kinds[kind].includes(extension));
}

// New files that git neither tracks nor ignores and that are not program code. null means that git did not answer.
function misplacedFiles() {
  let listed;
  try {
    listed = askGit('ls-files', '--others', '--exclude-standard', '-z').split('\0').filter(Boolean);
  } catch {
    return null;
  }
  const journals = realPath(progressFolder);
  return listed.filter((file) => fileKind(file) && isRegular(path.join(root, file)) && !isInside(journals, path.join(root, file)));
}

// Whole words of a path or a name, so that a film called Fox does not claim firefox.png.
function wordsOf(value) {
  return ' ' + (value.normalize('NFC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join(' ') + ' ';
}

function guessFilm(file, films) {
  if (films.length === 1) return films[0];
  const named = films.filter(({ name }) => wordsOf(name).trim() && wordsOf(file).includes(wordsOf(name)))
    .sort((one, two) => two.name.length - one.name.length);
  return named.length && (named.length === 1 || named[0].name.length > named[1].name.length) ? named[0] : null;
}

function findFiles() {
  const listed = misplacedFiles();
  if (!listed) return { checked: false, files: [] };
  const left = new Set(setup.readRecord(progressFolder)?.leftFiles?.map((entry) => entry.path));
  const found = listed.filter((file) => !left.has(file));
  if (!found.length) return { checked: true, files: [] };
  const testProject = setupTestProject();
  const films = projects().filter(({ projectId }) => !testProject?.id || projectId !== testProject.id)
    .map(({ key, name }) => ({ key, name }));
  return { checked: true, files: found.map((file) => ({ path: file, kind: fileKind(file),
    size: fs.statSync(path.join(root, file)).size, film: guessFilm(file, films) })) };
}

// Whether two files are the same, or null when one of them cannot be read.
function sameContents(one, two) {
  try {
    return hashFile(one) === hashFile(two);
  } catch {
    return null;
  }
}

// The original is removed last, and only when its copy is the same. A move that stopped before that can be repeated.
function moveOne(key, file, misplaced) {
  const source = path.join(root, file);
  if (!misplaced?.has(file)) {
    return { reason: !fs.existsSync(source) ? 'gone' : misplaced ? 'not_misplaced' : 'git_unavailable' };
  }
  const target = filmFile(key, [path.basename(file)]);
  try {
    fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL);
  } catch (error) {
    if (error.code === 'ENOENT') return { reason: 'gone' };
    if (error.code !== 'EEXIST') return { reason: error.code === 'ENOSPC' ? 'no_space' : 'unreadable' };
    if (!isRegular(target) || !sameContents(source, target)) return { reason: 'name_taken' };
    return removeOriginal(source, target);
  }
  const same = sameContents(source, target);
  if (!same) {
    fs.rmSync(target, { force: true });
    return { reason: same === null ? 'unreadable' : 'copy_differs' };
  }
  return removeOriginal(source, target);
}

function removeOriginal(source, target) {
  try {
    fs.rmSync(source);
    return { file: target };
  } catch (error) {
    return error.code === 'ENOENT' ? { file: target } : { reason: 'not_removed', file: target };
  }
}

function checkNames({ files, words }) {
  check(Array.isArray(files) && files.length > 0 && files.every(text) && text(words),
    'Expected file names and the director’s words');
}

function moveFiles(input) {
  checkNames(input);
  read(input.key);
  requireUntracked(input.key);
  const listed = misplacedFiles();
  const misplaced = listed && new Set(listed);
  const moved = [];
  const kept = [];
  for (const file of new Set(input.files)) {
    const { reason, file: target } = moveOne(input.key, file, misplaced);
    if (reason) kept.push({ path: file, reason, ...(target ? { file: target } : {}) });
    else moved.push({ from: file, file: target });
  }
  return { moved, kept };
}

async function leaveFiles(input) {
  checkNames(input);
  const files = [...new Set(input.files)];
  check(files.every((file) => !path.isAbsolute(file) && path.posix.normalize(file) === file && !file.startsWith('../')
    && !file.includes('\\')), 'Expected paths inside the studio folder, as files find gives them');
  await setup.updateRecord((record) => setup.leaveFiles(record, files, input.words, new Date().toISOString()), progressFolder);
  return { left: files };
}

module.exports = { findFiles, leaveFiles, moveFiles, outputFile, outputNeedsFilm, removeFolder, saveFile, showFolder };
