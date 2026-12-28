---
id: T6
title: "Update steps, record take approvals, and protect computed fields"
layer: "domain"
deps: ["T5"]
blocks: ["T14", "T16"]
acs: ["AC-04", "AC-07", "AC-19", "AC-23"]
files_hint: [".agents/skills/aimovie-guide/scripts/journal.cjs", ".agents/skills/aimovie-guide/scripts/progress.cjs", "tests/skills/step.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T6 — Update steps, record take approvals, and protect computed fields

## Place in the sequence

- **Blocked by:** T5 — Save, check, approve, and reject a plan · **Blocks:** T14 — Confirm steps against the studio; T16 — Check the edit before export and hand it to an editor · **Wave:** 3, after T5.
- **Lane:** shares `progress.cjs` with T3, T5, T7, T8; shares `journal.cjs` with T3, T5, T7, T8, T9, T11, T14, T15 — serialized with them.

## Why (user story)

> **As a** director
> **I want** work to be recorded whichever skill did it
> **So that** the journal reflects the real film
>
> — `spec.md §4, US-06, verbatim` · full text: [spec.md](../spec.md)

This task records obstacles, skips, and approvals, and makes it impossible to close a step, stage, or film without evidence.

## Inlined context

> - A finished take that awaits approval no longer has a reservation. Its step is `needs_recheck`, the status AC-07 gives to takes without a recorded approval, so a later session offers it for approval instead of generating again.
> - A step with `take_approved` can be `done` only if `links.takeId` is in the shot's `approvedTakes`.
>
> — `data-model.md §Entities, step, status rules, abridged` · full text: [data-model.md](../data-model.md)

> - A step becomes done only when its done-criterion is checked in the studio. A step that produces a take also needs the director's recorded approval of that take. A step is skipped only with the director's agreement and a reason.
> - When a film has a plan, stage states follow from its steps. The older `save` command can no longer set a stage directly for such a film, and no command closes a stage or film while a step is neither done nor skipped.
>
> — `sad.md §6, Rules behind the flows, abridged` · full text: [sad.md](../sad.md)

> | Field | Who may change it |
> |---|---|
> | `plan`, `draftPlan`, `consents`, `reservations`, `otherFilms` | Only their own commands and the gateway. `save` already refuses unknown top-level fields |
> | `shots[].approvedTakes` | Only the approval command. `save` **must start refusing it**: today it accepts any field in a shot row and can erase recorded approvals |
> | `stages`, `next` when a plan exists | Nobody; they are computed |
> | `projectId`, `createdAt` once set | Only the link command |
>
> — `data-model.md §Write protection, fields, abridged` · full text: [data-model.md](../data-model.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `obstacle` | object `{text, at}` | present only when `blocked` | Removing it returns the step to `todo` |
| `skip` | object `{reason, at, words}` | present only when `skipped` | Proof of the director's agreement |
| `acceptedLosses` | array of `{kind, detail, at, words}` | only for `export_matches` | `kind`: `gap`, `overlap`, `speed`, `transition`, `sound_start`, `picture_shape`, `other` |
| `notes` | string | optional | Can change without approval |

— `data-model.md §Entities, step, abridged` · full text: [data-model.md](../data-model.md)

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `approvedTakes` | array of `{takeId, at, words}` | optional; `takeId` unique in the shot | Separate from `selectedTakeId`, which the studio may choose itself |

— `data-model.md §Entities, shots row, abridged` · full text: [data-model.md](../data-model.md)

## API contract

- `step` `{key, revision, stepId}` and exactly one of `obstacle`, `skip`, `status`, `links`, `notes` → `{key, revision, step, next}`
- `approve-takes` `{key, revision, takes: [{shotId, takeId}], words}` → `{key, revision, confirm: [stepId]}`
- `accept-losses` `{key, revision, stepId, losses: [{kind, detail}], words}` → `{key, revision}`. `stepId: null` keeps the losses in the history

| Code | Exit | Meaning |
|---|---|---|
| `step.not_found` | 2 | Unknown step |
| `step.invalid_change` | 2 | This change is not allowed for the step |
| `journal.field_protected` | 2 | The field has its own command or is computed |

— `contracts/cli.md §6, Error codes, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

## Acceptance criteria

### AC-04 (US-02) — happy path

> **Given** a film has an approved plan with some steps done
> **When** the director asks in a new session where we stopped
> **Then** the agent names the film, what is confirmed, any obstacle, and the next step: the earliest step in plan order that is to do, needs recheck, or has an unknown result, and whose dependencies are all done or skipped; a step that only waits for its dependencies stays to do, a step is blocked only while a recorded obstacle stands and returns to to do once the agent records that the obstacle is gone, and blocked and in-progress steps are named separately and never chosen as next
>
> — `spec.md §5, AC-04, verbatim` · full text: [spec.md](../spec.md)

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

### AC-23 (US-08) — happy path

> **Given** the edit contains approved takes and sound
> **When** the director asks for the finished film
> **Then** before exporting, the agent confirms that every clip is available and names anything in the edit that the studio's export would lose, such as gaps, overlaps, speed changes, transitions, the start position of sound, or the picture shape, and offers to adjust the edit or hand it to an editor; export is marked done only when the result has the edit's aspect ratio, is at the edit's resolution or one the director chose, its length is within 0.5 seconds of the edit's length, and the director has accepted every named loss, with the accepted losses recorded in the journal; a loss that was not named beforehand keeps the export step open
>
> — `spec.md §5, AC-23, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [ ] `journal.cjs`: apply the five changes of `step`; refuse `done`, `needs_recheck`, and `unknown_result`, and any status change of a reserved step
- [ ] `journal.cjs`: save approved takes apart from the selected take, and return the steps that now only need `confirm`
- [ ] `journal.cjs`: make `save` refuse `approvedTakes`, `stages` and `next` when a plan exists, and a changed `projectId` or `createdAt`
- [ ] `progress.cjs`: add `step`, `approve-takes`, and `accept-losses`
- [ ] Write `tests/skills/step.test.cjs`

## Edge cases

| Case | Behaviour |
|---|---|
| A skip without a reason or without the director's words | Refused with `input.invalid`; the step is unchanged |
| The obstacle is removed | The step returns to `todo` and can be next again |
| One answer covers several takes | One command, one history entry, all listed takes approved |
| `save` sends a shot row with an empty `approvedTakes` | `journal.field_protected`; recorded approvals stay |
| A film without a plan | `save` can still set stages, as before |

## Definition of Done

- [ ] `node --test tests/skills/step.test.cjs` passes, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [ ] no command except `studio.cjs` can make a step done
- [ ] a stage or film with an unfinished step cannot be closed by any journal command
- [ ] tests cover each row of the edge-case table
- [ ] `node --check` passes for every changed script (the repository has no linter for them)
- [ ] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
