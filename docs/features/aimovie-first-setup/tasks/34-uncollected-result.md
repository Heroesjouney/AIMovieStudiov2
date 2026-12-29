---
id: T34
title: "End a finished test whose result the studio cannot collect"
layer: "app"
deps: []
blocks: ["T41", "T43"]
acs: ["AC-13", "AC-14"]
files_hint: [".agents/skills/aimovie-start/scripts/setup.cjs", ".agents/skills/aimovie-start/references/setup.md", "docs/features/aimovie-first-setup/contracts/cli.md", "tests/skills/setup-test-status.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T34 — End a finished test whose result the studio cannot collect

## Place in the sequence

- **Blocked by:** — · **Blocks:** T41 — Tell the director about uncertainty, free space, and the risk of a repeat, T43 — Test the corrected path as a whole and update the architecture · **Wave:** 1, needs only finished tasks.
- **Lane:** shares files with T30, T31, T32, T33, T35, T36, T37, T38, T39, T40, T41 — serialized.

## Why (user story)

> **As a** director
> **I want** a real test image and a short test video
> **So that** I can trust the studio before starting a film
>
> — `spec.md §4, US-04, verbatim` · full text: [spec.md](../spec.md)

This task keeps an unusable video from blocking the rest of setup.

## Inlined context

> **S3.** When ComfyUI finishes but the studio finds no usable video, the studio keeps answering `processing`. The test stays `running`, `test cancel` returns it to `test status`, and `finish` and `test offer` refuse with `test.in_progress`. Let the director stop such a test, or record it as failed with this cause after a bounded number of reads.
>
> Evidence: Reproduced. `scripts/setup.cjs:959,1009-1014,1069`, `backend/core/drivers/comfy_video.py:851-865`
>
> — `_review/review-2026-12-29-2.md §Findings, S3, verbatim` · full text: [review](../_review/review-2026-12-29-2.md)

In the review, script paths are relative to `.agents/skills/aimovie-start/`, and line numbers refer to revision `ffe71a9`.

> - The tool decides from ComfyUI's own record whether a test failed.
> - At the waiting limit the tool asks, and it never stops a test by itself.
>
> — `sad.md §6, Rules behind tests, abridged` · full text: [sad.md](../sad.md)

Two decisions of this breakdown:

1. When the engine reports success and the studio still answers `processing`, `test status` reads again, three times in total within one command, with a short pause. If every answer is `processing`, the test is `failed`: ComfyUI finished, but the studio found no usable result.
2. A studio error or no answer proves nothing, so the test stays `running`. If the director then stops it, `test cancel` tries to collect the result once more, and otherwise records `stopped`.

> - Long work, such as downloading, comparing a checksum, or calling the studio, happens outside the lock.
>
> — `data-model.md §Write protection, rules, abridged` · full text: [data-model.md](../data-model.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

> | `running` | The engine has the job | `awaiting_director`, `succeeded`, `failed`, `stopped` |
>
> — `data-model.md §Entities: setup record, test, abridged` · full text: [data-model.md](../data-model.md)

No new fields.

## API contract

> If the job finished just before the cancellation, the real result is returned.
>
> — `contracts/cli.md §6, test wait and test cancel, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

Add the new `failed` cause and the `stopped` case to `contracts/cli.md` and `references/setup.md`.

## Acceptance criteria

### AC-13 (US-04) — error, failed or silent test

> **Given** a test generation fails, or the director chooses to stop when asked at the waiting limit
> **When** the agent reports it
> **Then** the agent names the cause if it is known, says plainly when it is not, does not start the test again without the director's agreement, and does not call that model ready; a stopped test is cancelled in the generation engine without touching any other work there, and while the director chooses to wait the test counts as unfinished, not failed
>
> — `spec.md §5, AC-13, verbatim` · full text: [spec.md](../spec.md)

### AC-14 (US-04) — happy path, partly working

> **Given** the test image succeeded and the test video did not
> **When** setup ends for now
> **Then** the setup record shows images as confirmed and video as not confirmed, setup is not called complete, and the agent still proposes the planning skill for the plan and storyboard while saying that the video stage is not available yet
>
> — `spec.md §5, AC-14, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [x] Write failing tests: engine success with constant `processing`, and engine success with a repeated studio error followed by `test cancel` — `tests/skills/setup-test-status.test.cjs`
- [x] Add the bounded reads — `scripts/setup.cjs`
- [x] Let `test cancel` finish a completed job that cannot be collected — `scripts/setup.cjs`
- [x] Document both outcomes — `contracts/cli.md`, `references/setup.md`

## Edge cases

| Case | Behaviour |
|---|---|
| The second read brings the result | The test succeeds as usual |
| The studio answers 500 every time | `running` until the director stops it, then `stopped` |
| The result appears during `test cancel` | The real result is recorded, not `stopped` |
| The video ends this way after a confirmed image | Images stay confirmed, and `finish` works |

## Definition of Done

- [x] Tests in setup-test-status.test.cjs show that both cases reach a final state, and that finish and test offer then work
- [x] The new tests fail before the change and pass after it
- [x] The whole suite passes: `node --test "tests/skills/*.test.cjs"`
- [x] `node --check` passes for every changed script
- [x] No file under `backend/` or `frontend/` changed
