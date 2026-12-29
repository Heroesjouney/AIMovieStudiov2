---
id: T14
title: "Refuse work that jumps ahead, before anything reaches the studio"
layer: "ports"
deps: ["T10", "T13"]
blocks: ["T15", "T17", "T18"]
acs: ["AC-11", "AC-13", "AC-17", "AC-18", "AC-19"]
files_hint: [".agents/skills/aimovie-guide/scripts/flow.cjs", ".agents/skills/aimovie-guide/scripts/journal.cjs", ".agents/skills/aimovie-cli/scripts/studio.cjs", ".agents/skills/aimovie-cli/scripts/storyboard.cjs", "tests/skills/helpers/film.cjs", "tests/skills/guard.test.cjs", "tests/skills/order-check.test.cjs", "tests/skills/recording.test.cjs", "tests/skills/jobs.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T14 — Refuse work that jumps ahead, before anything reaches the studio

## Place in the sequence

- **Blocked by:** T10 — Record skips, left-out scenes, declined takes, and ready material; T13 — Create a film's project, or a new one for an existing journal · **Blocks:** T15 — Tie saved work to the plan and record answers about scenes; T17 — Use only models the director chose, and confirm them by real results; T18 — Export the finished film or a draft by the state of its scenes · **Wave:** 5, because it needs the results of T10, T13.
- **Lane:** shares `studio.cjs` with T12, T13, T15, T16, T17, T18; `film.cjs` with T12, T21; `storyboard.cjs` with T17; `jobs.test.cjs` with T17 — serialized with them.

## Why (user story)

> **As a** director
> **I want** the agent to hold back work that jumps ahead and tell me what is missing
> **So that** I do not end up with results that have no film, plan, or preparation behind them
>
> — `spec.md §4, US-05, verbatim` · full text: [spec.md](../spec.md)

This task puts the order check on the path that all work takes, so the agent cannot forget it.

## Inlined context

> **Chosen:** Option 1. The check runs on the same path as the work, so the agent cannot forget it. One module keeps the answers of the gateway and the journal commands the same.
>
> — `adr/0001-enforce-flow-order-in-studio-gateway.md §Decision outcome, verbatim` · full text: [adr/0001-enforce-flow-order-in-studio-gateway.md](../adr/0001-enforce-flow-order-in-studio-gateway.md)

> - The check comes first, then the model, then consent. A skip changes only the first of them.
> - Settled steps are never reopened by a change to earlier work. Only a missing result reopens a step, and only for the affected scene.
> - Reading, questions, and collecting the result of a job that has already started are never held back.
>
> — `sad.md §6, Rules behind the order check, abridged` · full text: [sad.md](../sad.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

JSON files only, no SQL migration.

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `lastScene` | object `{sceneId, at}` | optional | The scene last worked on through the tools. Written together with that work |

— `data-model.md §flow.lastScene, abridged` · full text: [data-model.md](../data-model.md)

## API contract

| Option | Meaning |
|---|---|
| `--for reference\|frame\|video\|sound` | What the result is for: step 7, 8, 9, or 10. Needed only where the table below says so |
| `--scene ID` | The scene the result is for, when the operation does not name it |

— `contracts/cli.md §5, New options, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

Material the director hands over is stored as soon as the project exists, before the step that uses it (AC-13).

- The result has `usedAtStep`: 7 for `upload_asset`, 8 for images, 9 for videos, 10 for sounds.
- Nothing is linked to a scene or generated from it. Linking it belongs to its step.
- Deleting a stored file or library item that no scene, shot, or edit uses is allowed on the same terms. It still needs consent.
- The studio describes a new library image by itself with one fixed model. The gateway stores the image **without** that description until the film's model for `image_description` is this model. This also applies to `save_generated_image` and changes the rule in the studio contract §3.

— `contracts/cli.md §5, Storing material, verbatim` · full text: [contracts/cli.md](../contracts/cli.md)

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

— `contracts/cli.md §5, Order of checks, verbatim` · full text: [contracts/cli.md](../contracts/cli.md)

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
| `flow.step_missing` | `flowStep` of the work, its `scene`, the `position`, every `missing` step, the [`nextMove`](../contracts/cli.md#next-move), and `found` work that only needs the director's answer. Say where the film is and what is missing, and offer the missing step. If step 3 is missing, offer to create the project |
| `flow.intake_needed` | `intake` as in `review`. Ask the same question again |
| `flow.purpose_unclear` | `choices` for `--for`, or `needsScene: true` for `--scene` |
| `plan.scene_outside` | `scene`. It can be saved and edited, but steps 7 to 9 wait until a plan change with this scene is approved |

— `contracts/cli.md §5, Order refusals, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

| Field | Meaning |
|---|---|
| `position`, `finished` | See [Position](../contracts/cli.md#position) |
| `nextMove` | See [Next move](../contracts/cli.md#next-move) |
| `coveredBySkips` | When a scene was added: step numbers that a skip for the whole film already covers. The agent says so |
| `planScene`, `planReference` | ID of the matched plan entry, or `null` when it is outside the plan |
| `usedAtStep` | Only for stored material |

— `contracts/cli.md §5, Result of a change, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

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

— `contracts/cli.md §1, Next move, verbatim` · full text: [contracts/cli.md](../contracts/cli.md)

## Acceptance criteria

### AC-11 (US-05) — domain invariant, no jumping ahead

> **Given** the studio check on this computer, or an earlier flow step of the film or of the scene concerned, is neither finished nor skipped
> **When** the director asks for work that belongs to a later step, such as a video before there is a plan
> **Then** the work does not start, even if it is free and even if the agent tries to start it, and nothing in the film changes; the agent says where the film is and what is missing, and offers the missing step
>
> — `spec.md §5, AC-11, verbatim` · full text: [spec.md](../spec.md)

### AC-13 (US-05) — happy path, material that comes early

> **Given** the director hands over references, clips, a screenplay, or ideas before the step that uses them
> **When** the agent receives them
> **Then** they are accepted, not treated as jumping ahead: the agent saves them with the film, or offers to create the project first if there is none, without creating scenes, links, or generations from them yet, says at which step they will be used, and returns to the current step
>
> — `spec.md §5, AC-13, verbatim` · full text: [spec.md](../spec.md)

### AC-17 (US-06) — authorization, a skip is not consent

> **Given** the director skipped a flow step
> **When** the work that follows costs money, deletes, or overwrites something
> **Then** it still waits for separate consent under the existing rules
>
> — `spec.md §5, AC-17, verbatim` · full text: [spec.md](../spec.md)

### AC-18 (US-07) — happy path, edits

> **Given** the film, or the scene concerned, is at some flow step
> **When** the director asks for a safe change to the work of this step or an earlier one, such as renaming a scene
> **Then** the agent makes it at once without a question about the flow; later work that depends on the change is marked for another look, as today, and still counts as finished for the order of the flow, which the agent mentions before later work; only a missing result (AC-07) makes a step unfinished again
>
> — `spec.md §5, AC-18, verbatim` · full text: [spec.md](../spec.md)

### AC-19 (US-08) — happy path, scenes at their own pace

> **Given** the plan is approved and one scene has its storyboard while another has no references yet
> **When** the director asks for video of the first scene
> **Then** the work starts, because only the order inside that scene counts
>
> — `spec.md §5, AC-19, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [x] `studio.cjs`: in `guard`, call the order check after the film is known and before the step of the plan, model, inputs, consent, and reservation
- [x] `studio.cjs`: the options `--for` and `--scene`; `storyboard.cjs` passes the scene it works on
- [x] `studio.cjs`: storing operations with `usedAtStep`; never link stored material
- [x] `studio.cjs`: `position`, `finished`, and `coveredBySkips` in results; save `lastScene` with the work
- [x] `flow.cjs`: one function that turns a step, its scene, and its needs into `nextMove`; `studio.cjs` returns it with every `position`, including `review`, and in `flow.step_missing`
- [x] `journal.cjs`: `checkOrder` adds the same `nextMove` to its `flow.step_missing`
- [x] `film.cjs`: the usual test film is in the flow with its earlier steps settled, so that existing tests keep their meaning

## Edge cases

| Case | Behaviour |
|---|---|
| The agent repeats refused work | Refused again; the studio receives nothing |
| The studio is silent | `studio.unavailable`, nothing started |
| The refused scene is not the one in `position` | `nextMove` names the first missing step of the refused scene |
| The film is finished | `nextMove` is `null` |
| `resume` and `finish` | Never held back |
| A paid job after a skip | Still `consent.required` |
| Renaming a scene while its video is being made | Done at once; no finished step reopens |
| Deleting stored material that nothing uses | Allowed early, with consent; see open question OQ-4 of the contract |
| A film started earlier | `flow.intake_needed` for everything that creates something |

## Definition of Done

- [x] `node --test tests/skills/order-check.test.cjs` passes, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [x] for each step from 6 to 10, one refused request after which the fake studio has received no change
- [x] the order of the eight checks has its own test
- [x] `nextMove` is tested for each step from 2 to 10, with both values of `ask`, and every skill it names exists
- [x] work in one scene is not held back by another
- [x] `node --check` passes for every changed script (the repository has no linter for them)
- [x] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
