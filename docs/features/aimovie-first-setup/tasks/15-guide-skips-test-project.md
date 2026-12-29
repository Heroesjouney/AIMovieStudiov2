---
id: T15
title: "Keep the test project out of the films and journals"
layer: "ports"
deps: ["T2"]
blocks: ["T18"]
acs: ["AC-19"]
files_hint: [".agents/skills/aimovie-guide/scripts/progress.cjs", ".agents/skills/aimovie-guide/SKILL.md", "tests/skills/setup-guide.test.cjs"]
owner: "neskor"
estimate: "S"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T15 — Keep the test project out of the films and journals

## Place in the sequence

- **Blocked by:** T2 — Store the setup record with a lock, validation, and safe replacement · **Blocks:** T18 — Prove setup in three live runs · **Wave:** 2, because it needs the results of T2.
- **Lane:** own lane.

## Why (user story)

> **As a** director
> **I want** the next skill proposed with an explanation
> **So that** I can move from setup to my film
>
> — `spec.md §4, US-06, verbatim` · full text: [spec.md](../spec.md)

This task stops the setup test from appearing later as one of the director's films.

## Inlined context

> - `progress.cjs` must refuse a film journal for the recorded test project.
>
> — `adr/0001-enforce-setup-rules-in-separate-setup-cjs.md §Consequences, ADR-0001, abridged` · full text: [adr/0001-enforce-setup-rules-in-separate-setup-cjs.md](../adr/0001-enforce-setup-rules-in-separate-setup-cjs.md)

> If creation was interrupted, `id` is absent. The next command looks for a project with this `name` that was created after `requestedAt` and is empty, and completes the entry. Without this, the guide would present the leftover project as a film (AC-19). If it finds none, it creates the project.
>
> — `data-model.md §Entities, test_project, abridged` · full text: [data-model.md](../data-model.md)

> | Risk / debt | Severity | Mitigation | Owner |
> |---|---|---|---|
> | The sibling feature's rule "every change goes through `studio.cjs`" gains an exception, and its gateway could create a journal for the test project | Medium | `progress.cjs` refuses that journal; the sibling's journal module must keep this check, and its ADR-0001 should name the exception | neskor |
>
> — `sad.md §11, sibling feature, abridged` · full text: [sad.md](../sad.md)

The sibling feature `aimovie-skills-polish` is moving the storage code from `progress.cjs` to `journal.cjs` (its T3, T5 to T8). Start this task only when none of those is in progress, put the check where journals are created and linked at that time, and keep it in the new module.

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

Read-only: `testProject` (`id`, `createdAt`, `name`, `requestedAt`) in `setup.json`. `progress.cjs` never writes it.

## API contract

| Change | Contract | Criteria |
|---|---|---|
| New command `test-project` | Output: `{"testProject": {"id", "createdAt", "name", "requestedAt"}}`, or `{"testProject": null}`. Only reads | AC-19 |
| New refusal | Any command that would create a journal for the test project, or link one to it, gives `project.is_setup_test` (exit 2) | AC-19 |

— `contracts/cli.md §8, The guide skill, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

> - When the guide lists films from the studio, it leaves out the project whose ID **and** creation date match. A project with only the same name or ID is a film.
> - If `id` is `null`, the creation was interrupted. The guide leaves out an empty project with this `name` created after `requestedAt`.
> - If a journal is requested with the test project's ID and no creation date, it is refused too, with `details.missing: "createdAt"`.
> - If the setup record is damaged, `test-project` gives `record.damaged`. Other commands print a warning and work as before.
>
> — `contracts/cli.md §8, The guide skill, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

## Acceptance criteria

### AC-19 (US-06) — cross-context, films stay separate

> **Given** the test project still exists
> **When** the director later asks about their films or where they stopped
> **Then** the test project is not presented as a film and has no film journal
>
> — `spec.md §5, AC-19, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [ ] `progress.cjs test-project`: print the recorded identity or `null`
- [ ] Refuse to create or link a journal when ID and creation date match, or when the date is missing
- [ ] `aimovie-guide/SKILL.md`: read `test-project` before listing films, and leave that project out
- [ ] `setup-guide.test.cjs`: match, same name only, interrupted creation, and a damaged record

## Edge cases

| Case | Behaviour |
|---|---|
| A project has the same name or ID but another date | It is a film |
| The creation was interrupted | An empty project with that name, created after `requestedAt`, is left out |
| The setup record is damaged | `test-project` gives `record.damaged`; other commands warn and work |
| There is no setup record | `{"testProject": null}`; nothing else changes |

## Definition of Done

- [ ] `node --test tests/skills/setup-guide.test.cjs` passes, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [ ] the output of `list` and `read` is unchanged
- [ ] the existing uncommitted edits in `aimovie-guide/SKILL.md` were committed or settled first
- [ ] the guide skill names the command and the rule
- [ ] `node --check` passes for every changed script (the repository has no linter for them)
- [ ] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
