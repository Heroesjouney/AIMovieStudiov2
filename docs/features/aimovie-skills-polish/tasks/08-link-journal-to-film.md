---
id: T8
title: "Link a mismatched journal or mark it as another film"
layer: "domain"
deps: ["T5"]
blocks: ["T15"]
acs: ["AC-08"]
files_hint: [".agents/skills/aimovie-guide/scripts/journal.cjs", ".agents/skills/aimovie-guide/scripts/progress.cjs", "tests/skills/identity.test.cjs"]
owner: "neskor"
estimate: "S"
context_budget: "S"
status: "done"
step: "COMMIT"
---

# T8 — Link a mismatched journal or mark it as another film

## Place in the sequence

- **Blocked by:** T5 — Save, check, approve, and reject a plan · **Blocks:** T15 — Review a film and an abandoned reservation · **Wave:** 3, after T5.
- **Lane:** shares `progress.cjs` with T3, T5, T6, T7; shares `journal.cjs` with T3, T5, T6, T7, T9, T11, T14, T15 — serialized with them.

## Why (user story)

> **As a** director
> **I want** a new session to know where we stopped
> **So that** I do not have to retell the project
>
> — `spec.md §4, US-02, verbatim` · full text: [spec.md](../spec.md)

This task saves the director's answer to "which film is this?", so that records are never mixed and the question is asked once.

## Inlined context

> - If the director confirms that a mismatched journal belongs to this film, it is linked to the current project. It keeps its folder, plan, and history, and its done steps need a recheck. If the director says it is another film, that journal stays unchanged and the answer goes into the current film's journal, which is created if needed. If both films have the same project ID, the new journal's key also uses the creation date.
>
> — `sad.md §6, Rules behind the flows, abridged` · full text: [sad.md](../sad.md)

> - Films match only when both `projectId` and `createdAt` match. The ID comes from the film's name, so it can be reused after a project is deleted.
> - If a journal has a `projectId` but no `createdAt`, the match is uncertain. The director is asked once, and linking stores the date.
>
> — `data-model.md §Entities, Identity rules, abridged` · full text: [data-model.md](../data-model.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `key` | string | required, unique | Key of the journal that is **not** this film |
| `at`, `words` | string | required | The director's answer |

— `data-model.md §Entities, otherFilms row, abridged` · full text: [data-model.md](../data-model.md)

## API contract

- `link-project` `{key, revision, projectId, createdAt, words}` → `{key, revision, recheck: [stepId]}`
- `other-film` `{key, revision, otherKey, words}` → `{key, revision}`. With `revision: 0` it takes `projectId`, `createdAt`, and `name` instead of `key`

| Code | Exit | Meaning |
|---|---|---|
| `project.identity_conflict` | 2 | Two films would share an identity |
| `journal.not_found` | 1 | No journal with this key |

— `contracts/cli.md §6, Error codes, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

## Acceptance criteria

### AC-08 (US-02) — domain invariant

> **Given** two films share a name or a studio identity, or a journal belongs to a different copy of the studio
> **When** the agent looks for the film's journal
> **Then** the agent does not mix their records, explains the mismatch, and asks the director which film is meant; if the director confirms that the journal is for this film, it is linked to the current project with its plan and history kept and its done steps shown as needing a recheck, otherwise it stays unchanged, and the answer is recorded so that the same question is not asked again
>
> — `spec.md §5, AC-08, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [ ] `journal.cjs`: link a journal to a project, keep its folder, plan, and history, and mark done steps as `needs_recheck`
- [ ] `journal.cjs`: record another film in the current journal, creating it if needed, without touching the other file
- [ ] `progress.cjs`: add both commands
- [ ] Write `tests/skills/identity.test.cjs`

## Edge cases

| Case | Behaviour |
|---|---|
| Another journal already holds this project | `project.identity_conflict`; nothing changes |
| The linked journal keeps an old folder key | Lookup still finds it by the fields in the file |
| The same film is marked as "other" twice | One row remains |

## Definition of Done

- [ ] `node --test tests/skills/identity.test.cjs` passes, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [ ] the other film's journal file is byte for byte unchanged after `other-film`
- [ ] `link-project` keeps every history entry and lists all done steps in `recheck`
- [ ] `node --check` passes for every changed script (the repository has no linter for them)
- [ ] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
