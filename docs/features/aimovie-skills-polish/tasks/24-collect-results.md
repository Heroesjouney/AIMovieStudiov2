---
id: T24
title: "Collect finished turnaround sheets and sounds"
layer: "app"
deps: ["T12","T21"]
blocks: ["T32"]
acs: ["AC-13","AC-18","AC-22"]
files_hint: [".agents/skills/aimovie-cli/scripts/policy.cjs",".agents/skills/aimovie-cli/scripts/studio.cjs","tests/skills/jobs.test.cjs"]
owner: "neskor"
estimate: "S"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T24 — Collect finished turnaround sheets and sounds

A fix from the [review of 2026-12-29](../_review/review-2026-12-29.md).

## Findings to fix

- **R6** (finding): The real audio endpoint can report completion without including its saved audio URL in the initial response. The gateway skips the status lookup and records a known failure. Read the terminal job status before concluding the file is absent. Reproduced with zero status requests despite a saved file. Evidence: `backend/api/routes_audio.py:234`, `.agents/skills/aimovie-cli/scripts/studio.cjs:1039`, `.agents/skills/aimovie-cli/scripts/studio.cjs:1160`.
- **R11** (finding): High. A turnaround sheet cannot finish. The status check asks for `qwen_multiangle`, but the studio runs the job on `qwen_image_edit`, so the job looks lost and the reservation stays. This is a regression from the baseline. Default this operation to `qwen_image_edit` and make the fake studio key jobs by model. Reproduced. Evidence: `.agents/skills/aimovie-cli/scripts/policy.cjs:39`, `.agents/skills/aimovie-cli/scripts/studio.cjs:861`, `backend/api/routes_generate.py:446`.

## Acceptance criteria

### AC-13 (US-04) — cross-context, lost work

> **Given** the studio was restarted and no longer recognises an earlier paid generation
> **When** the agent looks for its result
> **Then** the step is shown as having an unknown result, and the agent does not start it again until the existing results are checked and the director agrees
>
> — `spec.md §5, AC-13, verbatim` · full text: [spec.md](../spec.md)

### AC-18 (US-06) — happy path

> **Given** a film with a journal, with only a draft plan, or with no journal yet
> **When** the director creates, changes, or generates something through any of the skills
> **Then** the matching step and its scene or shot link are updated as part of that work, without a duplicate entry for a planned shot; a film without a journal gets one without a plan at the first change and the work goes into its history, and with only a draft plan the work goes into the history and the matching draft step is marked done once confirmed, while the draft still awaits approval
>
> — `spec.md §5, AC-18, verbatim` · full text: [spec.md](../spec.md)

### AC-22 (US-07) — error, sound

> **Given** a sound generation reports that it finished but produced no file
> **When** the agent checks the result
> **Then** the step is not marked done, and the agent explains the problem and offers to use a ready sound file
>
> — `spec.md §5, AC-22, verbatim` · full text: [spec.md](../spec.md)

## Definition of Done

- [x] a finished sheet and an immediately finished sound are both saved with one submission
- [x] the new tests fail before the fix and pass after it
- [x] the whole suite passes: `node --test "tests/skills/*.test.cjs"`
- [x] `node --check` passes for every changed script
- [x] no file under `backend/` or `frontend/` changed
