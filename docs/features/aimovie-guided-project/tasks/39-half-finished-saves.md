---
id: T39
title: "Leave no trap for a retry after a half-finished save"
layer: "ports"
deps: ["T37"]
blocks: ["T22"]
acs: ["AC-07","AC-21","AC-26"]
files_hint: [".agents/skills/aimovie-cli/scripts/studio.cjs","tests/skills/order-check.test.cjs","tests/skills/match.test.cjs"]
owner: "neskor"
estimate: "S"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T39 — Leave no trap for a retry after a half-finished save

A fix from the [second review of 2026-12-30](../_review/review-2026-12-30-2.md).

## Findings to fix

- **R33.** If the last request of storing a library image fails, an empty library item stays and is not named, and a retry makes a second one. Remove the new item or report its ID. Evidence: `studio.cjs:1759-1769`.
- **R34.** A finished screenplay import is reported as `journal.stale_revision` if another session writes the journal meanwhile, so a retry duplicates the scenes. Retry the match, or return the result without links. Evidence: `studio.cjs:814-824`.

## Acceptance criteria

### AC-07 (US-03) — cross-context, the studio has changed

> **Given** something that finished a flow step, such as a scene or a frame, has since been removed in the studio
> **When** the film is opened again
> **Then** that step no longer counts as finished, the agent says what is missing, and the flow returns to that step for the affected scene only
>
> — `spec.md §5, AC-07, verbatim` · full text: [spec.md](../spec.md)

### AC-21 (US-09) — happy path, where files go

> **Given** the film's project exists
> **When** the agent makes a working file or receives a reference image
> **Then** the working file is kept in this film's folder and the reference image in this film's library in the studio; a clip or sound the director hands over goes to the film's media in the studio, and a screenplay to the film folder until its step; the agent gives the director a link to what it saved
>
> — `spec.md §5, AC-21, verbatim` · full text: [spec.md](../spec.md)

### AC-26 (US-07) — cross-context, the approved plan changes

> **Given** the film has an approved plan and work on its scenes is under way
> **When** the director wants to add a scene or change the plan in another way, or the agent finds a scene in the studio that the plan does not contain
> **Then** the last approved plan stays in force and work on everything the change does not touch continues; the agent proposes the change and only what it touches waits for the director's approval; a scene outside the plan can be saved and edited, but its references, frames, and video wait until the director approves adding it, and it does not count as a planned scene for the finished film
>
> — `spec.md §5, AC-26, verbatim` · full text: [spec.md](../spec.md)

## Definition of Done

- [x] a failed library save leaves no empty item, and a finished import never looks like a failure
- [x] the new tests fail without the fix
- [x] the whole suite passes: `node --test tests/skills/*.test.cjs`
- [x] `node --check` passes for every changed script
