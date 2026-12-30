---
id: T43
title: "Keep output paths and media links tied to the film"
layer: ports
deps: ["T42", "T40"]
blocks: ["T22"]
acs: ["AC-21", "AC-23"]
files_hint: [".agents/skills/aimovie-guide/scripts/files.cjs", ".agents/skills/aimovie-cli/scripts/studio.cjs", "tests/skills/export-scenes.test.cjs", "tests/skills/instructions.test.cjs", ".agents/skills/aimovie-cli/SKILL.md", ".agents/skills/aimovie-guide/references/progress.md"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T43 — Keep output paths and media links tied to the film

R40, R46 from [the third review](../_review/review-2026-12-30-3.md#findings). Dependencies: T42, T40.

## Acceptance criteria

> ### AC-21 (US-09) — happy path, where files go
>
> **Given** the film's project exists
> **When** the agent makes a working file or receives a reference image
> **Then** the working file is kept in this film's folder and the reference image in this film's library in the studio; a clip or sound the director hands over goes to the film's media in the studio, and a screenplay to the film folder until its step; the agent gives the director a link to what it saved
>
> — [spec §5, AC-21](../spec.md)

> ### AC-23 (US-10) — domain invariant, nothing in the repository
>
> **Given** the agent is about to save something for a film
> **When** the place is one that the repository would track
> **Then** the agent does not save it there and uses the film's own place instead; it never hides a misplaced file by changing what the repository ignores, and never includes a film's file in a commit
>
> — [spec §5, AC-23](../spec.md)

## Definition of Done

- [x] Apply the film folder destination policy before writing exports or downloads. Give directors links to the saved items.
- [x] Regression tests reproduce the reviewed behavior before the fix and pass after it.
