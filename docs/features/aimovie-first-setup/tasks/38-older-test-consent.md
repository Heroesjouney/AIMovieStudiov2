---
id: T38
title: "Ignore test agreements older than the latest attempt"
layer: "domain"
deps: []
blocks: ["T43"]
acs: ["AC-13"]
files_hint: [".agents/skills/aimovie-start/scripts/setup-rules.cjs", ".agents/skills/aimovie-start/scripts/setup.cjs", "tests/skills/setup-consent-rules.test.cjs", "tests/skills/setup-test-start.test.cjs"]
owner: "neskor"
estimate: "S"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T38 — Ignore test agreements older than the latest attempt

## Place in the sequence

- **Blocked by:** — · **Blocks:** T43 — Test the corrected path as a whole and update the architecture · **Wave:** 1, needs only finished tasks.
- **Lane:** shares files with T30, T31, T32, T33, T34, T35, T36, T37, T39, T40 — serialized.

## Why (user story)

> **As a** director
> **I want** a real test image and a short test video
> **So that** I can trust the studio before starting a film
>
> — `spec.md §4, US-04, verbatim` · full text: [spec.md](../spec.md)

This task keeps a repeat after a failure from starting without a new agreement.

## Inlined context

> **S9.** If the director agreed twice before a test ran, the older unused consent can start a repeat after a failure. It needs an extra `test start` by the agent. Ignore test consents given before the model's latest attempt.
>
> Evidence: Reproduced. `scripts/setup.cjs:681-694`, `scripts/setup-rules.cjs:580-611`
>
> — `_review/review-2026-12-29-2.md §Findings, S9, verbatim` · full text: [review](../_review/review-2026-12-29-2.md)

In the review, script paths are relative to `.agents/skills/aimovie-start/`, and line numbers refer to revision `ffe71a9`.

> Consent covers only the named files, test generations, or test project and does not carry over to other files, models, a repeated test, or any other project.
>
> — `spec.md §6.1, AuthZ/AuthN impact, abridged` · full text: [spec.md](../spec.md)

> the setup tool itself refuses an action without matching consent
>
> — `adr/0001-enforce-setup-rules-in-separate-setup-cjs.md §Decision drivers, spec §6.1, abridged` · full text: [adr/0001-enforce-setup-rules-in-separate-setup-cjs.md](../adr/0001-enforce-setup-rules-in-separate-setup-cjs.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

> | `test` | `model`, `studioModelId`, `usedAt` | The item is unused and the model ID is the same | Per item, before the submission, even if the test then fails |
>
> — `data-model.md §Entities: setup record, consent, abridged` · full text: [data-model.md](../data-model.md)

Added condition: the consent is newer than the latest attempt of the **same model**. Record it in `data-model.md` with T43. No new fields.

## API contract

> | `consent.required` | 2 | `reasons`: `none_recorded`, `used_up`, or `changed` |
>
> — `contracts/cli.md §6, test start, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

An agreement that is too old gives `used_up`.

## Acceptance criteria

### AC-13 (US-04) — error, failed or silent test

> **Given** a test generation fails, or the director chooses to stop when asked at the waiting limit
> **When** the agent reports it
> **Then** the agent names the cause if it is known, says plainly when it is not, does not start the test again without the director's agreement, and does not call that model ready; a stopped test is cancelled in the generation engine without touching any other work there, and while the director chooses to wait the test counts as unfinished, not failed
>
> — `spec.md §5, AC-13, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [x] Write failing rule and command tests: two agreements, one failed attempt, a second `test start` — `tests/skills/setup-consent-rules.test.cjs`, `tests/skills/setup-test-start.test.cjs`
- [x] Filter test consents by the start of the latest attempt of that model — `scripts/setup-rules.cjs`
- [x] Give `nextTest` the same rule — `scripts/setup.cjs`

## Edge cases

| Case | Behaviour |
|---|---|
| One consent names both tests, and the image succeeded | The video still starts: only its own attempts count |
| The consent and the attempt have the same time | The consent is not newer and is refused |
| The first test of a model | Any unused consent applies |

## Definition of Done

- [x] Tests in setup-consent-rules.test.cjs and setup-test-start.test.cjs show that a second start after a failure sends no generation
- [x] The new tests fail before the change and pass after it
- [x] The whole suite passes: `node --test "tests/skills/*.test.cjs"`
- [x] `node --check` passes for every changed script
- [x] No file under `backend/` or `frontend/` changed
