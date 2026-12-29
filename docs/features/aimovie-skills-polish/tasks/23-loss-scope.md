---
id: T23
title: "Name every affected object in consent and reservations"
layer: "app"
deps: ["T10","T12"]
blocks: ["T32"]
acs: ["AC-10","AC-11","AC-14"]
files_hint: [".agents/skills/aimovie-cli/scripts/policy.cjs",".agents/skills/aimovie-cli/scripts/studio.cjs",".agents/skills/aimovie-guide/scripts/journal.cjs","tests/skills/guard.test.cjs","tests/skills/policy.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T23 — Name every affected object in consent and reservations

A fix from the [review of 2026-12-29](../_review/review-2026-12-29.md).

## Findings to fix

- **R3** (finding): Parent deletion checks only the parent reservation and can remove a shot reserved by a different session. The consent payload also omits descendant losses. Include affected scenes, shots, and media in the scope of deletion consent and reservation checks. Evidence: `.agents/skills/aimovie-cli/scripts/studio.cjs:210`, `.agents/skills/aimovie-cli/scripts/studio.cjs:420`, `.agents/skills/aimovie-guide/scripts/journal.cjs:653`, `backend/api/routes_scenes.py:207`.
- **R14** (finding): High. Camera angles drop the shot before the guard runs. Consent and reservation name only the project, a shot reserved by another session can be used, and replaced `angle_images` are not named as a loss. Pass the shot to the guard and add `angle_images` to the media fields. Reproduced. Evidence: `.agents/skills/aimovie-cli/scripts/studio.cjs:870`, `.agents/skills/aimovie-cli/scripts/policy.cjs:108`.
- **R20** (finding): Medium. A frame variation asks for consent to lose the source frame, although the studio creates a new shot. Remove that loss entry. Refusal reproduced, backend read. Evidence: `.agents/skills/aimovie-cli/scripts/policy.cjs:113`, `backend/api/routes_shots.py:960`.
- **R21** (finding): Medium. Consent to delete a media file stays valid after the file changes, because the reference is hashed instead of the file. Hash the file. Reproduced for images. Evidence: `.agents/skills/aimovie-cli/scripts/studio.cjs:420`.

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

- [x] deleting a parent respects reserved children, angles name their shot, and consent ends when the file changes
- [x] the new tests fail before the fix and pass after it
- [x] the whole suite passes: `node --test "tests/skills/*.test.cjs"`
- [x] `node --check` passes for every changed script
- [x] no file under `backend/` or `frontend/` changed
