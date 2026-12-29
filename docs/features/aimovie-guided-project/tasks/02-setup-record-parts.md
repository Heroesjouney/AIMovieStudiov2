---
id: T2
title: "Store the studio check, confirmed models, and left files in the setup record"
layer: "infra"
deps: []
blocks: ["T6", "T7", "T9", "T11"]
acs: ["AC-05", "AC-10"]
files_hint: [".agents/skills/aimovie-start/scripts/setup-rules.cjs", "tests/skills/helpers/setup-records.cjs", "tests/skills/setup-record.test.cjs"]
owner: "neskor"
estimate: "S"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T2 — Store the studio check, confirmed models, and left files in the setup record

## Place in the sequence

- **Blocked by:** nothing · **Blocks:** T6 — List supported models with their abilities and whether they are installed; T7 — Run the studio check once and record that it passed or was skipped; T9 — Approve the idea, a plan with scenes and models, and extra models; T11 — Keep a film's working files in its folder and find misplaced ones · **Wave:** 1, because it depends on nothing.
- **Lane:** shares `setup-rules.cjs` with T7, T8 — serialized with them.

## Why (user story)

> **As a** director
> **I want** one general check that the studio works, at the first launch only
> **So that** later launches take me straight to my film
>
> — `spec.md §4, US-02, verbatim` · full text: [spec.md](../spec.md)

This task gives the setup record a place to remember that the check is behind, which models have worked here, and which files to leave alone.

## Inlined context

> - **What belongs to the computer lives in the existing setup record.** The studio check, its skip, the models confirmed here, and the files the person decided to leave in the repository are added to `AIMovieProgress/setup.json`. First-setup ADR-0003 already chose this place, and its old confirmations count for AC-10.
>
> — `sad.md §4, What belongs to the computer, verbatim` · full text: [sad.md](../sad.md)

> | Concept | Convention | Where defined |
> |---|---|---|
> | Journal and record writes | Lock, write a temporary file, replace the file | skills-polish ADR-0002, first-setup ADR-0003 |
> | Compatibility | New parts of the journal and the setup record are optional; older files are read as they are | skills-polish ADR-0002 |
>
> — `sad.md §8, Journal and record writes, Compatibility, abridged` · full text: [sad.md](../sad.md)

> The journal lock and the setup lock are never held together.
>
> — `data-model.md §Write protection, locks, abridged` · full text: [data-model.md](../data-model.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

JSON files only, no SQL migration.

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `passedAt` | string | at least one of the two | First time that the studio and the engine both answered |
| `skip` | object `{at, words}` | at least one of the two | Covers every film on this computer |

- Absent means that the check runs at the next launch. This also holds when the old setup was finished or declined, and when a check found a problem that was neither fixed nor skipped.
- Neither field is ever removed. A repeated check that finds a problem reports it and changes nothing here.
- The report (memory, disk space, installed models) is not stored, because it would go out of date.

— `data-model.md §studioCheck, verbatim` · full text: [data-model.md](../data-model.md)

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `modelId` | string | required, unique | |
| `at` | string | required | First saved result |
| `operation` | string | required | Studio operation that made it |

- Written after the result is recorded in the journal, and only if the model ran on an engine on this computer.
- Never removed: the glossary defines a confirmed model by what it has already produced. Whether its files are installed is a separate fact, read each time.
- No film name or key is kept here.

— `data-model.md §confirmedModels[], verbatim` · full text: [data-model.md](../data-model.md)

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `path` | string | required, unique; relative to the repository, with `/` | A misplaced file the person decided to leave |
| `at`, `words` | string | required | |

— `data-model.md §leftFiles[], verbatim` · full text: [data-model.md](../data-model.md)

`startedAt`, `completedAt`, `launchChoice`, `refusals`, `testProject`, `models.*.test`, and offers and consents of the kinds `test` and `deletion`. They stay valid and are kept when saving. `models` with the keys `image` and `video` stays required, so older tools can still read the file. `testProject` is still read, to keep that project off the film list.

— `data-model.md §Parts no longer written, abridged` · full text: [data-model.md](../data-model.md)

| Value | Rule |
|---|---|
| Confirmed model | In `confirmedModels`; or in an old `models.*.confirmation`; or in an old test that succeeded; or a completed row with this `modelId` in any journal's `generations` |

— `data-model.md §Derived values, Confirmed model, abridged` · full text: [data-model.md](../data-model.md)

## API contract

Internal — no API surface.

## Acceptance criteria

### AC-05 (US-02) — domain invariant, checked once

> **Given** the studio check has passed or the director skipped it
> **When** the studio is opened again
> **Then** the check does not run again and is not offered; it runs again only when the director asks for it; if the check found a problem and the director neither fixed nor skipped it, the next launch repeats the check and the choice from AC-04; a generation engine that stops answering later is reported at the moment it is needed
>
> — `spec.md §5, AC-05, verbatim` · full text: [spec.md](../spec.md)

### AC-10 (US-04) — cross-context, the first real result

> **Given** a film's local model has not yet produced anything on this computer
> **When** it is first used for a real frame or take
> **Then** the agent says beforehand that this is its first use; a saved result makes the model confirmed for every film on this computer, and a saved result from an earlier film or from the previous version's setup test counts too; after a failure the agent names the cause if it is known and offers to try again or to choose another model for the film, which changes the plan and needs the director's approval
>
> — `spec.md §5, AC-10, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [x] `setup-rules.cjs`: validate the three optional parts
- [x] `setup-rules.cjs`: functions that set `passedAt` once, set the skip once, add a confirmed model, and add left files
- [x] `setup-rules.cjs`: `confirmedHere(record, generations)` that also reads the old confirmations, old successful tests, and rows of the journals given to it as data
- [x] `helpers/setup-records.cjs`: records of the previous version (finished, declined, confirmation removed) and new ones (passed, skipped)

## Edge cases

| Case | Behaviour |
|---|---|
| The old setup was finished or declined | `studioCheck` is absent, so the check is still needed |
| The check passes after it was skipped | Both fields are kept |
| A model is confirmed twice | The first entry stays |
| An old confirmation was later removed | The model still counts if an old test succeeded or a journal has its completed row |

## Definition of Done

- [x] `node --test tests/skills/setup-record.test.cjs` passes, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [x] old records still validate and keep every field after a save
- [x] each of the four sources of a confirmed model has its own case
- [x] no function here reads a journal or opens a network connection by itself
- [x] `node --check` passes for every changed script (the repository has no linter for them)
- [x] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
