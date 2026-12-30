const assert = require('node:assert/strict');
const { existsSync } = require('node:fs');
const { symlink, writeFile } = require('node:fs/promises');
const { join } = require('node:path');
const test = require('node:test');
const { at, flowJournal, legacyJournal, projectKey } = require('./helpers/journals.cjs');
const { studioRepository } = require('./helpers/repository.cjs');

const forest = flowJournal();
const { key } = forest;
const river = flowJournal({ key: projectKey('river'), projectId: 'river', name: 'River' });
const words = 'Yes, move them';

async function studio(t, options, journals = [forest]) {
  const repository = await studioRepository(t, options);
  for (const journal of journals) await repository.film(journal);
  const files = async (command, input, extra) => {
    const reply = await repository.run(['files', ...[command].flat()], input, extra);
    assert.equal(reply.code, 0, reply.stderr);
    return reply.value;
  };
  const fails = async (code, command, input) => {
    const reply = await repository.run(['files', ...[command].flat()], input);
    assert.equal(reply.error?.code, code, reply.stderr || reply.stdout);
    assert.equal(reply.code, ['input.invalid', 'file.not_found', 'journal.not_found'].includes(code) ? 1 : 2);
    return reply.error.details;
  };
  return { ...repository, files, fails };
}

const note = (overrides) => ({ key, name: 'style.md', kind: 'working_file', text: 'Blue nights', ...overrides });

test('a working file is kept with its film, and git sees nothing new', async (t) => {
  const { files, folder, text, status } = await studio(t);
  const saved = await files('save', note());
  const file = join(folder(key), 'files', 'style.md');
  assert.deepEqual(saved, { file, place: 'film_folder', askedPlaceTracked: false, usedAtStep: null });
  assert.equal(await text(file), 'Blue nights');
  assert.equal(status(), '');
});

test('a screenplay is copied to the film until its step, and its source stays', async (t) => {
  const { files, put, text, fails } = await studio(t);
  const source = await put('out/night.fountain', 'INT. FOREST');
  const saved = await files('save', { key, name: 'night.fountain', kind: 'screenplay', source });
  assert.equal(saved.usedAtStep, 6);
  assert.equal(await text(saved.file), 'INT. FOREST');
  assert.equal(await text(source), 'INT. FOREST');
  for (const missing of [join(source, '..', 'gone.md'), join(source, '..')]) {
    await fails('file.not_found', 'save', { key, name: 'other.md', kind: 'working_file', source: missing });
  }
});

test('a JSON working file does not hide the journal', async (t) => {
  const { files, run } = await studio(t);
  await files('save', note({ name: 'prompts.json', text: '{}' }));
  assert.equal((await run(['read', key])).value.name, forest.name);
});

test('a taken name is never overwritten', async (t) => {
  const { files, fails, text } = await studio(t);
  const { file } = await files('save', note());
  assert.deepEqual(await fails('file.name_taken', 'save', note({ text: 'Red days' })), { file });
  assert.equal(await text(file), 'Blue nights');
});

test('a film without a project gets no files yet', async (t) => {
  const draft = legacyJournal();
  const { fails, folder } = await studio(t, {}, [draft]);
  const { missing } = await fails('flow.step_missing', 'save', note({ key: draft.key }));
  assert.deepEqual(missing.map(({ flowStep, canSkip }) => [flowStep, canSkip]), [[3, false]]);
  assert.ok(!existsSync(join(folder(draft.key), 'files')));
  await fails('journal.not_found', 'save', note());
  await fails('input.invalid', 'save', note({ key: undefined }));
});

test('a place the director asks for is used only where git would not track it', async (t) => {
  const { files, root, folder, status, text } = await studio(t);
  const inFilm = (name) => join(folder(key), 'files', name);
  const rules = await text(join(root, '.gitignore'));
  const outside = await studioRepository(t);
  await symlink(join(root, 'backend'), join(outside.root, 'link'));
  for (const [name, place, file, askedPlaceTracked] of [
    ['ignored.md', join(root, 'out', 'notes'), join(root, 'out', 'notes', 'ignored.md'), false],
    ['outside.md', outside.root, join(outside.root, 'outside.md'), false],
    ['tracked.md', join(root, 'docs'), inFilm('tracked.md'), true],
    ['root.md', root, inFilm('root.md'), true],
    ['linked.md', join(outside.root, 'link'), inFilm('linked.md'), true],
    ['journals.json', folder(key), inFilm('journals.json'), false],
  ]) {
    const saved = await files('save', note({ name, place }));
    assert.deepEqual([saved.file, saved.askedPlaceTracked, saved.place],
      [file, askedPlaceTracked, file === inFilm(name) ? 'film_folder' : 'asked'], name);
    assert.equal(await text(file), 'Blue nights');
  }
  assert.equal(status(), '');
  assert.equal(await text(join(root, '.gitignore')), rules);
});

test('without an answer from git only the film folder is used', async (t) => {
  const { files, root, folder } = await studio(t, { git: false });
  const saved = await files('save', note({ place: join(root, 'out') }));
  assert.deepEqual([saved.file, saved.askedPlaceTracked], [join(folder(key), 'files', 'style.md'), null]);
  assert.deepEqual(await files('find'), { checked: false, files: [] });
  const checkout = await studio(t);
  const withoutGit = await checkout.files('find', undefined, { env: { PATH: join(checkout.root, 'out') } });
  assert.deepEqual(withoutGit, { checked: false, files: [] });
});

test('a name or a link never leads out of the film folder', async (t) => {
  const { files, fails, root, folder } = await studio(t);
  for (const name of ['../film.json', '/tmp/style.md', 'a/../../b.md', '', '.', 'a//b.md', 'a\\b.md', 'C:style.md', 'a\0.md']) {
    await fails('input.invalid', 'save', note({ name }));
  }
  assert.equal((await files('save', note({ name: 'look/style.md' }))).file, join(folder(key), 'files', 'look', 'style.md'));
  await symlink(join(root, 'backend'), join(folder(key), 'files', 'code'));
  await fails('input.invalid', 'save', note({ name: 'code/style.md' }));
  assert.ok(!existsSync(join(root, 'backend', 'style.md')));
  for (const change of [{ kind: 'image' }, { text: undefined }, { source: join(root, 'README.md') }, { place: 'docs' },
    { text: undefined, source: 'README.md' }, { words }]) await fails('input.invalid', 'save', note(change));
});

test('nothing is saved to film folders that git would track', async (t) => {
  const { fails, files, folder, put } = await studio(t, { ignored: ['/out/'] });
  await put('fox.png');
  assert.equal((await files(['folder', key])).tracked, true);
  assert.deepEqual(await fails('file.folder_tracked', 'save', note()), { folder: folder(key) });
  await fails('file.folder_tracked', 'move', { key, files: ['fox.png'], words });
});

test('misplaced files are named with a guess of their film', async (t) => {
  const { files, put, status } = await studio(t, {}, [forest, river]);
  for (const file of ['fox-reference.png', 'night_forest-style.md', 'river/take 1.MP4', 'river/voice.wav', 'driver.pdf',
    'ліс.docx', 'tool.py', 'data.json', 'out/ignored.png']) await put(file);
  const before = status();
  const found = await files('find');
  assert.equal(found.checked, true);
  const film = ({ key: id, name }) => ({ key: id, name });
  assert.deepEqual(Object.fromEntries(found.files.map((entry) => [entry.path, [entry.kind, entry.film]])), {
    'driver.pdf': ['document', null], 'fox-reference.png': ['image', null],
    'night_forest-style.md': ['document', film(forest)], 'river/take 1.MP4': ['video', film(river)],
    'river/voice.wav': ['sound', film(river)], 'ліс.docx': ['document', null],
  });
  assert.equal(found.files.find(({ path }) => path === 'fox-reference.png').size, 'fox-reference.png'.length);
  assert.equal(status(), before);
  const only = await studio(t);
  await only.put('fox-reference.png');
  assert.deepEqual((await only.files('find')).files[0].film, film(forest));
});

test('files are moved only by name, and each that stays says why', async (t) => {
  const { files, put, root, folder, text, status, fails } = await studio(t);
  for (const file of ['fox.png', 'notes/fox.png', 'plan.md', 'tool.py']) await put(file);
  const names = ['fox.png', 'notes/fox.png', 'plan.md', 'README.md', 'tool.py', 'lost.png', '../elsewhere.png'];
  await fails('input.invalid', 'move', { key, files: names });
  const moved = await files('move', { key, files: names, words });
  const target = (name) => join(folder(key), 'files', name);
  assert.deepEqual(moved.moved, [{ from: 'fox.png', file: target('fox.png') }, { from: 'plan.md', file: target('plan.md') }]);
  assert.deepEqual(moved.kept, [{ path: 'notes/fox.png', reason: 'name_taken' }, { path: 'README.md', reason: 'not_misplaced' },
    { path: 'tool.py', reason: 'not_misplaced' }, { path: 'lost.png', reason: 'gone' },
    { path: '../elsewhere.png', reason: 'gone' }]);
  assert.equal(await text(target('fox.png')), 'fox.png');
  assert.equal(await text(join(root, 'notes/fox.png')), 'notes/fox.png');
  assert.deepEqual(status().trim().split('\n'), ['?? notes/fox.png', '?? tool.py']);
});

test('an original whose copy differs stays', async (t) => {
  const { files, put, root, folder } = await studio(t);
  await put('fox.png');
  const preload = await put('out/broken-copy.cjs', `const fs = require('node:fs');
    const copy = fs.copyFileSync;
    fs.copyFileSync = (from, to, mode) => { copy(from, to, mode); fs.writeFileSync(to, 'broken'); };`);
  assert.deepEqual(await files('move', { key, files: ['fox.png'], words }, { preload }),
    { moved: [], kept: [{ path: 'fox.png', reason: 'copy_differs' }] });
  assert.ok(existsSync(join(root, 'fox.png')));
  assert.ok(!existsSync(join(folder(key), 'files', 'fox.png')));
});

test('one file that cannot be moved neither stops the others nor hides them, and its move can be finished', async (t) => {
  const { files, put, root, folder, text } = await studio(t);
  for (const file of ['closed.png', 'fox.png', 'stuck.png']) await put(file);
  const broken = await put('out/broken-disk.cjs', `const fs = require('node:fs');
    const refuse = (name, method) => {
      const real = fs[method];
      fs[method] = (file, ...rest) => {
        if (String(file).endsWith(name) && !String(file).includes('AIMovieProgress')) {
          throw Object.assign(new Error('Not permitted'), { code: 'EPERM' });
        }
        return real(file, ...rest);
      };
    };
    refuse('closed.png', 'copyFileSync');
    refuse('stuck.png', 'rmSync');`);
  const target = (name) => join(folder(key), 'files', name);
  const names = ['closed.png', 'stuck.png', 'fox.png'];
  assert.deepEqual(await files('move', { key, files: names, words }, { preload: broken }), {
    moved: [{ from: 'fox.png', file: target('fox.png') }],
    kept: [{ path: 'closed.png', reason: 'unreadable' }, { path: 'stuck.png', reason: 'not_removed', file: target('stuck.png') }],
  });
  for (const name of ['closed.png', 'stuck.png']) assert.equal(await text(join(root, name)), name);
  assert.deepEqual(await files('move', { key, files: names, words }), {
    moved: [{ from: 'closed.png', file: target('closed.png') }, { from: 'stuck.png', file: target('stuck.png') }],
    kept: [{ path: 'fox.png', reason: 'gone' }],
  });
  assert.equal(await text(target('stuck.png')), 'stuck.png');
  assert.ok(!existsSync(join(root, 'stuck.png')));
});

test('without an answer from git nothing is moved, and the reason says so', async (t) => {
  const { files, put, root } = await studio(t);
  await put('fox.png');
  const preload = await put('out/no-git.cjs', `const child = require('node:child_process');
    const real = child.execFileSync;
    child.execFileSync = (program, ...rest) => {
      if (program === 'git') throw Object.assign(new Error('No git'), { code: 'ENOENT' });
      return real(program, ...rest);
    };`);
  assert.deepEqual(await files('move', { key, files: ['fox.png', 'lost.png'], words }, { preload }),
    { moved: [], kept: [{ path: 'fox.png', reason: 'git_unavailable' }, { path: 'lost.png', reason: 'gone' }] });
  assert.ok(existsSync(join(root, 'fox.png')));
});

test('files the person leaves are not named again but can still be moved', async (t) => {
  const { files, put, text, root, fails } = await studio(t);
  await put('fox.png');
  await put('plan.md');
  await fails('input.invalid', 'leave', { files: ['fox.png'], words: '' });
  await fails('input.invalid', 'leave', { files: ['../fox.png'], words });
  assert.deepEqual(await files('leave', { files: ['fox.png'], words: 'That is my own' }), { left: ['fox.png'] });
  assert.deepEqual((await files('find')).files.map(({ path }) => path), ['plan.md']);
  const [entry] = JSON.parse(await text(join(root, 'AIMovieProgress', 'setup.json'))).leftFiles;
  assert.deepEqual([entry.path, entry.words], ['fox.png', 'That is my own']);
  assert.equal((await files('move', { key, files: ['fox.png'], words })).moved.length, 1);
});

test('the film folder shows its contents and changes its version with them', async (t) => {
  const { files, folder } = await studio(t);
  const empty = await files(['folder', key]);
  assert.equal(empty.folder, folder(key));
  assert.equal(empty.filesFolder, join(folder(key), 'files'));
  assert.equal(empty.name, forest.name);
  assert.equal(empty.tracked, false);
  assert.deepEqual(empty.contents.map(({ path }) => path), ['film.json']);
  assert.ok(!existsSync(empty.filesFolder), 'it only reads');
  const { file } = await files('save', note());
  const full = await files(['folder', key]);
  assert.deepEqual(full.contents.find(({ path }) => path !== 'film.json'), { path: 'files/style.md', size: 11 });
  assert.notEqual(full.version, empty.version);
  await writeFile(file, 'Red nights!');
  const edited = await files(['folder', key]);
  assert.notEqual(edited.version, full.version, 'a change of the same size counts too');
  await writeFile(file, 'Blue nights');
  assert.equal((await files(['folder', key])).version, full.version);
});

test('a film folder is deleted only as it was shown, and nothing else goes with it', async (t) => {
  const { files, fails, folder, root, put, text } = await studio(t, {}, [forest, river]);
  await files('save', note());
  await put('out/precious.png');
  await symlink(join(root, 'out'), join(folder(key), 'files', 'shortcut'));
  const { version } = await files(['folder', key]);
  await files('save', note({ name: 'late.md' }));
  await fails('file.folder_changed', 'remove-folder', { key, version, words: 'Delete it' });
  const shown = await files(['folder', key]);
  await fails('input.invalid', 'remove-folder', { key, version: shown.version });
  assert.deepEqual(await files('remove-folder', { key, version: shown.version, words: 'Delete it' }),
    { removed: true, name: forest.name });
  assert.ok(!existsSync(folder(key)));
  assert.ok(existsSync(folder(river.key)));
  assert.equal(await text(join(root, 'out/precious.png')), 'out/precious.png');
});

test('a film whose work is still reserved is not deleted', async (t) => {
  const busy = { ...forest, reservations: [{ id: 'reservation-00000000-0000-4000-8000-000000000000', stepId: null,
    session: 'one', operation: 'generate_shot_video', startedAt: at, objects: [{ type: 'shot', id: 'one' }] }] };
  const { files, fails, folder } = await studio(t, {}, [busy]);
  const { version } = await files(['folder', key]);
  const { reservations } = await fails('reservation.conflict', 'remove-folder', { key, version, words: 'Delete it' });
  assert.equal(reservations[0].session, 'one');
  assert.ok(existsSync(folder(key)));
});

test('a journal of the oldest layout keeps its files and is deleted with them', async (t) => {
  const { root, files, folder, put, run } = await studio(t, {}, []);
  await put('AIMovieProgress/' + key + '.json', JSON.stringify(forest));
  await files('save', note());
  assert.equal((await run(['read', key])).value.name, forest.name);
  const { contents, version } = await files(['folder', key]);
  assert.deepEqual(contents.map(({ path }) => path), ['../' + key + '.json', 'files/style.md']);
  await files('remove-folder', { key, version, words: 'Delete it' });
  assert.ok(!existsSync(folder(key)) && !existsSync(join(root, 'AIMovieProgress', key + '.json')));
});
