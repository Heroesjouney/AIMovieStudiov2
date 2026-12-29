---
id: T26
title: "Keep progress when a draft is revised or a reservation ends"
layer: "domain"
deps: ["T6","T7","T11"]
blocks: ["T32"]
acs: ["AC-02","AC-04","AC-07","AC-18"]
files_hint: [".agents/skills/aimovie-guide/scripts/journal.cjs",".agents/skills/aimovie-cli/scripts/studio.cjs","tests/skills/plan.test.cjs","tests/skills/step.test.cjs","tests/skills/recording.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T26 — Keep progress when a draft is revised or a reservation ends

A fix from the [review of 2026-12-29](../_review/review-2026-12-29.md).

## Findings to fix

- **R9** (finding): Revising a draft can discard confirmed progress, old-journal take approvals return no draft step IDs to confirm, and the gateway misses matching library uploads and manual storyboard updates. Preserve draft operational fields and match these actions and approvals against the draft as well as an approved plan. Evidence: `.agents/skills/aimovie-guide/scripts/journal.cjs:383`, `.agents/skills/aimovie-guide/scripts/journal.cjs:521`, `.agents/skills/aimovie-cli/scripts/studio.cjs:139`, `.agents/skills/aimovie-cli/scripts/studio.cjs:167`.
- **R13** (finding): High. Rearranging the edit with consent leaves an unconfirmed step `in_progress` with no reservation, so it is never offered as next. Set `todo` or `needs_recheck` when the reservation ends unconfirmed. Reproduced. Evidence: `.agents/skills/aimovie-guide/scripts/journal.cjs:697`, `.agents/skills/aimovie-guide/scripts/journal.cjs:1041`.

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

### AC-07 (US-02) — happy path, older journal

> **Given** a journal was created before plans existed
> **When** the director returns to that film
> **Then** the agent answers from the existing record and the studio, then offers a draft plan in which only work confirmed in the studio is marked done, and existing takes without a recorded approval are shown as needing a recheck and listed together so that the director can approve all or some of them in one answer, leaving the older history intact
>
> — `spec.md §5, AC-07, verbatim` · full text: [spec.md](../spec.md)

### AC-18 (US-06) — happy path

> **Given** a film with a journal, with only a draft plan, or with no journal yet
> **When** the director creates, changes, or generates something through any of the skills
> **Then** the matching step and its scene or shot link are updated as part of that work, without a duplicate entry for a planned shot; a film without a journal gets one without a plan at the first change and the work goes into its history, and with only a draft plan the work goes into the history and the matching draft step is marked done once confirmed, while the draft still awaits approval
>
> — `spec.md §5, AC-18, verbatim` · full text: [spec.md](../spec.md)

## Definition of Done

- [x] a revised draft keeps confirmed and reserved steps, and no step stays in progress without a reservation
- [x] the new tests fail before the fix and pass after it
- [x] the whole suite passes: `node --test "tests/skills/*.test.cjs"`
- [x] `node --check` passes for every changed script
- [x] no file under `backend/` or `frontend/` changed
