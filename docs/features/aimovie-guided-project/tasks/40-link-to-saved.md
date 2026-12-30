---
id: T40
title: "Give the director a link to what was saved"
layer: "docs"
deps: ["T20"]
blocks: ["T22"]
acs: ["AC-21"]
files_hint: [".agents/skills/aimovie-cli/SKILL.md",".agents/skills/aimovie-guide/references/progress.md","tests/skills/instructions.test.cjs"]
owner: "neskor"
estimate: "S"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T40 — Give the director a link to what was saved

A fix from the [second review of 2026-12-30](../_review/review-2026-12-30-2.md).

## Findings to fix

- **R27.** No instruction tells the agent to give the director a link to what it saved. Add it for working files and for media, with an instruction test. Read, not run. Evidence: `aimovie-cli/SKILL.md:51`, `aimovie-guide/references/progress.md`, `spec.md:256`.

## Acceptance criteria

### AC-21 (US-09) — happy path, where files go

> **Given** the film's project exists
> **When** the agent makes a working file or receives a reference image
> **Then** the working file is kept in this film's folder and the reference image in this film's library in the studio; a clip or sound the director hands over goes to the film's media in the studio, and a screenplay to the film folder until its step; the agent gives the director a link to what it saved
>
> — `spec.md §5, AC-21, verbatim` · full text: [spec.md](../spec.md)

## Definition of Done

- [x] the instructions for working files and for media ask for the link, and a test checks it
- [x] the new tests fail without the fix
- [x] the whole suite passes: `node --test tests/skills/*.test.cjs`
- [x] `node --check` passes for every changed script
