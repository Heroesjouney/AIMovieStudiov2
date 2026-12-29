---
id: T37
title: "Accept the first description that the studio writes"
layer: "app"
deps: ["T34"]
blocks: []
acs: ["AC-04","AC-05"]
files_hint: [".agents/skills/aimovie-cli/scripts/studio.cjs",".agents/skills/aimovie-guide/scripts/journal.cjs","tests/skills/helpers/fake-studio.cjs","tests/skills/review.test.cjs"]
owner: "neskor"
estimate: "S"
context_budget: "S"
status: "done"
step: "COMMIT"
---

# T37 — Accept the first description that the studio writes

A fix from the [second review of 2026-12-29](../_review/review-2026-12-29-2.md).

## Findings to fix

- **N6** (finding): Medium. The studio describes a new library image in the background. That description differs from the fingerprint, so the finished step is offered again. Accept the studio's first description, and imitate this in the fake studio. Evidence: `journal.cjs:896`, `backend/api/routes_assets.py:613-650`.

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

## Definition of Done

- [x] the background description does not reopen a finished image step, and a later edit of it still does
- [x] the new tests fail before the fix and pass after it
- [x] the whole suite passes: `node --test "tests/skills/*.test.cjs"`
- [x] `node --check` passes for every changed script
- [x] no file under `backend/` or `frontend/` changed
