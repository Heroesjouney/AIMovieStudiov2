---
id: T22
title: "Lead a one-model check to a step that is allowed"
layer: "domain"
deps: ["T7","T8"]
blocks: ["T28"]
acs: ["AC-04","AC-08","AC-15","AC-17"]
files_hint: [".agents/skills/aimovie-start/scripts/setup-rules.cjs",".agents/skills/aimovie-start/scripts/setup.cjs","tests/skills/setup-check-rules.test.cjs"]
owner: "neskor"
estimate: "S"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T22 — Lead a one-model check to a step that is allowed

A fix from the [review of 2026-12-29](../_review/review-2026-12-29.md).

## Findings to fix

- **R10** (finding): `check --model video` does not see that images are confirmed and returns `attention` where the full check returns `test`. Pass the saved image confirmation to the next-step rule.
- **R16** (finding): `continueWith` can name video while its download is withheld as `image_first`.

## Acceptance criteria

### AC-04 (US-02) — error, unsuitable computer

> **Given** the verdict for the image model or the video model is "does not fit" or "not proven"
> **When** the agent reports the check
> **Then** the agent names the affected model and what does not fit or is not proven, says that success is not guaranteed, and asks whether to try; if the director agrees, only the image model is downloaded and tested first, and the video model is offered only after the test image succeeds
>
> — `spec.md §5, AC-04, verbatim` · full text: [spec.md](../spec.md)

### AC-08 (US-03) — domain invariant, approved sources

> **Given** a needed file is not in the approved source list, or its source requires an account or acceptance of terms
> **When** the agent prepares the download list
> **Then** the agent does not download that file, does not look for a substitute, offers none of that model's other files until the blocked file is in place, and explains what the director would have to do, while the other model can continue; a file the director puts in place is accepted only if it matches the size and any published checksum in the approved source list, so a model whose file has no approved entry stays unavailable
>
> — `spec.md §5, AC-08, verbatim` · full text: [spec.md](../spec.md)

### AC-15 (US-05) — happy path, resume

> **Given** setup stopped partway in an earlier session
> **When** the director returns to it
> **Then** the agent checks what is really in place, tells the director what it is continuing, continues from the first unconfirmed step, and does not download complete files again; earlier download consent still covers the same unfinished files, and any change of file, size, source, or destination needs new consent
>
> — `spec.md §5, AC-15, verbatim` · full text: [spec.md](../spec.md)

### AC-17 (US-05) — cross-context, outdated record

> **Given** setup was completed and a confirmed model file or the generation engine has since been removed, replaced, or moved, which an engine that merely does not respond does not show
> **When** the studio is opened
> **Then** the agent no longer calls the affected part ready, names what changed, and offers to check only that part
>
> — `spec.md §5, AC-17, verbatim` · full text: [spec.md](../spec.md)

## Definition of Done

- [x] a video-only check reaches the test when images are confirmed, and video is not suggested while it is withheld
- [x] the new test fails before the fix and passes after it
- [x] the whole suite passes: `node --test "tests/skills/*.test.cjs"`
- [x] `node --check` passes for every changed script
- [x] no file under `backend/` or `frontend/` changed
