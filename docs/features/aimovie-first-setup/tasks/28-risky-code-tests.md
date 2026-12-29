---
id: T28
title: "Test process detection, media proof, the worker launch, and repeated setup"
layer: "tests"
deps: ["T19","T20","T21","T22","T23","T24","T25","T26","T27"]
blocks: ["T29"]
acs: ["AC-11","AC-12","AC-16"]
files_hint: ["tests/skills/setup-real-parts.test.cjs","tests/skills/setup-path.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T28 — Test process detection, media proof, the worker launch, and repeated setup

A fix from the [review of 2026-12-29](../_review/review-2026-12-29.md).

## Findings to fix

- **R15** (finding): Process detection, media proof, and the worker launch have no direct tests, and the ten sessions each use a new root, so repeated setup of one studio is not tested. Add these tests.

## Acceptance criteria

### AC-11 (US-04) — happy path, test

> **Given** all files and add-on nodes of the model being tested are in place and the generation engine sees them, whether or not the other model is ready
> **When** the director agrees to the named test generation or generations
> **Then** the agent makes one test image first and, once it has succeeded and the video model is ready, one short test video in the test project with the named local models, using the test image as both the first and the last frame of the video, confirms that both open, shows them to the director, and says that little movement in the video is expected
>
> — `spec.md §5, AC-11, verbatim` · full text: [spec.md](../spec.md)

### AC-12 (US-04) — domain invariant, local only

> **Given** the studio is set to use a remote generation engine, or it cannot be confirmed that the test would run on the director's own computer, which requires both an engine address that points to this computer (including the one used by the documented Docker setup) and the engine's program found running on it
> **When** the test would start
> **Then** the agent does not start it, explains why, and leaves that setting as it is
>
> — `spec.md §5, AC-12, verbatim` · full text: [spec.md](../spec.md)

### AC-16 (US-05) — domain invariant, existing configuration

> **Given** the studio already has working settings, keys, models, or custom workflows
> **When** setup runs
> **Then** none of them is changed or removed; if a setting must change, the agent shows the old and new value and where the director can change it in the studio, and does not change it itself
>
> — `spec.md §5, AC-16, verbatim` · full text: [spec.md](../spec.md)

## Definition of Done

- [x] the real process, media, and launch code runs in tests, and setup repeats ten times on one studio
- [x] the new test fails before the fix and passes after it
- [x] the whole suite passes: `node --test "tests/skills/*.test.cjs"`
- [x] `node --check` passes for every changed script
- [x] no file under `backend/` or `frontend/` changed
