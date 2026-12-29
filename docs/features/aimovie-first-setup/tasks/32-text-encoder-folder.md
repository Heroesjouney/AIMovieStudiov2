---
id: T32
title: "Find the video text encoder in the older clip folder"
layer: "app"
deps: []
blocks: ["T43"]
acs: ["AC-03", "AC-15"]
files_hint: [".agents/skills/aimovie-start/scripts/setup.cjs", "tests/skills/setup-check.test.cjs", "tests/skills/setup-download.test.cjs"]
owner: "neskor"
estimate: "S"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T32 — Find the video text encoder in the older clip folder

## Place in the sequence

- **Blocked by:** — · **Blocks:** T43 — Test the corrected path as a whole and update the architecture · **Wave:** 1, needs only finished tasks.
- **Lane:** shares files with T30, T31, T33, T34, T35, T36, T38, T39, T40 — serialized.

## Why (user story)

> **As a** director
> **I want** setup to resume and to leave my working configuration alone
> **So that** an interruption or a second run costs me nothing
>
> — `spec.md §4, US-05, verbatim` · full text: [spec.md](../spec.md)

This task lets setup recognize a file the director already has, so it is not downloaded again.

## Inlined context

> **S7.** The video text encoder is not found in the older `clip` folder, because only the image encoder's folder has a pair. `check` then gives wrong advice about duplicate copies, or `download list` fails. Add the pair for `text_encoders`.
>
> Evidence: Reproduced. `scripts/setup.cjs:87-90`, `references/sources.json:98-100`
>
> — `_review/review-2026-12-29-2.md §Findings, S7, verbatim` · full text: [review](../_review/review-2026-12-29-2.md)

In the review, script paths are relative to `.agents/skills/aimovie-start/`, and line numbers refer to revision `ffe71a9`.

> | `image` | `qwen_3_4b.safetensors` | `clip` |
> | `video` | `gemma_3_12B_it_fp4_mixed.safetensors` | `text_encoders` |
>
> — `data-model.md §Entities: approved source list, expected files, abridged` · full text: [data-model.md](../data-model.md)

`modelFolders` in `setup.cjs` pairs `clip` with `text_encoders`, but has no entry for `text_encoders` itself.

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

No DB changes.

## API contract

Internal — no API surface.

## Acceptance criteria

### AC-03 (US-02) — happy path, check

> **Given** the director accepted setup
> **When** the agent checks the computer
> **Then** the director sees a separate verdict for the image model and the video model (fits, does not fit, or not proven), whether the generation engine responds and runs on this computer, which add-on nodes and starter files are present, missing, or could not be checked, which starter files are present but do not match the approved source list, and how much free space there is, and nothing has been downloaded or changed; if the engine is remote or its location cannot be confirmed, the agent says that setup covers only local generation and offers no downloads
>
> — `spec.md §5, AC-03, verbatim` · full text: [spec.md](../spec.md)

### AC-15 (US-05) — happy path, resume

> **Given** setup stopped partway in an earlier session
> **When** the director returns to it
> **Then** the agent checks what is really in place, tells the director what it is continuing, continues from the first unconfirmed step, and does not download complete files again; earlier download consent still covers the same unfinished files, and any change of file, size, source, or destination needs new consent
>
> — `spec.md §5, AC-15, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [x] Write failing tests: Gemma only in `clip`, and a layout where only `clip` exists — `tests/skills/setup-check.test.cjs`, `tests/skills/setup-download.test.cjs`
- [x] Add the `text_encoders` pair — `scripts/setup.cjs`

## Edge cases

| Case | Behaviour |
|---|---|
| Both folders exist and the file is missing | The destination is `text_encoders` |
| Only `clip` exists | The destination is `clip`, and the list is offered |
| One folder is a link to the other | They count as one folder |

## Definition of Done

- [x] Tests in setup-check.test.cjs and setup-download.test.cjs find Gemma in clip and offer clip as the destination when it is the only folder
- [x] The new tests fail before the change and pass after it
- [x] The whole suite passes: `node --test "tests/skills/*.test.cjs"`
- [x] `node --check` passes for every changed script
- [x] No file under `backend/` or `frontend/` changed
