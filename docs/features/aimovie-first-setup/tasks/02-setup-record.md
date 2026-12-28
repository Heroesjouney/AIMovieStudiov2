---
id: T2
title: "Store the setup record with a lock, validation, and safe replacement"
layer: "infra"
deps: []
blocks: ["T4", "T5", "T15"]
acs: ["AC-15"]
files_hint: [".agents/skills/aimovie-start/scripts/setup-rules.cjs", "tests/skills/setup-record.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T2 — Store the setup record with a lock, validation, and safe replacement

## Place in the sequence

- **Blocked by:** nothing · **Blocks:** T4 — Decide what to say when the studio opens, and save the director's answers, T5 — Judge files, nodes, memory, and the next step from given facts, T15 — Keep the test project out of the films and journals · **Wave:** 1, because it needs no other task.
- **Lane:** shares `setup-rules.cjs` with T3, T4, T5, T8, T12, T13, T14 — serialized with them.

## Why (user story)

> **As a** director
> **I want** setup to resume and to leave my working configuration alone
> **So that** an interruption or a second run costs me nothing
>
> — `spec.md §4, US-05, verbatim` · full text: [spec.md](../spec.md)

This task makes the record reliable enough to continue from in a later session.

## Inlined context

> **Chosen:** `AIMovieProgress/setup.json`. The engine address and the test project belong to one copy of the studio, so a shared record could call a copy ready when it is not.
>
> — `adr/0003-keep-setup-record-beside-film-journals.md §Decision outcome, ADR-0003, verbatim` · full text: [adr/0003-keep-setup-record-beside-film-journals.md](../adr/0003-keep-setup-record-beside-film-journals.md)

> - The record follows `AIMOVIE_PROGRESS_DIR` when that moves the journals.
> - The tool and the download process both write the record, so each write takes a lock and replaces the whole file.
>
> — `adr/0003-keep-setup-record-beside-film-journals.md §Consequences, ADR-0003, abridged` · full text: [adr/0003-keep-setup-record-beside-film-journals.md](../adr/0003-keep-setup-record-beside-film-journals.md)

> - Only `setup.cjs` and `download.cjs` write the record. `progress.cjs` only reads `testProject`.
> - Each write takes the lock `AIMovieProgress/.setup.lock`, reads the record again, changes it, checks it, and replaces the file. The film journals keep their own lock.
> - A writer waits for the lock for up to 5 seconds. The background process writes often, so refusing at once, as `progress.cjs` does, would fail ordinary commands.
> - Long work, such as downloading, comparing a checksum, or calling the studio, happens outside the lock.
> - A damaged record is refused as a whole and never repaired or replaced silently. The studio still opens. `progress.cjs` then warns that it cannot recognise the test project, and still lists the films.
> - The record never holds keys, tokens, account names, prompts, or film content. Text from the engine in `cause` is shortened and stripped of addresses with parameters.
>
> — `data-model.md §Write protection, abridged` · full text: [data-model.md](../data-model.md)

> - **Forward:** the record is new, so nothing is converted. Later parts are added as optional fields, and unknown fields are kept when saving.
> - **Losing the record:** deleting `setup.json` costs the confirmations and consents, never the model files. The next check finds the files, compares them, and asks for new tests. An existing test project would then look like a film.
>
> — `data-model.md §Compatibility, abridged` · full text: [data-model.md](../data-model.md)

> The tool follows the style of the existing skill scripts: small commands over modules that hold the rules. The rules take their input as data and have no network access, so they can be tested without a studio or an engine.
>
> — `sad.md §5, module boundaries, abridged` · full text: [sad.md](../sad.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `createdAt`, `updatedAt` | string | required | |
| `startedAt` | string | optional | Set by the first `check`. Its presence means setup was started |
| `completedAt` | string | optional | Set when both models are first confirmed. It stays when a confirmation is later removed, which separates "a confirmed part changed" (AC-17) from "setup is unfinished" (AC-01b) |
| `launchChoice` | choice | optional | The director chose to just launch the studio |
| `refusals` | array of refusal | default `[]` | |
| `engine` | engine | optional | |
| `models` | object with keys `image` and `video` | required, exactly these two | |
| `files` | array of checked file | default `[]`, unique `name` | |
| `offers` | array of offer | default `[]`, at most one per `kind` | |
| `consents` | array of consent | default `[]` | Kept after use, as evidence |
| `download` | download | optional | At most one |
| `testProject` | test project | optional | Removed after the project is deleted |

— `data-model.md §Entities, setup_record, abridged` · full text: [data-model.md](../data-model.md)

The fields inside each part are defined in the sections that follow it in [data-model.md](../data-model.md); the validator covers all of them.

## API contract

Errors this module raises, as `{"code","message","details"}`:

| Code | Exit | Meaning |
|---|---|---|
| `record.damaged` | 1 | The setup record cannot be read. It is never repaired or replaced silently. `details.file` |
| `record.locked` | 1 | Another process kept writing for more than 5 seconds. `details.lock`, `details.pid` |

— `contracts/cli.md §10, Error codes, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

## Acceptance criteria

### AC-15 (US-05) — happy path, resume

> **Given** setup stopped partway in an earlier session
> **When** the director returns to it
> **Then** the agent checks what is really in place, tells the director what it is continuing, continues from the first unconfirmed step, and does not download complete files again; earlier download consent still covers the same unfinished files, and any change of file, size, source, or destination needs new consent
>
> — `spec.md §5, AC-15, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [ ] `setup-rules.cjs`: read, validate, and replace the record at `AIMOVIE_PROGRESS_DIR` or `AIMovieProgress/setup.json`
- [ ] Validate every part against `data-model.md`, including references between consents, tests, and downloads; keep unknown fields
- [ ] Take `.setup.lock`, read again, change, check, write a temporary file, rename; wait up to 5 seconds, and let only one process remove a stale lock
- [ ] Keep file access in separate functions from the rules, which take data only

## Edge cases

| Case | Behaviour |
|---|---|
| No record exists | A first launch; reading creates nothing |
| A process dies while writing | The previous record stays readable and the next write succeeds |
| The record is damaged | `record.damaged` with the file name; nothing is repaired or replaced |
| A field from a newer version | Kept when saving |

## Definition of Done

- [ ] `node --test tests/skills/setup-record.test.cjs` passes, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [ ] 100 parallel or interrupted writes lose no change
- [ ] each constraint of `setup_record` and its parts has a test that breaks it
- [ ] the tests write only to a temporary folder
- [ ] `node --check` passes for every changed script (the repository has no linter for them)
- [ ] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
