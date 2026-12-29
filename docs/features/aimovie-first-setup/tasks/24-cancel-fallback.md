---
id: T24
title: "Cancel a test on ComfyUI versions without the job cancel route"
layer: "app"
deps: ["T23"]
blocks: ["T28"]
acs: ["AC-13"]
files_hint: [".agents/skills/aimovie-start/scripts/setup.cjs",".agents/skills/aimovie-start/scripts/engine.cjs","tests/skills/setup-test-status.test.cjs","tests/skills/helpers/fake-engine.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T24 — Cancel a test on ComfyUI versions without the job cancel route

A fix from the [review of 2026-12-29](../_review/review-2026-12-29.md).

## Findings to fix

- **R4** (finding): Older ComfyUI versions without the per-job cancel route leave the job running and produce an engine-unavailable message. Establish the supported capability and give an actionable response when absent while preserving unrelated jobs. The current upstream response matches the implementation.
- **R4** (recheck): Reproduced with a fake engine that lacks the route. ComfyUI v0.3.76 has no such route and current master does. `sad.md` §11 lists cancellation by identity as unverified.

## Acceptance criteria

### AC-13 (US-04) — error, failed or silent test

> **Given** a test generation fails, or the director chooses to stop when asked at the waiting limit
> **When** the agent reports it
> **Then** the agent names the cause if it is known, says plainly when it is not, does not start the test again without the director's agreement, and does not call that model ready; a stopped test is cancelled in the generation engine without touching any other work there, and while the director chooses to wait the test counts as unfinished, not failed
>
> — `spec.md §5, AC-13, verbatim` · full text: [spec.md](../spec.md)

## Definition of Done

- [x] waiting and running tests are cancelled by identity on an older engine and other jobs stay
- [x] the new test fails before the fix and passes after it
- [x] the whole suite passes: `node --test "tests/skills/*.test.cjs"`
- [x] `node --check` passes for every changed script
- [x] no file under `backend/` or `frontend/` changed
