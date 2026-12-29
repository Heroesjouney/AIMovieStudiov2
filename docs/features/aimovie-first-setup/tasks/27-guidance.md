---
id: T27
title: "Complete the director guidance and show the test shots"
layer: "docs"
deps: ["T16"]
blocks: ["T28"]
acs: ["AC-05","AC-06","AC-10b","AC-11","AC-14b","AC-16"]
files_hint: [".agents/skills/aimovie-start/SKILL.md",".agents/skills/aimovie-start/references/setup.md",".agents/skills/aimovie-start/scripts/setup.cjs","tests/skills/setup-instructions.test.cjs","tests/skills/setup-check.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T27 — Complete the director guidance and show the test shots

A fix from the [review of 2026-12-29](../_review/review-2026-12-29.md).

## Findings to fix

- **R6** (finding): The startup instructions can ask for the engine folder before the accepted setup check establishes whether it is needed. The playback fallback relies on finding test shots that normal shot views hide. The failure instructions omit the proactive offer of one new image-only attempt. The settings help branch requires a local engine with no model roots, but local discovery always contributes an engine root. Give the director the specified next action in each branch and test the observable guidance.
- **R6** (recheck): The settings branch that cannot trigger, the missing offer of one new image attempt, and the hidden test shots are confirmed by reading (`setup.cjs:757,934`, `CameraDirector.tsx:340`, `ShotComposer.tsx:51`). The early request for the engine folder was not rechecked.
- **R14** (finding): The instructions do not say that the director can move a mismatched file and continue, and omit the contract's recovery for a damaged setup record. Add both.

## Acceptance criteria

### AC-05 (US-02) — error, missing engine or add-on node

> **Given** a required add-on node is missing, or the generation engine is missing, meaning that its known folder is gone or the director says it is not installed
> **When** the agent reports the check
> **Then** the agent explains in plain words what it is, why it is needed, and where its official instructions are, installs nothing, and offers to continue the check once it is in place
>
> — `spec.md §5, AC-05, verbatim` · full text: [spec.md](../spec.md)

### AC-06 (US-02) — cross-context, engine does not answer

> **Given** the generation engine is not responding
> **When** the agent checks the starter files
> **Then** the engine is called not responding rather than missing, the director is asked whether it is installed if its folder is not known, files that cannot be confirmed are shown as not checked rather than missing, no download of them is offered on that basis, and models confirmed earlier stay confirmed
>
> — `spec.md §5, AC-06, verbatim` · full text: [spec.md](../spec.md)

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

### AC-14b (US-04) — error, failed test image

> **Given** the test image did not succeed
> **When** the agent reports it
> **Then** the video model is neither tested nor newly downloaded, both models stay not confirmed, the agent offers one new image attempt that needs consent, and it still proposes the planning skill for work that needs no generation
>
> — `spec.md §5, AC-14b, verbatim` · full text: [spec.md](../spec.md)

### AC-16 (US-05) — domain invariant, existing configuration

> **Given** the studio already has working settings, keys, models, or custom workflows
> **When** setup runs
> **Then** none of them is changed or removed; if a setting must change, the agent shows the old and new value and where the director can change it in the studio, and does not change it itself
>
> — `spec.md §5, AC-16, verbatim` · full text: [spec.md](../spec.md)

## Definition of Done

- [x] the instructions name each missing next action, the settings advice can appear, and the test shots are visible
- [x] the new test fails before the fix and passes after it
- [x] the whole suite passes: `node --test "tests/skills/*.test.cjs"`
- [x] `node --check` passes for every changed script
- [x] no file under `backend/` or `frontend/` changed
