---
id: T41
title: "Catch a direct change in the API file of the interface"
layer: "tests"
deps: ["T32"]
blocks: ["T22"]
acs: ["AC-27"]
files_hint: ["tests/skills/gateway-guard.test.cjs"]
owner: "neskor"
estimate: "S"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T41 — Catch a direct change in the API file of the interface

A fix from the [second review of 2026-12-30](../_review/review-2026-12-30-2.md).

## Findings to fix

- **R37.** The interface test misses a direct changing `fetch` added to `api.ts` itself, and `new Request(` in any file. None exists today. Evidence: `tests/skills/gateway-guard.test.cjs:31`, `:56`.

## Acceptance criteria

### AC-27 (US-05) — cross-context, work done directly in the studio

> **Given** the director made something for the film in the studio's own window, without the agent
> **When** the agent next looks at the film or is asked for work that follows from it
> **Then** a step that needs no approval, such as a saved scene, counts as finished by the result alone; for a step that needs approval, such as a storyboard or a take, the agent shows what it found and asks once whether the director approves it; after a yes the step is finished and nothing is made again, and until then it is not finished
>
> — `spec.md §5, AC-27, verbatim` · full text: [spec.md](../spec.md)

## Definition of Done

- [x] a second fetch in api.ts or a new Request anywhere in the interface fails a test
- [x] the new tests fail without the fix
- [x] the whole suite passes: `node --test tests/skills/*.test.cjs`
- [x] `node --check` passes for every changed script
