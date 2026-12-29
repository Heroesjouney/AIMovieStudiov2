---
id: T15
title: "Tie saved work to the plan and record answers about scenes"
layer: "ports"
deps: ["T14"]
blocks: ["T16"]
acs: ["AC-26", "AC-27"]
files_hint: [".agents/skills/aimovie-cli/scripts/studio.cjs", ".agents/skills/aimovie-guide/scripts/journal.cjs", "tests/skills/match.test.cjs", "tests/skills/scene-answers.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T15 — Tie saved work to the plan and record answers about scenes

## Place in the sequence

- **Blocked by:** T14 — Refuse work that jumps ahead, before anything reaches the studio · **Blocks:** T16 — Bring a film started earlier into the flow · **Wave:** 6, because it needs the results of T14.
- **Lane:** shares `journal.cjs` with T1, T9, T10, T12, T13, T16; `studio.cjs` with T12, T13, T14, T16, T17, T18 — serialized with them.

## Why (user story)

> **As a** director
> **I want** small changes to current and earlier work made as soon as I ask
> **So that** the flow does not slow down ordinary work
>
> — `spec.md §4, US-07, verbatim` · full text: [spec.md](../spec.md)

This task lets work made in the studio's window, or added after the plan, count without being made again.

## Inlined context

> - An approved plan stays in force while a change to it waits. A scene that the plan does not contain can be saved and edited, but steps 7 to 9 wait for it and it does not count for the finished film.
> - For a storyboard, frame, or take found in the studio without a recorded approval, the review lists it once so that the director can approve it. The answer is saved, and the same version is not asked about again. Until it is approved, its step is not finished.
>
> — `sad.md §6, Rules behind plans and scenes, verbatim` · full text: [sad.md](../sad.md)

> - Decisions obey the same order. The journal commands check those that need only the journal: a plan cannot be approved before the idea is approved or skipped. The approval of a storyboard and the answer that a scene needs no references go through the gateway, because only it can read the scene, references, and frames.
>
> — `sad.md §6, Rules behind the order check, verbatim` · full text: [sad.md](../sad.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

JSON files only, no SQL migration.

| Plan scene | Type | Constraints | Notes |
|---|---|---|---|
| `sceneId` | string | optional, unique in the plan | Set when the scene is saved. Replaced only if the old scene is gone from the studio |

| Plan reference | Type | Constraints | Notes |
|---|---|---|---|
| `assetId` | string | optional | Set when the library item exists. Replaced only if the old item is gone |

— `data-model.md §sceneId and assetId, abridged` · full text: [data-model.md](../data-model.md)

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `noReferences` | object `{at, words}` | optional | The director confirmed that the scene needs none. It has no effect once the plan or the recipe names a reference |
| `storyboard` | object `{approved, version, at, words}` | optional | `version` is the SHA-256 of the ordered shot IDs with the checksums of their frames |

- An approval stays valid when the storyboard changes later; the new version is only marked for another look (AC-18). It is not turned into a refusal.
- A refusal (`approved: false`) covers only its `version`. A changed storyboard is shown again.

— `data-model.md §noReferences and storyboard, abridged` · full text: [data-model.md](../data-model.md)

## API contract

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

— `contracts/cli.md §4, Matching saved work to the plan, verbatim` · full text: [contracts/cli.md](../contracts/cli.md)

Input: `{"project_id", "scene_id", "version", "approved": true, "words"}`. `version` comes from `review` and ties the answer to what the director saw.

- An approval stays valid when the storyboard changes later; the change is only marked for another look. A refusal covers only its version, and a changed storyboard is shown again.
- It can be given before every frame is saved. Step 8 is finished when the frames are saved too.

Output: `{"key", "revision", "finished", "position"}`.

| Code | When |
|---|---|
| `storyboard.changed` | The storyboard is no longer the one shown. `details.version` |
| `storyboard.no_shots` | There is nothing to approve |
| `flow.step_missing` | Step 6 or 7 of this scene is not settled. Not checked during `intake` |

— `contracts/cli.md §4, storyboard-answer, verbatim` · full text: [contracts/cli.md](../contracts/cli.md)

Input: `{"project_id", "scene_id", "words"}`. Output as above. If the plan or the scene's recipe names a reference, the command is refused with `scene.has_references` and `details.references`.

— `contracts/cli.md §4, no-references, verbatim` · full text: [contracts/cli.md](../contracts/cli.md)

| Code | `details` and next action |
|---|---|
| `plan.scene_outside` | `scene`. It can be saved and edited, but steps 7 to 9 wait until a plan change with this scene is approved |

| Field | Meaning |
|---|---|
| `planScene`, `planReference` | ID of the matched plan entry, or `null` when it is outside the plan |

— `contracts/cli.md §5, plan.scene_outside, planScene, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

## Acceptance criteria

### AC-26 (US-07) — cross-context, the approved plan changes

> **Given** the film has an approved plan and work on its scenes is under way
> **When** the director wants to add a scene or change the plan in another way, or the agent finds a scene in the studio that the plan does not contain
> **Then** the last approved plan stays in force and work on everything the change does not touch continues; the agent proposes the change and only what it touches waits for the director's approval; a scene outside the plan can be saved and edited, but its references, frames, and video wait until the director approves adding it, and it does not count as a planned scene for the finished film
>
> — `spec.md §5, AC-26, verbatim` · full text: [spec.md](../spec.md)

### AC-27 (US-05) — cross-context, work done directly in the studio

> **Given** the director made something for the film in the studio's own window, without the agent
> **When** the agent next looks at the film or is asked for work that follows from it
> **Then** a step that needs no approval, such as a saved scene, counts as finished by the result alone; for a step that needs approval, such as a storyboard or a take, the agent shows what it found and asks once whether the director approves it; after a yes the step is finished and nothing is made again, and until then it is not finished
>
> — `spec.md §5, AC-27, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [x] `studio.cjs`: match on saving a scene or library item, and in `review` for work made in the window; add `match`
- [x] `studio.cjs`: `--plan-scene` and `--plan-reference`
- [x] `studio.cjs`: `storyboard-answer` and `no-references`
- [x] `journal.cjs`: write these links and answers only on behalf of the gateway
- [x] `studio.cjs`: refuse steps 7 to 9 for a scene outside the plan

## Edge cases

| Case | Behaviour |
|---|---|
| Two plan scenes have the same name | `plan.ambiguous_match` before anything is saved |
| An imported screenplay with an unclear scene | Saved without a link and listed in `unmatched` |
| The storyboard changed since it was shown | `storyboard.changed`, nothing recorded |
| The scene's recipe names a reference | `no-references` gives `scene.has_references` |
| A linked scene was deleted and made again | The link is replaced |
| A scene outside the plan | Can be saved and edited; steps 7 to 9 give `plan.scene_outside` |

## Definition of Done

- [x] `node --test tests/skills/match.test.cjs` and `node --test tests/skills/scene-answers.test.cjs` pass, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [x] each reason of `plan.match_refused` has a test
- [x] a refused storyboard is not listed again until it changes
- [x] an approval stays valid after a later change
- [x] `node --check` passes for every changed script (the repository has no linter for them)
- [x] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
