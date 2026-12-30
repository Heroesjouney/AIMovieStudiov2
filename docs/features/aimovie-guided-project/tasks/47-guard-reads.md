---
id: T47
title: "Keep harmless reads working and test registered routes"
layer: infra
deps: ["T31", "T41"]
blocks: ["T22"]
acs: ["AC-11", "AC-27"]
files_hint: [".agents/hooks/studio-gateway.cjs", "tests/skills/gateway-guard.test.cjs", "backend/tests/test_gateway_guard.py", "docs/features/aimovie-guided-project/adr/0005-refuse-studio-changes-past-the-gateway.md"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T47 — Keep harmless reads working and test registered routes

R43, R44 from [the third review](../_review/review-2026-12-30-3.md#findings). Dependencies: T31, T41.

## Acceptance criteria

> ### AC-11 (US-05) — domain invariant, no jumping ahead
>
> **Given** the studio check on this computer, or an earlier flow step of the film or of the scene concerned, is neither finished nor skipped
> **When** the director asks for work that belongs to a later step, such as a video before there is a plan
> **Then** the work does not start, even if it is free and even if the agent tries to start it, and nothing in the film changes; the agent says where the film is and what is missing, and offers the missing step
>
> — [spec §5, AC-11](../spec.md)

> ### AC-27 (US-05) — cross-context, work done directly in the studio
>
> **Given** the director made something for the film in the studio's own window, without the agent
> **When** the agent next looks at the film or is asked for work that follows from it
> **Then** a step that needs no approval, such as a saved scene, counts as finished by the result alone; for a step that needs approval, such as a storyboard or a take, the agent shows what it found and asks once whether the director approves it; after a yes the step is finished and nothing is made again, and until then it is not finished
>
> — [spec §5, AC-27](../spec.md)

## Definition of Done

- [x] Classify benign shell commands separately, allow FFmpeg to read stored attachments, and test the middleware against registered routes while checking canonical schema drift.
- [x] Regression tests reproduce the reviewed behavior before the fix and pass after it.
