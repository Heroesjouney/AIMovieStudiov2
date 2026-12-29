---
id: T15
title: "Review a film and an abandoned reservation"
layer: "app"
deps: ["T8", "T14"]
blocks: ["T18"]
acs: ["AC-02", "AC-04", "AC-05", "AC-06", "AC-07", "AC-08", "AC-13", "AC-15"]
files_hint: [".agents/skills/aimovie-cli/scripts/studio.cjs", ".agents/skills/aimovie-guide/scripts/journal.cjs", "tests/skills/review.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T15 — Review a film and an abandoned reservation

## Place in the sequence

- **Blocked by:** T8 — Link a mismatched journal or mark it as another film; T14 — Confirm steps against the studio · **Blocks:** T18 — Rewrite the CLI skill and its references for the new commands · **Wave:** 8, after T8, T14.
- **Lane:** shares `journal.cjs` with T3, T5, T6, T7, T8, T9, T11, T14; shares `studio.cjs` with T10, T11, T12, T13, T14, T16, T17 — serialized with them.

## Why (user story)

> **As a** director
> **I want** a new session to know where we stopped
> **So that** I do not have to retell the project
>
> — `spec.md §4, US-02, verbatim` · full text: [spec.md](../spec.md)

This task answers "where did we stop?" from the journal and the studio in one command.

## Inlined context

> - Resume accuracy: 100% of the test journals give the expected next step.
>
> — `adr/0003-detect-changes-with-fingerprints.md §Decision drivers, ADR-0003, abridged` · full text: [adr/0003-detect-changes-with-fingerprints.md](../adr/0003-detect-changes-with-fingerprints.md)

> - The next step is the earliest one in plan order that is to do, needs recheck, or has an unknown result, and whose dependencies are all done or skipped. A step is blocked only while a recorded obstacle stands, and returns to to do when the agent records that it is gone.
> - The studio saves a finished clip only when its job is checked. Before an abandoned reservation is released, the gateway therefore checks the recorded job once, so a paid result is not missed and bought again. Checking a job that is not a long take starts no new work. Long takes are left out of this check.
>
> — `sad.md §6, Rules behind the flows, abridged` · full text: [sad.md](../sad.md)

> | Case | Result |
> |---|---|
> | Studio not running | Exit 0, `studio: "unavailable"`, `confirmed: false`, last known state. `verifiedAt` is the date to tell the director, or `null` |
> | Only a draft | `plan: "draft"`, `next: null`, `draft` holds the proposal |
> | Draft beside an approved plan | `plan: "approved"`, and `draft` holds the proposed change |
> | Older journal | `plan: "none"`, `next: null`, `legacy` holds the recorded `stages`, `next`, and `blockers` |
> | No journal | Exit 0, `key: null`, `plan: "none"` |
>
> — `contracts/cli.md §3, review, cases, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

> **Review of one reservation.** Input adds `"reservation_id"` and `"session_ended": true`, which is given only after the director said that the other session no longer works. The gateway reads saved objects. If nothing is saved and there is a job record that is not a long take, it checks that job once. Output: `{"finding", "saved", "reservation", "key", "revision"}`, with the values of `finding` listed under `release`. The reservation stays until `release`. If the finding is `still_running`, review it again later instead of releasing it.
> Journals in `otherFilms` are not offered again. A review of a film never checks jobs.
>
> — `contracts/cli.md §3, review of one reservation, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

Reads every journal part. Writes only step status, `verifiedAt`, and one history entry, through `journal.cjs`. No new fields.

## API contract

- Input: `--project ID`, or `{"key"}` without a project or a running studio.
- Output: `studio`, `confirmed`, `verifiedAt`, `key`, `revision`, `name`, `plan`, `next`, `done`, `blocked`, `inProgress`, `differences`, `recheck`, `draft`, `unapprovedTakes`, and `legacy` for an older journal.
- One reservation: add `reservation_id` and `session_ended: true` → `{finding, saved, reservation, key, revision}`.

| Code | Exit | `details` |
|---|---|---|
| `project.identity_mismatch` | 2 | `project`: `projectId`, `createdAt`, `name`; `candidates`: journals with `key`, `name`, `projectId`, `createdAt`. Nothing was changed |
| `project.identity_uncertain` | 2 | Same, when a creation date is missing |

— `contracts/cli.md §3, review, refusals, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

## Acceptance criteria

### AC-02 (US-01) — happy path, draft plan

> **Given** the agent has proposed a plan and the director has not yet approved it
> **When** the session ends
> **Then** the plan is kept as a draft, and a later session presents it as awaiting approval rather than as agreed
>
> — `spec.md §5, AC-02, verbatim` · full text: [spec.md](../spec.md)

### AC-04 (US-02) — happy path

> **Given** a film has an approved plan with some steps done
> **When** the director asks in a new session where we stopped
> **Then** the agent names the film, what is confirmed, any obstacle, and the next step: the earliest step in plan order that is to do, needs recheck, or has an unknown result, and whose dependencies are all done or skipped; a step that only waits for its dependencies stays to do, a step is blocked only while a recorded obstacle stands and returns to to do once the agent records that the obstacle is gone, and blocked and in-progress steps are named separately and never chosen as next
>
> — `spec.md §5, AC-04, verbatim` · full text: [spec.md](../spec.md)

### AC-05 (US-02) — cross-context

> **Given** the studio project no longer matches the journal, for example because a frame was replaced in the browser
> **When** a session begins work on the film
> **Then** the agent reports the difference, and the affected done steps and every done step that depends on them, directly or through other steps, are shown as needing a recheck, while unfinished steps keep their status
>
> — `spec.md §5, AC-05, verbatim` · full text: [spec.md](../spec.md)

### AC-06 (US-02) — cross-context, studio unavailable

> **Given** the studio is not running
> **When** the director asks for the state of the film
> **Then** the agent gives the last known state with the date it was checked and says that it is not confirmed now
>
> — `spec.md §5, AC-06, verbatim` · full text: [spec.md](../spec.md)

### AC-07 (US-02) — happy path, older journal

> **Given** a journal was created before plans existed
> **When** the director returns to that film
> **Then** the agent answers from the existing record and the studio, then offers a draft plan in which only work confirmed in the studio is marked done, and existing takes without a recorded approval are shown as needing a recheck and listed together so that the director can approve all or some of them in one answer, leaving the older history intact
>
> — `spec.md §5, AC-07, verbatim` · full text: [spec.md](../spec.md)

### AC-08 (US-02) — domain invariant

> **Given** two films share a name or a studio identity, or a journal belongs to a different copy of the studio
> **When** the agent looks for the film's journal
> **Then** the agent does not mix their records, explains the mismatch, and asks the director which film is meant; if the director confirms that the journal is for this film, it is linked to the current project with its plan and history kept and its done steps shown as needing a recheck, otherwise it stays unchanged, and the answer is recorded so that the same question is not asked again
>
> — `spec.md §5, AC-08, verbatim` · full text: [spec.md](../spec.md)

### AC-13 (US-04) — cross-context, lost work

> **Given** the studio was restarted and no longer recognises an earlier paid generation
> **When** the agent looks for its result
> **Then** the step is shown as having an unknown result, and the agent does not start it again until the existing results are checked and the director agrees
>
> — `spec.md §5, AC-13, verbatim` · full text: [spec.md](../spec.md)

### AC-15 (US-04) — error, abandoned reservation

> **Given** a session ended while a step was reserved, and the director confirms that it is no longer working
> **When** a later session reaches that step
> **Then** the agent looks at the saved results first, asks for consent before any check that could spend money beyond what the director already agreed to (AC-12), and releases the reservation only after telling the director what it found and getting their confirmation
>
> — `spec.md §5, AC-15, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [ ] `studio.cjs`: compare every done step with a new snapshot and mark differences with T9
- [ ] `studio.cjs`: return each case in the table above, with exit code 0 when the studio is not running
- [ ] `studio.cjs`: list takes without a recorded approval together
- [ ] `studio.cjs`: review one reservation: saved objects first, then one check of a job that is not a long take
- [ ] `tests/skills/review.test.cjs`: a set of saved journals and studio states with the expected next step, including five with a multi-step plan for the spec KPI

## Edge cases

| Case | Behaviour |
|---|---|
| The studio is not running and was never checked | `verifiedAt: null`; the agent says that nothing was confirmed |
| Two journals could fit | `project.identity_mismatch` with `candidates`; nothing is changed |
| `created_at` differs between two reads | `project.identity_uncertain` |
| The old job is still running | `still_running`: review again later instead of releasing |
| A reserved long take | Never checked; only saved results are read |

## Definition of Done

- [ ] `node --test tests/skills/review.test.cjs` passes, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [ ] 100% of the test journals give the expected next step
- [ ] a review of a film sends only read requests and no job check, by the fake studio's log
- [ ] replacing a frame in the fake studio marks its step and the done steps that depend on it
- [ ] `node --check` passes for every changed script (the repository has no linter for them)
- [ ] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
