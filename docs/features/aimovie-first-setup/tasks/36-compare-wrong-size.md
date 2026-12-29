---
id: T36
title: "End the confirmation when compare finds a file of another size"
layer: "app"
deps: []
blocks: ["T43"]
acs: ["AC-10b", "AC-17"]
files_hint: [".agents/skills/aimovie-start/scripts/setup.cjs", "tests/skills/setup-compare.test.cjs"]
owner: "neskor"
estimate: "S"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T36 — End the confirmation when compare finds a file of another size

## Place in the sequence

- **Blocked by:** — · **Blocks:** T43 — Test the corrected path as a whole and update the architecture · **Wave:** 1, needs only finished tasks.
- **Lane:** shares files with T30, T31, T32, T33, T34, T35, T38, T39, T40 — serialized.

## Why (user story)

> **As a** director
> **I want** setup to resume and to leave my working configuration alone
> **So that** an interruption or a second run costs me nothing
>
> — `spec.md §4, US-05, verbatim` · full text: [spec.md](../spec.md)

This task keeps setup from calling a replaced file ready.

## Inlined context

> **S5.** `compare` reports a file of another size as a mismatch but keeps the model confirmed, so `finish` can say that setup is complete. Remove the confirmation in the same write.
>
> Evidence: Reproduced. `scripts/setup.cjs:541-543`
>
> — `_review/review-2026-12-29-2.md §Findings, S5, verbatim` · full text: [review](../_review/review-2026-12-29-2.md)

In the review, script paths are relative to `.agents/skills/aimovie-start/`, and line numbers refer to revision `ffe71a9`.

> Ends the confirmation of a model whose file differs. Only reads the files
>
> — `sad.md §5, Commands of the setup tool, abridged` · full text: [sad.md](../sad.md)

> a differing file ends the confirmation in the same write
>
> — `sad.md §6, Continue or repeat setup, abridged` · full text: [sad.md](../sad.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

> One entry for each starter file whose size matched and whose checksum question is settled.
>
> — `data-model.md §Entities: setup record, checked_file, abridged` · full text: [data-model.md](../data-model.md)

A file of another size therefore gets no `files` entry. Only the confirmation is removed, with `removal.reason` set to `file_changed`.

## API contract

> A mismatch is a result, not an error: the exit code is 0, and the file stays untouched.
>
> — `contracts/cli.md §5, compare, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

## Acceptance criteria

### AC-10b (US-03) — domain invariant, file that does not match

> **Given** a file with a starter file's name is already in place, setup did not download it, and its size or published checksum differs from the approved source list
> **When** the agent reports the check, prepares a download, or compares the checksum before the first test
> **Then** the file is shown as present but not matching, is never overwritten, moved, or used for a test, and the agent explains that the director can move it and then continue; setup may replace only its own incomplete or damaged download
>
> — `spec.md §5, AC-10b, verbatim` · full text: [spec.md](../spec.md)

### AC-17 (US-05) — cross-context, outdated record

> **Given** setup was completed and a confirmed model file or the generation engine has since been removed, replaced, or moved, which an engine that merely does not respond does not show
> **When** the studio is opened
> **Then** the agent no longer calls the affected part ready, names what changed, and offers to check only that part
>
> — `spec.md §5, AC-17, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [x] Write the failing test: a confirmed file is replaced by one of another size, then `compare` and `finish` run — `tests/skills/setup-compare.test.cjs`
- [x] Remove the confirmation in the size branch, inside one record update that checks the file again — `scripts/setup.cjs`

## Edge cases

| Case | Behaviour |
|---|---|
| The model was not confirmed | `mismatch` is reported, and nothing else is written |
| The file changes again before the write | The confirmation is judged by the file as it is then |
| The other model is confirmed | It keeps its confirmation |

## Definition of Done

- [x] A test in setup-compare.test.cjs shows that finish no longer reports complete after compare finds another size
- [x] The new tests fail before the change and pass after it
- [x] The whole suite passes: `node --test "tests/skills/*.test.cjs"`
- [x] `node --check` passes for every changed script
- [x] No file under `backend/` or `frontend/` changed
