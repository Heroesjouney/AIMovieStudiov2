---
id: T38
title: "Use an engine that asks for the token"
layer: "infra"
deps: ["T28"]
blocks: ["T22"]
acs: ["AC-08","AC-10"]
files_hint: [".agents/skills/aimovie-start/scripts/engine.cjs","tests/skills/setup-engine.test.cjs","tests/skills/models-in-work.test.cjs"]
owner: "neskor"
estimate: "S"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T38 — Use an engine that asks for the token

A fix from the [second review of 2026-12-30](../_review/review-2026-12-30-2.md).

## Findings to fix

- **R32.** An engine that requires the studio's token passes the studio check, but every local generation is refused with `engine.not_responding`, because the gateway never identifies the program and so never sends the token. Evidence: `studio.cjs:1960`, `engine.cjs:393-395`.

## Acceptance criteria

### AC-08 (US-04) — happy path, the film's models

> **Given** the director is at the plan step
> **When** the agent proposes the plan
> **Then** it includes one main image model and one main video model for this film, chosen by the director from those the studio supports, and says of each local model whether it is installed, confirmed, or neither, and of each cloud model that it costs money and sends material to a service; approving the plan records the choice for this film only, and no trial generation is made; the agent uses the main models unless the director names another one for a particular shot or image, which then applies only there and leaves the plan unchanged; before the film's first voice, music, or sound generation the agent asks which model to use, never relying on the studio's default, and records the answer for the film without a new plan approval
> 
> > Note: [ADR-0004](./adr/0004-ask-director-for-models-instead-of-defaults.md) adds one case. When the main image model cannot do some work, such as a frame that needs reference images, the agent asks for a model, and the director may name it for the whole film. That adds a model for this kind of work without a new plan approval and does not change the main models.
>
> — `spec.md §5, AC-08, verbatim` · full text: [spec.md](../spec.md)

### AC-10 (US-04) — cross-context, the first real result

> **Given** a film's local model has not yet produced anything on this computer
> **When** it is first used for a real frame or take
> **Then** the agent says beforehand that this is its first use; a saved result makes the model confirmed for every film on this computer, and a saved result from an earlier film or from the previous version's setup test counts too; after a failure the agent names the cause if it is known and offers to try again or to choose another model for the film, which changes the plan and needs the director's approval
>
> — `spec.md §5, AC-10, verbatim` · full text: [spec.md](../spec.md)

## Definition of Done

- [x] local work runs on an engine with a token, and the token is never sent to a program that was not identified
- [x] the new tests fail without the fix
- [x] the whole suite passes: `node --test tests/skills/*.test.cjs`
- [x] `node --check` passes for every changed script
