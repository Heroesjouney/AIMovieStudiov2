---
id: T18
title: "Export the finished film or a draft by the state of its scenes"
layer: "ports"
deps: ["T10", "T14"]
blocks: ["T19", "T20", "T21"]
acs: ["AC-20"]
files_hint: [".agents/skills/aimovie-cli/scripts/studio.cjs", "tests/skills/export-check.test.cjs", "tests/skills/export-film.test.cjs", "tests/skills/export-scenes.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T18 — Export the finished film or a draft by the state of its scenes

## Place in the sequence

- **Blocked by:** T10 — Record skips, left-out scenes, declined takes, and ready material; T14 — Refuse work that jumps ahead, before anything reaches the studio · **Blocks:** T19 — Lead the director from the first launch through every step; T20 — Update the instructions for studio work, staging, and the interface; T21 — Prove the order, the clean repository, and the speed on whole films · **Wave:** 6, because it needs the results of T10, T14.
- **Lane:** shares `studio.cjs` with T12, T13, T14, T15, T16, T17 — serialized with them.

## Why (user story)

> **As a** director
> **I want** each scene to advance at its own pace
> **So that** I see a first finished scene early and learn from it
>
> — `spec.md §4, US-08, verbatim` · full text: [spec.md](../spec.md)

This task keeps an unfinished film from being called finished and still lets the director see a draft.

## Inlined context

> - The finished film is refused while a planned scene has an unsettled video step. The refusal names these scenes, and also any scene that has nothing to show. A draft takes only the ready scenes, is recorded as a draft, and does not finish step 10.
>
> — `sad.md §6, Rules behind plans and scenes, verbatim` · full text: [sad.md](../sad.md)

> ```text
> else every planned scene is settled and has something to show
>     S->>X: export the whole film
>     X-->>S: file
>     S->>S: verify the file
>     alt the file is verified
>         S->>D: record the export
>         Note over S,D: persists verified export with its scenes
>         S-->>C: finished film, the last step is finished
>     else the check fails
>         S-->>C: what is wrong, the last step stays open
>     end
> ```
>
> — `sad.md §6, Export the finished film or a draft, last branches, abridged` · full text: [sad.md](../sad.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

JSON files only, no SQL migration.

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `file` | string | required | Path of the exported file |
| `sceneIds` | array of string | at least 1 | Studio scenes in the film |
| `provenBy` | string | `tool` or `director` | `director` only for a film exported before this feature and confirmed during intake |
| `at` | string | required | |
| `words` | string | required for `director` | |

Only the latest is kept. A draft never appears here: its history entry has `after.draft: true` and `after.leftOutSceneIds`.

— `data-model.md §finished export, abridged` · full text: [data-model.md](../data-model.md)

| Value | Rule |
|---|---|
| Step 10 finished | `finishedExport.sceneIds` contains every planned scene. A file that the director later moved does not reopen the step |
| Planned scenes | `plan.scenes`, or every studio scene if there is no such list; minus `leftOutScenes` |

— `data-model.md §Derived values, abridged` · full text: [data-model.md](../data-model.md)

## API contract

`export check` also returns `scenes`: `{"ready", "unfinished", "empty", "notInEdit", "leftOut"}`, each a list of scene references. `unfinished` entries also have their `missing` steps.

— `contracts/cli.md §7, export check, verbatim` · full text: [contracts/cli.md](../contracts/cli.md)

New refusal before the existing ones:

| Code | `details` |
|---|---|
| `export.scenes_not_ready` | `unfinished`: planned scenes whose video step is not settled. `empty`: scenes with nothing to show, because everything was skipped. `notInEdit`: ready scenes without a clip in the edit. `leftOutInEdit`: scenes left out that still have clips in it |

The agent names the scenes and offers the ways on: complete them, skip only their video step (`progress.cjs skip`), leave them out (`leave-out`), or `export draft`. A scene with a skipped video step stays in the film with its frames.

A verified film is recorded with its scenes and finishes step 10. If the check of the file fails, the step stays open (`export.mismatch`).

— `contracts/cli.md §7, export film, verbatim` · full text: [contracts/cli.md](../contracts/cli.md)

Works as soon as one scene is ready and has something to show. The result adds `leftOutScenes`: scenes that are not in the draft. A draft never finishes step 10 and skips nothing.

| Code | When |
|---|---|
| `export.nothing_ready` | No scene is ready, or none has something to show. `details.missing` |
| `export.draft_holds_unready` | The edit holds clips of scenes that are not ready. `details.clips`: `{clipId, name, scene}`. The studio can only render the whole saved edit, and the tool never changes it by itself. Offer to finish the scene, or to take these clips out of the edit with the usual consent |

`export edl` and `export xml` follow the order of a draft and do not finish step 10.

— `contracts/cli.md §7, export draft, verbatim` · full text: [contracts/cli.md](../contracts/cli.md)

## Acceptance criteria

### AC-20 (US-08) — error, finished film with unfinished scenes

> **Given** at least one planned scene has a video step that is neither finished nor skipped
> **When** the director asks for the finished film
> **Then** the agent names the unfinished scenes and offers to complete them, to skip only their video step, to leave them out of the finished film, or to export a draft that is clearly called a draft; a scene whose video step is skipped stays in the film with what it has, such as its frames, while leaving a scene out changes the plan with the director's words and deletes nothing in the studio; a draft contains only the scenes whose video step is finished or skipped and that have something to show, and the agent names the scenes left out; with no such scene nothing is exported and the agent says what is missing; a draft does not finish the last flow step and skips nothing
>
> — `spec.md §5, AC-20, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [x] `studio.cjs`: tie each clip of the edit to the scene of its shot
- [x] `studio.cjs`: `scenes` in `export check`; the new refusals of `film` and `draft`
- [x] `studio.cjs`: save `finishedExport` only after the file is verified; mark a draft in the history
- [x] `export edl` and `export xml`: the order of a draft
- [x] Note: `sad.md` §6 says that only ready scenes are exported. The studio renders the whole saved edit, so follow the contract: refuse and name the clips

## Edge cases

| Case | Behaviour |
|---|---|
| A scene has its video step skipped | Stays in the film with its frames |
| Every step of a scene was skipped | Named in `empty` |
| A left-out scene still has clips in the edit | Named in `leftOutInEdit` |
| No scene is ready | `export.nothing_ready`, nothing is rendered |
| The file does not match the edit | `export.mismatch`; step 10 stays open |
| A planned scene is added after the export | Step 10 is open again |

## Definition of Done

- [x] `node --test tests/skills/export-scenes.test.cjs` passes, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [x] each list of `export.scenes_not_ready` has a test
- [x] the tool never changes the edit
- [x] existing checks of losses and unapproved takes still pass
- [x] `node --check` passes for every changed script (the repository has no linter for them)
- [x] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
