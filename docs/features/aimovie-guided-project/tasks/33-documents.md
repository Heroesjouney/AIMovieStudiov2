---
id: T33
title: "Bring the documents in line with the code"
layer: "docs"
deps: ["T26","T27","T31"]
blocks: ["T22"]
acs: ["AC-13","AC-20","AC-26"]
files_hint: ["docs/features/aimovie-guided-project/spec.md","docs/features/aimovie-guided-project/sad.md","docs/features/aimovie-guided-project/data-model.md","docs/features/aimovie-guided-project/contracts/cli.md","docs/features/aimovie-guided-project/contracts/api-sync-report.md","docs/features/aimovie-guided-project/adr/0005-refuse-studio-changes-past-the-gateway.md"]
owner: "neskor"
estimate: "S"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T33 — Bring the documents in line with the code

A fix from the [review of 2026-12-30](../_review/review-2026-12-30.md).

## Findings to fix

- **R23.** ADR-0005 overstates what the hook covers and counts two changing reads instead of three. Evidence: `adr/0005-refuse-studio-changes-past-the-gateway.md`, `backend/api/routes_audio.py:246-295`.
- **R24.** The guard is missing from `contracts/cli.md` (`gateway.required`, the header, the switch) and SAD §5 and §6. The spec still calls changing the studio a non-goal and says there is no new access boundary. Evidence: `spec.md:55`, `spec.md:315`, `contracts/cli.md:739`, `sad.md:122`.
- **R25.** OQ-1 to OQ-4 of the contract are open past their due point, and `sad.md:644` says a draft exports only the ready scenes, while the code refuses. OQ-4, early deletion of unused material, needs the owner's confirmation. Evidence: `contracts/api-sync-report.md:126-129`.

## Acceptance criteria

### AC-13 (US-05) — happy path, material that comes early

> **Given** the director hands over references, clips, a screenplay, or ideas before the step that uses them
> **When** the agent receives them
> **Then** they are accepted, not treated as jumping ahead: the agent saves them with the film, or offers to create the project first if there is none, without creating scenes, links, or generations from them yet, says at which step they will be used, and returns to the current step
>
> — `spec.md §5, AC-13, verbatim` · full text: [spec.md](../spec.md)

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

- [x] the guard is in the contract, the architecture, and the spec, and OQ-1 to OQ-4 are closed
- [x] the new tests fail without the fix
- [x] the whole suite passes: `node --test tests/skills/*.test.cjs`
- [x] `node --check` passes for every changed script
