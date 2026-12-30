---
id: T29
title: "Give each command its true outcome"
layer: "ports"
deps: ["T26","T28"]
blocks: ["T22"]
acs: ["AC-01","AC-08","AC-12"]
files_hint: [".agents/skills/aimovie-cli/scripts/studio.cjs","tests/skills/models-in-work.test.cjs","tests/skills/project.test.cjs","tests/skills/match.test.cjs","docs/features/aimovie-guided-project/contracts/cli.md"]
owner: "neskor"
estimate: "S"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T29 — Give each command its true outcome

A fix from the [review of 2026-12-30](../_review/review-2026-12-30.md).

## Findings to fix

- **R5.** `--model` with a job that waits sends the generation, then fails on the status call with `input.invalid`, so an agent may start it again. `clip` and `shot` for a new shot fail at `create_shot`. Check the option once, against the operation that was typed. Evidence: `studio.cjs:1222`.
- **R6.** Every fully Cyrillic film name is compared as `untitled`, so it is refused if a project with that ID exists. A real duplicate gives `studio.request_failed` instead of `project.identity_conflict`. Let the studio decide and translate its 409. Evidence: `studio.cjs:562-571`, `backend/api/routes_projects.py:46-65`.
- **R15.** A damaged setup record is reported as `input.invalid`, not `record.damaged`. After a screenplay import, the result carries an outdated `revision`. Evidence: `studio.cjs:2884`, `studio.cjs:808`.

## Acceptance criteria

### AC-01 (US-01) — happy path, first launch

> **Given** the studio check has never run on this computer, even if the previous version's setup was finished or declined there
> **When** the director asks to open the studio
> **Then** the agent opens it, runs the studio check without asking first because the check changes nothing, reports the result in plain words, and offers to create the first film, or continues as in AC-06 or AC-25 if films already exist; when the director agrees, the agent continues with the planning skill in the same conversation without the director having to name it
>
> — `spec.md §5, AC-01, verbatim` · full text: [spec.md](../spec.md)

### AC-08 (US-04) — happy path, the film's models

> **Given** the director is at the plan step
> **When** the agent proposes the plan
> **Then** it includes one main image model and one main video model for this film, chosen by the director from those the studio supports, and says of each local model whether it is installed, confirmed, or neither, and of each cloud model that it costs money and sends material to a service; approving the plan records the choice for this film only, and no trial generation is made; the agent uses the main models unless the director names another one for a particular shot or image, which then applies only there and leaves the plan unchanged; before the film's first voice, music, or sound generation the agent asks which model to use, never relying on the studio's default, and records the answer for the film without a new plan approval
>
> — `spec.md §5, AC-08, verbatim` · full text: [spec.md](../spec.md)

### AC-12 (US-05) — domain invariant, no work without a film

> **Given** there is no project for the film yet
> **When** the director asks for a scene, image, video, sound, or trial of any kind
> **Then** the agent offers to create the project first and makes nothing before it exists; this step cannot be skipped
>
> — `spec.md §5, AC-12, verbatim` · full text: [spec.md](../spec.md)

## Definition of Done

- [x] a job with --model runs to its end, a Cyrillic film name is refused only by the studio, and errors and revisions are true
- [x] the new tests fail without the fix
- [x] the whole suite passes: `node --test tests/skills/*.test.cjs`
- [x] `node --check` passes for every changed script
