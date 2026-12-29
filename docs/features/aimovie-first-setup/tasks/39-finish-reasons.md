---
id: T39
title: "Give finish its real reason and document setup.failed"
layer: "app"
deps: []
blocks: ["T41", "T43"]
acs: ["AC-20"]
files_hint: [".agents/skills/aimovie-start/scripts/setup.cjs", ".agents/skills/aimovie-start/references/setup.md", "docs/features/aimovie-first-setup/contracts/cli.md", "tests/skills/setup-finish.test.cjs", "tests/skills/setup-instructions.test.cjs"]
owner: "neskor"
estimate: "S"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T39 — Give finish its real reason and document setup.failed

## Place in the sequence

- **Blocked by:** — · **Blocks:** T41 — Tell the director about uncertainty, free space, and the risk of a repeat, T43 — Test the corrected path as a whole and update the architecture · **Wave:** 1, needs only finished tasks.
- **Lane:** shares files with T30, T31, T32, T33, T34, T35, T36, T38, T40, T41 — serialized.

## Why (user story)

> **As a** director
> **I want** the next skill proposed with an explanation
> **So that** I can move from setup to my film
>
> — `spec.md §4, US-06, verbatim` · full text: [spec.md](../spec.md)

This task keeps the final report from blaming a studio that answered.

## Inlined context

> **S10.** `finish` reports every error as `studio_unavailable`, even when the studio answered. The code `setup.failed` is missing from the contract and the instructions. Report other causes separately and document the code.
>
> Evidence: Reproduced. `scripts/setup.cjs:1191-1193,1316`, `contracts/cli.md:441`
>
> — `_review/review-2026-12-29-2.md §Findings, S10, verbatim` · full text: [review](../_review/review-2026-12-29-2.md)

In the review, script paths are relative to `.agents/skills/aimovie-start/`, and line numbers refer to revision `ffe71a9`.

> find the test project by its identity and list what it holds
>
> — `sad.md §6, Finish setup and choose the next skill, abridged` · full text: [sad.md](../sad.md)

> The studio's code does not change.
>
> — `sad.md §1, Intent, abridged` · full text: [sad.md](../sad.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

No DB changes.

## API contract

> If the studio does not answer, `deletion` is `null` and `deletionReason` is `studio_unavailable`; the rest of the report is still given.
>
> — `contracts/cli.md §7, finish, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

New in `contracts/cli.md`:

- `deletionReason: contents_unreadable` — the studio answered, but the contents of the project could not be listed safely. No deletion is offered.
- `setup.failed`, exit 1, in §10 — an unexpected error, such as a progress folder that cannot be written.

## Acceptance criteria

### AC-20 (US-06) — authorization, removing the test project

> **Given** setup has shown the test results and is ending, complete or partly working
> **When** the agent gives its final report
> **Then** the agent offers to delete the test project, names exactly what would be lost, and deletes it only after consent; if the director declines, the project stays and is reused by a later test, and in both cases the setup record keeps what was confirmed
>
> — `spec.md §5, AC-20, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [x] Write failing tests: a symbolic link inside the test project, and a silent studio — `tests/skills/setup-finish.test.cjs`
- [x] Separate the two reasons by error code — `scripts/setup.cjs`
- [x] Document the reason and the code — `contracts/cli.md`, `references/setup.md`
- [x] Check that every code the tool can print is documented — `tests/skills/setup-instructions.test.cjs`

## Edge cases

| Case | Behaviour |
|---|---|
| The studio does not answer | `studio_unavailable`, as before |
| The studio answers one request with an error status | `contents_unreadable` |
| The project is already gone | No reason and no deletion offer |

## Definition of Done

- [x] Tests in setup-finish.test.cjs and setup-instructions.test.cjs tell the two reasons apart and find setup.failed in both documents
- [x] The new tests fail before the change and pass after it
- [x] The whole suite passes: `node --test "tests/skills/*.test.cjs"`
- [x] `node --check` passes for every changed script
- [x] No file under `backend/` or `frontend/` changed
