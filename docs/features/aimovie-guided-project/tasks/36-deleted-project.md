---
id: T36
title: "Recognize a film whose project was deleted"
layer: "ports"
deps: ["T34"]
blocks: ["T37","T22"]
acs: ["AC-06","AC-11","AC-22"]
files_hint: [".agents/skills/aimovie-cli/scripts/studio.cjs","tests/skills/helpers/fake-studio.cjs","tests/skills/project.test.cjs","docs/features/aimovie-guided-project/adr/0005-refuse-studio-changes-past-the-gateway.md","docs/features/aimovie-guided-project/contracts/cli.md"]
owner: "neskor"
estimate: "S"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T36 — Recognize a film whose project was deleted

A fix from the [second review of 2026-12-30](../_review/review-2026-12-30-2.md).

## Findings to fix

- **R29.** Work in a film whose project was deleted in the studio ends in `studio.request_failed` with HTTP 404, without the missing step or next move. Refuse with `flow.step_missing` and the need `project_gone`. Evidence: `studio.cjs:844-862`, `contracts/cli.md:62`.
- **R31.** The backend creates the project folder when scenes, shots, or assets are listed. One such read of a deleted film makes `project` refuse to create it again with `project.identity_conflict`, and the film appears twice in `films`. Handle this in the gateway, make the fake studio create the folder too, and name these reads in ADR-0005. Reproduced against a copy of the real backend. Evidence: `studio.cjs:2019`, `backend/api/routes_scenes.py:21-24`, `tests/skills/helpers/fake-studio.cjs:83`.

## Acceptance criteria

### AC-06 (US-03) — happy path, returning

> **Given** the studio check is behind and the director has at least one film
> **When** the director opens the studio or asks to continue
> **Then** the agent names the film, its current flow step, and what is needed next; once scenes are under way it names the scene last worked on with that scene's current flow step, and sums up the other scenes in one sentence; with several films it asks which one, and with none it offers to create one
>
> — `spec.md §5, AC-06, verbatim` · full text: [spec.md](../spec.md)

### AC-11 (US-05) — domain invariant, no jumping ahead

> **Given** the studio check on this computer, or an earlier flow step of the film or of the scene concerned, is neither finished nor skipped
> **When** the director asks for work that belongs to a later step, such as a video before there is a plan
> **Then** the work does not start, even if it is free and even if the agent tries to start it, and nothing in the film changes; the agent says where the film is and what is missing, and offers the missing step
>
> — `spec.md §5, AC-11, verbatim` · full text: [spec.md](../spec.md)

### AC-22 (US-09) — cross-context, the project is deleted in the studio

> **Given** the director deleted the film's project in the studio
> **When** the agent next looks at the film
> **Then** the film folder with its journal and working files is still there, the agent says that the scenes and media are gone, and removes nothing from the film folder without consent; the film returns to the project step, and the agent offers to create a new project linked to the same journal and film folder, with the plan kept and the lost results shown as missing
>
> — `spec.md §5, AC-22, verbatim` · full text: [spec.md](../spec.md)

## Definition of Done

- [x] work in such a film names step 3 and the next move, and a read never keeps the film from getting a new project
- [x] the new tests fail without the fix
- [x] the whole suite passes: `node --test tests/skills/*.test.cjs`
- [x] `node --check` passes for every changed script
