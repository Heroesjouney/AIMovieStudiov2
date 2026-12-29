---
id: T38
title: "Name every loss and keep the previous state"
layer: "app"
deps: ["T23"]
blocks: []
acs: ["AC-09","AC-11","AC-14"]
files_hint: [".agents/skills/aimovie-cli/scripts/studio.cjs",".agents/skills/aimovie-cli/scripts/policy.cjs","tests/skills/guard.test.cjs","tests/skills/recording.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T38 — Name every loss and keep the previous state

A fix from the [second review of 2026-12-29](../_review/review-2026-12-29-2.md).

## Findings to fix

- **N5** (finding): Medium. Consent to delete a film with a sound and an edit names only the project, and it stays valid after the edit changes. `contracts/cli.md:286` promises all media. Add the edit and the sound, image, video, voice, Foley, and render files. Evidence: `studio.cjs:306-324`.
- **N11** (finding): Medium. `sync_recipe_to_shots` replaces the references of every shot in the scene, including one reserved by another session, and records an empty `before`. `reorder_shots` does not record the old order. Read the affected shots first, check their reservations, and record the old values. Evidence: `studio.cjs:353-359`, `studio.cjs:652-663`.

## Acceptance criteria

### AC-09 (US-03) — happy path

> **Given** the studio is running
> **When** the director asks for a safe action, such as a new scene, a reworded shot description, a different linked reference, another selected take, or a clip added to the end or an empty place of the edit
> **Then** the agent does it without asking for a plan or consent first, tells the director what was added or what changed from what to what, and keeps the previous value in the journal so that the change can be undone; if the change affects what a done step was made from, that step and the done steps that depend on it need a recheck as in AC-05
>
> — `spec.md §5, AC-09, verbatim` · full text: [spec.md](../spec.md)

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

- [x] film deletion names its edit and media, and syncing or reordering respects reservations and records the old values
- [x] the new tests fail before the fix and pass after it
- [x] the whole suite passes: `node --test "tests/skills/*.test.cjs"`
- [x] `node --check` passes for every changed script
- [x] no file under `backend/` or `frontend/` changed
