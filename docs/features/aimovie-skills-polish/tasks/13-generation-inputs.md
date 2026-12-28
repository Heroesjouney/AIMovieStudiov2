---
id: T13
title: "Check references, continuation, look, and film name before starting"
layer: "app"
deps: ["T12"]
blocks: ["T18"]
acs: ["AC-20", "AC-21", "AC-30", "AC-31"]
files_hint: [".agents/skills/aimovie-cli/scripts/studio.cjs", ".agents/skills/aimovie-cli/scripts/storyboard.cjs", "tests/skills/inputs.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T13 — Check references, continuation, look, and film name before starting

## Place in the sequence

- **Blocked by:** T12 — Run generation jobs with counted consent and safe checks · **Blocks:** T18 — Rewrite the CLI skill and its references for the new commands · **Wave:** 7, after T12.
- **Lane:** shares `storyboard.cjs` with T10, T11; shares `studio.cjs` with T10, T11, T12, T14, T15, T16, T17 — serialized with them.

## Why (user story)

> **As a** director
> **I want** the agent to choose inputs and models that suit the shot
> **So that** generation succeeds or I learn the limit beforehand
>
> — `spec.md §4, US-07, verbatim` · full text: [spec.md](../spec.md)

This task finds the studio's known limits before a generation is spent on them.

## Inlined context

> - The studio rewrites a shot's last frame after every new take, even an unselected one. Before a continuation, the gateway selects the already selected take again, which makes the studio extract the frame from it.
> - A changed fingerprint marks the done step and every done step that depends on it, directly or through others. Unfinished steps keep their status. The gateway applies the same rule to its own safe changes, such as a new establishing frame.
>
> — `sad.md §6, Rules behind the flows, abridged` · full text: [sad.md](../sad.md)

> Input is as today, with one addition: `clip` accepts `continue_from`, the ID of an earlier shot. The gateway selects that shot's already selected take again, so that the studio takes the last frame from it, and uses this frame as the first frame.
>
> — `contracts/cli.md §3, Generation, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

> - `update_scene` with another `establishing_frame_path` is safe while the old file stays in the studio.
>
> — `contracts/cli.md §3, Data rules, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

> `call create_project` is refused with `project.identity_conflict` (exit 2) when the studio would give the new film the ID of an existing one. `details`: `project_id`, `existing_name`. The agent offers a name in Latin letters.
>
> — `contracts/cli.md §3, New film with the same identity, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

> | Field | Meaning |
> |---|---|
> | `recipe`, `recipeDifferences` | Only for generation: model, add-ons, and references the studio saved, and any difference from the request |
>
> — `contracts/cli.md §3, Result of a change, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `recipe` | object | optional | Model, add-ons, and references that the studio saved with the result (AC-30) |

— `data-model.md §Entities, history entry, abridged` · full text: [data-model.md](../data-model.md)

## API contract

| Code | Exit | `details` and next action |
|---|---|---|
| `generation.references_exceed_model` | 2 | `references`, `limit`, `models` that accept them all. Explain and offer a choice |
| `generation.no_selected_take` | 2 | `shot_id`. The earlier shot has no selected take |

— `contracts/cli.md §3, Generation, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

- `project.identity_conflict` → `details`: `project_id`, `existing_name`.

## Acceptance criteria

### AC-20 (US-07) — happy path, storyboard

> **Given** a scene has reference images or an establishing frame
> **When** the director asks for a new storyboard frame
> **Then** the agent chooses a model that accepts those references within its limit, or explains the limit and offers a choice before starting
>
> — `spec.md §5, AC-20, verbatim` · full text: [spec.md](../spec.md)

### AC-21 (US-07) — happy path, continuation

> **Given** an earlier shot has a selected take
> **When** the director asks to continue from it
> **Then** the new video starts from the last frame of the selected take rather than from a rejected one
>
> — `spec.md §5, AC-21, verbatim` · full text: [spec.md](../spec.md)

### AC-30 (US-07) — happy path, look of the shot

> **Given** the director asks for a style add-on, a different base model, or a new establishing frame
> **When** the agent applies it
> **Then** the chosen add-on or model is confirmed in the result's saved recipe, and everything generated in the scene afterwards uses the new establishing frame; existing frames and takes made with the old one stay unchanged, but their steps are shown as needing a recheck so that the director decides which to keep; setting a new establishing frame is a safe action when the old one stays in the studio and can be restored, and needs consent as in AC-11 when the old one would be lost
>
> — `spec.md §5, AC-30, verbatim` · full text: [spec.md](../spec.md)

### AC-31 (US-03) — error, film name

> **Given** a film with a Cyrillic name exists and the director asks for another film with a Cyrillic name
> **When** the studio cannot give the second film its own identity from that name
> **Then** the agent explains the conflict, offers a Latin-letter name for the project, and leaves the first film and its journal untouched
>
> — `spec.md §5, AC-31, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [ ] `studio.cjs`: count the references of a storyboard frame as the studio does: establishing frame, linked assets, and explicit images without repeats. Compare with the model's limit; `qwen_image_edit` takes 3, as in `_shot_reference_paths` of `backend/api/routes_shots.py`
- [ ] `storyboard.cjs`: add `continue_from` to `clip`: select the already selected take again, then use the new last frame as the first frame
- [ ] `studio.cjs`: compare the saved recipe with the request: model, add-ons, and references
- [ ] `studio.cjs`: treat a new establishing frame as safe only while the old file stays in the studio, and mark steps made with it
- [ ] `studio.cjs`: before `create_project`, work out the ID the studio would give and refuse if it is taken
- [ ] Write `tests/skills/inputs.test.cjs`

## Edge cases

| Case | Behaviour |
|---|---|
| A newer, rejected take rewrote the last frame | The continuation still starts from the selected take |
| The earlier shot has no selected take | `generation.no_selected_take`; nothing is sent |
| No model accepts all references | `models` is empty; the agent offers to choose fewer references |
| An add-on is missing from the saved recipe | `recipeDifferences` names it; the result is kept |
| A second film has a Cyrillic name that gives the same ID | Refused with `existing_name`; the first film and its journal are untouched |

## Definition of Done

- [ ] `node --test tests/skills/inputs.test.cjs` passes, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [ ] a limit is reported before any shot is created or job submitted
- [ ] tests cover the last frame after a rejected take
- [ ] existing frames and takes stay unchanged after a new establishing frame
- [ ] `node --check` passes for every changed script (the repository has no linter for them)
- [ ] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
