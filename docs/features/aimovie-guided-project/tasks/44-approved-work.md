---
id: T44
title: "Validate the chosen models and keep proposed work pending"
layer: app
deps: ["T39", "T38"]
blocks: ["T22"]
acs: ["AC-08", "AC-09", "AC-26"]
files_hint: [".agents/skills/aimovie-guide/scripts/progress.cjs", ".agents/skills/aimovie-guide/scripts/journal.cjs", ".agents/skills/aimovie-cli/scripts/studio.cjs", "tests/skills/flow-decisions.test.cjs", "tests/skills/models-in-work.test.cjs", "tests/skills/recording.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T44 — Validate the chosen models and keep proposed work pending

R41, R49 from [the third review](../_review/review-2026-12-30-3.md#findings). Dependencies: T39, T38.

## Acceptance criteria

> ### AC-08 (US-04) — happy path, the film's models
>
> **Given** the director is at the plan step
> **When** the agent proposes the plan
> **Then** it includes one main image model and one main video model for this film, chosen by the director from those the studio supports, and says of each local model whether it is installed, confirmed, or neither, and of each cloud model that it costs money and sends material to a service; approving the plan records the choice for this film only, and no trial generation is made; the agent uses the main models unless the director names another one for a particular shot or image, which then applies only there and leaves the plan unchanged; before the film's first voice, music, or sound generation the agent asks which model to use, never relying on the studio's default, and records the answer for the film without a new plan approval
>
> > Note: [ADR-0004](./adr/0004-ask-director-for-models-instead-of-defaults.md) adds one case. When the main image model cannot do some work, such as a frame that needs reference images, the agent asks for a model, and the director may name it for the whole film. That adds a model for this kind of work without a new plan approval and does not change the main models.
>
> — [spec §5, AC-08](../spec.md)

> ### AC-09 (US-04) — error, the chosen model is not installed
>
> **Given** the director chose a local model that is not installed
> **When** the agent checks it
> **Then** for a starter model the agent offers the download under the existing consent rules, on its own and whether or not the other starter model is installed or confirmed, saying beforehand if it is not proven that this computer can run it; for any other model it explains what the director has to install; the plan can still be approved, and only the work that needs this model waits
>
> — [spec §5, AC-09](../spec.md)

> ### AC-26 (US-07) — cross-context, the approved plan changes
>
> **Given** the film has an approved plan and work on its scenes is under way
> **When** the director wants to add a scene or change the plan in another way, or the agent finds a scene in the studio that the plan does not contain
> **Then** the last approved plan stays in force and work on everything the change does not touch continues; the agent proposes the change and only what it touches waits for the director's approval; a scene outside the plan can be saved and edited, but its references, frames, and video wait until the director approves adding it, and it does not count as a planned scene for the finished film
>
> — [spec §5, AC-26](../spec.md)

## Definition of Done

- [ ] Use the live catalogue to validate proposed main models. Preserve supported uninstalled models. Work targeting a draft-only step waits for approval.
- [ ] Regression tests reproduce the reviewed behavior before the fix and pass after it.
