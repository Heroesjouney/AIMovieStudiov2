---
id: T1
title: "Store the flow part, plan scenes, and new answers in the journal"
layer: "infra"
deps: []
blocks: ["T9", "T12"]
acs: ["AC-25"]
files_hint: [".agents/skills/aimovie-guide/scripts/journal.cjs", "tests/skills/helpers/journals.cjs", "tests/skills/journal-flow.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "L"   # justified: one validator has to know every new part of the journal at once
status: "done"
step: "COMMIT"
---

# T1 — Store the flow part, plan scenes, and new answers in the journal

## Place in the sequence

- **Blocked by:** nothing · **Blocks:** T9 — Approve the idea, a plan with scenes and models, and extra models; T12 — Show all films and the position of one film · **Wave:** 1, because it depends on nothing.
- **Lane:** shares `journal.cjs` with T9, T10, T12, T13, T15, T16 — serialized with them.

## Why (user story)

> **As a** director
> **I want** a film begun before this change to enter the flow where it really is
> **So that** I do not repeat finished work
>
> — `spec.md §4, US-11, verbatim` · full text: [spec.md](../spec.md)

This task gives the journal its new parts and proves that journals of the previous version still open without loss.

## Inlined context

> **Conventions**, as in the current code: camelCase fields; ISO 8601 UTC times ending in `At` or named `at`; lower-case values with underscores; IDs made of a prefix and `randomUUID()`. "Words" are the director's own wording and are never empty. A part that does not apply is absent.
>
> **Scene reference.** A skip or a left-out scene names its scene as `{planSceneId}` or `{sceneId}`, exactly one of them. `planSceneId` is used whenever the plan lists the scene, because it also covers a scene that is not saved yet and survives a new studio project. A reference matches a scene by either ID. A reference to a scene that no longer exists stays and has no effect.
>
> A journal without `flow`, or with `flow` but without `openedAt`, belongs to a **film started earlier**. Everything that creates something is refused for it.
>
> — `data-model.md §Entities: journal, conventions and scene reference, abridged` · full text: [data-model.md](../data-model.md)

> | Concept | Convention | Where defined |
> |---|---|---|
> | Journal and record writes | Lock, write a temporary file, replace the file | skills-polish ADR-0002, first-setup ADR-0003 |
> | Compatibility | New parts of the journal and the setup record are optional; older files are read as they are | skills-polish ADR-0002 |
>
> — `sad.md §8, Journal writes and Compatibility rows, abridged` · full text: [sad.md](../sad.md)

> - **Forward:** every new part is optional, and nothing is rewritten on reading. A journal of the previous version opens as a film started earlier. A setup record of the previous version has no `studioCheck`, so the check runs once, as AC-01 asks.
> - **Older flat journals** (`AIMovieProgress/<film key>.json`) move into their folder at the next save, also when `files/` already exists (checked on 2026-12-29).
> - **Validation:** a new part is checked only when it is present. A file with a damaged part is refused as a whole and never repaired silently.
>
> — `data-model.md §Compatibility, abridged` · full text: [data-model.md](../data-model.md)

> | Aspect | Target | Measurement |
> |---|---|---|
> | Earlier films | 100% of journals saved by the previous version open without loss | automated test with saved samples |
>
> — `spec.md §6, Earlier films row, abridged` · full text: [spec.md](../spec.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

JSON files only, no SQL migration.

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

— `data-model.md §flow, verbatim` · full text: [data-model.md](../data-model.md)

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `description` | string | required, not empty | The approved short description of the film and its look |
| `at`, `words` | string | required | |

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `flowStep` | whole number | 4 to 9 | Step 2 is skipped in the setup record. Steps 1 and 3 cannot be skipped, and nothing follows step 10 |
| `extent` | string | `film` or `scene`; steps 4 and 5 only `film` | |
| `scene` | scene reference | required for `scene`, otherwise absent | |
| `at`, `words` | string | required | |

- One entry for each step, even if one answer skipped several.
- An entry equal in step, extent, and scene is not added twice.
- Without a stated extent, the command records `scene`. If the scene is not known either, it refuses.

— `data-model.md §idea and skip, abridged` · full text: [data-model.md](../data-model.md)

`{scene, at, words}`. The scene stays in the plan and in the studio but does not count for the finished film. It lives here and not in the plan, because a film with a skipped plan can leave a scene out as well. Bringing the scene back removes the entry; the history keeps both decisions.

— `data-model.md §left-out scene, abridged` · full text: [data-model.md](../data-model.md)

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

— `data-model.md §work model, abridged` · full text: [data-model.md](../data-model.md)

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `startedAt` | string | required | Written with the first saved answer |
| `toDo` | array of `{flowStep, scene, at, words}` | default `[]`; `scene` only for steps 6 to 9 | Missing steps that the director chose to do now |

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `file` | string | required | Path of the exported file |
| `sceneIds` | array of string | at least 1 | Studio scenes in the film |
| `provenBy` | string | `tool` or `director` | `director` only for a film exported before this feature and confirmed during intake |
| `at` | string | required | |
| `words` | string | required for `director` | |

`{at, flowStep, sceneId, scenes: [{sceneId, name, flowStep}]}`. `sceneId` and `scenes` are present once scenes are under way. It is written by a film review and shown only while the studio is silent. **No check may read it.**

— `data-model.md §intake, finished export, last position, abridged` · full text: [data-model.md](../data-model.md)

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

— `data-model.md §plan and draftPlan, abridged` · full text: [data-model.md](../data-model.md)

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `id`, `stage`, `status` | — | existing, unchanged | A row that the gateway has to create gets `status: 'unknown'`, as shot rows do today |
| `noReferences` | object `{at, words}` | optional | The director confirmed that the scene needs none. It has no effect once the plan or the recipe names a reference |
| `storyboard` | object `{approved, version, at, words}` | optional | `version` is the SHA-256 of the ordered shot IDs with the checksums of their frames |

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `approvedTakes` | array | existing, unchanged | |
| `declinedTakes` | array of `{takeId, at, words}` | optional, unique `takeId`, never also in `approvedTakes` | Found in the studio and not approved, so it is not asked about again. A later approval moves it |
| `readyMaterial` | object `{path, at, words}` | optional; `path` starts with `/assets/` | Ready material the director chose for the shot instead of a take |

— `data-model.md §scenes[] and shots[] rows, abridged` · full text: [data-model.md](../data-model.md)

| Part | Who may change it |
|---|---|
| `flow` | Only its own commands and the gateway. `save` already refuses unknown top-level parts |
| `plan.models`, `plan.scenes`, `plan.references` | Draft and approval commands; `sceneId` and `assetId` only the gateway |
| `scenes[].storyboard`, `scenes[].noReferences` | Only the gateway, because it can read the scene. `save` **must start refusing them** |
| `shots[].declinedTakes`, `shots[].readyMaterial` | Only their own commands. `save` **must start refusing them** |

— `data-model.md §Write protection, abridged` · full text: [data-model.md](../data-model.md)

## API contract

`journal.field_protected` now also covers `scenes[].storyboard`, `scenes[].noReferences`, `shots[].declinedTakes`, and `shots[].readyMaterial`.

`save` can still create a journal, but without a flow part. Such a film counts as started earlier. A new film is created with `studio.cjs project`.

— `contracts/cli.md §3, save, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

## Acceptance criteria

### AC-25 (US-11) — happy path, a film started earlier

> **Given** a film was started before this change
> **When** the director first opens it afterwards
> **Then** the agent works out the flow step from what the studio and the journal show, and in one question names the steps that look finished and each missing earlier step, asking whether to do it now or skip it; the answer is recorded as a separate skip for each step the director named, and work continues from the confirmed position; nothing finished is redone, and until then no work that creates something starts
>
> — `spec.md §5, AC-25, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [x] `journal.cjs`: validate `flow` and each of its parts when present; an absent part stays absent
- [x] `journal.cjs`: validate `models`, `scenes`, and `references` of `plan` and `draftPlan`, and the new fields of scene and shot rows
- [x] `journal.cjs`: one helper that compares scene references, by either ID
- [x] `journal.cjs`: `save` refuses the four new protected row fields; `flow` stays refused as an unknown top-level part
- [x] `helpers/journals.cjs`: builders for the journals named in the data model's test fixtures, old and new, with invented names

## Edge cases

| Case | Behaviour |
|---|---|
| A journal of the previous version, nested or flat | Opens with every field unchanged; reading rewrites nothing |
| A damaged new part | The whole file is refused with `journal.damaged` and is not repaired |
| A skip with step 4 or 5 and extent `scene` | Refused by the validator |
| The same take in `approvedTakes` and `declinedTakes` | Refused by the validator |
| A scene reference with both IDs or with none | Refused by the validator |

## Definition of Done

- [x] `node --test tests/skills/journal-flow.test.cjs` passes, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [x] every sample of the previous version is byte-identical after a read
- [x] one valid and one damaged case for each new part
- [x] `save` refuses each protected field with `journal.field_protected`
- [x] `node --check` passes for every changed script (the repository has no linter for them)
- [x] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
