---
status: Draft
owner: "neskor"
reviewers: ["Tech Lead", "Security Lead"]
updated_at: "2026-12-29"
feature_size: "S"
---

# Data model — aimovie-guided-project

There is no database, so this feature has **no SQL migrations**. It extends two JSON files that already exist and adds one folder:

- **Journal**, `AIMovieProgress/<film key>/<film name>.json`: the director's decisions about one film. The base is the [skills-polish model](../aimovie-skills-polish/data-model.md).
- **Setup record**, `AIMovieProgress/setup.json`: what is known about this computer. The base is the [first-setup model](../aimovie-first-setup/data-model.md).
- **Working files**, `AIMovieProgress/<film key>/files/` ([ADR-0003](./adr/0003-keep-working-files-beside-film-journal.md)).

Only new and changed parts are described here. Entities are objects inside these files, and types are JSON types. Whether a flow step is finished is never stored ([ADR-0002](./adr/0002-compute-flow-positions-from-studio-results.md)).

## ER diagram

```mermaid
erDiagram
    JOURNAL ||--o| FLOW : "enters"
    JOURNAL ||--o| PLAN : "approved plan"
    JOURNAL ||--o| DRAFT_PLAN : "awaiting approval"
    JOURNAL ||--o{ SCENE_ROW : tracks
    JOURNAL ||--o{ SHOT_ROW : tracks
    FLOW ||--o| IDEA : approves
    FLOW ||--o{ SKIP : records
    FLOW ||--o{ LEFT_OUT_SCENE : excludes
    FLOW ||--o{ WORK_MODEL : "adds"
    FLOW ||--o| INTAKE : "sorts out"
    FLOW ||--o| FINISHED_EXPORT : "ends with"
    FLOW ||--o| LAST_POSITION : "shows offline"
    PLAN ||--o{ PLAN_SCENE : contains
    PLAN ||--o{ PLAN_REFERENCE : names
    DRAFT_PLAN ||--o{ PLAN_SCENE : proposes
    DRAFT_PLAN ||--o{ PLAN_REFERENCE : proposes
    PLAN_SCENE }o--o{ PLAN_REFERENCE : needs
    PLAN_SCENE |o--o| SCENE_ROW : "saved as"
    SCENE_ROW ||--o| STORYBOARD_ANSWER : has
    SCENE_ROW ||--o{ SHOT_ROW : groups
    SHOT_ROW ||--o{ APPROVED_TAKE : has
    SHOT_ROW ||--o{ DECLINED_TAKE : has
    SHOT_ROW ||--o| READY_MATERIAL : uses
    SETUP_RECORD ||--o| STUDIO_CHECK : "settled by"
    SETUP_RECORD ||--o{ CONFIRMED_MODEL : knows
    SETUP_RECORD ||--o{ LEFT_FILE : remembers

    JOURNAL {
        string key PK
        string projectId
        number revision
    }
    FLOW {
        string openedAt
        object lastScene
    }
    PLAN {
        object approval
        object models
    }
    DRAFT_PLAN {
        string proposedAt
        object models
    }
    PLAN_SCENE {
        string id PK
        string name
        array references FK
        string sceneId
    }
    PLAN_REFERENCE {
        string id PK
        string name
        string type
        string assetId
    }
    IDEA {
        string description
        string at
        string words
    }
    SKIP {
        number flowStep
        string extent
        object scene
        string at
        string words
    }
    LEFT_OUT_SCENE {
        object scene
        string at
        string words
    }
    WORK_MODEL {
        string kind PK
        string modelId
        string at
        string words
    }
    INTAKE {
        string startedAt
        array toDo
    }
    FINISHED_EXPORT {
        string file
        array sceneIds
        string provenBy
        string at
    }
    LAST_POSITION {
        string at
        number flowStep
        array scenes
    }
    SCENE_ROW {
        string id PK
        object noReferences
    }
    STORYBOARD_ANSWER {
        boolean approved
        string version
        string at
        string words
    }
    SHOT_ROW {
        string id PK
        string sceneId FK
    }
    APPROVED_TAKE {
        string takeId PK
        string at
        string words
    }
    DECLINED_TAKE {
        string takeId PK
        string at
        string words
    }
    READY_MATERIAL {
        string path
        string at
        string words
    }
    SETUP_RECORD {
        string createdAt
        string updatedAt
    }
    STUDIO_CHECK {
        string passedAt
        object skip
    }
    CONFIRMED_MODEL {
        string modelId PK
        string at
        string operation
    }
    LEFT_FILE {
        string path PK
        string at
        string words
    }
```

## Entities: journal

**Aggregate root:** the journal owns everything about one film. All its parts change in one file replacement, protected by the existing lock and `revision`.

**Conventions**, as in the current code: camelCase fields; ISO 8601 UTC times ending in `At` or named `at`; lower-case values with underscores; IDs made of a prefix and `randomUUID()`. "Words" are the director's own wording and are never empty. A part that does not apply is absent.

**Two kinds of step.** `flowStep` is a whole number from 1 to 10 and names a step of the flow. The existing `plan.steps[]` are units of work, and their `stage` stays a string from `'1'` to `'5'`. The two are never compared.

**Scene reference.** A skip or a left-out scene names its scene as `{planSceneId}` or `{sceneId}`, exactly one of them. `planSceneId` is used whenever the plan lists the scene, because it also covers a scene that is not saved yet and survives a new studio project. A reference matches a scene by either ID. A reference to a scene that no longer exists stays and has no effect.

### `flow` (new)

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `openedAt` | string | required unless `intake` is present | When the film entered the flow. A new film gets it together with its journal |
| `intake` | intake | only while `openedAt` is absent | An earlier film whose steps are being sorted out |
| `idea` | idea | optional | |
| `skips` | array of skip | default `[]` | Never removed |
| `leftOutScenes` | array of left-out scene | default `[]` | |
| `models` | array of work model | default `[]`, unique `kind` | |
| `lastScene` | object `{sceneId, at}` | optional | The scene last worked on through the tools. Written together with that work |
| `finishedExport` | finished export | optional | |
| `lastPosition` | last position | optional | |

A journal without `flow`, or with `flow` but without `openedAt`, belongs to a **film started earlier**. Everything that creates something is refused for it.

### `idea`

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `description` | string | required, not empty | The approved short description of the film and its look |
| `at`, `words` | string | required | |

A new approval replaces the old one, which stays in the history. `goal` is unchanged and does not count as an approval.

### `skip`

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `flowStep` | whole number | 4 to 9 | Step 2 is skipped in the setup record. Steps 1 and 3 cannot be skipped, and nothing follows step 10 |
| `extent` | string | `film` or `scene`; steps 4 and 5 only `film` | |
| `scene` | scene reference | required for `scene`, otherwise absent | |
| `at`, `words` | string | required | |

- One entry for each step, even if one answer skipped several.
- An entry equal in step, extent, and scene is not added twice.
- Without a stated extent, the command records `scene`. If the scene is not known either, it refuses.
- A skip gives no consent and is never read by the consent check.

### `left-out scene`

`{scene, at, words}`. The scene stays in the plan and in the studio but does not count for the finished film. It lives here and not in the plan, because a film with a skipped plan can leave a scene out as well. Bringing the scene back removes the entry; the history keeps both decisions.

### `work model`

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `kind` | string | required, unique | See below |
| `modelId` | string | required | The studio's own ID |
| `at`, `words` | string | required | |

| `kind` | Work |
|---|---|
| `image`, `video` | Main models. Here only when the plan has no `models`: it was skipped, or approved in the previous version |
| `image_with_references` | Images and frames that must keep a look |
| `camera_angles`, `image_description` | Camera angles; describing an image |
| `video_retake`, `long_take` | A retake; a long take |
| `voice`, `music`, `sound_effects` | Sound |

**Which model is used:** the model named in the call, otherwise the entry for exactly this kind, otherwise the main image or video model if it can do the work. If none fits, the gateway refuses. It never uses a default. A model named for one shot or image is stored only in that result's history.

Approving a plan with `models` removes the entries `image` and `video` in the same write, so a main model has one place.

### `intake`

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `startedAt` | string | required | Written with the first saved answer |
| `toDo` | array of `{flowStep, scene, at, words}` | default `[]`; `scene` only for steps 6 to 9 | Missing steps that the director chose to do now |

Other answers go straight to their permanent place: a skip to `skips`, an approval to `idea`, `plan`, or the scene and shot rows. When every missing step has an answer, one write sets `openedAt`, removes `intake`, and copies it to the history.

### `finished export`

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `file` | string | required | Path of the exported file |
| `sceneIds` | array of string | at least 1 | Studio scenes in the film |
| `provenBy` | string | `tool` or `director` | `director` only for a film exported before this feature and confirmed during intake |
| `at` | string | required | |
| `words` | string | required for `director` | |

Only the latest is kept. A draft never appears here: its history entry has `after.draft: true` and `after.leftOutSceneIds`.

### `last position`

`{at, flowStep, sceneId, scenes: [{sceneId, name, flowStep}]}`. `sceneId` and `scenes` are present once scenes are under way. It is written by a film review and shown only while the studio is silent. **No check may read it.**

Reviews keep the last online observation of each unplanned film's scenes in `flow.sceneHistory`, with `scenes: [{sceneId, name, at}]` and `replacedSceneIds`. This is evidence for detecting lost and replaced scenes. Older journals seed it from their last position on the first review.

### `plan` and `draftPlan` (extended)

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `models` | object `{image, video}` | required to approve a plan | Main models, as studio model IDs. A draft that does not name them takes them from the approved plan |
| `scenes` | array of plan scene | at least 1 to approve a plan | Order is film order |
| `references` | array of plan reference | default `[]` | Characters, places, and objects, each listed once for the film |

| Plan scene | Type | Constraints | Notes |
|---|---|---|---|
| `id` | string | required, `plan-scene-<uuid>` | Permanent. The scene does not exist in the studio while the plan is made |
| `name` | string | required | |
| `references` | array of string | default `[]`; each must exist in the plan's `references` | What step 7 waits for |
| `sceneId` | string | optional, unique in the plan | Set when the scene is saved. Replaced only if the old scene is gone from the studio |

| Plan reference | Type | Constraints | Notes |
|---|---|---|---|
| `id` | string | required, `plan-reference-<uuid>` | Permanent |
| `name` | string | required | |
| `type` | string | `character`, `location`, `prop`, `vehicle`, `style`, `effect` | The studio's own library types |
| `assetId` | string | optional | Set when the library item exists. Replaced only if the old item is gone |

- A draft without `scenes` or `references` takes them from the approved plan, as it does with `models`.
- As with plan steps, a draft holds only the definition. On approval, `sceneId` and `assetId` come from the approved plan, so progress made meanwhile is not lost.
- A draft cannot drop a scene that has a `sceneId`. Such a scene is left out instead.
- A studio scene whose ID is in no plan scene is **outside the plan**. If the plan was skipped, or was approved in the previous version and has no `scenes`, every studio scene counts as planned.
- In such a film, a scene that the journal knows from its rows, shots, history, online observations, or finished export still counts as planned after it disappears from the studio. Step 6 reopens until the director leaves it out or a unique later studio scene with the same name takes its place. A scene deleted through the tool with the director's consent is omitted from lost results.

### `scenes[]` row (extended)

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `id`, `stage`, `status` | — | existing, unchanged | A row that the gateway has to create gets `status: 'unknown'`, as shot rows do today |
| `noReferences` | object `{at, words}` | optional | The director confirmed that the scene needs none. It has no effect once the plan or the recipe names a reference |
| `storyboard` | object `{approved, version, at, words, shotIds}` | optional | `version` represents the ordered shots and frame checksums. `shotIds` is optional on older approvals. A review adds it when the stored version matches the current board |

- An approval stays valid when the storyboard changes later and its results are still present. The new version appears in `sceneRecheck` (AC-18). A shot missing from the approved set reopens the affected steps unless the director approved its deletion through the gateway.
- A refusal (`approved: false`) covers only its `version`. A changed storyboard is shown again.

### `shots[]` row (extended)

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `approvedTakes` | array | existing, unchanged | |
| `declinedTakes` | array of `{takeId, at, words}` | optional, unique `takeId`, never also in `approvedTakes` | Found in the studio and not approved, so it is not asked about again. A later approval moves it |
| `readyMaterial` | object `{path, at, words}` | optional; `path` starts with `/assets/` | Ready material the director chose for the shot instead of a take |

### `history[]` entry (extended)

New optional field: `flowStep`. Every approval, skip, chosen model, left-out scene, and intake answer adds an entry with the director's words. Entries are only added.

## Entities: setup record

**Aggregate root:** the setup record owns what belongs to this computer. It keeps its own lock.

### `studioCheck` (new, optional)

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `passedAt` | string | at least one of the two | First time that the studio and the engine both answered |
| `skip` | object `{at, words}` | at least one of the two | Covers every film on this computer |

- Absent means that the check runs at the next launch. This also holds when the old setup was finished or declined, and when a check found a problem that was neither fixed nor skipped.
- Neither field is ever removed. A repeated check that finds a problem reports it and changes nothing here.
- The report (memory, disk space, installed models) is not stored, because it would go out of date.

### `confirmedModels[]` (new, default `[]`)

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `modelId` | string | required, unique | |
| `at` | string | required | First saved result |
| `operation` | string | required | Studio operation that made it |

- Written after the result is recorded in the journal, and only if the model ran on an engine on this computer.
- Never removed: the glossary defines a confirmed model by what it has already produced. Whether its files are installed is a separate fact, read each time.
- No film name or key is kept here.

### `leftFiles[]` (new, default `[]`)

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `path` | string | required, unique; relative to the repository, with `/` | A misplaced file the person decided to leave |
| `at`, `words` | string | required | |

### Parts no longer written

`startedAt`, `completedAt`, `launchChoice`, `refusals`, `testProject`, `models.*.test`, and offers and consents of the kinds `test` and `deletion`. They stay valid and are kept when saving. `models` with the keys `image` and `video` stays required, so older tools can still read the file. `testProject` is still read, to keep that project off the film list.

## Entities: film folder

| Path | Rule |
|---|---|
| `<film key>/*.json` | Exactly one file, the journal |
| `<film key>/files/` | Working files of any type, including JSON. No list is kept in the journal; the folder is the list |

The key never changes, even when a new studio project is linked. The studio's scenes, shots, library, frames, takes, sound, and edit are never copied here.

## Derived values

Computed at every check from the journal, the setup record, and the studio, and never stored except in `lastPosition`. Shots that the studio marks as `hidden` (scratch work) are not counted, as in the studio's own pages.

| Value | Rule |
|---|---|
| Step 2 finished or skipped | `studioCheck.passedAt` / `studioCheck.skip` |
| Step 3 finished | `projectId` is in the studio with the same identity, and the journal exists |
| Step 4 finished | `flow.idea` |
| Step 5 finished | `plan.models` has both models, or the plan has no `models` and `plan.approval.at` is earlier than `flow.openedAt` |
| Step 6 finished, per scene | The studio has the scene |
| Step 7 finished, per scene | Every reference of the plan scene and of the scene's recipe has a readable image and a link. With no reference at all: `noReferences` |
| Step 8 finished, per scene | `storyboard.approved`, at least one shot, and a readable frame for every shot |
| Step 9 finished, per scene | At least one shot, and for every shot a readable take from `approvedTakes` or a readable `readyMaterial` |
| Step 10 finished | `finishedExport.sceneIds` contains every planned scene. A file that the director later moved does not reopen the step |
| Skipped | Not finished, and an entry in `skips` for this scene or the whole film |
| Planned scenes | `plan.scenes`, or every studio scene if there is no such list; minus `leftOutScenes` |
| Confirmed model | In `confirmedModels`; or in an old `models.*.confirmation`; or in an old test that succeeded; or a completed row with this `modelId` in any journal's `generations`, unless the row has `elsewhere: true` |
| Current step | First step that is neither finished nor skipped, for the film and after its plan for each scene |

If the tool stops between saving a result in the journal and in `confirmedModels`, the journal row still confirms the model. Older films therefore need no conversion. A row gets `elsewhere: true` when the engine was not on this computer, or its address could not be read, so that this rule does not confirm a model that worked somewhere else.

## Write protection

| Part | Who may change it |
|---|---|
| `flow` | Only its own commands and the gateway. `save` already refuses unknown top-level parts |
| `plan.models`, `plan.scenes`, `plan.references` | Draft and approval commands; `sceneId` and `assetId` only the gateway |
| `scenes[].storyboard`, `scenes[].noReferences` | Only the gateway, because it can read the scene. `save` **must start refusing them** |
| `shots[].declinedTakes`, `shots[].readyMaterial` | Only their own commands. `save` **must start refusing them** |
| `studioCheck`, `leftFiles` | Studio check; film folder commands |
| `confirmedModels` | The gateway |

The journal lock and the setup lock are never held together.

## Indexes

There are no stored indexes. A command reads the whole file, and lookups use arrays in memory. The 5-second target for a film with 100 shots depends mainly on reads from the studio and is checked by the timed test in QG-3.

| Lookup | Fields | Query it serves |
|---|---|---|
| Skip for a step | `flow.skips[].flowStep`, `extent`, `scene` | Order check (critical flow 1) |
| Planned scene of a studio scene | `plan.scenes[].sceneId` | "Change earlier work or the plan", "Export the finished film or a draft" |
| Approvals of a scene and its shots | `scenes[].id`, `shots[].id` | "Return to a film" |
| Model for a kind of work | `flow.models[].kind`, `plan.models` | "Use a model in real work" |
| Confirmed model | `confirmedModels[].modelId`, then `generations[].modelId` in the journals | First use of a model (AC-10) |
| Files left in place | `leftFiles[].path` | "Find misplaced files" |

## Compatibility

- **Forward:** every new part is optional, and nothing is rewritten on reading. A journal of the previous version opens as a film started earlier. A setup record of the previous version has no `studioCheck`, so the check runs once, as AC-01 asks.
- **Older flat journals** (`AIMovieProgress/<film key>.json`) move into their folder at the next save, also when `files/` already exists (checked on 2026-12-29).
- **Backward:** the previous tools keep `flow` and the new parts of the setup record. They can erase the new fields of scene and shot rows and drop `models`, `scenes`, and `references` when they approve a plan (checked on 2026-12-29). Older and newer tools must therefore not be mixed on one film; all skills are installed together (`sad.md` §11).
- **Validation:** a new part is checked only when it is present. A file with a damaged part is refused as a whole and never repaired silently.

## Test fixtures

Builder functions in `tests/skills` create the files. Names are invented, such as `Night Forest`, and no real films or personal data are used.

| Fixture | Used for |
|---|---|
| Journals of the previous version: draft, flat file, with a plan, without a plan, without `createdAt` | QG-3, AC-25 |
| Film at each flow step, for the film and for two scenes at different steps | AC-06, AC-11, AC-19 |
| Skips for a scene, for the whole film, and for a planned scene that is not saved yet | AC-15, AC-16 |
| Film with a skipped plan and chosen models | AC-08, AC-15 |
| Intake half answered | AC-25 |
| Storyboard approved, refused, and changed after each answer; declined take; ready material | AC-18, AC-27 |
| Scene outside the plan, left-out scene, finished export before a scene was added | AC-20, AC-26 |
| Journal linked to a new project, with scene and library IDs that no longer exist | AC-22 |
| Setup records of the previous version: finished, declined, confirmation removed; new: passed, skipped | AC-01, AC-05, AC-10 |
| Film with 100 shots | QG-3 |

## Closed points

Decided in the [contract](./contracts/cli.md):

- A saved scene or library item is matched to the plan entry that the call names, otherwise by a single exact name. Several matches are refused with a list, and `match` corrects a link afterwards.
- The repeated call says that the director knows about a model's first use (`--first-use-told`). It is not stored.

## Open points

| Point | Default in this model | Decide in |
|---|---|---|
| Older `generations` rows do not say whether the engine ran on this computer | They count, as AC-10 asks | review of this document |
