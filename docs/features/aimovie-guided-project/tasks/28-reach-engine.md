---
id: T28
title: "Reach the engine from Docker and on a slow computer"
layer: "infra"
deps: ["T17"]
blocks: ["T29","T22"]
acs: ["AC-03","AC-04","AC-08","AC-10"]
files_hint: [".agents/skills/aimovie-start/scripts/engine.cjs",".agents/skills/aimovie-cli/scripts/policy.cjs",".agents/skills/aimovie-cli/scripts/studio.cjs","tests/skills/setup-engine.test.cjs","tests/skills/models-in-work.test.cjs"]
owner: "neskor"
estimate: "S"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T28 — Reach the engine from Docker and on a slow computer

A fix from the [review of 2026-12-30](../_review/review-2026-12-30.md).

## Findings to fix

- **R4.** With the studio in Docker, the gateway asks `host.docker.internal` from the host, so local generation is refused with `engine.not_responding` after a passed check, and a result never confirms a model. Map the address as `setup.cjs` does. Evidence: `studio.cjs:1943`, `engine.cjs:349`, `policy.cjs:134`. Simulated, not run in Docker.
- **R14.** On a slow Windows computer, identifying the program can use up the time of the check, so a running engine is reported as not answering. Ask the engine first. Evidence: `engine.cjs:364`, `setup.cjs:213`. Simulated.

## Acceptance criteria

### AC-03 (US-02) — happy path, studio check

> **Given** the studio check is running on Windows, macOS, or Linux
> **When** it finishes
> **Then** the director learns whether the studio and the generation engine answer, which models are installed, what graphics memory there is, and how much disk space is free, with anything that could not be found out called unknown; nothing has been generated, downloaded, or changed, and no model is called confirmed because of this check
>
> — `spec.md §5, AC-03, verbatim` · full text: [spec.md](../spec.md)

### AC-04 (US-02) — error, something does not work

> **Given** the generation engine is missing or does not answer
> **When** the studio check reports it
> **Then** the agent says what is wrong and how to fix it, and offers a choice: fix it now, or skip this step and go on to the film, knowing that local images and video will wait until it is fixed; until the check has passed or the director has skipped it, work of step 3 and later waits for every film on this computer, while looking at films and asking questions stay possible
>
> — `spec.md §5, AC-04, verbatim` · full text: [spec.md](../spec.md)

### AC-08 (US-04) — happy path, the film's models

> **Given** the director is at the plan step
> **When** the agent proposes the plan
> **Then** it includes one main image model and one main video model for this film, chosen by the director from those the studio supports, and says of each local model whether it is installed, confirmed, or neither, and of each cloud model that it costs money and sends material to a service; approving the plan records the choice for this film only, and no trial generation is made; the agent uses the main models unless the director names another one for a particular shot or image, which then applies only there and leaves the plan unchanged; before the film's first voice, music, or sound generation the agent asks which model to use, never relying on the studio's default, and records the answer for the film without a new plan approval
>
> — `spec.md §5, AC-08, verbatim` · full text: [spec.md](../spec.md)

### AC-10 (US-04) — cross-context, the first real result

> **Given** a film's local model has not yet produced anything on this computer
> **When** it is first used for a real frame or take
> **Then** the agent says beforehand that this is its first use; a saved result makes the model confirmed for every film on this computer, and a saved result from an earlier film or from the previous version's setup test counts too; after a failure the agent names the cause if it is known and offers to try again or to choose another model for the film, which changes the plan and needs the director's approval
>
> — `spec.md §5, AC-10, verbatim` · full text: [spec.md](../spec.md)

## Definition of Done

- [x] local work runs and confirms its model when the studio is in Docker, and slow identification never hides an engine that answers
- [x] the new tests fail without the fix
- [x] the whole suite passes: `node --test tests/skills/*.test.cjs`
- [x] `node --check` passes for every changed script
