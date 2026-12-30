---
id: T32
title: "Test against the real operations and the whole interface"
layer: "tests"
deps: ["T23"]
blocks: ["T22"]
acs: ["AC-11","AC-27"]
files_hint: ["backend/tests/test_gateway_guard.py","tests/skills/gateway-guard.test.cjs"]
owner: "neskor"
estimate: "S"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T32 — Test against the real operations and the whole interface

A fix from the [review of 2026-12-30](../_review/review-2026-12-30.md).

## Findings to fix

- **R21.** Operations are tested against the saved schema, not the backend, so a new route fails no test. All 105 match today. Compare the two in a backend test. Evidence: `order-all-operations.test.cjs:5`.
- **R22.** The interface test reads only `api.ts`, so a direct changing `fetch` elsewhere would be missed. Scan `frontend/src`. Evidence: `gateway-guard.test.cjs:26-32`.

## Acceptance criteria

### AC-11 (US-05) — domain invariant, no jumping ahead

> **Given** the studio check on this computer, or an earlier flow step of the film or of the scene concerned, is neither finished nor skipped
> **When** the director asks for work that belongs to a later step, such as a video before there is a plan
> **Then** the work does not start, even if it is free and even if the agent tries to start it, and nothing in the film changes; the agent says where the film is and what is missing, and offers the missing step
>
> — `spec.md §5, AC-11, verbatim` · full text: [spec.md](../spec.md)

### AC-27 (US-05) — cross-context, work done directly in the studio

> **Given** the director made something for the film in the studio's own window, without the agent
> **When** the agent next looks at the film or is asked for work that follows from it
> **Then** a step that needs no approval, such as a saved scene, counts as finished by the result alone; for a step that needs approval, such as a storyboard or a take, the agent shows what it found and asks once whether the director approves it; after a yes the step is finished and nothing is made again, and until then it is not finished
>
> — `spec.md §5, AC-27, verbatim` · full text: [spec.md](../spec.md)

## Definition of Done

- [x] a new route of the backend or a direct changing request in the interface fails a test
- [x] the new tests fail without the fix
- [x] the whole suite passes: `node --test tests/skills/*.test.cjs`
- [x] `node --check` passes for every changed script
