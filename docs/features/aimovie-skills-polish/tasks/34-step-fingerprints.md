---
id: T34
title: "Tie a clip or reference step to its own objects"
layer: "app"
deps: ["T27","T28"]
blocks: ["T35","T37"]
acs: ["AC-04","AC-05","AC-18"]
files_hint: [".agents/skills/aimovie-cli/scripts/studio.cjs",".agents/skills/aimovie-guide/scripts/journal.cjs","tests/skills/review.test.cjs","tests/skills/fingerprint.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T34 — Tie a clip or reference step to its own objects

A fix from the [second review of 2026-12-29](../_review/review-2026-12-29-2.md).

## Findings to fix

- **N1** (finding): High. Saving clip B completes its step and reopens the finished step of the unchanged clip A. Saving clip C is then refused as `step.ambiguous`. Linking a second reference reopens the first one's step. Nothing sets `clipIds`, so each `clips_in_edit` fingerprint covers the whole edit, against `data-model.md:184` and ADR-0003. Fingerprint only the step's clips and its linked asset, and match by changed clips. Evidence: `studio.cjs:700`, `journal.cjs:856-878`.

## Acceptance criteria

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

### AC-18 (US-06) — happy path

> **Given** a film with a journal, with only a draft plan, or with no journal yet
> **When** the director creates, changes, or generates something through any of the skills
> **Then** the matching step and its scene or shot link are updated as part of that work, without a duplicate entry for a planned shot; a film without a journal gets one without a plan at the first change and the work goes into its history, and with only a draft plan the work goes into the history and the matching draft step is marked done once confirmed, while the draft still awaits approval
>
> — `spec.md §5, AC-18, verbatim` · full text: [spec.md](../spec.md)

## Definition of Done

- [x] three clip steps and two reference steps done in turn each complete and never reopen one another
- [x] the new tests fail before the fix and pass after it
- [x] the whole suite passes: `node --test "tests/skills/*.test.cjs"`
- [x] `node --check` passes for every changed script
- [x] no file under `backend/` or `frontend/` changed
