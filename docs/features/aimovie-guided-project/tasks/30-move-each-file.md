---
id: T30
title: "Move each misplaced file on its own"
layer: "app"
deps: ["T11"]
blocks: ["T22"]
acs: ["AC-24"]
files_hint: [".agents/skills/aimovie-guide/scripts/files.cjs","tests/skills/film-files.test.cjs","docs/features/aimovie-guided-project/contracts/cli.md"]
owner: "neskor"
estimate: "S"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T30 — Move each misplaced file on its own

A fix from the [review of 2026-12-30](../_review/review-2026-12-30.md).

## Findings to fix

- **R12.** `files move` stops at the first file it cannot read or remove and does not say what was already moved. Without git it calls files `not_misplaced`. No file is lost. Handle errors per file. Evidence: `files.cjs:252-283`.

## Acceptance criteria

### AC-24 (US-10) — error, misplaced files found

> **Given** the repository contains new files that version control shows as untracked and does not ignore, and that are images, video, sound, or text documents rather than program code
> **When** the agent opens the film or finishes a flow step
> **Then** it names them and offers to move them to the right film, and moves nothing until the director agrees, because they may belong to someone's work on the studio
>
> — `spec.md §5, AC-24, verbatim` · full text: [spec.md](../spec.md)

## Definition of Done

- [x] one file that cannot be moved neither stops the others nor hides what was moved, and a half-finished move can be completed
- [x] the new tests fail without the fix
- [x] the whole suite passes: `node --test tests/skills/*.test.cjs`
- [x] `node --check` passes for every changed script
