---
id: T4
title: "Decide what to say when the studio opens, and save the director's answers"
layer: "app"
deps: ["T2"]
blocks: ["T6"]
acs: ["AC-01", "AC-01b", "AC-02", "AC-17"]
files_hint: [".agents/skills/aimovie-start/scripts/setup.cjs", ".agents/skills/aimovie-start/scripts/setup-rules.cjs", "tests/skills/setup-status.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T4 — Decide what to say when the studio opens, and save the director's answers

## Place in the sequence

- **Blocked by:** T2 — Store the setup record with a lock, validation, and safe replacement · **Blocks:** T6 — Read the engine and confirm that it runs on this computer · **Wave:** 2, because it needs the results of T2.
- **Lane:** shares `setup.cjs` with T6, T7, T10, T11, T12, T13, T14; shares `setup-rules.cjs` with T2, T3, T5, T8, T12, T13, T14 — serialized with them.

## Why (user story)

> **As a** director
> **I want** to choose at the first launch between setting up the project and just launching it
> **So that** I learn about missing parts before a generation fails
>
> — `spec.md §4, US-01, verbatim` · full text: [spec.md](../spec.md)

> **As a** director
> **I want** setup to resume and to leave my working configuration alone
> **So that** an interruption or a second run costs me nothing
>
> — `spec.md §4, US-05, verbatim` · full text: [spec.md](../spec.md)

This task decides when setup is offered, and when it stays silent.

## Inlined context

> | Value | Rule |
> |---|---|
> | Ask the first-launch question | No `startedAt` and no `launchChoice` |
> | Setup is complete | Both models have a `confirmation` |
> | Offer to check a changed part | `completedAt` is set, and an unconfirmed model has a `removal` without a matching `recheck` refusal |
> | Offer to continue | `startedAt` is set, `completedAt` is not, and there is no `continue` refusal |
>
> — `data-model.md §Derived values, abridged` · full text: [data-model.md](../data-model.md)

> A confirmation is removed in the **same write** that records any of these:
> - one of the model's files is missing or differs from its `files` entry in path, size, or date;
> - the engine folder is gone, the director says the engine is not installed, or the engine now runs from another folder (affects both models);
> A silent engine and a test with an unknown result remove nothing.
>
> — `data-model.md §Entities, confirmation, abridged` · full text: [data-model.md](../data-model.md)

> - Setup is complete only when both models are confirmed. A "no" to one step pauses setup and is not a refusal.
> - `status` compares confirmed files and the engine folder with the disk. A missing or changed file, or an engine folder that is gone, removes the confirmation of the affected model and is named. A silent engine changes nothing. Updating ComfyUI in the same folder is not a replacement.
>
> — `sad.md §6, Rules behind the record, abridged` · full text: [sad.md](../sad.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `at`, `words` | string | required, not empty | |
| `kind` | string | refusal only: `continue` or `recheck` | |
| `model` | string | required for `recheck` | `image` or `video` |
| `removedAt` | string | required for `recheck` | Equals `removal.at` of that model, so a later change is offered again |

— `data-model.md §Entities, choice and refusal, abridged` · full text: [data-model.md](../data-model.md)

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `removal` | object `{at, reason, detail}` | optional, never together with `confirmation` | `reason`: `file_missing`, `file_changed`, `engine_missing`, `engine_moved`, `test_failed`, `test_stopped`. `detail` names the file or folder |

— `data-model.md §Entities, model_state, abridged` · full text: [data-model.md](../data-model.md)

## API contract

| `ask` | When | What the agent does |
|---|---|---|
| `first_launch` | Setup was never started and there is no choice to just launch | Asks one question **before** opening the studio: set up or just launch. Says that the check downloads nothing |
| `continue` | Setup is unfinished and continuing was not declined | Opens the studio, says what is confirmed, offers to continue |
| `recheck` | Setup was completed, and a part listed in `changed` has changed since | Opens the studio, names the change, offers to check only that part |
| `null` | Anything else | Opens the studio without an offer |

— `contracts/cli.md §3, status, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

| Input | Meaning | Effect |
|---|---|---|
| `{"answer": "just_launch", "words"}` | Only launch the studio, or work only with cloud services | No more offers until the director asks for setup |
| `{"answer": "decline_continue", "words"}` | Do not continue unfinished setup | The reminder stops |
| `{"answer": "decline_recheck", "model", "words"}` | Do not check the changed part | The reminder stops for this change. A later change is offered again |
| `{"answer": "engine_installed", "value": true, "words"}` | Whether the engine is installed | `false` makes the engine missing and removes both confirmations |

— `contracts/cli.md §3, answer, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

- `video_plays` belongs to T13. Until then it gives `answer.not_asked`.
- Exit codes: 0 done, 1 error, 2 refused, 3 outcome not known. The last line of stderr is the error object.

## Acceptance criteria

### AC-01 (US-01) — happy path, first launch

> **Given** the director asks to open the studio and the setup record shows neither a started or completed setup nor an earlier choice to just launch it
> **When** the start skill runs
> **Then** before opening the studio, the agent asks one question: set up the project or just launch it, and says that the check at the start of setup downloads nothing; the studio opens after either answer, and "set up" then continues with the check of the computer
>
> — `spec.md §5, AC-01, verbatim` · full text: [spec.md](../spec.md)

### AC-01b (US-01) — happy path, unfinished setup

> **Given** setup was started but is not complete, and the director has not declined to continue it
> **When** the studio is opened again
> **Then** the agent says in one sentence what is confirmed and offers to continue from the first unconfirmed step instead of asking the first-launch question; once the director declines, the reminder stops and setup still continues whenever the director asks
>
> — `spec.md §5, AC-01b, verbatim` · full text: [spec.md](../spec.md)

### AC-02 (US-01) — happy path, just launch

> **Given** the director chose to just launch the studio, or said that they work only with cloud services
> **When** the start skill runs again
> **Then** the setup record keeps that choice, the studio opens without the question or any other offer of setup, and setup still starts whenever the director asks for it; a question left unanswered is not a choice: the studio opens, and the question is asked again at the next launch
>
> — `spec.md §5, AC-02, verbatim` · full text: [spec.md](../spec.md)

### AC-17 (US-05) — cross-context, outdated record

> **Given** setup was completed and a confirmed model file or the generation engine has since been removed, replaced, or moved, which an engine that merely does not respond does not show
> **When** the studio is opened
> **Then** the agent no longer calls the affected part ready, names what changed, and offers to check only that part
>
> — `spec.md §5, AC-17, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [ ] `setup.cjs`: command parsing, JSON input, output, exit codes, and error objects shared by all commands
- [ ] `setup-rules.cjs`: the derived values and the removal of confirmations, as functions over data
- [ ] `status`: compare confirmed files and the engine folder with the disk, without reading whole files
- [ ] `answer`: the four inputs above, with the director's words
- [ ] `setup-status.test.cjs`: run the command on each record state

## Edge cases

| Case | Behaviour |
|---|---|
| The director does not answer | Nothing is saved; the question returns |
| The engine is silent | Confirmations stay |
| A changed part was declined, then changes again | It is offered again |
| The record is damaged | `record.damaged`; the studio can still be opened |

## Definition of Done

- [ ] `node --test tests/skills/setup-status.test.cjs` passes, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [ ] each row of the `ask` table has a test
- [ ] `status` sends no request to the studio or the engine
- [ ] an unknown command, option, or field gives `input.invalid`
- [ ] `node --check` passes for every changed script (the repository has no linter for them)
- [ ] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
