---
id: T33
title: "Give the test submission its own time limit"
layer: "app"
deps: []
blocks: ["T43"]
acs: ["AC-11", "AC-13"]
files_hint: [".agents/skills/aimovie-start/scripts/setup.cjs", "tests/skills/setup-test-start.test.cjs", "tests/skills/helpers/fake-studio.cjs"]
owner: "neskor"
estimate: "S"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T33 — Give the test submission its own time limit

## Place in the sequence

- **Blocked by:** — · **Blocks:** T43 — Test the corrected path as a whole and update the architecture · **Wave:** 1, needs only finished tasks.
- **Lane:** shares files with T30, T31, T32, T34, T35, T36, T38, T39, T40 — serialized.

## Why (user story)

> **As a** director
> **I want** a real test image and a short test video
> **So that** I can trust the studio before starting a film
>
> — `spec.md §4, US-04, verbatim` · full text: [spec.md](../spec.md)

This task keeps a slow studio reply from turning a running test into a lost one.

## Inlined context

> **S2.** Submitting a test uses the 10-second read limit, while the contract gives the whole start 90 seconds. After a slower reply the consent is spent, the test is `unknown`, and the running job can be neither followed nor cancelled. Give the submission its own limit within the 90 seconds.
>
> Evidence: Reproduced. `scripts/setup.cjs:787,795`, `scripts/engine.cjs:10,177-179`, `contracts/cli.md:353`
>
> — `_review/review-2026-12-29-2.md §Findings, S2, verbatim` · full text: [review](../_review/review-2026-12-29-2.md)

In the review, script paths are relative to `.agents/skills/aimovie-start/`, and line numbers refer to revision `ffe71a9`.

> If the answer to a submission is lost, the test counts as unknown and is never sent again without new consent.
>
> — `sad.md §6, Rules behind tests, abridged` · full text: [sad.md](../sad.md)

> | `engineJobId` | string | required for `running` | ComfyUI's `prompt_id`. The studio returns it only in the answer to the submission, so it is saved at once. Cancelling and reading the result depend on it |
>
> — `data-model.md §Entities: setup record, test, abridged` · full text: [data-model.md](../data-model.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

No DB changes.

## API contract

> The whole start has a limit of 90 seconds.
>
> — `contracts/cli.md §6, test start, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

> | `starting` | The start command has not finished. After 120 seconds it counts as left behind and becomes `unknown` |
>
> — `contracts/cli.md §6, test status, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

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

## Checklist

- [x] Write the failing test with a submission reply slower than the read limit, using short injected limits — `tests/skills/setup-test-start.test.cjs`
- [x] Measure the 90 seconds from the start of the command, and give the submission what is left — `scripts/setup.cjs`
- [x] Keep the 10-second limit for ordinary reads

## Edge cases

| Case | Behaviour |
|---|---|
| The reply arrives after 10 seconds but within the limit | The test is `running` and can be followed and cancelled |
| No reply within the whole limit | `test.unknown_result`; the consent stays used |
| Preparing the project used most of the time | The command still ends before the 120 seconds after which `starting` becomes `unknown` |

## Definition of Done

- [x] A test in setup-test-start.test.cjs shows that a reply slower than the read limit still gives a running test, and that the whole start ends within its limit
- [x] The new tests fail before the change and pass after it
- [x] The whole suite passes: `node --test "tests/skills/*.test.cjs"`
- [x] `node --check` passes for every changed script
- [x] No file under `backend/` or `frontend/` changed
