---
id: T14
title: "Confirm steps against the studio"
layer: "app"
deps: ["T6", "T12"]
blocks: ["T15", "T17"]
acs: ["AC-07", "AC-19", "AC-22"]
files_hint: [".agents/skills/aimovie-cli/scripts/studio.cjs", ".agents/skills/aimovie-guide/scripts/journal.cjs", "tests/skills/confirm.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T14 — Confirm steps against the studio

## Place in the sequence

- **Blocked by:** T6 — Update steps, record take approvals, and protect computed fields; T12 — Run generation jobs with counted consent and safe checks · **Blocks:** T15 — Review a film and an abandoned reservation; T17 — Export the film or a draft and check the file · **Wave:** 7, after T6, T12.
- **Lane:** shares `journal.cjs` with T3, T5, T6, T7, T8, T9, T11, T15; shares `studio.cjs` with T10, T11, T12, T13, T15, T16, T17 — serialized with them.

## Why (user story)

> **As a** director
> **I want** work to be recorded whichever skill did it
> **So that** the journal reflects the real film
>
> — `spec.md §4, US-06, verbatim` · full text: [spec.md](../spec.md)

This task is the only way a step becomes done: the studio must show what its criterion requires.

## Inlined context

> - A step becomes done only when its done-criterion is checked in the studio. A step that produces a take also needs the director's recorded approval of that take. A step is skipped only with the director's agreement and a reason.
> - For an older journal, the draft plan marks as done only work confirmed in the studio. Takes without a recorded approval need a recheck and are listed together, so one answer can approve several.
>
> — `sad.md §6, Rules behind the flows, abridged` · full text: [sad.md](../sad.md)

> - A step with `take_approved` can be `done` only if `links.takeId` is in the shot's `approvedTakes`.
> - `needs_recheck` keeps any old fingerprint, so the report can name what changed. The next confirmation replaces it.
>
> — `data-model.md §Entities, step, status rules, abridged` · full text: [data-model.md](../data-model.md)

> | `check` | Confirmed when | Result part | Input part |
> |---|---|---|---|
> | `frame_saved` | the shot has a frame that can be read | frame file | shot description, linked references, establishing frame |
> | `take_approved` | the take exists, its file can be read, and the director approved it | take ID and file | shot description, frame, linked references, establishing frame, and for a continuation the earlier shot's selected take |
> | `sound_saved` | the sound file exists and is not empty | sound file | none |
> | `export_matches` | shape, resolution, and length match, and every loss is accepted (AC-23) | exported file | the whole edit and approved takes in it |
> | `director_confirmed` | the director confirmed it | linked files, if any | none |
>
> — `data-model.md §Entities, Done checks, abridged` · full text: [data-model.md](../data-model.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `confirmation` | object `{at, words}` | required for `done` when `check` is `director_confirmed` | |
| `fingerprint` | object `{at, result, inputs}` | required when `done`; kept in `needs_recheck` if there was one | See "Fingerprint" |

— `data-model.md §Entities, step, abridged` · full text: [data-model.md](../data-model.md)

## API contract

- `confirm` `{project_id, steps: [stepId], words?}` → `{key, revision, steps: [{id, status}], next}`.
- If one step fails, the others are still saved. The command ends with the first failure's code and lists all of them in `details.failures`.

| Code | Exit | When |
|---|---|---|
| `step.not_confirmed` | 2 | The studio does not show what the criterion requires |
| `step.approval_missing` | 2 | The take has no recorded approval, or `words` are missing |
| `step.not_found` | 2 | No such step |
| `studio.unavailable` | 1 | Nothing can be confirmed now |

— `contracts/cli.md §3, confirm, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

## Acceptance criteria

### AC-07 (US-02) — happy path, older journal

> **Given** a journal was created before plans existed
> **When** the director returns to that film
> **Then** the agent answers from the existing record and the studio, then offers a draft plan in which only work confirmed in the studio is marked done, and existing takes without a recorded approval are shown as needing a recheck and listed together so that the director can approve all or some of them in one answer, leaving the older history intact
>
> — `spec.md §5, AC-07, verbatim` · full text: [spec.md](../spec.md)

### AC-19 (US-06) — domain invariant

> **Given** an action finished but its done-criterion has not been confirmed in the studio
> **When** the agent updates the journal
> **Then** the step is not marked done, a step that produces a take also needs the director's recorded approval of that take, and the journal refuses to close a stage or film that has any step not done or skipped; a step is skipped only when the director agrees, with the reason recorded
>
> — `spec.md §5, AC-19, verbatim` · full text: [spec.md](../spec.md)

### AC-22 (US-07) — error, sound

> **Given** a sound generation reports that it finished but produced no file
> **When** the agent checks the result
> **Then** the step is not marked done, and the agent explains the problem and offers to use a ready sound file
>
> — `spec.md §5, AC-22, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [ ] `studio.cjs`: read a snapshot of the linked objects and file checksums for one step. T15 uses the same reader
- [ ] `studio.cjs`: check each criterion from the table in the data model, for steps of the plan or the draft
- [ ] `journal.cjs`: save the status and new fingerprint together; compute the next step
- [ ] `studio.cjs`: close a step the same way at the end of a generation or change when its criterion is met
- [ ] Write `tests/skills/confirm.test.cjs`

## Edge cases

| Case | Behaviour |
|---|---|
| A sound record exists but its file is empty | `step.not_confirmed` |
| The take exists but only the studio selected it | `step.approval_missing` |
| An `export_matches` step | Closed only by `export film` (T17); `confirm` renews it only if the file, edit, and accepted losses still match |
| Three steps, one fails | Two are saved as done; the error lists the third |
| The step belongs to a draft | It is marked done; the draft still awaits approval |

## Definition of Done

- [ ] `node --test tests/skills/confirm.test.cjs` passes, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [ ] each of the 11 done checks has a passing and a failing test
- [ ] no step becomes done while the fake studio is stopped
- [ ] `node --check` passes for every changed script (the repository has no linter for them)
- [ ] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
