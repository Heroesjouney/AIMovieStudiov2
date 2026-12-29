---
id: T36
title: "Keep the planned step and the source shot of a continuation"
layer: "app"
deps: ["T30","T35"]
blocks: []
acs: ["AC-05","AC-21","AC-30"]
files_hint: [".agents/skills/aimovie-cli/scripts/studio.cjs",".agents/skills/aimovie-cli/scripts/storyboard.cjs",".agents/skills/aimovie-guide/scripts/journal.cjs","tests/skills/jobs.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T36 — Keep the planned step and the source shot of a continuation

A fix from the [second review of 2026-12-29](../_review/review-2026-12-29-2.md).

## Findings to fix

- **N3** (finding): Medium. A failed or interrupted continuation leaves the planned step linked to the source shot, so the next correct clip counts as outside the plan. Record the reselection of the source take as work outside the plan, and restore links when a reservation is cancelled. Evidence: `storyboard.cjs:76`, `journal.cjs:805-823`.
- **N4** (finding): Medium. If waiting is interrupted, `source_shot_id` and the recipe differences are missing from the journal. A later change of the source take does not reopen the continuation, and an unconfirmed add-on is not reported. Save both before the first poll. Evidence: `studio.cjs:1086`, `studio.cjs:1094-1095`, `studio.cjs:1288-1290`.

## Acceptance criteria

### AC-05 (US-02) — cross-context

> **Given** the studio project no longer matches the journal, for example because a frame was replaced in the browser
> **When** a session begins work on the film
> **Then** the agent reports the difference, and the affected done steps and every done step that depends on them, directly or through other steps, are shown as needing a recheck, while unfinished steps keep their status
>
> — `spec.md §5, AC-05, verbatim` · full text: [spec.md](../spec.md)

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

## Definition of Done

- [x] a failed or interrupted continuation keeps its step on the new shot, and a resumed one still knows its source and recipe differences
- [x] the new tests fail before the fix and pass after it
- [x] the whole suite passes: `node --test "tests/skills/*.test.cjs"`
- [x] `node --check` passes for every changed script
- [x] no file under `backend/` or `frontend/` changed
