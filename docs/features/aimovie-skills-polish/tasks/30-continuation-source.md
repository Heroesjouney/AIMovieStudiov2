---
id: T30
title: "Continue only from the selected take"
layer: "app"
deps: ["T13"]
blocks: ["T32"]
acs: ["AC-14","AC-21","AC-30"]
files_hint: [".agents/skills/aimovie-cli/scripts/storyboard.cjs",".agents/skills/aimovie-cli/scripts/studio.cjs","tests/skills/inputs.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T30 — Continue only from the selected take

A fix from the [review of 2026-12-29](../_review/review-2026-12-29.md).

## Findings to fix

- **R5** (finding): Continuation with explicit image-to-video mode can demand a frame on the destination before reading the selected source take. If reselecting that take fails to extract a frame, the gateway can pass the stale frame from a rejected take. Continuation also switches off the new establishing frame as a scene reference. Resolve and verify the selected source before submission and preserve the establishing reference. Evidence: `.agents/skills/aimovie-cli/scripts/storyboard.cjs:46`, `.agents/skills/aimovie-cli/scripts/storyboard.cjs:61`, `.agents/skills/aimovie-cli/scripts/storyboard.cjs:68`, `backend/api/routes_shots.py:1301`, `backend/api/routes_shots.py:1574`.
- **R17** (finding): Medium. A continuation that fails to get its last frame spends the consent and keeps the reservation without submitting anything. Prepare the source before reserving, or end the reservation. Reproduced. Evidence: `.agents/skills/aimovie-cli/scripts/storyboard.cjs:65`.

## Acceptance criteria

### AC-14 (US-04) — domain invariant, two sessions

> **Given** one session has reserved a step, or the scene, shot, or media itself when no step covers the work, for generation, deletion, or replacement
> **When** another session tries to start work on the same step or object
> **Then** the second session does not start it, tells the director that the work is already in progress and since when, and asks whether the other session is still working; the reservation ends when the session that made it records the result or a known failure, even if a take still awaits approval, and otherwise never expires on its own: after an unknown result or an abandoned session it is released only as in AC-15
>
> — `spec.md §5, AC-14, verbatim` · full text: [spec.md](../spec.md)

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

- [x] a stale or missing last frame stops before consent is spent, and the establishing frame is still used
- [x] the new tests fail before the fix and pass after it
- [x] the whole suite passes: `node --test "tests/skills/*.test.cjs"`
- [x] `node --check` passes for every changed script
- [x] no file under `backend/` or `frontend/` changed
