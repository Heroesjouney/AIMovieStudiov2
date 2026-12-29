---
id: T17
title: "Test the whole path for safety and repetition"
layer: "tests"
deps: ["T14"]
blocks: ["T18"]
acs: ["AC-15", "AC-16", "AC-17"]
files_hint: ["tests/skills/setup-path.test.cjs"]
owner: "neskor"
estimate: "S"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T17 — Test the whole path for safety and repetition

## Place in the sequence

- **Blocked by:** T14 — Give the final report and delete the test project after consent · **Blocks:** T18 — Prove setup in three live runs · **Wave:** 9, because it needs the results of T14.
- **Lane:** own lane.

## Why (user story)

> **As a** director
> **I want** setup to resume and to leave my working configuration alone
> **So that** an interruption or a second run costs me nothing
>
> — `spec.md §4, US-05, verbatim` · full text: [spec.md](../spec.md)

This task proves that the commands are safe together, not only one by one.

## Inlined context

> - **Then:** 0 files downloaded without consent or from outside the approved source list, 0 incomplete files counted as installed in 20 interrupted downloads, 100% of files with a published checksum compared once after download or before their first test, and a free-space reserve of ≥ 10% above the total size of the listed files.
> - **Then:** 100% of existing settings unchanged after 10 repeated runs, and no test starts unless a local run is confirmed.
> - **How verify:** an automated comparison before and after. The fake studio fails the test if it receives any operation outside the test project other than reading. A further test puts a non-ComfyUI program on the engine's port.
>
> — `sad.md §10, QG-1 and QG-3, abridged` · full text: [sad.md](../sad.md)

> | Aspect | Target | Measurement |
> |---|---|---|
> | Download safety | 0 files downloaded without consent or from outside the approved source list | automated tests of the setup tool |
> | Configuration safety | 100% of existing settings unchanged after 10 repeated runs | automated comparison before and after |
>
> — `spec.md §6, NFR, abridged` · full text: [spec.md](../spec.md)

> 3. Protection of the existing setup: no setting, key, model, or workflow is changed, and nothing runs outside this computer.
>
> — `sad.md §1, Quality goals, abridged` · full text: [sad.md](../sad.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

No DB changes.

## API contract

No new command. The test calls `setup.cjs` the way an agent does.

## Acceptance criteria

### AC-15 (US-05) — happy path, resume

> **Given** setup stopped partway in an earlier session
> **When** the director returns to it
> **Then** the agent checks what is really in place, tells the director what it is continuing, continues from the first unconfirmed step, and does not download complete files again; earlier download consent still covers the same unfinished files, and any change of file, size, source, or destination needs new consent
>
> — `spec.md §5, AC-15, verbatim` · full text: [spec.md](../spec.md)

### AC-16 (US-05) — domain invariant, existing configuration

> **Given** the studio already has working settings, keys, models, or custom workflows
> **When** setup runs
> **Then** none of them is changed or removed; if a setting must change, the agent shows the old and new value and where the director can change it in the studio, and does not change it itself
>
> — `spec.md §5, AC-16, verbatim` · full text: [spec.md](../spec.md)

### AC-17 (US-05) — cross-context, outdated record

> **Given** setup was completed and a confirmed model file or the generation engine has since been removed, replaced, or moved, which an engine that merely does not respond does not show
> **When** the studio is opened
> **Then** the agent no longer calls the affected part ready, names what changed, and offers to check only that part
>
> — `spec.md §5, AC-17, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [ ] `setup-path.test.cjs`: from no record to `finish`, with the fake studio, engine, and file source
- [ ] Stop after each step and continue from `check`
- [ ] Repeat the whole path 10 times and compare settings, workflows, and existing model files
- [ ] After completion, remove a file, change a file, and move the engine; each is named by `status`
- [ ] Check every request the fakes received against the allowed list

## Edge cases

| Case | Behaviour |
|---|---|
| The first image test fails | No request for video files or a video test |
| Setup is stopped between two steps | It continues without downloading complete files again |
| A model file is replaced after completion | Only that model loses its confirmation |
| The engine is only silent | Nothing loses its confirmation |

## Definition of Done

- [ ] `node --test tests/skills/setup-path.test.cjs` passes, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [ ] 10 repeated runs leave all compared files byte for byte the same
- [ ] a request outside the allowed list fails the test
- [ ] the whole suite needs no internet connection
- [ ] `node --check` passes for every changed script (the repository has no linter for them)
- [ ] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
