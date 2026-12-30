---
id: T26
title: "Use one rule for the edit and the export"
layer: "ports"
deps: ["T25"]
blocks: ["T29","T33","T22"]
acs: ["AC-11","AC-20","AC-26"]
files_hint: [".agents/skills/aimovie-cli/scripts/studio.cjs",".agents/skills/aimovie-guide/scripts/flow.cjs","tests/skills/export-scenes.test.cjs","tests/skills/order-check.test.cjs","docs/features/aimovie-guided-project/contracts/cli.md"]
owner: "neskor"
estimate: "S"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T26 — Use one rule for the edit and the export

A fix from the [review of 2026-12-30](../_review/review-2026-12-30.md).

## Findings to fix

- **R9.** After skipping only the video step, a scene with an unapproved storyboard counts as ready for export, but adding its frame to the edit is refused for step 8. The documents conflict too. One rule is needed. Evidence: `flow.cjs:250-264`, `spec.md:35`, `contracts/cli.md:599`, `editor.md:35`.
- **R10.** A clip of ready material can be added to the edit while its scene is not ready, because its shot is not recognized. Pass the journal's shots to `clipShot`. Evidence: `studio.cjs:675`.
- **R11.** The finished film may contain an unfinished scene outside the plan, which a draft refuses. Refuse it and add the case to the contract. Evidence: `studio.cjs:2777`.

## Acceptance criteria

### AC-11 (US-05) — domain invariant, no jumping ahead

> **Given** the studio check on this computer, or an earlier flow step of the film or of the scene concerned, is neither finished nor skipped
> **When** the director asks for work that belongs to a later step, such as a video before there is a plan
> **Then** the work does not start, even if it is free and even if the agent tries to start it, and nothing in the film changes; the agent says where the film is and what is missing, and offers the missing step
>
> — `spec.md §5, AC-11, verbatim` · full text: [spec.md](../spec.md)

### AC-20 (US-08) — error, finished film with unfinished scenes

> **Given** at least one planned scene has a video step that is neither finished nor skipped
> **When** the director asks for the finished film
> **Then** the agent names the unfinished scenes and offers to complete them, to skip only their video step, to leave them out of the finished film, or to export a draft that is clearly called a draft; a scene whose video step is skipped stays in the film with what it has, such as its frames, while leaving a scene out changes the plan with the director's words and deletes nothing in the studio; a draft contains only the scenes whose video step is finished or skipped and that have something to show, and the agent names the scenes left out; with no such scene nothing is exported and the agent says what is missing; a draft does not finish the last flow step and skips nothing
>
> — `spec.md §5, AC-20, verbatim` · full text: [spec.md](../spec.md)

### AC-26 (US-07) — cross-context, the approved plan changes

> **Given** the film has an approved plan and work on its scenes is under way
> **When** the director wants to add a scene or change the plan in another way, or the agent finds a scene in the studio that the plan does not contain
> **Then** the last approved plan stays in force and work on everything the change does not touch continues; the agent proposes the change and only what it touches waits for the director's approval; a scene outside the plan can be saved and edited, but its references, frames, and video wait until the director approves adding it, and it does not count as a planned scene for the finished film
>
> — `spec.md §5, AC-26, verbatim` · full text: [spec.md](../spec.md)

## Definition of Done

- [x] a settled video step alone opens the edit for a scene, the same rule covers ready material, and a finished film never holds an unready scene
- [x] the new tests fail without the fix
- [x] the whole suite passes: `node --test tests/skills/*.test.cjs`
- [x] `node --check` passes for every changed script
