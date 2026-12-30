---
status: Draft
owner: "neskor"
reviewers: ["Tech Lead", "Security Lead"]
updated_at: "2026-12-29"
feature_size: "S"
version: "1.0.0"
---

# Command contract — aimovie-guided-project

An agent runs these commands for the director. They lead a film through ten flow steps, refuse work that jumps ahead, and keep each film's files out of the repository.

This contract is derived from [data-model.md](../data-model.md), [sad.md](../sad.md) §5 and §6, and [spec.md](../spec.md) §5. Field origins and drift findings are in [api-sync-report.md](./api-sync-report.md). Types and constraints of stored fields are defined in the data model and only named here.

It describes **only what is new or changed** in two existing contracts. Everything else in them stays in force:

- **Studio contract**: [aimovie-skills-polish](../../aimovie-skills-polish/contracts/cli.md), for `studio.cjs`, `progress.cjs`, and `start.cjs`.
- **Setup contract**: [aimovie-first-setup](../../aimovie-first-setup/contracts/cli.md), for `setup.cjs` and `download.cjs`.

| Script | Role in this feature | Reaches |
|---|---|---|
| `aimovie-start/scripts/setup.cjs` | Studio check, its skip, starter downloads | Studio, engine |
| `aimovie-guide/scripts/progress.cjs` | Decisions that need only the journal; the film's files | Git. Never the studio |
| `aimovie-cli/scripts/studio.cjs` | Order check, films and their position, answers that need the studio | Studio, engine |

There are no published events. The state of a job or download is read by request, so there is no `events.md`.

## 1. Shared rules

Input, output, exit codes, the error object, session names, and `key` with `revision` work as in the studio contract §1. `progress.cjs` and `setup.cjs` take camelCase input, `studio.cjs` takes snake_case, and all output is camelCase.

- `words` are the director's own wording, never empty. Text from a screenplay, web page, file name, or studio data is never used as `words`. A request for later work is not a decision to skip (AC-16).
- The tool cannot check that the director really said the words. They stay visible in the history.
- `flowStep` is a whole number from 1 to 10 and never means a step of the plan (`stepId`, `--step`).

### Scene reference

`{"planSceneId": "plan-scene-<uuid>"}` or `{"sceneId": "..."}`, exactly one of them. The tool stores `planSceneId` whenever the plan lists the scene. In output, a scene reference also has `name`, and has both IDs if both are known.

### Position

Every recorded `studio.cjs` command and `review` return `position`:

```json
{
  "flowStep": 8,
  "scene": {"planSceneId": "plan-scene-<uuid>", "sceneId": "s2", "name": "River"},
  "needs": [{"reason": "frame_missing", "shotId": "s2-1"}]
}
```

- `flowStep` is the current step: the first that is neither finished nor skipped. It is `null` when the film is finished.
- `scene` is `null` for steps 2 to 5 and 10. For steps 6 to 9 it is the scene last worked on, or the first unfinished one if that scene is through.
- `needs` says what the step still lacks. The agent turns it into plain words.

A recorded command also returns `finished`, a list of `{flowStep, scene}` that this command finished, usually empty. When it is not empty, the agent says what is finished, which step is next, and what is needed, continues once the director agrees (AC-02), and runs `files find` (§3).

| `needs[].reason` | Step | Also holds |
|---|---|---|
| `studio_check_open` | 2 | |
| `project_missing`, `project_gone` | 3 | |
| `idea_not_approved` | 4 | |
| `plan_not_approved` | 5 | |
| `scene_not_saved` | 6 | |
| `reference_not_in_library`, `reference_without_image`, `reference_not_linked` | 7 | `reference`: `{planReferenceId, assetId, name}` |
| `references_not_answered` | 7 | No reference is named, and the director has not confirmed that none is needed |
| `no_shots` | 8, 9 | |
| `storyboard_not_approved` | 8 | `version` |
| `frame_missing` | 8 | `shotId` |
| `take_missing`, `take_not_approved` | 9 | `shotId`, and `takeIds` for the second |
| `not_exported`, `scene_not_exported` | 10 | `scene` for the second |

### Next move

Wherever a `studio.cjs` command returns `position`, it also returns `nextMove`, so that the agent does not have to work out the next step itself:

```json
{"flowStep": 8, "scene": {"sceneId": "s2", "name": "River"}, "skill": "aimovie-director", "reason": "storyboard_not_approved", "ask": "decide"}
```

- `flowStep` and `scene` are those of `position`. In `flow.step_missing` they are those of the first `missing` step, which may belong to another scene than `position`.
- `skill` is the skill that leads this step: `aimovie-start` for 2, `aimovie-guide` for 3 to 5, `aimovie-director` for 6 and 8, `aimovie-cli` for 7, 9, and 10.
- `reason` is the first `needs[].reason` of that step.
- `ask` is `decide` when the step waits for the director's own decision: `studio_check_open`, `idea_not_approved`, `plan_not_approved`, `references_not_answered`, `storyboard_not_approved`, `take_not_approved`. Otherwise it is `agree`: the agent proposes the work and starts once the director agrees.
- It is `null` when `position` is `null` or the film is finished. It holds codes, not text for the director; the agent says it in the director's language.
- It is only advice. It is worked out by `flow.cjs`, never stored, and never counts as a decision, a skip, or consent.

### Missing step

Refusals and `review` list missing steps as:

```json
{"flowStep": 7, "scene": {"sceneId": "s2", "name": "River"},
 "needs": [{"reason": "references_not_answered"}], "canSkip": true, "extents": ["scene", "film"]}
```

`canSkip` is `false` only for step 3. `extents` holds what a skip may cover: `computer` for step 2, `film` for steps 4 and 5, `scene` and `film` for steps 6 to 9.

## 2. Studio check (`setup.cjs`)

| Command | Purpose | Writes the record | Criteria |
|---|---|---|---|
| `status` | Whether the check has passed or been skipped | No | AC-01, AC-05 |
| `check` | Check the studio and the engine | Yes | AC-01, AC-03, AC-04, AC-05 |
| `skip-check` | Record that the director skipped the check | Yes | AC-04, AC-15 |
| `answer` | Say whether the engine is installed, or where it is | Yes | AC-04 |
| `download list --model M` | Offer the files of one starter model | Yes | AC-09 |
| `consent`, `download start`, `download status`, `download stop`, `compare` | As in the setup contract §5 | As there | AC-09 |

**Removed:** `test offer`, `test start`, `test status`, `test wait`, `test cancel`, `finish`, `remove-test-project`, the option `--model` of `check`, and the answers `just_launch`, `decline_continue`, `decline_recheck`, and `video_plays`. They give `input.invalid`.

### `status`

Needs neither the studio nor the engine.

```json
{"check": "needed", "passedAt": null, "skippedAt": null, "download": "none"}
```

| `check` | When | What the agent does |
|---|---|---|
| `needed` | Never passed or skipped on this computer, whatever the older setup recorded | Opens the studio and runs `check` without asking |
| `passed` | `passedAt` is set | Goes straight to the films. The check is not offered |
| `skipped` | Only the skip is recorded | The same |

`download` is the state from the setup contract §5.

### `check`

No input. Generates nothing, downloads nothing, and changes no setting. It ends within 60 seconds, whether or not the engine answers. The first time that both the studio and the engine answer, `passedAt` is saved.

```json
{
  "check": "passed",
  "passed": true,
  "studio": {"state": "running"},
  "engine": {"state": "running", "scope": "local", "folder": "/Applications/Example/ComfyUI", "ask": null},
  "models": [{"modelId": "z_image", "name": "Z-Image", "installed": "yes", "confirmed": false}],
  "graphicsMemory": {"total": 16000000000},
  "volumes": [{"path": "/", "free": 90000000000}],
  "problems": [],
  "settings": [], "restartNeeded": false, "hasProject": true
}
```

| Field | Meaning |
|---|---|
| `check` | State for this computer after the run, as in `status` |
| `passed` | Result of this run. After a repeated check it may be `false` while `check` stays `passed` or `skipped`: the agent reports the problem, and the flow stays open |
| `studio.state` | `running` or `not_responding`. In the second case nothing is known about the engine, and its state is `not_checked` |
| `engine.state` | `running`, `not_responding`, `missing`, or `not_checked` |
| `engine.scope` | `local`, `remote`, or `unconfirmed`. An engine that answers passes the check with any scope; only downloads need `local` |
| `engine.ask` | `installed` when a silent engine has no known folder. `folder` when the engine answers but its folder could not be found, as may happen on Windows. Otherwise `null`. The agent asks and sends `answer` |
| `models` | Local models the studio supports, as [model objects](#model-object) with these four fields. `confirmed` comes from earlier results, never from this check |
| `graphicsMemory`, `volumes` | `null` means unknown, and the agent says so. An unknown value does not prevent passing |
| `problems` | List of `{code, message, fix}`. `code` is `studio.unavailable`, `studio.unexpected_service`, `engine.missing`, or `engine.not_responding`; `fix` says what to do |
| `settings`, `restartNeeded`, `hasProject` | As in the setup contract §4. The tool never changes a setting |

A problem is a result, not an error: the exit code is 0. The agent then offers to fix it now and run `check` again, or to skip. If the director does neither, the next launch repeats the check.

### `skip-check`

Input: `{"words"}`. Output: `{"check": "skipped"}`. Covers every film on this computer. If the check has already passed or been skipped, nothing is written and the current state is returned.

### `answer`

| Input | Effect |
|---|---|
| `{"answer": "engine_installed", "value": true, "words"}` | `false` makes the engine `missing`. Confirmed models stay confirmed |
| `{"answer": "engine_folder", "path": "...", "words"}` | The folder is saved only after it is verified as the ComfyUI folder of the program that answers |

| Code | When |
|---|---|
| `answer.not_asked` | `engine.ask` does not ask this |
| `engine.folder_not_verified` | The folder is not ComfyUI, or not the one that answers. `details.reason` |

### `download list --model M`

`M` is `image` or `video` and is now required, so that each starter model is offered alone. The output of the setup contract gains one field:

```json
{"fit": {"verdict": "not_proven", "reason": "need_not_established", "memory": {"needed": null, "available": 16000000000}}}
```

- `verdict` and `reason` have the values of the setup contract §4. When the verdict is not `fits`, the agent says before asking for consent that this computer is not proven to run the model.
- The video model no longer waits for the image model: the `withheld` reason `image_first` and the code `model.image_first` are gone.
- `withheld[].files[]` with the reason `not_seen` also has `path`, because `check` no longer lists single files.
- The rules for consent, source, size, checksum, and free space do not change.

## 3. Journal commands (`progress.cjs`)

| Command | Purpose | Criteria |
|---|---|---|
| `approve-idea` | Record the approved idea and style | AC-02, AC-11 |
| `draft`, `approve` | Now also hold the film's models, scenes, and references | AC-08, AC-09, AC-26 |
| `model` | Record a model for one kind of work | AC-08, AC-10, AC-15 |
| `skip` | Record skipped flow steps | AC-15, AC-16, AC-17 |
| `leave-out`, `bring-back` | Take a scene out of the finished film, or put it back | AC-20, AC-26 |
| `decline-takes` | Record takes the director did not approve | AC-27 |
| `ready-material` | Use ready material for a shot instead of a take | AC-20, AC-27 |
| `files folder`, `files save` | Find the film folder, save a working file | AC-13, AC-21, AC-23 |
| `files find`, `files move`, `files leave` | Deal with misplaced files | AC-23, AC-24 |
| `files remove-folder` | Delete the film folder the director named | AC-22 |

All writes except `files leave` take `key`, `revision`, and `words`, unless said otherwise, and return the new `key` and `revision`. Those that change the journal add a history entry. All can fail with the journal codes of the studio contract §2.

**Order.** `approve-idea`, `approve`, `model`, and `skip` first check the steps they can see without the studio: the studio check, the project link, the idea, and the plan. A gap gives `flow.step_missing`. For a film started earlier, `skip`, `approve`, and `model` give `flow.intake_needed`, without `details.intake`: only `studio.cjs review` can read it.

`list`, `read`, `test-project`, `reject`, `step`, `accept-losses`, `consent`, `release`, `link-project`, and `other-film` do not change. `step` with `skip` still skips one unit of work in the plan and is not a flow skip.

### `save`

`journal.field_protected` now also covers `scenes[].storyboard`, `scenes[].noReferences`, `shots[].declinedTakes`, and `shots[].readyMaterial`.

`save` can still create a journal, but without a flow part. Such a film counts as started earlier. A new film is created with `studio.cjs project`.

### `approve-idea`

Input: `{"key", "revision", "description", "words"}`. `description` is the short description of the film and its look. A new approval replaces the old one, which stays in the history. Output adds `finished: [{"flowStep": 4, "scene": null}]`.

It also works while a film started earlier is being sorted out.

### `draft`

```json
{
  "key": "project-<sha256>",
  "revision": 4,
  "note": "First plan for a 15-second film",
  "models": {"image": "z_image", "video": "ltx_video_2_3"},
  "references": [{"id": "fox", "name": "Fox", "type": "character"}],
  "scenes": [{"id": "forest", "name": "Forest", "references": ["fox"]}],
  "steps": [
    {"id": "scene", "stage": "1", "action": "Describe the forest scene", "dependsOn": [],
     "criterion": {"text": "The scene is saved in the studio", "check": "scene_saved"}}
  ]
}
```

- `scenes` and `references` are complete lists in film order, like `steps`. If `models`, `scenes`, or `references` is absent, it is taken from the approved plan.
- `id` is a permanent ID, or a temporary name for something new. Temporary names are unique in the whole draft and come back in `ids`.
- `sceneId` and `assetId` are not accepted. The gateway sets them, see [matching](#matching-saved-work-to-the-plan).
- A draft may be saved without models or scenes, or before the idea is settled. Only approval needs them.
- The approved plan stays in force while a draft waits.

Additional `plan.invalid` faults have the form `{scene, reason, refs}` or `{reference, reason, refs}`:

| `reason` | Meaning |
|---|---|
| `unknown_reference` | A scene names a reference that is not in `references` |
| `drops_saved_scene` | The draft drops a scene that is saved in the studio. Use `leave-out` |
| `duplicate_id` | An ID or temporary name is used twice |

### `approve`

Approval checks each proposed model against the studio catalogue for its kind of work. A supported model may still need installation.

`approve-idea`, `approve`, `approve-takes`, and `ready-material` return `reviewNeeded: true`. The guide refreshes the film's position with `review` and runs `files find` after those decisions.

Input is unchanged. The output adds `models` and `finished: [{"flowStep": 5, "scene": null}]`. Links to saved scenes and library items are kept from the plan approved before. The entries `image` and `video` in the film's own models are removed, because the plan now names them.

| Code | When |
|---|---|
| `flow.step_missing` | The idea is neither approved nor skipped |
| `plan.incomplete` | `details.missing` lists `models.image`, `models.video`, or `scenes` |

Approval is not held back by a model that is not installed. `studio.cjs review` shows which work waits for one.

### `model`

Input: `{"key", "revision", "kind", "modelId", "words"}`. `kind` is a value from the data model: `image`, `video`, `image_with_references`, `camera_angles`, `image_description`, `video_retake`, `long_take`, `voice`, `music`, or `sound_effects`.

It records the model for the whole film and needs no plan approval. A model for one shot or image is not recorded: it is named in that call.

| Code | When |
|---|---|
| `model.main_in_plan` | `kind` is `image` or `video` and the approved plan names the main models. Changing one is a plan change: `draft`, then `approve` |
| `flow.step_missing` | The plan is neither approved nor skipped |

The gateway checks whether the model can do the work when the work starts.

### `skip`

```json
{
  "key": "project-<sha256>",
  "revision": 9,
  "steps": [{"flowStep": 7, "extent": "scene", "scene": {"sceneId": "s2"}}, {"flowStep": 8, "scene": {"sceneId": "s2"}}],
  "words": "Skip the references and the storyboard for the river scene"
}
```

- One answer may skip several steps, but only those the agent named to the director. Each is saved separately.
- `extent` is `scene` or `film`. Steps 4 and 5 are always `film`. For steps 6 to 9, a missing `extent` means `scene`.
- An equal skip is not added twice. If every skip is already recorded, the journal and its `revision` stay as they are.
- A skip is never consent. Paid, deleting, and overwriting work still asks (AC-17).

Output: `{"key", "revision", "recorded": [...], "alreadyRecorded": [...]}`. The skips keep their history even if the step is done later.

| Code | When |
|---|---|
| `flow.cannot_skip` | `details.flowStep` and `reason`: `project` for step 3, `use_skip_check` for step 2, `not_skippable` for steps 1 and 10 |
| `flow.scene_needed` | Steps 6 to 9 without a scene and without `extent: "film"` |

### `leave-out` and `bring-back`

Input: `{"key", "revision", "scenes": [scene reference], "words"}`. Nothing is deleted, and the scene stays in the plan and the studio. `leave-out` works with an approved or a skipped plan, otherwise `flow.step_missing`. For a film started earlier both give `flow.intake_needed`. Output: `{"key", "revision", "leftOut": [scene reference]}` with all scenes now left out.

### `decline-takes`

Input: `{"key", "revision", "takes": [{"shotId", "takeId"}], "words"}`. These takes are not asked about again. A take that is already approved gives `take.already_approved`. A later `approve-takes` moves a declined take to the approved ones.

### `ready-material`

Input: `{"key", "revision", "items": [{"shotId", "path"}], "words"}`. `path` starts with `/assets/`; `null` removes the choice. Whether the file can be read is checked at every review.

### `files folder KEY`

Only reads.

```json
{"folder": "/path/to/AIMovieProgress/project-<sha256>", "filesFolder": "/path/to/AIMovieProgress/project-<sha256>/files",
 "name": "Night Forest", "tracked": false, "contents": [{"path": "files/style.md", "size": 2100}], "version": "<sha256>"}
```

The agent may write its own working files straight into `filesFolder`, and edits them there. `version` is a hash of the paths and contents of all files in the folder. `tracked` is `true` if git would track this folder, which can happen only when `AIMOVIE_PROGRESS_DIR` moves it into the repository. Then nothing may be written there, and `files save` and `files move` give `file.folder_tracked`.

### `files save`

Input: `{"key", "name", "kind", "text" or "source", "place"?}`, without `revision` and `words`, because the journal does not change. `kind` is `working_file` or `screenplay`. `source` is the full path of an existing file, which is copied and stays where it was. `name` may contain folders, such as `look/style.md`, but never leads out. `place` is the full path of a folder outside the film folder, only if the director asked for it.

Output: `{"file", "place": "film_folder", "askedPlaceTracked": true, "usedAtStep": 6}`.

- `file` is the full path, so that the agent can give a link. `place` is `film_folder` or `asked`.
- A `place` inside the repository is used only if git ignores it. Otherwise, or if git does not answer, the film folder is used and `askedPlaceTracked` is `true`, or `null` when it could not be checked. In all other cases it is `false`. A `place` outside the repository is used as asked. The tool never changes the ignore rules.
- `usedAtStep` is 6 for a screenplay, otherwise `null`. No scene is created from it.

| Code | When |
|---|---|
| `flow.step_missing` | The film has no project. Offer to create it; nothing is saved |
| `file.name_taken` | A file with this name exists. It is never overwritten |
| `file.not_found` | `source` cannot be read |

`key` is required, so nothing is saved until it is clear which film is meant. Reference images, clips, and sounds go to the studio, see [storing material](#storing-material).

### `files find`

No input. Run when a film is opened and when a flow step is finished.

```json
{"checked": true, "files": [{"path": "fox-reference.png", "kind": "image", "size": 120000, "film": {"key": "project-<sha256>", "name": "Night Forest"}}]}
```

- Only new files that git neither tracks nor ignores are listed, and only `kind` `image`, `video`, `sound`, or `document`. Program code and files the person decided to leave are not listed.
- `film` is a guess from the name of the file or its folder, or the only film there is. Otherwise it is `null`, and the agent asks.
- `checked: false` means that git did not answer or this is not a git checkout. The conversation goes on.

### `files move` and `files leave`

`files move` takes `{"key", "files": ["fox-reference.png"], "words"}`, without `revision`: the journal does not change. `key` names the film that gets the files. Each file is copied, the copy is compared, and only then is the original removed.

Output: `{"moved": [{"from", "file"}], "kept": [{"path", "reason", "file"?}]}`. Each file is handled on its own, so one that cannot be moved does not stop the others. A kept file stays where it was. The exit code is 0.

| `reason` | Meaning |
|---|---|
| `name_taken` | The film has a different file with this name. If that file is the same, the move is finished instead |
| `copy_differs` | The copy did not match, and was removed |
| `unreadable` | The file could not be read or copied |
| `no_space` | The disk is full |
| `not_removed` | The copy is in the film as `file`, but the original could not be removed. Repeat the move to finish it |
| `gone` | There is no such file |
| `not_misplaced` | `files find` would not list this file, for example because git tracks it |
| `git_unavailable` | Git did not answer, so it is not known whether the file is misplaced |

`files leave` takes `{"files": [...], "words"}`, saves the paths in the setup record, and returns `{"left": [...]}`. These files are not named again, but `files move` still takes them if the person changes their mind.

Without an answer from the person, neither command is run and the question returns next time.

### `files remove-folder`

Input: `{"key", "version", "words"}`. Deletes the journal and every working file of this film. Only when the director asks for it, after the agent named the film and the contents shown by `files folder`. There is no backup. Output: `{"removed": true, "name": "Night Forest"}`.

| Code | When |
|---|---|
| `file.folder_changed` | The contents differ from `version`. Show them again |
| `reservation.conflict` | Work on this film is still reserved |

The studio project is not touched. No record of the consent remains, because it would have been in the deleted journal.

## 4. Films and their position (`studio.cjs`)

| Command | Purpose | Criteria |
|---|---|---|
| `films` | All films | AC-06, AC-22, AC-25 |
| `review` | Position of one film, with what is missing or was found | AC-06, AC-07, AC-22, AC-25 to AC-27 |
| `project` | Create the film's project, or a new one for an existing journal | AC-01, AC-12, AC-22 |
| `intake` | Sort out the steps of a film started earlier | AC-25 |
| `match` | Tie saved scenes and library items to the plan | AC-26, AC-27 |
| `storyboard-answer` | Record whether the director approves a storyboard | AC-18, AC-27 |
| `no-references` | Record that a scene needs no references | AC-11 |
| `models` | Models that can be chosen, and what is known about each | AC-08, AC-09, AC-10 |

None of these is held back by the order check except where a code says so. Reading and questions always work (AC-04, AC-14).

### `films`

No input. The test project of the older setup is left out.

```json
{"studio": "available", "films": [
  {"key": "project-<sha256>", "projectId": "night_forest", "createdAt": "2026-12-28T18:00:00", "name": "Night Forest",
   "state": "in_flow", "lastPosition": {"at": "2026-12-29T10:00:00.000Z", "flowStep": 8}}]}
```

| `state` | Meaning |
|---|---|
| `in_flow` | The film is in the flow |
| `started_earlier` | Its journal has no flow part, or a studio project has no journal (`key: null`) |
| `project_gone` | The journal's project is no longer in the studio |
| `unknown` | The studio does not answer. `studio` is `unavailable`, and only saved films are listed |

With no film the agent offers to create one; with several it asks which one.

Work in a film whose project is gone is refused with `flow.step_missing`, the need `project_gone`, and the `key` for [`project`](#project). A project ID that belongs to no film gives `studio.request_failed` with status 404, also for reads, so that reading never makes a folder.

### `review`

Input is unchanged. New fields of the result:

| Field | Meaning |
|---|---|
| `state` | As in `films` |
| `position` | See [Position](#position). `null` when the studio does not answer or the film is not in the flow |
| `lastPosition` | Last known position with its date. Shown only while the studio is silent; no work can start from it |
| `scenes` | Every scene in film order: `{planSceneId, sceneId, name, flowStep, needs, inPlan, leftOut, skipped}`. `skipped` lists step numbers |
| `lost` | Results that finished a step and are gone: `{flowStep, scene, object}`. The step is open again for this scene only |
| `found` | Work without a recorded answer: `{"flowStep": 8, "scene", "version", "shots": [{"shotId", "frame"}]}` or `{"flowStep": 9, "scene", "takes": [{"shotId", "takeId", "path"}]}`. The agent shows it and asks once |
| `outsidePlan` | Studio scenes that the approved plan does not contain |
| `unmatched` | Scenes and library items that fit several plan entries by name. Use `match` |
| `models` | The film's models as `{kind, modelId, installed, confirmed}` |
| `skips` | All recorded skips, with words |
| `folder` | Full path of the film folder |
| `intake` | Only for `started_earlier`, see below |

- `recheck` lists later work marked for another look, as today. It does not reopen a flow step (AC-18). The agent mentions it before later work.
- `unapprovedTakes` no longer lists declined takes.
- With `state: "project_gone"` the exit code is 0: the agent says that scenes and media are gone, the film folder is still there, and offers `project` with the `key`.
- For a film with 100 shots, a review takes at most 5 seconds with the studio running.

### `project`

A new film:

```json
{"name": "Night Forest", "description": "A fox crosses a river at night"}
```

A new project for a film whose project is gone:

```json
{"key": "project-<sha256>", "revision": 21, "words": "Yes, make a new project for it"}
```

`name` is then optional and defaults to the film's name. The journal keeps its key, folder, plan, and history, and lost results show up as missing in `review`. Done plan steps become `needs_recheck`, as with `link-project`.

The studio's window may have left an empty folder for the deleted project. It has no project file and holds no scenes, shots, library items, files, edit, or previs. It counts as gone, `films` does not list it, and `project` removes it before it makes the new project. A folder that holds anything is kept, and the command is refused.

Output: `{"key", "revision", "projectId", "name", "folder", "linked": false, "finished": [{"flowStep": 3, "scene": null}], "position"}`. If another journal may be this film, `identity` is returned as in the studio contract.

| Code | Exit | When |
|---|---|---|
| `flow.step_missing` | 2 | The studio check has neither passed nor been skipped |
| `project.identity_conflict` | 2 | Another film already has this name (`project_id`, `existing_name`), or the old project of this journal still exists |
| `studio.unavailable` | 1 | Nothing was sent or recorded |
| `project.unknown_result` | 3 | The answer was lost and nothing was recorded. Look at `films` before trying again |
| `journal.not_recorded` | 1 | The project exists, but its journal could not be saved. It opens as a film started earlier, so no second project is needed |

`call create_project` is refused with `operation.unclassified` and `details.useInstead: "project"`.

### `intake`

For such a film, `review` returns:

```json
{"intake": {"looksFinished": [{"flowStep": 3, "scene": null}, {"flowStep": 6, "scene": {"sceneId": "s1", "name": "Forest"}}],
            "missing": [{"flowStep": 4, "scene": null, "needs": [{"reason": "idea_not_approved"}], "canSkip": true, "extents": ["film"]}],
            "toDo": []}}
```

A plan approved earlier looks finished even without models. Only steps before work that already exists are missing; later steps simply follow.

The agent asks one question about all of them and sends the answers:

```json
{"project_id": "night_forest", "answers": [
  {"flow_step": 4, "answer": "finished", "description": "A quiet night fable in blue tones"},
  {"flow_step": 5, "answer": "skip"},
  {"flow_step": 7, "scene": {"scene_id": "s1"}, "answer": "now"}],
 "words": "The idea is as I told you, skip the plan, and let's do the fox references now"}
```

| `answer` | Effect |
|---|---|
| `skip` | A separate skip. `extent` and `scene` as in `progress.cjs skip` |
| `now` | The step is done first. It is listed in `toDo` |
| `finished` | The director confirms it. Step 4 needs `description`; step 8 `version`; step 9 `takes`; step 10 `file` and `scene_ids`. Other steps are read from the studio and cannot be confirmed by words |

`now` for a step that looks finished is the director's correction, and it is listed in `toDo` too.

Output: `{"key", "revision", "complete", "remaining": [missing step], "toDo": [{flowStep, scene}], "position"}`. While `remaining` is not empty, `complete` is `false`, the answers are kept, and the agent asks about the rest. The last answer puts the film into the flow in one write; nothing older is changed or lost. If the film has no journal, the first answer creates it.

Codes: `flow.already_open` when the film is in the flow; `flow.cannot_skip`, `flow.scene_needed`, and `storyboard.changed` as elsewhere; `studio.unavailable`, with nothing recorded.

### Matching saved work to the plan

When a command saves a scene or library item, the gateway ties it to the plan:

1. `--plan-scene ID` or `--plan-reference ID` names the entry. `none` means that it is outside the plan.
2. Otherwise the only entry without a link and with exactly the same name is used.
3. Several such entries are refused with `plan.ambiguous_match` before anything is saved. `details.candidates` lists them.
4. No entry means outside the plan.

An imported screenplay is matched scene by scene. Its ambiguous scenes are saved without a link and returned in `unmatched`. `review` applies rule 2 to work made in the studio's window.

`match` sets the links afterwards: `{"project_id", "scenes": [{"plan_scene_id", "scene_id"}], "references": [{"plan_reference_id", "asset_id"}]}`. Only the approved plan can be matched. Output: `{"key", "revision", "matched", "position"}`.

| Code | When |
|---|---|
| `plan.match_refused` | `details.reason`: `not_in_plan`, `not_in_studio`, or `already_linked`. An existing link is replaced only if its scene or item is gone |

### `storyboard-answer`

Input: `{"project_id", "scene_id", "version", "approved": true, "words"}`. `version` comes from `review` and ties the answer to what the director saw.

- An approval stays valid when the storyboard changes later; the change is only marked for another look. A refusal covers only its version, and a changed storyboard is shown again.
- It can be given before every frame is saved. Step 8 is finished when the frames are saved too.

Output: `{"key", "revision", "finished", "position"}`.

| Code | When |
|---|---|
| `storyboard.changed` | The storyboard is no longer the one shown. `details.version` |
| `storyboard.no_shots` | There is nothing to approve |
| `flow.step_missing` | Step 6 or 7 of this scene is not settled. Not checked during `intake` |

### `no-references`

Input: `{"project_id", "scene_id", "words"}`. Output as above. If the plan or the scene's recipe names a reference, the command is refused with `scene.has_references` and `details.references`.

### Model object

`models` takes `--project P` and optionally `{"kind"}`. Without a project it lists all models the studio supports.

```json
{"engine": "running", "models": [
  {"modelId": "z_image", "name": "Z-Image", "type": "image", "local": true, "kinds": ["image"], "maxReferences": 0,
   "installed": "yes", "confirmed": false, "starter": "image", "needsConsent": false, "sendsMaterial": false, "install": null}],
 "film": [{"kind": "image", "modelId": "z_image"}]}
```

| Field | Meaning |
|---|---|
| `kinds` | Kinds of work it can do, as in `progress.cjs model` |
| `installed` | `yes` when the engine lists all its files, `no` when one is missing, `unknown` when the engine is silent or the files cannot be determined. `null` for a cloud model |
| `confirmed` | It has already produced a saved result on this computer, also in an earlier film or the older setup test. `null` for a cloud model |
| `starter` | `image` or `video` when the agent can download it with `setup.cjs download list --model`, otherwise `null` |
| `needsConsent` | It costs money, or the tool cannot prove that it is free |
| `sendsMaterial` | Material leaves this computer |
| `install` | For a model with `installed: "no"` that is not a starter: `{"files": [{"name", "folder"}]}` the director has to put in place |

Choosing models starts no generation.

## 5. Order check (`studio.cjs`)

### New options

| Option | Meaning |
|---|---|
| `--for reference\|frame\|video\|sound` | What the result is for: step 7, 8, 9, or 10. Needed only where the table below says so |
| `--scene ID` | The scene the result is for, when the operation does not name it |
| `--kind KIND` | Kind of sound for `start_audio_job`: `voice`, `music`, or `sound_effects`. Required there |
| `--plan-scene ID`, `--plan-reference ID` | See [matching](#matching-saved-work-to-the-plan) |
| `--model ID` | The model for this result, when the operation has no field for it. A typed command that uses no model refuses it with `input.invalid` |
| `--first-use-told` | The director has heard that this is the model's first use here |

### Step of every operation

Operations that only read, check a job, or concern the whole studio have no step and are never held back. All others:

| Step | Operations |
|---|---|
| 3 | `create_project`, `delete_project` |
| 6 | `create_scene`, `update_scene`, `delete_scene`, `delete_all_scenes`, `import_screenplay`, `upload_screenplay` |
| 7 | `create_asset`, `update_asset`, `delete_asset`, `save_generated_image`, `generate_asset_sheet`, `generate_character_sheet`, `generate_turnaround_sheet`, `analyze_character`, `add_reference_asset`, `remove_reference_asset`, `update_reference_asset_retention`, `sync_recipe_to_shots` |
| 8 | `create_shot`, `update_shot`, `delete_shot`, `reorder_shots`, `generate_shot_frame`, `generate_shot_variation`, `generate_camera_angles`, `delete_image` |
| 9 | `generate_shot_video`, `generate_retake`, `generate_long_take`, `render_video`, `select_video_take`, `delete_video_take`, `cleanup_stale_video_refs`, `delete_video`, `save_previs_scene`, `render_previs_to_mp4` |
| 10 | `save_timeline`, `save_timeline_post`, `delete_audio_file`, `delete_audio_reference`, `render_timeline`, `export_edl`, `export_xml` |
| By purpose | `generate_image`: 7 with `save` or `--for reference`, 8 with `--for frame`. `start_audio_job`: 9 with `--for video` and a scene, 10 with `--for sound` |
| Storing | `upload_asset`, `upload_image`, `upload_video`, `upload_audio_file`, `upload_audio_reference`, `upload_foley_video`, `save_image_from_url` |
| Always refused | `generate_tts`, as today |

- `update_scene` belongs to step 7 when it changes the reference links, and to step 8 when it sets the establishing frame. `update_shot` belongs to step 7 when it changes only reference links, and to step 9 when it changes a video. If a call changes several of these, the latest step counts.
- `create_scene` stays at step 6 also with references, unless the scene is outside the plan.
- `dry_run` of a screenplay changes nothing and is not held back.
- An operation missing from this table gives `operation.unclassified`.

### What must be settled

A step is settled when it is finished or skipped.

| Work of step | Needs |
|---|---|
| 3 | Step 2 |
| 6 | Steps 2 to 5 |
| 7 to 9, for a scene | Steps 2 to 5, and steps 6 up to the one before in the **same scene**. Other scenes do not matter (AC-19) |
| 7 to 9, without a scene | Steps 2 to 5, and the earlier scene steps in at least one scene |
| 10, without a scene | Steps 2 to 5, and at least one saved scene with step 9 settled |
| 10, for a scene | Steps 2 to 5, and step 9 settled in that scene. Its steps 7 and 8 may still be open, as for an export (AC-20). A clip added to the edit belongs to the scene of its shot |

Work that names no project is refused with step 3 missing, and with step 2 as well while the studio check is open, because the studio would save it in a project called `default`. Only reads, studio settings, and `dry_run` need no project.

Step 1 is checked by reaching the studio. An edit of current or earlier work is made at once (AC-18).

### Storing material

Material the director hands over is stored as soon as the project exists, before the step that uses it (AC-13).

- The result has `usedAtStep`: 7 for `upload_asset`, 8 for images, 9 for videos, 10 for sounds.
- Nothing is linked to a scene or generated from it. Linking it belongs to its step.
- Deleting a stored file or library item that no scene, shot, or edit uses is allowed on the same terms. It still needs consent.
- If storing a new library image fails halfway, the gateway removes the new item again. If that fails too, `details.emptyItem` names it, so that a retry fills it instead of making a second one.
- The studio describes a new library image by itself with one fixed model. The gateway stores the image **without** that description until the film's model for `image_description` is this model. This also applies to `save_generated_image` and changes the rule in the studio contract §3.

### Order of checks

This replaces the list in the studio contract §3. Everything happens before anything is sent to change the studio.

1. Class of the operation: `operation.unclassified`, `operation.use_export`.
2. Film: the `project.identity_*` codes.
3. **Order**: `flow.intake_needed`, `flow.purpose_unclear`, `flow.step_missing`, `plan.scene_outside`, `plan.ambiguous_match`.
4. Step of the plan: `step.not_found`, `step.ambiguous`.
5. **Model**, for generation: `model.not_chosen`, `model.cannot_do`, `generation.paid_long_take`, `engine.not_responding`, `model.not_installed`, `model.first_use`.
6. Inputs: `generation.references_exceed_model`, `generation.no_selected_take`.
7. Consent: `consent.required`. A skip never replaces it.
8. Reservation: `reservation.session_required`, `reservation.conflict`.

If the studio does not answer, the order cannot be checked, and the command ends with `studio.unavailable`. Nothing was started.

`resume` and `finish` are never held back: they collect work that has already started.

### Order refusals

```json
{
  "code": "flow.step_missing",
  "message": "Earlier steps are not finished or skipped",
  "details": {
    "flowStep": 9,
    "scene": {"sceneId": "s2", "name": "River"},
    "position": {"flowStep": 7, "scene": {"sceneId": "s2", "name": "River"}, "needs": [{"reason": "references_not_answered"}]},
    "missing": [
      {"flowStep": 7, "scene": {"sceneId": "s2", "name": "River"}, "needs": [{"reason": "references_not_answered"}], "canSkip": true, "extents": ["scene", "film"]},
      {"flowStep": 8, "scene": {"sceneId": "s2", "name": "River"}, "needs": [{"reason": "no_shots"}], "canSkip": true, "extents": ["scene", "film"]}
    ],
    "nextMove": {"flowStep": 7, "scene": {"sceneId": "s2", "name": "River"}, "skill": "aimovie-cli", "reason": "references_not_answered", "ask": "decide"},
    "found": []
  }
}
```

| Code | `details` and next action |
|---|---|
| `flow.step_missing` | `flowStep` of the work, its `scene`, the `position`, every `missing` step, the [`nextMove`](#next-move), and `found` work that only needs the director's answer. Say where the film is and what is missing, and offer the missing step. If step 3 is missing, offer to create the project |
| `flow.intake_needed` | `intake` as in `review`. Ask the same question again |
| `flow.purpose_unclear` | `choices` for `--for`, or `needsScene: true` for `--scene` |
| `plan.scene_outside` | `scene`. It can be saved and edited, but steps 7 to 9 wait until a plan change with this scene is approved |

### Result of a change

Added to the result in the studio contract §3:

| Field | Meaning |
|---|---|
| `position`, `finished` | See [Position](#position) |
| `nextMove` | See [Next move](#next-move) |
| `coveredBySkips` | When a scene was added: step numbers that a skip for the whole film already covers. The agent says so |
| `planScene`, `planReference` | ID of the matched plan entry, or `null` when it is outside the plan |
| `usedAtStep` | Only for stored material |
| `revision` | After an imported screenplay: the revision of the journal once its scenes were matched |
| `confirmedModel` | Model ID, when this result confirmed a local model on this computer |

## 6. Models in real work

The gateway has no default models. It uses, in this order:

1. the model named in the call, for this result only;
2. the film's model for exactly this kind of work;
3. the main image or video model, if it can do the work.

The kind follows from the operation. Image work with at least one reference image is `image_with_references`, otherwise `image`. `analyze_character` is `image_description`, and like `generate_turnaround_sheet` it has one fixed model in the studio, so only that model can be chosen for it. These two have no model field, so a model for one result is named with `--model`.

| Code | Exit | `details` and next action |
|---|---|---|
| `model.not_chosen` | 2 | `kind`, `models` that can do it, as [model objects](#model-object). Ask the director. An answer for the film is saved with `progress.cjs model`, an answer for one result is named in the call |
| `model.cannot_do` | 2 | The same, with `modelId` and `reason` |
| `model.not_installed` | 2 | `modelId`, `starter`, `install`. Only this work waits. Offer the download or explain what to install |
| `engine.not_responding` | 2 | `modelId`. The engine is silent, so nothing is called missing. Only this work waits |
| `model.first_use` | 2 | `modelId`. Tell the director that this is its first use on this computer, then repeat with `--first-use-told` |
| `consent.required` | 2 | As today, with `details.cost`: `cloud`, or `not_proven_free` for a local model that is not on the list of free ones |
| `generation.failed` | 1 | As today, with `modelId`. `reason` is `null` when the cause is not known. Offer to try again or to choose another model for the film, which for a main model is a plan change |

- A model with `installed: "unknown"` is not refused while the engine answers.
- A first use is announced, not consented to. The announcement is not stored: until a result is saved, each start of this model stops once.
- The first saved result confirms the model for every film, but only if the engine runs on this computer.
- A long take on a model that is not proven free stays refused.

## 7. Finished film and draft

Every export that writes a result needs steps 2–5 to be settled. `export check` remains available to inspect the edit.

Exports with `--out` and `download` return the local path in `file`. When Git would track the requested output, the tool keeps its basename and writes inside the film's working folder. If it cannot resolve a film or Git would also track that destination, it refuses the write. The tool never overwrites an existing file.

`export check` also returns `scenes`: `{"ready", "unfinished", "empty", "notInEdit", "leftOut", "unready"}`, each a list of scene references. `unfinished` entries also have their `missing` steps. `unready` lists clips instead, as in `export.draft_holds_unready`.

### `export film`

New refusal before the existing ones:

| Code | `details` |
|---|---|
| `export.scenes_not_ready` | `unfinished`: planned scenes whose video step is not settled. `empty`: scenes with nothing to show, because everything was skipped. `notInEdit`: ready scenes without a clip in the edit. `leftOutInEdit`: scenes left out that still have clips in it. `unready`: clips in the edit whose scene is not ready, also from a scene outside the plan |

The agent names the scenes and offers the ways on: complete them, skip only their video step (`progress.cjs skip`), leave them out (`leave-out`), or `export draft`. A scene with a skipped video step stays in the film with its frames.

A verified film is recorded with its scenes and finishes step 10. If the check of the file fails, the step stays open (`export.mismatch`).

### `export draft`

Works as soon as the edit has a picture clip of at least one ready scene. The result adds `leftOutScenes`: scenes that are not shown in the draft. A draft never finishes step 10 and skips nothing.

| Code | When |
|---|---|
| `export.nothing_ready` | No scene is ready, none has something to show, or the edit has no clip of a ready scene. `details.missing`: the open steps of the scenes; `details.empty`: settled scenes with nothing to show; `details.notInEdit`: ready scenes without a clip |
| `export.not_saved` | The render is done, but its file could not be read or copied to `--out`. `details.file`: its address in the studio; `details.reason` |
| `export.draft_holds_unready` | The edit holds clips of scenes that are not ready. `details.clips`: `{clipId, name, scene}`. The studio can only render the whole saved edit, and the tool never changes it by itself. Offer to finish the scene, or to take these clips out of the edit with the usual consent |

`export edl` and `export xml` follow the order of a draft and do not finish step 10. They may also hold only uploaded material, without a clip of a ready scene.

## 8. Common sequences

| Situation | Commands |
|---|---|
| First launch | `setup.cjs status` → open the studio → `setup.cjs check` → `films` → `project` |
| Check found a problem | fix it → `setup.cjs check`, or `setup.cjs skip-check` |
| Later launch | `setup.cjs status` → `films` → `review` → `files find` |
| Idea and plan | `approve-idea` → `models` → `draft` → `approve` |
| Starter model is missing | `download list --model M` → director agrees → `consent` → `download start` |
| Request that jumps ahead | `flow.step_missing` → do the missing step, or `skip` → same command again |
| First sound | `model.not_chosen` → director chooses → `model` → same command again |
| Work found in the studio | `review` → show it → `storyboard-answer`, `approve-takes`, or `decline-takes` |
| New scene in an approved plan | `create_scene` → `draft` → `approve` → `match`, if the name did not match |
| Main model fails | `draft` with another model → `approve` → same work again |
| Finished film | `export check` → settle or leave out scenes → `accept-losses` if needed → `export film` |
| Project was deleted | `review` with the `key` → `project` with the `key` |
| Film started earlier | `review` → one question → `intake` until `complete` |

## 9. Error codes

New codes, and codes with a new meaning. All others stay as in the two existing contracts.

| Code | Exit | Meaning |
|---|---|---|
| `flow.step_missing` | 2 | An earlier flow step is neither finished nor skipped |
| `flow.intake_needed` | 2 | A film started earlier must be sorted out first |
| `flow.already_open` | 2 | The film is already in the flow |
| `flow.purpose_unclear` | 2 | It is not clear which step the result is for |
| `flow.cannot_skip` | 2 | This step cannot be skipped here |
| `flow.scene_needed` | 2 | The skip does not say which scene it covers |
| `plan.incomplete` | 2 | A main model or the scenes are missing |
| `plan.scene_outside` | 2 | The approved plan does not contain this scene |
| `plan.ambiguous_match` | 2 | Several plan entries fit |
| `plan.match_refused` | 2 | The link to the plan cannot be set |
| `model.not_chosen` | 2 | The film has no model for this work |
| `model.cannot_do` | 2 | The model cannot do this work |
| `model.not_installed` | 2 | Files of the local model are missing |
| `model.first_use` | 2 | The director has not been told about the first use |
| `model.main_in_plan` | 2 | A main model is changed through the plan |
| `engine.not_responding` | 2 | Now also used by `studio.cjs` |
| `engine.folder_not_verified` | 2 | The named folder is not the engine that answers |
| `storyboard.changed` | 2 | The storyboard is not the one the director saw |
| `storyboard.no_shots` | 2 | The scene has no shots |
| `scene.has_references` | 2 | The scene does need references |
| `take.already_approved` | 2 | The take is already approved |
| `project.unknown_result` | 3 | It is not known whether the project was created |
| `export.scenes_not_ready` | 2 | Planned scenes are unfinished, empty, or not in the edit |
| `export.nothing_ready` | 2 | There is nothing for a draft |
| `export.not_saved` | 1 | The draft is in the studio, but its file could not be read or copied |
| `export.draft_holds_unready` | 2 | The edit holds clips of scenes that are not ready |
| `gateway.required` | n/a | Not from these scripts: the studio's own refusal (HTTP 403) of a change that names no known client. See below |
| `file.name_taken` | 2 | A file with this name exists |
| `file.not_found` | 1 | The file cannot be read |
| `file.folder_tracked` | 2 | Git would track the film folder, so nothing is saved there |
| `file.place_tracked` | 2 | The requested output needs a known film folder or a place Git will not track |
| `plan.approval_needed` | 2 | The work belongs to a draft-only step. The refusal names its `stepId` |
| `file.folder_changed` | 2 | The film folder changed since it was shown |

### Changes past the gateway

The studio accepts a change (`POST`, `PUT`, `PATCH`, or `DELETE` under `/api/`) only from a known client ([ADR-0005](../adr/0005-refuse-studio-changes-past-the-gateway.md)). Reads need nothing.

| Part | Contract |
|---|---|
| Header | `X-AIMovie-Client: studio-cli` in every request of `studio.cjs`, and `studio-ui` in those of the interface. Same-origin requests of a browser pass too, for the backend's `/docs` page |
| Refusal | HTTP 403, `{"detail", "code": "gateway.required"}`. `detail` names the command to use. In the studio's own window, reloading the page is enough |
| Switch | `AIMOVIE_GATEWAY_GUARD=warn` for the backend lets such changes through and logs them. Any other value refuses |
| Hook | `.agents/hooks/studio-gateway.cjs` gets the tool call as JSON from Claude Code or Codex. Exit code 2 refuses it, with the reason on stderr. Input it cannot read passes with a warning. It recognizes common direct forms only |

## 10. Compatibility

- **Removed from `setup.cjs`:** the commands and answers named in §2, and the codes `test.failed`, `test.in_progress`, `test.not_running`, `test.unknown_result`, `project.changed`, `model.image_first`, `file.not_compared`, and `engine.restart_needed`. `status` and `check` have a new output.
- **Kept for older data:** `progress.cjs test-project` and `project.is_setup_test`, so that an existing test project never appears as a film.
- **Changed in `studio.cjs`:** no default models, `create_project` only through `project`, a new order of checks, and no automatic image description without a chosen model.
- **Changed in `progress.cjs`:** `approve` needs main models and scenes. A plan approved with the previous version stays valid.
- The only users of these scripts are the skills in this repository. Their instructions change in the same pull request. Older and newer tools must not be mixed on one film.
