---
id: T20
title: "Update the instructions for studio work, staging, and the interface"
layer: "docs"
deps: ["T16", "T17", "T18"]
blocks: ["T22", "T23"]
acs: ["AC-08", "AC-13", "AC-18"]
files_hint: [".agents/skills/aimovie-cli/SKILL.md", ".agents/skills/aimovie-cli/references/api.md", ".agents/skills/aimovie-cli/references/editor.md", ".agents/skills/aimovie-director", ".agents/skills/aimovie-tutor/SKILL.md", "README.md", "tests/skills/instructions.test.cjs"]
owner: "neskor"
estimate: "S"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T20 — Update the instructions for studio work, staging, and the interface

## Place in the sequence

- **Blocked by:** T16 — Bring a film started earlier into the flow; T17 — Use only models the director chose, and confirm them by real results; T18 — Export the finished film or a draft by the state of its scenes · **Blocks:** T22 — Run the flow live on Windows and record what happened; T23 — Refuse studio changes that go past the gateway · **Wave:** 8, because it needs the results of T16, T17, T18.
- **Lane:** shares `instructions.test.cjs` with T19 — serialized with them.

## Why (user story)

> **As a** director
> **I want** small changes to current and earlier work made as soon as I ask
> **So that** the flow does not slow down ordinary work
>
> — `spec.md §4, US-07, verbatim` · full text: [spec.md](../spec.md)

This task keeps the agent quick with ordinary changes and exact with refusals, also when the planning skill is not in use.

## Inlined context

> | Concept | Convention | Where defined |
> |---|---|---|
> | Refusals | JSON with a code, the current step, every missing step, and what can be done; exit code 2 | [skills-polish SAD](../../aimovie-skills-polish/sad.md) §8, extended here |
>
> — `sad.md §8, Refusals row, abridged` · full text: [sad.md](../sad.md)

> | Concept | Convention | Where defined |
> |---|---|---|
> | Language | Replies in the director's language; tool output and skill files in English | existing skills |
>
> — `sad.md §8, Language row, abridged` · full text: [sad.md](../sad.md)

> - Settled steps are never reopened by a change to earlier work. Only a missing result reopens a step, and only for the affected scene.
> - The only exceptions for changes are the two in spec §6: storing material the director handed over, once the project exists, and exporting a draft when at least one scene is ready for it. Stored material is not linked to a scene and nothing is generated from it until its step.
>
> — `sad.md §6, Rules behind the order check, abridged` · full text: [sad.md](../sad.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

No DB changes.

## API contract

| Option | Meaning |
|---|---|
| `--for reference\|frame\|video\|sound` | What the result is for: step 7, 8, 9, or 10. Needed only where the table below says so |
| `--scene ID` | The scene the result is for, when the operation does not name it |
| `--kind KIND` | Kind of sound for `start_audio_job`: `voice`, `music`, or `sound_effects`. Required there |
| `--plan-scene ID`, `--plan-reference ID` | See [matching](../contracts/cli.md#matching-saved-work-to-the-plan) |
| `--model ID` | The model for this result, when the operation has no field for it |
| `--first-use-told` | The director has heard that this is the model's first use here |

— `contracts/cli.md §5, New options, verbatim` · full text: [contracts/cli.md](../contracts/cli.md)

| Code | `details` and next action |
|---|---|
| `flow.step_missing` | `flowStep` of the work, its `scene`, the `position`, every `missing` step, and `found` work that only needs the director's answer. Say where the film is and what is missing, and offer the missing step. If step 3 is missing, offer to create the project |
| `flow.intake_needed` | `intake` as in `review`. Ask the same question again |
| `flow.purpose_unclear` | `choices` for `--for`, or `needsScene: true` for `--scene` |
| `plan.scene_outside` | `scene`. It can be saved and edited, but steps 7 to 9 wait until a plan change with this scene is approved |

— `contracts/cli.md §5, Order refusals, verbatim` · full text: [contracts/cli.md](../contracts/cli.md)

The agent names the scenes and offers the ways on: complete them, skip only their video step (`progress.cjs skip`), leave them out (`leave-out`), or `export draft`. A scene with a skipped video step stays in the film with its frames.

| Code | When |
|---|---|
| `export.draft_holds_unready` | The edit holds clips of scenes that are not ready. `details.clips`: `{clipId, name, scene}`. The studio can only render the whole saved edit, and the tool never changes it by itself. Offer to finish the scene, or to take these clips out of the edit with the usual consent |

— `contracts/cli.md §7, Finished film and draft, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

- **Changed in `studio.cjs`:** no default models, `create_project` only through `project`, a new order of checks, and no automatic image description without a chosen model.
- **Changed in `progress.cjs`:** `approve` needs main models and scenes. A plan approved with the previous version stays valid.
- The only users of these scripts are the skills in this repository. Their instructions change in the same pull request. Older and newer tools must not be mixed on one film.

— `contracts/cli.md §10, Compatibility, verbatim` · full text: [contracts/cli.md](../contracts/cli.md)

## Acceptance criteria

### AC-08 (US-04) — happy path, the film's models

> **Given** the director is at the plan step
> **When** the agent proposes the plan
> **Then** it includes one main image model and one main video model for this film, chosen by the director from those the studio supports, and says of each local model whether it is installed, confirmed, or neither, and of each cloud model that it costs money and sends material to a service; approving the plan records the choice for this film only, and no trial generation is made; the agent uses the main models unless the director names another one for a particular shot or image, which then applies only there and leaves the plan unchanged; before the film's first voice, music, or sound generation the agent asks which model to use, never relying on the studio's default, and records the answer for the film without a new plan approval
>
> — `spec.md §5, AC-08, verbatim` · full text: [spec.md](../spec.md)

### AC-13 (US-05) — happy path, material that comes early

> **Given** the director hands over references, clips, a screenplay, or ideas before the step that uses them
> **When** the agent receives them
> **Then** they are accepted, not treated as jumping ahead: the agent saves them with the film, or offers to create the project first if there is none, without creating scenes, links, or generations from them yet, says at which step they will be used, and returns to the current step
>
> — `spec.md §5, AC-13, verbatim` · full text: [spec.md](../spec.md)

### AC-18 (US-07) — happy path, edits

> **Given** the film, or the scene concerned, is at some flow step
> **When** the director asks for a safe change to the work of this step or an earlier one, such as renaming a scene
> **Then** the agent makes it at once without a question about the flow; later work that depends on the change is marked for another look, as today, and still counts as finished for the order of the flow, which the agent mentions before later work; only a missing result (AC-07) makes a step unfinished again
>
> — `spec.md §5, AC-18, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [x] `aimovie-cli/SKILL.md`: what to do for each refusal; `project` instead of `call create_project`; the new options
- [x] `references/api.md`: no default models; `models`, first use, and stored library images without a description
- [x] `references/editor.md`: finished film, draft, and scenes that are not ready
- [x] `aimovie-director` and `aimovie-tutor`: name the current step, keep advice free of the order check, and record storyboard approval with `storyboard-answer`
- [x] `README.md`: only the lines about the skills that are now wrong
- [x] `instructions.test.cjs`: also check codes that start with `flow`, `model`, `engine`, `storyboard`, `scene`, `take`, and `file`

## Edge cases

| Case | Behaviour |
|---|---|
| The director hands over a clip early | Store it, say at which step it is used, and return to the current step |
| A small change to earlier work | Make it at once; mention what to look at again before later work |
| A refusal names `found` work | Show it and ask once instead of making it again |

## Definition of Done

- [x] `node --test tests/skills/instructions.test.cjs` passes, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [x] a search finds no instruction that uses `call create_project` or a default model
- [x] the examples parse as JSON
- [x] the text does not depend on one AI tool
- [x] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
