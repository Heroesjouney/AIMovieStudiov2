---
id: T3
title: "Work out finished, current, and missing steps from given facts"
layer: "domain"
deps: []
blocks: ["T4"]
acs: ["AC-06", "AC-07", "AC-19", "AC-27"]
files_hint: [".agents/skills/aimovie-guide/scripts/flow.cjs", "tests/skills/flow-position.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T3 — Work out finished, current, and missing steps from given facts

## Place in the sequence

- **Blocked by:** nothing · **Blocks:** T4 — Assign every studio operation to a step and decide whether it may start · **Wave:** 1, because it depends on nothing.
- **Lane:** shares `flow.cjs` with T4 — serialized with them.

## Why (user story)

> **As a** director
> **I want** each new session to open at the step where my film stopped
> **So that** I continue without retelling anything
>
> — `spec.md §4, US-03, verbatim` · full text: [spec.md](../spec.md)

This task holds the judgement that every other part asks: where the film and each of its scenes stand.

## Inlined context

> The style of the existing tools stays: small commands over modules that hold the rules. The flow rules get facts as data and have no network or file access, so every combination can be tested without a studio.
>
> — `sad.md §5, module boundaries, verbatim` · full text: [sad.md](../sad.md)

> **Chosen:** Option 1. A stored position goes out of date as soon as someone works in the studio's window, and the tool would then let work through or hold it back wrongly. The review that corrects it would have to be written anyway.
>
> — `adr/0002-compute-flow-positions-from-studio-results.md §Decision outcome, verbatim` · full text: [adr/0002-compute-flow-positions-from-studio-results.md](../adr/0002-compute-flow-positions-from-studio-results.md)

> - Steps 2 to 5 are checked for the film. Steps 6 to 9 are checked inside the scene that the result is for. Work without a scene, such as a library item, music, or the shared edit, opens as soon as one scene has reached that point.
> - Settled steps are never reopened by a change to earlier work. Only a missing result reopens a step, and only for the affected scene.
> - When the studio is silent, the last known position is shown with its date. It is never used to let work start.
>
> — `sad.md §6, Rules behind the order check, abridged` · full text: [sad.md](../sad.md)

> - A skipped step that is done later counts as finished. The skip stays in the history.
> - An approved plan stays in force while a change to it waits. A scene that the plan does not contain can be saved and edited, but steps 7 to 9 wait for it and it does not count for the finished film.
> - For a storyboard, frame, or take found in the studio without a recorded approval, the review lists it once so that the director can approve it. The answer is saved, and the same version is not asked about again. Until it is approved, its step is not finished.
>
> — `sad.md §6, Rules behind skips, plans and scenes, abridged` · full text: [sad.md](../sad.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

JSON files only, no SQL migration.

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
| Current step | First step that is neither finished nor skipped, for the film and after its plan for each scene |

— `data-model.md §Derived values, abridged` · full text: [data-model.md](../data-model.md)

## API contract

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

— `contracts/cli.md §1, Position, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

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

— `contracts/cli.md §1, needs[].reason, verbatim` · full text: [contracts/cli.md](../contracts/cli.md)

```json
{"flowStep": 7, "scene": {"sceneId": "s2", "name": "River"},
 "needs": [{"reason": "references_not_answered"}], "canSkip": true, "extents": ["scene", "film"]}
```

`canSkip` is `false` only for step 3. `extents` holds what a skip may cover: `computer` for step 2, `film` for steps 4 and 5, `scene` and `film` for steps 6 to 9.

— `contracts/cli.md §1, Missing step, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

## Acceptance criteria

### AC-06 (US-03) — happy path, returning

> **Given** the studio check is behind and the director has at least one film
> **When** the director opens the studio or asks to continue
> **Then** the agent names the film, its current flow step, and what is needed next; once scenes are under way it names the scene last worked on with that scene's current flow step, and sums up the other scenes in one sentence; with several films it asks which one, and with none it offers to create one
>
> — `spec.md §5, AC-06, verbatim` · full text: [spec.md](../spec.md)

### AC-07 (US-03) — cross-context, the studio has changed

> **Given** something that finished a flow step, such as a scene or a frame, has since been removed in the studio
> **When** the film is opened again
> **Then** that step no longer counts as finished, the agent says what is missing, and the flow returns to that step for the affected scene only
>
> — `spec.md §5, AC-07, verbatim` · full text: [spec.md](../spec.md)

### AC-19 (US-08) — happy path, scenes at their own pace

> **Given** the plan is approved and one scene has its storyboard while another has no references yet
> **When** the director asks for video of the first scene
> **Then** the work starts, because only the order inside that scene counts
>
> — `spec.md §5, AC-19, verbatim` · full text: [spec.md](../spec.md)

### AC-27 (US-05) — cross-context, work done directly in the studio

> **Given** the director made something for the film in the studio's own window, without the agent
> **When** the agent next looks at the film or is asked for work that follows from it
> **Then** a step that needs no approval, such as a saved scene, counts as finished by the result alone; for a step that needs approval, such as a storyboard or a take, the agent shows what it found and asks once whether the director approves it; after a yes the step is finished and nothing is made again, and until then it is not finished
>
> — `spec.md §5, AC-27, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [x] `flow.cjs`: describe in one comment the shape of the facts it takes: journal, setup record, and what the studio holds, with readable files already checked by the caller
- [x] `flow.cjs`: planned scenes, left-out scenes, and scenes outside the plan
- [x] `flow.cjs`: for each step and scene: finished, skipped, or open, with `needs`
- [x] `flow.cjs`: `position`, `missing`, and `finished` as the difference between two positions
- [x] `flow-position.test.cjs`: a table of cases over plain objects

## Edge cases

| Case | Behaviour |
|---|---|
| A frame was deleted in the studio | Step 8 is open again for that scene only |
| A skipped step was done later | Counts as finished; the skip stays recorded |
| The storyboard changed after its approval | Still approved |
| The storyboard changed after a refusal | Shown again as unanswered |
| A plan approved before `openedAt` without models | Step 5 is finished |
| A shot marked `hidden` | Not counted |
| The plan was skipped | Every studio scene is planned |

## Definition of Done

- [x] `node --test tests/skills/flow-position.test.cjs` passes, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [x] `flow.cjs` requires no network, file, or process module
- [x] every `needs` reason in the table above appears in a test
- [x] `lastPosition` is never read by the module
- [x] `node --check` passes for every changed script (the repository has no linter for them)
- [x] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
