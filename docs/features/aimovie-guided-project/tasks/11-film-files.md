---
id: T11
title: "Keep a film's working files in its folder and find misplaced ones"
layer: "app"
deps: ["T2", "T4"]
blocks: ["T19", "T21"]
acs: ["AC-21", "AC-23", "AC-24"]
files_hint: [".agents/skills/aimovie-guide/scripts/files.cjs", ".agents/skills/aimovie-guide/scripts/progress.cjs", "tests/skills/helpers/repository.cjs", "tests/skills/film-files.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T11 — Keep a film's working files in its folder and find misplaced ones

## Place in the sequence

- **Blocked by:** T2 — Store the studio check, confirmed models, and left files in the setup record; T4 — Assign every studio operation to a step and decide whether it may start · **Blocks:** T19 — Lead the director from the first launch through every step; T21 — Prove the order, the clean repository, and the speed on whole films · **Wave:** 3, because it needs the results of T2, T4.
- **Lane:** shares `progress.cjs` with T9, T10; `repository.cjs` with T21 — serialized with them.

## Why (user story)

> **As a** director
> **I want** everything the agent makes for my film kept with that film
> **So that** I can find it and films never mix
>
> — `spec.md §4, US-09, verbatim` · full text: [spec.md](../spec.md)

> **As a** maintainer
> **I want** no film's files to appear in the repository
> **So that** the studio stays a product and nobody's work is published by accident
>
> — `spec.md §4, US-10, verbatim` · full text: [spec.md](../spec.md)

This task gives every working file one safe place and brings back files that ended up in the repository.

## Inlined context

> **Chosen:** Option 1. Nothing has to move, git already ignores the place, and the key never changes when a film is renamed or linked to a new project.
>
> — `adr/0003-keep-working-files-beside-film-journal.md §Decision outcome, verbatim` · full text: [adr/0003-keep-working-files-beside-film-journal.md](../adr/0003-keep-working-files-beside-film-journal.md)

> - The tool gives the agent the path of the film folder. Before a file is saved anywhere else inside the repository, it asks git whether that place is ignored. If git is missing or the studio is not a git checkout, only the film folder is allowed.
> - Misplaced files are looked for when a film is opened and when a step is finished. Only new files that git neither tracks nor ignores are named, and only images, video, sound, and text documents. Files the person decided to leave are not named again.
> - Moving needs the director's answer. An existing file is never overwritten, and a file is removed from its old place only after the copy is verified.
>
> — `sad.md §6, Rules behind files, abridged` · full text: [sad.md](../sad.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

JSON files only, no SQL migration.

| Path | Rule |
|---|---|
| `<film key>/*.json` | Exactly one file, the journal |
| `<film key>/files/` | Working files of any type, including JSON. No list is kept in the journal; the folder is the list |

The key never changes, even when a new studio project is linked. The studio's scenes, shots, library, frames, takes, sound, and edit are never copied here.

— `data-model.md §Entities: film folder, abridged` · full text: [data-model.md](../data-model.md)

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `path` | string | required, unique; relative to the repository, with `/` | A misplaced file the person decided to leave |
| `at`, `words` | string | required | |

— `data-model.md §leftFiles[], abridged` · full text: [data-model.md](../data-model.md)

## API contract

```json
{"folder": "/path/to/AIMovieProgress/project-<sha256>", "filesFolder": "/path/to/AIMovieProgress/project-<sha256>/files",
 "name": "Night Forest", "contents": [{"path": "files/style.md", "size": 2100}], "version": "<sha256>"}
```

The agent may write its own working files straight into `filesFolder`, and edits them there. `version` is a hash of the paths and contents of all files in the folder.

— `contracts/cli.md §3, files folder, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

Input: `{"key", "name", "kind", "text" or "source", "place"?}`, without `revision` and `words`, because the journal does not change. `kind` is `working_file` or `screenplay`. `source` is the full path of an existing file, which is copied and stays where it was. `place` is a full path outside the film folder, only if the director asked for it.

Output: `{"file", "place": "film_folder", "askedPlaceTracked": true, "usedAtStep": 6}`.

- `file` is the full path, so that the agent can give a link.
- A `place` inside the repository is used only if git ignores it. Otherwise, or if git does not answer, the film folder is used and `askedPlaceTracked` is `true`, or `null` when it could not be checked. A `place` outside the repository is used as asked. The tool never changes the ignore rules.
- `usedAtStep` is 6 for a screenplay, otherwise `null`. No scene is created from it.

| Code | When |
|---|---|
| `flow.step_missing` | The film has no project. Offer to create it; nothing is saved |
| `file.name_taken` | A file with this name exists. It is never overwritten |
| `file.not_found` | `source` cannot be read |

`key` is required, so nothing is saved until it is clear which film is meant. Reference images, clips, and sounds go to the studio, see [storing material](../contracts/cli.md#storing-material).

— `contracts/cli.md §3, files save, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

```json
{"checked": true, "files": [{"path": "fox-reference.png", "kind": "image", "size": 120000, "film": {"key": "project-<sha256>", "name": "Night Forest"}}]}
```

- Only new files that git neither tracks nor ignores are listed, and only `kind` `image`, `video`, `sound`, or `document`. Program code and files the person decided to leave are not listed.
- `film` is a guess from the name of the file or its folder, or the only film there is. Otherwise it is `null`, and the agent asks.
- `checked: false` means that git did not answer or this is not a git checkout. The conversation goes on.

— `contracts/cli.md §3, files find, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

`files move` takes `{"key", "files": ["fox-reference.png"], "words"}`, without `revision`: the journal does not change. `key` names the film that gets the files. Each file is copied, the copy is compared, and only then is the original removed.

Output: `{"moved": [{"from", "file"}], "kept": [{"path", "reason"}]}`. `reason` is `name_taken`, `copy_differs`, `gone`, or `not_misplaced`: the last is a file that `files find` would not list, such as a tracked one. A kept file stays where it was. The exit code is 0.

`files leave` takes `{"files": [...], "words"}`, saves the paths in the setup record, and returns `{"left": [...]}`. These files are not named again.

Without an answer from the person, neither command is run and the question returns next time.

— `contracts/cli.md §3, files move and files leave, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

Input: `{"key", "version", "words"}`. Deletes the journal and every working file of this film. Only when the director asks for it, after the agent named the film and the contents shown by `files folder`. There is no backup. Output: `{"removed": true, "name": "Night Forest"}`.

| Code | When |
|---|---|
| `file.folder_changed` | The contents differ from `version`. Show them again |
| `reservation.conflict` | Work on this film is still reserved |

The studio project is not touched. No record of the consent remains, because it would have been in the deleted journal.

— `contracts/cli.md §3, files remove-folder, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

## Acceptance criteria

### AC-21 (US-09) — happy path, where files go

> **Given** the film's project exists
> **When** the agent makes a working file or receives a reference image
> **Then** the working file is kept in this film's folder and the reference image in this film's library in the studio; a clip or sound the director hands over goes to the film's media in the studio, and a screenplay to the film folder until its step; the agent gives the director a link to what it saved
>
> — `spec.md §5, AC-21, verbatim` · full text: [spec.md](../spec.md)

### AC-23 (US-10) — domain invariant, nothing in the repository

> **Given** the agent is about to save something for a film
> **When** the place is one that the repository would track
> **Then** the agent does not save it there and uses the film's own place instead; it never hides a misplaced file by changing what the repository ignores, and never includes a film's file in a commit
>
> — `spec.md §5, AC-23, verbatim` · full text: [spec.md](../spec.md)

### AC-24 (US-10) — error, misplaced files found

> **Given** the repository contains new files that version control shows as untracked and does not ignore, and that are images, video, sound, or text documents rather than program code
> **When** the agent opens the film or finishes a flow step
> **Then** it names them and offers to move them to the right film, and moves nothing until the director agrees, because they may belong to someone's work on the studio
>
> — `spec.md §5, AC-24, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [x] `files.cjs`: ask git with fixed arguments and file names passed as data, never through a shell
- [x] `files.cjs`: folder, save, find, move, leave, and remove-folder
- [x] `files.cjs`: keep every path inside the film folder; refuse names that lead out of it, and do not follow links out of it
- [x] `progress.cjs`: connect the `files` commands
- [x] `helpers/repository.cjs`: a temporary git repository with tracked, ignored, and new files

## Edge cases

| Case | Behaviour |
|---|---|
| Git is missing or this is not a checkout | Saving uses the film folder; `find` returns `checked: false` |
| The asked place is tracked | The film folder is used; the ignore rules stay as they are |
| A name is taken | Never overwritten |
| The copy differs | The original stays, with the reason |
| `files move` names a tracked file | Kept, `not_misplaced` |
| A JSON working file | Goes to `files/`, so the journal can still be read |
| The folder changed since it was shown | `file.folder_changed`, nothing is deleted |

## Definition of Done

- [x] `node --test tests/skills/film-files.test.cjs` passes, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [x] `git status` of the temporary repository is the same before and after saving
- [x] `.gitignore` is never written
- [x] `remove-folder` is refused for a wrong `version` and for a reserved film
- [x] `node --check` passes for every changed script (the repository has no linter for them)
- [x] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
