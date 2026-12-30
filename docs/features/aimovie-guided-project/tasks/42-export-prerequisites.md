---
id: T42
title: "Enforce export prerequisites and count picture coverage"
layer: ports
deps: ["T37"]
blocks: ["T22"]
acs: ["AC-04", "AC-11", "AC-20"]
files_hint: [".agents/skills/aimovie-guide/scripts/flow.cjs", ".agents/skills/aimovie-cli/scripts/studio.cjs", "tests/skills/export-scenes.test.cjs", "tests/skills/order-check.test.cjs", "tests/skills/jobs.test.cjs", "tests/skills/recording.test.cjs", "docs/features/aimovie-guided-project/contracts/cli.md"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "in_progress"
step: "GATE"
---

# T42 — Enforce export prerequisites and count picture coverage

R38, R39, R45 from [the third review](../_review/review-2026-12-30-3.md#findings). Dependencies: T37.

## Acceptance criteria

> ### AC-04 (US-02) — error, something does not work
>
> **Given** the generation engine is missing or does not answer
> **When** the studio check reports it
> **Then** the agent says what is wrong and how to fix it, and offers a choice: fix it now, or skip this step and go on to the film, knowing that local images and video will wait until it is fixed; until the check has passed or the director has skipped it, work of step 3 and later waits for every film on this computer, while looking at films and asking questions stay possible
>
> — [spec §5, AC-04](../spec.md)

> ### AC-11 (US-05) — domain invariant, no jumping ahead
>
> **Given** the studio check on this computer, or an earlier flow step of the film or of the scene concerned, is neither finished nor skipped
> **When** the director asks for work that belongs to a later step, such as a video before there is a plan
> **Then** the work does not start, even if it is free and even if the agent tries to start it, and nothing in the film changes; the agent says where the film is and what is missing, and offers the missing step
>
> — [spec §5, AC-11](../spec.md)

> ### AC-20 (US-08) — error, finished film with unfinished scenes
>
> **Given** at least one planned scene has a video step that is neither finished nor skipped
> **When** the director asks for the finished film
> **Then** the agent names the unfinished scenes and offers to complete them, to skip only their video step, to leave them out of the finished film, or to export a draft that is clearly called a draft; a scene whose video step is skipped stays in the film with what it has, such as its frames, while leaving a scene out changes the plan with the director's words and deletes nothing in the studio; a draft contains only the scenes whose video step is finished or skipped and that have something to show, and the agent names the scenes left out; with no such scene nothing is exported and the agent says what is missing; a draft does not finish the last flow step and skips nothing
>
> — [spec §5, AC-20](../spec.md)

## Definition of Done

- [ ] All writing export modes wait for film prerequisites. Step 10 shared work needs a saved scene. An audio-only clip never counts as a scene shown in a draft.
- [ ] Regression tests reproduce the reviewed behavior before the fix and pass after it.
