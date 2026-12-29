---
id: T11
title: "Record every change in the journal and update its step"
layer: "app"
deps: ["T9", "T10"]
blocks: ["T12", "T16"]
acs: ["AC-09", "AC-18", "AC-32"]
files_hint: [".agents/skills/aimovie-cli/scripts/studio.cjs", ".agents/skills/aimovie-cli/scripts/storyboard.cjs", ".agents/skills/aimovie-guide/scripts/journal.cjs", "tests/skills/recording.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T11 — Record every change in the journal and update its step

## Place in the sequence

- **Blocked by:** T9 — Compute fingerprints and mark steps that need a recheck; T10 — Guard every studio call before it is sent · **Blocks:** T12 — Run generation jobs with counted consent and safe checks; T16 — Check the edit before export and hand it to an editor · **Wave:** 5, after T9, T10.
- **Lane:** shares `journal.cjs` with T3, T5, T6, T7, T8, T9, T14, T15; shares `storyboard.cjs` with T10, T13; shares `studio.cjs` with T10, T12, T13, T14, T15, T16, T17 — serialized with them.

## Why (user story)

> **As a** director
> **I want** work to be recorded whichever skill did it
> **So that** the journal reflects the real film
>
> — `spec.md §4, US-06, verbatim` · full text: [spec.md](../spec.md)

This task writes the history and the step as part of the work itself, so recording cannot be forgotten.

## Inlined context

> - If a film has no journal, the first change creates one without a plan, and the work goes into its history.
> - If a film has only a draft plan, the work goes into the history and the matching draft step is marked done once confirmed. The draft still awaits approval.
> - With an approved plan, work that no step covers goes into the history, and the agent proposes matching steps. The plan and next step do not change without approval.
> - A changed fingerprint marks the done step and every done step that depends on it, directly or through others. Unfinished steps keep their status. The gateway applies the same rule to its own safe changes, such as a new establishing frame.
>
> — `sad.md §6, Rules behind the flows, abridged` · full text: [sad.md](../sad.md)

> | Concept | Convention | Where defined |
> |---|---|---|
> | Recording | Every change adds one history entry with the previous and new values | here |
>
> — `sad.md §8, Recording, abridged` · full text: [sad.md](../sad.md)

> `save` skips an entry that repeats the last one. Gateway records must not use that shortcut, because the same action can really happen twice.
>
> — `data-model.md §Write protection, history, abridged` · full text: [data-model.md](../data-model.md)

> | Risk / debt | Severity | Mitigation | Owner |
> |---|---|---|---|
> | The studio's own project files are not written atomically | Medium | The gateway reads an object back after changing it; the defect is reported to the studio's author | neskor |
>
> — `sad.md §11, studio writes, abridged` · full text: [sad.md](../sad.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `operation` | string | optional | Studio operation or journal command |
| `stepId` | string | optional | Absent for work outside the plan (AC-32) |
| `object` | object reference | optional | |
| `before`, `after` | any JSON value | optional, written as a pair | Only the changed fields or clips, so that a change can be undone (AC-09) |

— `data-model.md §Entities, history entry, abridged` · full text: [data-model.md](../data-model.md)

## API contract

| Field | Meaning |
|---|---|
| `outcome` | `done`; `in_progress` when the job still runs; `not_checked` when the job was left alone |
| `result` | The studio's answer, or for a job the saved result |
| `change` | What changed from what to what. To undo a safe change, send `before` back with the same operation |
| `step` | The matched step after the work, or `null` |
| `recheck` | Done steps that now need a recheck, including dependent ones |
| `outsidePlan` | `true` when an approved plan exists and no step covers the work. The agent then proposes steps with `draft` |

— `contracts/cli.md §3, Result of a change, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

Every recorded command also returns `key` and `revision`.

## Acceptance criteria

### AC-09 (US-03) — happy path

> **Given** the studio is running
> **When** the director asks for a safe action, such as a new scene, a reworded shot description, a different linked reference, another selected take, or a clip added to the end or an empty place of the edit
> **Then** the agent does it without asking for a plan or consent first, tells the director what was added or what changed from what to what, and keeps the previous value in the journal so that the change can be undone; if the change affects what a done step was made from, that step and the done steps that depend on it need a recheck as in AC-05
>
> — `spec.md §5, AC-09, verbatim` · full text: [spec.md](../spec.md)

### AC-18 (US-06) — happy path

> **Given** a film with a journal, with only a draft plan, or with no journal yet
> **When** the director creates, changes, or generates something through any of the skills
> **Then** the matching step and its scene or shot link are updated as part of that work, without a duplicate entry for a planned shot; a film without a journal gets one without a plan at the first change and the work goes into its history, and with only a draft plan the work goes into the history and the matching draft step is marked done once confirmed, while the draft still awaits approval
>
> — `spec.md §5, AC-18, verbatim` · full text: [spec.md](../spec.md)

### AC-32 (US-06) — cross-context, work outside the plan

> **Given** a film has an approved plan and the director asks for an action that no step covers
> **When** the agent has carried it out, with the consent and reservation that AC-10, AC-11, and AC-14 require for actions that are not safe
> **Then** the work is recorded in the journal's history, the agent proposes matching steps for approval, and the plan and its next step stay unchanged unless the director agrees
>
> — `spec.md §5, AC-32, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [ ] `studio.cjs`: read the object before and after a change, and save only the changed fields or clips
- [ ] `journal.cjs`: add one history entry per change without the repeat shortcut of `save`
- [ ] `journal.cjs`: update the matching step and its link in the approved plan, or in the draft if there is no approved plan
- [ ] `studio.cjs`: create a journal without a plan at the first change of a film that has none
- [ ] `studio.cjs`: mark done steps made from the changed value, using T9
- [ ] `studio.cjs`, `storyboard.cjs`: return the result object from every command that changes the film
- [ ] Write `tests/skills/recording.test.cjs`

## Edge cases

| Case | Behaviour |
|---|---|
| A planned shot is created | The step gets the link; no second shot row or step appears |
| The same change is made twice | Two history entries |
| The change reached the studio but the journal could not be saved | The error says that the change was made and not recorded; it is not repeated |
| `--step none` with an approved plan | `outsidePlan: true`; the plan and its next step stay the same |
| A clip is added to an empty place | Safe; `before` and `after` hold only that clip |

## Definition of Done

- [ ] `node --test tests/skills/recording.test.cjs` passes, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [ ] tests cover a film with a plan, with only a draft, and without a journal
- [ ] sending `before` back with the same operation restores the previous value
- [ ] a new establishing frame marks the done steps made with the old one
- [ ] `node --check` passes for every changed script (the repository has no linter for them)
- [ ] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
