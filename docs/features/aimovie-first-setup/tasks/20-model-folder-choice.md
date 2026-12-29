---
id: T20
title: "Choose one model folder when old and new folder names both exist"
layer: "app"
deps: ["T10"]
blocks: ["T28"]
acs: ["AC-07","AC-11","AC-15"]
files_hint: [".agents/skills/aimovie-start/scripts/setup.cjs","tests/skills/setup-download.test.cjs"]
owner: "neskor"
estimate: "S"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T20 — Choose one model folder when old and new folder names both exist

A fix from the [review of 2026-12-29](../_review/review-2026-12-29.md).

## Findings to fix

- **R8** (finding): When both folders of a pair exist (`clip` and `text_encoders`, or `unet` and `diffusion_models`), the destination is ambiguous and `download list` fails with `download.destination_unknown`, while `check` still recommends the download. The README model tables use both `clip` and `text_encoders`. Choose one folder deterministically and fail only when none exists.

## Acceptance criteria

### AC-07 (US-03) — authorization, download

> **Given** starter files are missing and the director has not consented to downloading them
> **When** the next step would be a download
> **Then** the agent downloads nothing and shows each file's name, purpose, size, source, destination, and license or access restriction, with the total size and free space, before asking for consent to that exact list
>
> — `spec.md §5, AC-07, verbatim` · full text: [spec.md](../spec.md)

### AC-11 (US-04) — happy path, test

> **Given** all files and add-on nodes of the model being tested are in place and the generation engine sees them, whether or not the other model is ready
> **When** the director agrees to the named test generation or generations
> **Then** the agent makes one test image first and, once it has succeeded and the video model is ready, one short test video in the test project with the named local models, using the test image as both the first and the last frame of the video, confirms that both open, shows them to the director, and says that little movement in the video is expected
>
> — `spec.md §5, AC-11, verbatim` · full text: [spec.md](../spec.md)

### AC-15 (US-05) — happy path, resume

> **Given** setup stopped partway in an earlier session
> **When** the director returns to it
> **Then** the agent checks what is really in place, tells the director what it is continuing, continues from the first unconfirmed step, and does not download complete files again; earlier download consent still covers the same unfinished files, and any change of file, size, source, or destination needs new consent
>
> — `spec.md §5, AC-15, verbatim` · full text: [spec.md](../spec.md)

## Definition of Done

- [x] a layout with all four folders gives a download offer with one exact destination per file
- [x] the new test fails before the fix and passes after it
- [x] the whole suite passes: `node --test "tests/skills/*.test.cjs"`
- [x] `node --check` passes for every changed script
- [x] no file under `backend/` or `frontend/` changed
