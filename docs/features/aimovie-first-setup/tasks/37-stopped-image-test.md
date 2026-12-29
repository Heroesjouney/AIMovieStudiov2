---
id: T37
title: "Treat a stopped image test like a failed one"
layer: "domain"
deps: []
blocks: ["T43"]
acs: ["AC-13", "AC-14b"]
files_hint: [".agents/skills/aimovie-start/scripts/setup-rules.cjs", "docs/features/aimovie-first-setup/data-model.md", "tests/skills/setup-test-status.test.cjs"]
owner: "neskor"
estimate: "S"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T37 — Treat a stopped image test like a failed one

## Place in the sequence

- **Blocked by:** — · **Blocks:** T43 — Test the corrected path as a whole and update the architecture · **Wave:** 1, needs only finished tasks.
- **Lane:** shares files with T31, T34, T35, T38, T40, T42 — serialized.

## Why (user story)

> **As a** director
> **I want** a real test image and a short test video
> **So that** I can trust the studio before starting a film
>
> — `spec.md §4, US-04, verbatim` · full text: [spec.md](../spec.md)

This task makes the saved state match what the director is told after stopping the image test.

## Inlined context

> **S6.** A failed image test removes both confirmations, but a stopped one leaves video confirmed. The instructions say that neither model is confirmed in both cases, and `data-model.md` removes only the tested model. Choose one rule and align all three.
>
> Evidence: Reproduced. `scripts/setup-rules.cjs:729-731`, `references/setup.md:39`, `data-model.md:201-205`
>
> — `_review/review-2026-12-29-2.md §Findings, S6, verbatim` · full text: [review](../_review/review-2026-12-29-2.md)

In the review, script paths are relative to `.agents/skills/aimovie-start/`, and line numbers refer to revision `ffe71a9`.

> A stopped image test removes both confirmations, as a failed one does. Align the code, `data-model.md`, and the test with the instructions.
>
> — `_review/review-2026-12-29-2.md §Dispositions, S6, abridged` · full text: [_review/review-2026-12-29-2.md](../_review/review-2026-12-29-2.md)

> else the image fails, or the director stops it
> S-->>C: both models not confirmed, offers one new image attempt
>
> — `sad.md §6, Test the image, then the video, abridged` · full text: [sad.md](../sad.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

> - a new test of the model failed or was stopped.
>
> — `data-model.md §Entities: setup record, confirmation, abridged` · full text: [data-model.md](../data-model.md)

Extend this rule in `data-model.md`: a failed or stopped image test removes the video confirmation too. No new fields.

## API contract

Internal — no API surface.

## Acceptance criteria

### AC-13 (US-04) — error, failed or silent test

> **Given** a test generation fails, or the director chooses to stop when asked at the waiting limit
> **When** the agent reports it
> **Then** the agent names the cause if it is known, says plainly when it is not, does not start the test again without the director's agreement, and does not call that model ready; a stopped test is cancelled in the generation engine without touching any other work there, and while the director chooses to wait the test counts as unfinished, not failed
>
> — `spec.md §5, AC-13, verbatim` · full text: [spec.md](../spec.md)

### AC-14b (US-04) — error, failed test image

> **Given** the test image did not succeed
> **When** the agent reports it
> **Then** the video model is neither tested nor newly downloaded, both models stay not confirmed, the agent offers one new image attempt that needs consent, and it still proposes the planning skill for work that needs no generation
>
> — `spec.md §5, AC-14b, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [x] Write the failing test: both models confirmed, the image is tested again and stopped — `tests/skills/setup-test-status.test.cjs`
- [x] Remove the video confirmation for both outcomes in `setTestOutcome`, with the matching reason — `scripts/setup-rules.cjs`
- [x] Correct the rule — `data-model.md`

## Edge cases

| Case | Behaviour |
|---|---|
| The image test ends as `unknown` | Both confirmations stay |
| The video test is stopped | Only the video confirmation is removed |
| Video was never confirmed | No `removal` is written for it |

## Definition of Done

- [x] A test in setup-test-status.test.cjs shows that a stopped image test leaves neither model confirmed and an unknown one changes nothing
- [x] The new tests fail before the change and pass after it
- [x] The whole suite passes: `node --test "tests/skills/*.test.cjs"`
- [x] `node --check` passes for every changed script
- [x] No file under `backend/` or `frontend/` changed
