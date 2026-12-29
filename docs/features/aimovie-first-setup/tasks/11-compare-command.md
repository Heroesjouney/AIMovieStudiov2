---
id: T11
title: "Compare the checksums of files already in place"
layer: "app"
deps: ["T7"]
blocks: ["T12"]
acs: ["AC-08", "AC-10b"]
files_hint: [".agents/skills/aimovie-start/scripts/setup.cjs", "tests/skills/setup-compare.test.cjs"]
owner: "neskor"
estimate: "S"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T11 — Compare the checksums of files already in place

## Place in the sequence

- **Blocked by:** T7 — Report on the computer with the check command · **Blocks:** T12 — Offer a test and start it in the test project · **Wave:** 5, because it needs the results of T7.
- **Lane:** shares `setup.cjs` with T4, T6, T7, T10, T12, T13, T14 — serialized with them.

## Why (user story)

> **As a** director
> **I want** the agent to download the needed files after I agree
> **So that** I do not search for them or put them in the wrong place
>
> — `spec.md §4, US-03, verbatim` · full text: [spec.md](../spec.md)

This task lets setup accept files the director already has, without downloading them again.

## Inlined context

> - A checksum is compared once, after the download or before a file's first test, and again only if the size or modification date changes. If none is published, the report says that only the size was checked.
>
> — `sad.md §6, Rules behind downloads, abridged` · full text: [sad.md](../sad.md)

> | Aspect | Target | Measurement |
> |---|---|---|
> | Checksum comparison | 100% of files with a published checksum compared once after download or before their first test, outside the check time, with the result kept in the setup record; repeated only if the file's size or modification date changes | automated test with small sample files |
>
> — `spec.md §6, NFR, abridged` · full text: [spec.md](../spec.md)

> Reads files that are in place and not yet compared, and saves each result as soon as it is known. It needs no consent, because it only reads. A file of 30 GB can take minutes, so this is a separate command: `test start` never does it silently. Progress goes to stderr at least every 10 seconds. An agent with a short command limit runs it in the background. If it is interrupted, finished files keep their result.
> Output: `{"files": [{"name": "example-image.safetensors", "checksum": "match"}]}`. `checksum` is `match`, `mismatch`, or `not_published`. A mismatch is a result, not an error: the exit code is 0, and the file stays untouched.
>
> — `contracts/cli.md §5, compare, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

> - The entry holds only while path, size, and date equal the disk, and `expectedSha256` equals the source list. Otherwise the file is compared again before a test.
> - A `mismatch` file is never changed, whoever put it there.
>
> — `data-model.md §Entities, checked_file, abridged` · full text: [data-model.md](../data-model.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `name` | string | required, unique; must exist in the source list | |
| `path` | string | required, absolute | |
| `size` | whole number | required | |
| `modifiedAt` | string | required | Read after the file gets its real name |
| `expectedSha256` | string or null | required | Value from the source list at the time. `null`: none is published |
| `checksum` | string | `match`, `mismatch`, `not_published` | A mismatch is stored too, so a file of many gigabytes is not read again at every check |

— `data-model.md §Entities, checked_file, abridged` · full text: [data-model.md](../data-model.md)

## API contract

- `compare [--model M]` → `{"files": [{"name", "checksum"}]}`. `checksum` is `match`, `mismatch`, or `not_published`. Exit code 0 for all three.

— `contracts/cli.md §5, compare, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

## Acceptance criteria

### AC-08 (US-03) — domain invariant, approved sources

> **Given** a needed file is not in the approved source list, or its source requires an account or acceptance of terms
> **When** the agent prepares the download list
> **Then** the agent does not download that file, does not look for a substitute, offers none of that model's other files until the blocked file is in place, and explains what the director would have to do, while the other model can continue; a file the director puts in place is accepted only if it matches the size and any published checksum in the approved source list, so a model whose file has no approved entry stays unavailable
>
> — `spec.md §5, AC-08, verbatim` · full text: [spec.md](../spec.md)

### AC-10b (US-03) — domain invariant, file that does not match

> **Given** a file with a starter file's name is already in place, setup did not download it, and its size or published checksum differs from the approved source list
> **When** the agent reports the check, prepares a download, or compares the checksum before the first test
> **Then** the file is shown as present but not matching, is never overwritten, moved, or used for a test, and the agent explains that the director can move it and then continue; setup may replace only its own incomplete or damaged download
>
> — `spec.md §5, AC-10b, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [ ] `setup.cjs compare`: read each uncompared file as a stream, outside the lock, and report to stderr at least every 10 seconds
- [ ] Save each result as soon as it is known, with the date read before and after
- [ ] `setup-compare.test.cjs`: match, mismatch, no published checksum, interruption, and a second run

## Edge cases

| Case | Behaviour |
|---|---|
| The command is interrupted | Finished files keep their result |
| The file changes while it is read | No result is saved; it stays `not_compared` |
| No checksum is published | `not_published`; the report says that only the size was checked |
| The size already differs | `mismatch` without reading the file |

## Definition of Done

- [ ] `node --test tests/skills/setup-compare.test.cjs` passes, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [ ] a second run reads no file
- [ ] a changed date or a changed source entry causes one new comparison
- [ ] file content and dates are the same after the command
- [ ] `node --check` passes for every changed script (the repository has no linter for them)
- [ ] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
