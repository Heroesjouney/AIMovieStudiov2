---
id: T21
title: "Prove the order, the clean repository, and the speed on whole films"
layer: "tests"
deps: ["T8", "T11", "T16", "T17", "T18"]
blocks: ["T22"]
acs: ["AC-11", "AC-12", "AC-23"]
files_hint: ["tests/skills/whole-film.test.cjs", "tests/skills/order-all-operations.test.cjs", "tests/skills/helpers/film.cjs", "tests/skills/helpers/repository.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T21 — Prove the order, the clean repository, and the speed on whole films

## Place in the sequence

- **Blocked by:** T8 — Offer each starter model alone and remove the test generations; T11 — Keep a film's working files in its folder and find misplaced ones; T16 — Bring a film started earlier into the flow; T17 — Use only models the director chose, and confirm them by real results; T18 — Export the finished film or a draft by the state of its scenes · **Blocks:** T22 — Run the flow live on Windows and record what happened · **Wave:** 8, because it needs the results of T8, T11, T16, T17, T18.
- **Lane:** shares `repository.cjs` with T11; `film.cjs` with T12, T14 — serialized with them.

## Why (user story)

> **As a** director
> **I want** the agent to hold back work that jumps ahead and tell me what is missing
> **So that** I do not end up with results that have no film, plan, or preparation behind them
>
> — `spec.md §4, US-05, verbatim` · full text: [spec.md](../spec.md)

> **As a** maintainer
> **I want** no film's files to appear in the repository
> **So that** the studio stays a product and nobody's work is published by accident
>
> — `spec.md §4, US-10, verbatim` · full text: [spec.md](../spec.md)

This task checks the quality goals on the commands together, as an agent would run them.

## Inlined context

> **QG-1. Order**
>
> - **When:** any operation that creates or changes film work is asked for while an earlier step is neither finished nor skipped.
> - **Then:** 100% of the studio operations that create or change film work are assigned to a flow step by what the result is for, and each is refused when it jumps ahead, except storing material the director handed over (AC-13) and exporting a draft once at least one scene is ready for it (AC-20).
> - **How verify:** an automated test goes through the full list of operations from the studio's schema. For each one it checks the assigned step and one refused request, after which the fake studio must have received no change.
>
> **QG-2. Clean repository**
>
> - **When:** a film goes from first launch to export with simulated services.
> - **Then:** 0 new files visible to version control after the run.
> - **How verify:** an automated comparison of `git status` before and after, in a temporary git repository.
>
> **QG-3. Continuity**
>
> - **When:** a film is opened, whether it was started now or with the previous version.
> - **Then:** 100% of journals saved by the previous version open without loss, and the current step is found in ≤ 5 s for a film with 100 shots, with the studio running.
> - **How verify:** an automated test with saved samples of the previous version, and a timed automated test with a fake studio that holds 100 shots.
>
> **QG-4. Studio check**
>
> - **When:** the check runs on Windows, macOS, or Linux, with the generation engine running or stopped.
> - **Then:** it takes ≤ 60 s, makes 0 generations, 0 downloads, and 0 changed settings, and gives the same kinds of answers on 3 systems.
> - **How verify:** a timed automated test and automated tests with simulated systems, plus 1 live run on Windows. The fake studio and engine fail the test if they receive anything but reads.
>
> — `sad.md §10, Quality requirements, verbatim` · full text: [sad.md](../sad.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

No DB changes.

## API contract

| Situation | Commands |
|---|---|
| First launch | `setup.cjs status` → open the studio → `setup.cjs check` → `films` → `project` |
| Idea and plan | `approve-idea` → `models` → `draft` → `approve` |
| Request that jumps ahead | `flow.step_missing` → do the missing step, or `skip` → same command again |
| Finished film | `export check` → settle or leave out scenes → `accept-losses` if needed → `export film` |

— `contracts/cli.md §8, Common sequences, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

## Acceptance criteria

### AC-11 (US-05) — domain invariant, no jumping ahead

> **Given** the studio check on this computer, or an earlier flow step of the film or of the scene concerned, is neither finished nor skipped
> **When** the director asks for work that belongs to a later step, such as a video before there is a plan
> **Then** the work does not start, even if it is free and even if the agent tries to start it, and nothing in the film changes; the agent says where the film is and what is missing, and offers the missing step
>
> — `spec.md §5, AC-11, verbatim` · full text: [spec.md](../spec.md)

### AC-12 (US-05) — domain invariant, no work without a film

> **Given** there is no project for the film yet
> **When** the director asks for a scene, image, video, sound, or trial of any kind
> **Then** the agent offers to create the project first and makes nothing before it exists; this step cannot be skipped
>
> — `spec.md §5, AC-12, verbatim` · full text: [spec.md](../spec.md)

### AC-23 (US-10) — domain invariant, nothing in the repository

> **Given** the agent is about to save something for a film
> **When** the place is one that the repository would track
> **Then** the agent does not save it there and uses the film's own place instead; it never hides a misplaced file by changing what the repository ignores, and never includes a film's file in a commit
>
> — `spec.md §5, AC-23, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [x] `order-all-operations.test.cjs`: take every operation from the studio's schema; check its step and one refused request through the real command
- [x] `whole-film.test.cjs`: from the first launch to a verified export with a fake studio and engine, in a temporary git repository
- [x] `whole-film.test.cjs`: a second film with a skipped plan, and one started with the previous version
- [x] Compare `git status` before and after
- [x] Time the review of a film with 100 shots, and the check with the engine running and stopped

## Edge cases

| Case | Behaviour |
|---|---|
| A new operation appears in the schema | The test fails until it has a step |
| Windows paths and line endings | The tests do not depend on them |
| A slow computer | Only the limits from the spec are checked, never tighter ones |

## Definition of Done

- [x] `node --test tests/skills/whole-film.test.cjs` and `node --test tests/skills/order-all-operations.test.cjs` pass, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [x] QG-1 to QG-4 each have a named test here or in an earlier task
- [x] the run covers at least one skip, one draft, and one finished film
- [x] no test needs a real studio, engine, or network
- [x] `node --check` passes for every changed script (the repository has no linter for them)
- [x] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
