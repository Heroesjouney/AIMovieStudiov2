---
id: T25
title: "Tell a refused test start from a lost one"
layer: "app"
deps: ["T12","T13"]
blocks: ["T28"]
acs: ["AC-13","AC-14b"]
files_hint: [".agents/skills/aimovie-start/scripts/setup.cjs","tests/skills/setup-test-start.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T25 — Tell a refused test start from a lost one

A fix from the [review of 2026-12-29](../_review/review-2026-12-29.md).

## Findings to fix

- **R5** (finding): Launch checks whether the old engine path still exists. A different running installation is detected only when an explicit check runs, so launch can preserve stale readiness. Separately, a known image submission failure can preserve an earlier video confirmation because it bypasses the shared failure transition. Check the active installation at launch when detectable and apply the shared failure transition to known failures.
- **R5** (recheck): The refused image submission is reproduced: video stays confirmed. The launch part is by reading, and `contracts/cli.md` says `status` needs neither the studio nor the engine.
- **R11** (finding): A refusal before any generation request, or a definite 4xx reply, is recorded as `unknown` and spends the consent. Record it as failed.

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

## Definition of Done

- [x] a refusal before or at submission is failed, a lost answer stays unknown, and a failed image leaves neither model confirmed
- [x] the new test fails before the fix and passes after it
- [x] the whole suite passes: `node --test "tests/skills/*.test.cjs"`
- [x] `node --check` passes for every changed script
- [x] no file under `backend/` or `frontend/` changed
