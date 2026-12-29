---
id: T23
title: "Collect a finished test reliably and name its real cause"
layer: "app"
deps: ["T13"]
blocks: ["T24","T28"]
acs: ["AC-11","AC-13"]
files_hint: [".agents/skills/aimovie-start/scripts/setup.cjs","tests/skills/setup-test-status.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T23 — Collect a finished test reliably and name its real cause

A fix from the [review of 2026-12-29](../_review/review-2026-12-29.md).

## Findings to fix

- **R3** (finding): An interrupted completion check can lose the first Studio response containing the saved video path. Subsequent responses use the ComfyUI URL, which the setup tool rejects even though the take exists in the project. Recover by saved take identity. Also confirm a missing job with a second history read before marking it failed when the first history and queue reads straddle normal completion.
- **R3** (recheck): Reproduced, both cases. The wrong `failed` state is permanent.
- **R12** (finding): An unrecognized engine error is reported as a refused request, although the request ran. Return the cleaned engine text or say the cause is unknown.

## Acceptance criteria

### AC-11 (US-04) — happy path, test

> **Given** all files and add-on nodes of the model being tested are in place and the generation engine sees them, whether or not the other model is ready
> **When** the director agrees to the named test generation or generations
> **Then** the agent makes one test image first and, once it has succeeded and the video model is ready, one short test video in the test project with the named local models, using the test image as both the first and the last frame of the video, confirms that both open, shows them to the director, and says that little movement in the video is expected
>
> — `spec.md §5, AC-11, verbatim` · full text: [spec.md](../spec.md)

### AC-13 (US-04) — error, failed or silent test

> **Given** a test generation fails, or the director chooses to stop when asked at the waiting limit
> **When** the agent reports it
> **Then** the agent names the cause if it is known, says plainly when it is not, does not start the test again without the director's agreement, and does not call that model ready; a stopped test is cancelled in the generation engine without touching any other work there, and while the director chooses to wait the test counts as unfinished, not failed
>
> — `spec.md §5, AC-13, verbatim` · full text: [spec.md](../spec.md)

## Definition of Done

- [x] a job that finishes between two reads and a lost first reply both end as succeeded, and an engine error keeps its cleaned text
- [x] the new test fails before the fix and passes after it
- [x] the whole suite passes: `node --test "tests/skills/*.test.cjs"`
- [x] `node --check` passes for every changed script
- [x] no file under `backend/` or `frontend/` changed
