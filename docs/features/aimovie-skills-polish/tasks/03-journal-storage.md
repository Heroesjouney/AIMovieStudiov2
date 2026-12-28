---
id: T3
title: "Move journal storage into a module with safe locking and film identity"
layer: "infra"
deps: []
blocks: ["T5"]
acs: ["AC-08"]
files_hint: [".agents/skills/aimovie-guide/scripts/journal.cjs", ".agents/skills/aimovie-guide/scripts/progress.cjs", "tests/skills/helpers/journals.cjs", "tests/skills/journal-storage.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T3 — Move journal storage into a module with safe locking and film identity

## Place in the sequence

- **Blocked by:** nothing · **Blocks:** T5 — Save, check, approve, and reject a plan · **Wave:** 1, because it needs no other task.
- **Lane:** shares `progress.cjs` with T5, T6, T7, T8; shares `journal.cjs` with T5, T6, T7, T8, T9, T11, T14, T15; shares `journals.cjs` with T5 — serialized with them.

## Why (user story)

> **As a** director
> **I want** a new session to know where we stopped
> **So that** I do not have to retell the project
>
> — `spec.md §4, US-02, verbatim` · full text: [spec.md](../spec.md)

This task makes the saved record reliable, so that two films or two sessions never damage each other's journal.

## Inlined context

> **Chosen:** Extend the JSON file. One replacement keeps the plan, consent, and history consistent, and older journals need no migration.
>
> — `adr/0002-extend-json-journal-in-place.md §Decision outcome, ADR-0002, abridged` · full text: [adr/0002-extend-json-journal-in-place.md](../adr/0002-extend-json-journal-in-place.md)

> - Locking stays our responsibility. A save must wait a limited time for a busy lock, write the lock owner atomically, and let only one process at a time remove a stale lock. The current code fails at once and lets two processes remove the same stale lock.
> - Renaming a film must rename the existing file before replacing it. The current order can leave two files, which makes the journal unreadable.
>
> — `adr/0002-extend-json-journal-in-place.md §Consequences, ADR-0002, abridged` · full text: [adr/0002-extend-json-journal-in-place.md](../adr/0002-extend-json-journal-in-place.md)

> - Films match only when both `projectId` and `createdAt` match. The ID comes from the film's name, so it can be reused after a project is deleted.
> - Lookups read `projectId` from the files. They do not derive the folder key, because a linked journal keeps its old key.
> - A new journal's key is the hash of `projectId`, as today. If another film already uses that key, the hash covers `projectId`, a newline, and `createdAt`.
> - If a journal has a `projectId` but no `createdAt`, the match is uncertain. The director is asked once, and linking stores the date.
>
> — `data-model.md §Entities, Identity rules, abridged` · full text: [data-model.md](../data-model.md)

> | Aspect | Target | Measurement |
> |---|---|---|
> | Data safety | 0 lost or damaged records in 100 interrupted or simultaneous saves | automated journal tests |
> | Compatibility | 100% of journals from the previous version open without losing history | automated tests on saved samples |
> | Journal response | ≤ 1 s to list or save with 20 films and 500 generations each | timed automated test |
>
> — `spec.md §6, NFR, abridged` · full text: [spec.md](../spec.md)

> - **Forward:** a journal from the previous version passes validation unchanged. New parts appear only when they are first used, and nothing is rewritten on reading.
> - **Validation:** each new part is checked only when present. A journal with a damaged part is refused as a whole and is never repaired silently.
>
> — `data-model.md §Compatibility, Forward and validation, abridged` · full text: [data-model.md](../data-model.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `key` | string | existing | Folder name, `draft-<uuid>` or `project-<sha256>`. It never changes, even after linking to another project |
| `projectId`, `createdAt` | string | existing; both null or absent for a draft | Together they identify the studio project. Only the link command may change them |
| `plan` | object | optional | Approved plan |
| `draftPlan` | object | optional | At most one. A new proposal replaces it, and the replaced draft goes into the history |
| `consents` | array | optional, default `[]` | Kept after use, as evidence |
| `reservations` | array | optional, default `[]` | Only live ones. An ended reservation is removed and described in the history |
| `otherFilms` | array | optional, default `[]` | Journals the director said belong to another film |

— `data-model.md §Entities, journal, abridged` · full text: [data-model.md](../data-model.md)

## API contract

- Commands: `list`, `read KEY`, and `save` keep their input and output. `save` gains `project.identity_conflict`.
- Every error is one JSON line, last on stderr: `{"code","message","details"}`.

| Code | Exit | Meaning |
|---|---|---|
| `input.invalid` | 1 | Wrong command, option, or field |
| `journal.not_found` | 1 | No journal with this key |
| `journal.damaged` | 1 | The journal cannot be read. It is never repaired silently |
| `journal.stale_revision` | 1 | Read again and compare. `details.revision` is the current one |
| `journal.locked` | 1 | Another process is still writing. `details.lock`, `details.pid` |
| `project.identity_conflict` | 2 | Two films would share an identity |

— `contracts/cli.md §6, Error codes, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

## Acceptance criteria

### AC-08 (US-02) — domain invariant

> **Given** two films share a name or a studio identity, or a journal belongs to a different copy of the studio
> **When** the agent looks for the film's journal
> **Then** the agent does not mix their records, explains the mismatch, and asks the director which film is meant; if the director confirms that the journal is for this film, it is linked to the current project with its plan and history kept and its done steps shown as needing a recheck, otherwise it stays unchanged, and the answer is recorded so that the same question is not asked again
>
> — `spec.md §5, AC-08, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [ ] Create `journal.cjs` with the storage code of `progress.cjs`: find, read, validate, lock, and save. `progress.cjs` keeps only parsing and printing
- [ ] Lock: write the owner atomically, wait a limited time for a busy lock, and let only one process remove a stale one
- [ ] On a changed film name, rename the existing file before replacing it
- [ ] Compare both `projectId` and `createdAt`; use the dated key when another film already has the plain one
- [ ] Replace plain-text errors with coded errors and the exit codes of the contract
- [ ] Create the builders in `tests/skills/helpers/journals.cjs`: journals of the previous version (draft, with history, without `createdAt`) and 20 journals with 500 generations each
- [ ] Test 100 parallel and interrupted saves, old samples, and the time of `list` and `save`

## Edge cases

| Case | Behaviour |
|---|---|
| A process is stopped during a save | The previous journal stays readable and the next save succeeds |
| Two processes find the same stale lock | One removes it; the other waits |
| One journal is damaged | `list` warns and shows the others; `read` returns `journal.damaged`; nothing is repaired |
| Two films have one `projectId` and different dates | Two separate journals |
| Extra top-level parts from a newer version | Kept unchanged on save |

## Definition of Done

- [ ] `node --test tests/skills/journal-storage.test.cjs` passes, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [ ] 0 lost or damaged records in 100 interrupted or simultaneous saves
- [ ] all samples of the previous version open with their history intact
- [ ] `list` and `save` finish in 1 second or less with 20 films and 500 generations each
- [ ] `node --check` passes for every changed script (the repository has no linter for them)
- [ ] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
