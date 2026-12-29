---
id: T22
title: "Guard uploads that caption remotely or replace a file"
layer: "app"
deps: ["T10"]
blocks: ["T32"]
acs: ["AC-10","AC-11","AC-14"]
files_hint: [".agents/skills/aimovie-cli/scripts/policy.cjs",".agents/skills/aimovie-cli/scripts/studio.cjs","docs/features/aimovie-skills-polish/contracts/cli.md","tests/skills/policy.test.cjs","tests/skills/guard.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T22 — Guard uploads that caption remotely or replace a file

A fix from the [review of 2026-12-29](../_review/review-2026-12-29.md).

## Findings to fix

- **R1** (finding): Asset upload and generated-image saving can start unapproved remote captioning. The gateway classifies uploads as safe and bypasses the guard when saving generated images. The backend submits Qwen captioning to the configured ComfyUI. Guard the additional submission with its own locality or consent check. Evidence: `.agents/skills/aimovie-cli/scripts/policy.cjs:12`, `.agents/skills/aimovie-cli/scripts/studio.cjs:367`, `.agents/skills/aimovie-cli/scripts/studio.cjs:1153`, `backend/api/routes_assets.py:458`, `backend/api/routes_assets.py:604`, `backend/core/drivers/comfy_image.py:1077`.
- **R2** (finding): Same-name reference audio and Foley uploads overwrite existing files without consent. The gateway treats them as safe and does not inspect the existing file. Check and reserve the named file before upload. Evidence: `.agents/skills/aimovie-cli/scripts/policy.cjs:13`, `.agents/skills/aimovie-cli/scripts/studio.cjs:407`, `backend/api/routes_audio.py:451`, `backend/api/routes_audio.py:477`.

## Acceptance criteria

### AC-10 (US-04) — authorization

> **Given** the director has not consented to a paid action
> **When** the next step would be a paid action, meaning any work not certain to run on the director's own computer, even if the director has just asked for that generation directly
> **Then** the agent does not start it, and names the model, the exact shots, the number of generations, and that it costs money before asking for consent once for the whole named list; a retry after a failure, another model, or more work needs new consent
>
> — `spec.md §5, AC-10, verbatim` · full text: [spec.md](../spec.md)

### AC-11 (US-04) — authorization, deletion or overwriting

> **Given** the director has not consented to losing the current version
> **When** an action would delete a studio object, remove or replace generated or uploaded media, or remove or rearrange clips already in the edit, including moving them to make room for an inserted clip
> **Then** the agent does not proceed, and names exactly what would be lost before asking for consent
>
> — `spec.md §5, AC-11, verbatim` · full text: [spec.md](../spec.md)

### AC-14 (US-04) — domain invariant, two sessions

> **Given** one session has reserved a step, or the scene, shot, or media itself when no step covers the work, for generation, deletion, or replacement
> **When** another session tries to start work on the same step or object
> **Then** the second session does not start it, tells the director that the work is already in progress and since when, and asks whether the other session is still working; the reservation ends when the session that made it records the result or a known failure, even if a take still awaits approval, and otherwise never expires on its own: after an unknown result or an abandoned session it is released only as in AC-15
>
> — `spec.md §5, AC-14, verbatim` · full text: [spec.md](../spec.md)

## Definition of Done

- [x] zero uploads reach a remote captioner or replace a same-name file without consent, and the contract says so
- [x] the new tests fail before the fix and pass after it
- [x] the whole suite passes: `node --test "tests/skills/*.test.cjs"`
- [x] `node --check` passes for every changed script
- [x] no file under `backend/` or `frontend/` changed
