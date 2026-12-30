---
id: T46
title: "Show projects that exist or have journals"
layer: ports
deps: ["T36", "T45"]
blocks: ["T22"]
acs: ["AC-06", "AC-22"]
files_hint: [".agents/skills/aimovie-cli/scripts/studio.cjs", "tests/skills/films.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T46 — Show projects that exist or have journals

R48 from [the third review](../_review/review-2026-12-30-3.md#findings). Dependencies: T36, T45.

## Acceptance criteria

> ### AC-06 (US-03) — happy path, returning
>
> **Given** the studio check is behind and the director has at least one film
> **When** the director opens the studio or asks to continue
> **Then** the agent names the film, its current flow step, and what is needed next; once scenes are under way it names the scene last worked on with that scene's current flow step, and sums up the other scenes in one sentence; with several films it asks which one, and with none it offers to create one
>
> — [spec §5, AC-06](../spec.md)

> ### AC-22 (US-09) — cross-context, the project is deleted in the studio
>
> **Given** the director deleted the film's project in the studio
> **When** the agent next looks at the film
> **Then** the film folder with its journal and working files is still there, the agent says that the scenes and media are gone, and removes nothing from the film folder without consent; the film returns to the project step, and the agent offers to create a new project linked to the same journal and film folder, with the plan kept and the lost results shown as missing
>
> — [spec §5, AC-22](../spec.md)

## Definition of Done

- [ ] An empty folder created by a read is absent from the film list unless it has a journal. Keep legacy projects with saved work.
- [ ] Regression tests reproduce the reviewed behavior before the fix and pass after it.
