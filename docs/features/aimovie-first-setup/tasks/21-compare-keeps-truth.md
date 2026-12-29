---
id: T21
title: "Remove a confirmation when a compared or downloaded file differs, and compare linked files"
layer: "app"
deps: ["T11"]
blocks: ["T28"]
acs: ["AC-10b","AC-11","AC-17"]
files_hint: [".agents/skills/aimovie-start/scripts/setup.cjs",".agents/skills/aimovie-start/scripts/setup-rules.cjs",".agents/skills/aimovie-start/scripts/download.cjs","tests/skills/setup-compare.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T21 — Remove a confirmation when a compared or downloaded file differs, and compare linked files

A fix from the [review of 2026-12-29](../_review/review-2026-12-29.md).

## Findings to fix

- **R9** (finding): `compare` replaces the saved file facts without removing the confirmation. A replaced file of the same size compared before `status` or `check` leaves the model confirmed. Remove the confirmation in the same write.
- **R13** (finding): `check` follows symbolic links and asks for `compare`, which skips them silently, so setup cannot advance. Compare the resolved file or report why it was skipped.

## Acceptance criteria

### AC-10b (US-03) — domain invariant, file that does not match

> **Given** a file with a starter file's name is already in place, setup did not download it, and its size or published checksum differs from the approved source list
> **When** the agent reports the check, prepares a download, or compares the checksum before the first test
> **Then** the file is shown as present but not matching, is never overwritten, moved, or used for a test, and the agent explains that the director can move it and then continue; setup may replace only its own incomplete or damaged download
>
> — `spec.md §5, AC-10b, verbatim` · full text: [spec.md](../spec.md)

### AC-11 (US-04) — happy path, test

> **Given** all files and add-on nodes of the model being tested are in place and the generation engine sees them, whether or not the other model is ready
> **When** the director agrees to the named test generation or generations
> **Then** the agent makes one test image first and, once it has succeeded and the video model is ready, one short test video in the test project with the named local models, using the test image as both the first and the last frame of the video, confirms that both open, shows them to the director, and says that little movement in the video is expected
>
> — `spec.md §5, AC-11, verbatim` · full text: [spec.md](../spec.md)

### AC-17 (US-05) — cross-context, outdated record

> **Given** setup was completed and a confirmed model file or the generation engine has since been removed, replaced, or moved, which an engine that merely does not respond does not show
> **When** the studio is opened
> **Then** the agent no longer calls the affected part ready, names what changed, and offers to check only that part
>
> — `spec.md §5, AC-17, verbatim` · full text: [spec.md](../spec.md)

## Definition of Done

- [x] a replaced file loses its confirmation in the same write, and a linked model file is compared
- [x] the new test fails before the fix and passes after it
- [x] the whole suite passes: `node --test "tests/skills/*.test.cjs"`
- [x] `node --check` passes for every changed script
- [x] no file under `backend/` or `frontend/` changed
