---
id: T28
title: "Reopen steps when what they were made from changes"
layer: "app"
deps: ["T9","T13"]
blocks: ["T32"]
acs: ["AC-04","AC-05","AC-09","AC-30"]
files_hint: [".agents/skills/aimovie-guide/scripts/journal.cjs",".agents/skills/aimovie-cli/scripts/studio.cjs",".agents/skills/aimovie-cli/scripts/storyboard.cjs","tests/skills/fingerprint.test.cjs","tests/skills/jobs.test.cjs","tests/skills/inputs.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T28 — Reopen steps when what they were made from changes

A fix from the [review of 2026-12-29](../_review/review-2026-12-29.md).

## Findings to fix

- **R10** (finding): Fingerprinting prefers an old link image over the asset's current primary image, which actual generation prefers. The gateway also skips saved video recipe verification. Fingerprint the effective reference and verify saved generation inputs, including requested model, add-on, and establishing reference. Evidence: `.agents/skills/aimovie-guide/scripts/journal.cjs:809`, `backend/api/routes_shots.py:328`, `.agents/skills/aimovie-cli/scripts/studio.cjs:329`.
- **R15** (finding): High. Regenerating a frame does not reopen done steps made from it, because `recheck` is always empty for jobs. The history entry also lacks `before`. Run the same invalidation as for other changes. Reproduced. Evidence: `.agents/skills/aimovie-cli/scripts/studio.cjs:956`.
- **R22** (finding): Medium. Changing a source take never reopens its continuation. The code reads fields that nothing writes. Store the source shot on the step. Read. Evidence: `.agents/skills/aimovie-cli/scripts/studio.cjs:508`, `.agents/skills/aimovie-cli/scripts/storyboard.cjs:52`.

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

### AC-09 (US-03) — happy path

> **Given** the studio is running
> **When** the director asks for a safe action, such as a new scene, a reworded shot description, a different linked reference, another selected take, or a clip added to the end or an empty place of the edit
> **Then** the agent does it without asking for a plan or consent first, tells the director what was added or what changed from what to what, and keeps the previous value in the journal so that the change can be undone; if the change affects what a done step was made from, that step and the done steps that depend on it need a recheck as in AC-05
>
> — `spec.md §5, AC-09, verbatim` · full text: [spec.md](../spec.md)

### AC-30 (US-07) — happy path, look of the shot

> **Given** the director asks for a style add-on, a different base model, or a new establishing frame
> **When** the agent applies it
> **Then** the chosen add-on or model is confirmed in the result's saved recipe, and everything generated in the scene afterwards uses the new establishing frame; existing frames and takes made with the old one stay unchanged, but their steps are shown as needing a recheck so that the director decides which to keep; setting a new establishing frame is a safe action when the old one stays in the studio and can be restored, and needs consent as in AC-11 when the old one would be lost
>
> — `spec.md §5, AC-30, verbatim` · full text: [spec.md](../spec.md)

## Definition of Done

- [x] a new frame, asset image, or source take reopens dependent steps, and saved video recipes are checked
- [x] the new tests fail before the fix and pass after it
- [x] the whole suite passes: `node --test "tests/skills/*.test.cjs"`
- [x] `node --check` passes for every changed script
- [x] no file under `backend/` or `frontend/` changed
