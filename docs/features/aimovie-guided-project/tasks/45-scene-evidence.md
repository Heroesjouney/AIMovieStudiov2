---
id: T45
title: "Keep scene completion evidence and report the next move"
layer: domain
deps: ["T44", "T35"]
blocks: ["T22"]
acs: ["AC-02", "AC-07", "AC-18", "AC-24"]
files_hint: [".agents/skills/aimovie-guide/scripts/flow.cjs", ".agents/skills/aimovie-guide/scripts/journal.cjs", ".agents/skills/aimovie-cli/scripts/studio.cjs", "tests/skills/films.test.cjs", "tests/skills/instructions.test.cjs", ".agents/skills/aimovie-guide/SKILL.md", ".agents/skills/aimovie-guide/references/progress.md", "docs/features/aimovie-guided-project/data-model.md"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T45 — Keep scene completion evidence and report the next move

R42, R47 from [the third review](../_review/review-2026-12-30-3.md#findings). Dependencies: T44, T35.

## Acceptance criteria

> ### AC-02 (US-01) — happy path, from step to step
>
> **Given** a flow step of the film has just been finished
> **When** the agent reports it
> **Then** the director hears what is finished, which step is next, and what is needed from them, and the agent continues with the skill that belongs to that step once the director agrees
>
> — [spec §5, AC-02](../spec.md)

> ### AC-07 (US-03) — cross-context, the studio has changed
>
> **Given** something that finished a flow step, such as a scene or a frame, has since been removed in the studio
> **When** the film is opened again
> **Then** that step no longer counts as finished, the agent says what is missing, and the flow returns to that step for the affected scene only
>
> — [spec §5, AC-07](../spec.md)

> ### AC-18 (US-07) — happy path, edits
>
> **Given** the film, or the scene concerned, is at some flow step
> **When** the director asks for a safe change to the work of this step or an earlier one, such as renaming a scene
> **Then** the agent makes it at once without a question about the flow; later work that depends on the change is marked for another look, as today, and still counts as finished for the order of the flow, which the agent mentions before later work; only a missing result (AC-07) makes a step unfinished again
>
> — [spec §5, AC-18](../spec.md)

> ### AC-24 (US-10) — error, misplaced files found
>
> **Given** the repository contains new files that version control shows as untracked and does not ignore, and that are images, video, sound, or text documents rather than program code
> **When** the agent opens the film or finishes a flow step
> **Then** it names them and offers to move them to the right film, and moves nothing until the director agrees, because they may belong to someone's work on the studio
>
> — [spec §5, AC-24](../spec.md)

## Definition of Done

- [x] Report missing approved shots and stale downstream work. Guide the director to the next step and perform the misplaced-file scan after journal decisions.
- [x] Regression tests reproduce the reviewed behavior before the fix and pass after it.
