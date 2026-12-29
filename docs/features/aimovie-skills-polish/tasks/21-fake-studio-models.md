---
id: T21
title: "Make the fake studio check jobs by model and offer local generation"
layer: "tests"
deps: ["T1"]
blocks: ["T24","T25"]
acs: ["AC-13"]
files_hint: ["tests/skills/helpers/fake-studio.cjs","tests/skills/fake-studio.test.cjs"]
owner: "neskor"
estimate: "S"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T21 — Make the fake studio check jobs by model and offer local generation

A fix from the [review of 2026-12-29](../_review/review-2026-12-29.md).

## Findings to fix

- The fake studio ignores the model when a job is checked, and most gateway tests run without a local ComfyUI. This hid R11 and other findings.

## Acceptance criteria

### AC-13 (US-04) — cross-context, lost work

> **Given** the studio was restarted and no longer recognises an earlier paid generation
> **When** the agent looks for its result
> **Then** the step is shown as having an unknown result, and the agent does not start it again until the existing results are checked and the director agrees
>
> — `spec.md §5, AC-13, verbatim` · full text: [spec.md](../spec.md)

## Definition of Done

- [x] a status check with the wrong model gets no job, and gateway tests can run local generation
- [x] the new tests fail when the checked behaviour is removed
- [x] the whole suite passes: `node --test "tests/skills/*.test.cjs"`
- [x] `node --check` passes for every changed script
- [x] no file under `backend/` or `frontend/` changed
