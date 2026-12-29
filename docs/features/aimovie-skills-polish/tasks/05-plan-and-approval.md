---
id: T5
title: "Save, check, approve, and reject a plan"
layer: "domain"
deps: ["T3"]
blocks: ["T6", "T7", "T8", "T9"]
acs: ["AC-01", "AC-02", "AC-03", "AC-16", "AC-17"]
files_hint: [".agents/skills/aimovie-guide/scripts/journal.cjs", ".agents/skills/aimovie-guide/scripts/progress.cjs", "tests/skills/helpers/journals.cjs", "tests/skills/plan.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T5 — Save, check, approve, and reject a plan

## Place in the sequence

- **Blocked by:** T3 — Move journal storage into a module with safe locking and film identity · **Blocks:** T6 — Update steps, record take approvals, and protect computed fields; T7 — Record consent and reservations, and release abandoned ones; T8 — Link a mismatched journal or mark it as another film; T9 — Compute fingerprints and mark steps that need a recheck · **Wave:** 2, after T3.
- **Lane:** shares `progress.cjs` with T3, T6, T7, T8; shares `journal.cjs` with T3, T6, T7, T8, T9, T11, T14, T15; shares `journals.cjs` with T3 — serialized with them.

## Why (user story)

> **As a** director
> **I want** to turn my idea into an agreed plan that is saved as steps
> **So that** I always know what has to happen before the film is finished
>
> — `spec.md §4, US-01, verbatim` · full text: [spec.md](../spec.md)

This task stores the plan as steps, keeps a proposal apart from the agreed plan, and chooses the next step.

## Inlined context

> - The journal refuses a plan with a missing done-criterion, a missing dependency, a circular dependency, or a step placed before one it depends on. This also applies to a new order of steps.
> - The next step is the earliest one in plan order that is to do, needs recheck, or has an unknown result, and whose dependencies are all done or skipped. A step is blocked only while a recorded obstacle stands, and returns to to do when the agent records that it is gone.
>
> — `sad.md §6, Rules behind the flows, abridged` · full text: [sad.md](../sad.md)

> When an approved plan exists, a draft step that keeps an existing `id` holds only the definition: `id`, `stage`, `action`, `dependsOn`, and `criterion`. On approval, everything else is taken from the approved step, so progress made in the meantime is not lost. If the definition's `criterion` changed and the step was done, it becomes `needs_recheck`. Approval is refused while a step it removes has a reservation.
>
> — `data-model.md §Entities, draftPlan, abridged` · full text: [data-model.md](../data-model.md)

> | Value | Rule |
> |---|---|
> | Next step | Earliest step in plan order that is `todo`, `needs_recheck`, or `unknown_result`, and whose dependencies are all `done` or `skipped` |
> | `next` | `action` of the next step, or an empty string |
> | `stages[n]` = `skipped` | The stage has no steps, or all are `skipped` |
> | `stages[n]` = `done` | All steps are `done` or `skipped`, and at least one is `done` |
> | `stages[n]` = `blocked` | Every unfinished step is `blocked` |
> | `stages[n]` = `active` | None of the above, and at least one step is not `todo` |
> | `stages[n]` = `pending` | All steps are `todo` |
>
> — `data-model.md §Derived values, next and stages, abridged` · full text: [data-model.md](../data-model.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `id` | string | required, `step-<uuid>`, unique in the plan | Permanent |
| `stage` | string | required, `'1'` to `'5'` | Same values as `stages` |
| `dependsOn` | array of step ID | required, may be empty | Each must exist, differ from this step, and stand earlier in the plan. The order rule also excludes circles, but the refusal names a circle as such (AC-03) |
| `criterion` | object `{text, check}` | required | `check` is a value from "Done checks" |
| `status` | string | required | `todo`, `in_progress`, `blocked`, `needs_recheck`, `unknown_result`, `done`, `skipped` |
| `links` | object | optional | `sceneId`, `shotId`, `assetId`, `takeId`, `path`; each optional |

— `data-model.md §Entities, step, abridged` · full text: [data-model.md](../data-model.md)

`criterion.check` is one of: `scene_saved`, `shot_saved`, `asset_image_saved`, `references_linked`, `establishing_frame_set`, `frame_saved`, `take_approved`, `sound_saved`, `clips_in_edit`, `export_matches`, `director_confirmed`.

## API contract

- `draft` `{key, revision, note, steps}` → `{key, revision, ids, awaitingApproval: true}`
- `approve` `{key, revision, words}` → `{key, revision, next}`
- `reject` `{key, revision, words}` → `{key, revision, next}`; the draft goes into the history
- `plan.invalid` → `details.faults`: `{step, reason, refs}`, where `reason` is `missing_criterion`, `missing_dependency`, `self_dependency`, `circular_dependency`, `wrong_order`, or `invalid_field`

| Code | Exit | Meaning |
|---|---|---|
| `plan.invalid` | 2 | Faulty steps |
| `plan.no_draft` | 2 | Nothing to approve |
| `plan.step_reserved` | 2 | A step to be removed is in use |

— `contracts/cli.md §6, Error codes, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

## Acceptance criteria

### AC-01 (US-01) — happy path

> **Given** the director has described a film idea and approved the proposed plan
> **When** the agent saves the plan
> **Then** the journal holds every step with its permanent identity, stage, action, dependencies, done-criterion, status, and link to its scene or shot once one exists, and the director sees the first step to do
>
> — `spec.md §5, AC-01, verbatim` · full text: [spec.md](../spec.md)

### AC-02 (US-01) — happy path, draft plan

> **Given** the agent has proposed a plan and the director has not yet approved it
> **When** the session ends
> **Then** the plan is kept as a draft, and a later session presents it as awaiting approval rather than as agreed
>
> — `spec.md §5, AC-02, verbatim` · full text: [spec.md](../spec.md)

### AC-03 (US-01) — error

> **Given** a proposed plan has a step without a done-criterion, a step that depends on a missing step, a step that depends on itself directly or through other steps, or a step placed before one it depends on
> **When** the agent tries to save it
> **Then** the journal refuses the plan, names the faulty steps and the reason, and keeps the previous plan unchanged
>
> — `spec.md §5, AC-03, verbatim` · full text: [spec.md](../spec.md)

### AC-16 (US-05) — domain invariant

> **Given** a film has an approved plan
> **When** the agent finds that a step should be added, removed, or reordered, or that its stage, action, dependencies, or done-criterion should change
> **Then** the plan's steps stay unchanged until the director approves, the proposed change is kept beside the plan so that a later session presents it as awaiting approval, and the journal then records what was approved and when; the agent updates a step's status, links, and notes without approval
>
> — `spec.md §5, AC-16, verbatim` · full text: [spec.md](../spec.md)

### AC-17 (US-05) — happy path, reordering

> **Given** the director approved a new order of steps
> **When** the plan is saved
> **Then** every step keeps its identity, status, and links, and dependencies still point to the same steps; an order that places a step before one it depends on is refused as in AC-03
>
> — `spec.md §5, AC-17, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [ ] `journal.cjs`: validate `plan` and `draftPlan` when present, and name every faulty step with its reason
- [ ] `journal.cjs`: replace temporary step names with permanent IDs, also in `dependsOn`
- [ ] `journal.cjs`: on approval, take status, links, and evidence of kept steps from the approved plan; a done step with a changed criterion becomes `needs_recheck`
- [ ] `journal.cjs`: compute the next step, `next`, `stages`, and `stage` on every save of a film with a plan
- [ ] `progress.cjs`: add `draft`, `approve`, and `reject`, each with one history entry
- [ ] Refuse to drop or remove a step that has a live reservation; read `reservations` as data, since T7 adds the commands
- [ ] Add plan builders to `tests/skills/helpers/journals.cjs`: every status, and each faulty plan

## Edge cases

| Case | Behaviour |
|---|---|
| A circle through three steps | `circular_dependency`, not only `wrong_order` |
| A second draft replaces the first | The replaced draft goes into the history; the approved plan is untouched |
| A step changes status while a proposal waits | Approval keeps the newer status |
| A linked take has no recorded approval | A new `take_approved` step starts as `needs_recheck` |
| Only blocked or in-progress steps remain | `next` is `null` |

## Definition of Done

- [ ] `node --test tests/skills/plan.test.cjs` passes, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [ ] a refused draft leaves the journal file byte for byte unchanged
- [ ] a reordered plan keeps every ID, status, link, and dependency
- [ ] tests cover all seven step statuses when choosing the next step
- [ ] `node --check` passes for every changed script (the repository has no linter for them)
- [ ] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
