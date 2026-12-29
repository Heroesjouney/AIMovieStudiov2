---
id: T30
title: "Download into the models folder of the running ComfyUI"
layer: "app"
deps: []
blocks: ["T31", "T43"]
acs: ["AC-07", "AC-15", "AC-16"]
files_hint: [".agents/skills/aimovie-start/scripts/setup.cjs", "tests/skills/setup-download.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T30 — Download into the models folder of the running ComfyUI

## Place in the sequence

- **Blocked by:** — · **Blocks:** T31 — Name files that ComfyUI does not see, and the setting behind them, T43 — Test the corrected path as a whole and update the architecture · **Wave:** 1, needs only finished tasks.
- **Lane:** shares files with T31, T32, T33, T34, T35, T36, T38, T39, T40 — serialized.

## Why (user story)

> **As a** director
> **I want** the agent to download the needed files after I agree
> **So that** I do not search for them or put them in the wrong place
>
> — `spec.md §4, US-03, verbatim` · full text: [spec.md](../spec.md)

This task makes sure that the agreed files go where the running engine looks for them.

## Inlined context

> **S1.** The download destination prefers the studio's `models_dir` over the models folder of the running ComfyUI. With a stale setting, about 20 GB goes to a folder ComfyUI does not read. `check` then returns `attention`, and `test offer` returns `model.not_ready`, both without a cause. Before the R8 fix this layout was refused. Prefer the folder of the confirmed engine, report a differing setting with its old and new value, and name files that ComfyUI does not see. Update the order in `sad.md`.
>
> Evidence: Reproduced by both reviewers. `scripts/setup.cjs:101-106,198-205,291-292`, `sad.md:314`
>
> — `_review/review-2026-12-29-2.md §Findings, S1, verbatim` · full text: [review](../_review/review-2026-12-29-2.md)

In the review, script paths are relative to `.agents/skills/aimovie-start/`, and line numbers refer to revision `ffe71a9`.

> - A file goes to the first known folder: the configured models root before the others, and the current folder name before the old one. Without any known folder the download is refused.
>
> — `sad.md §6, Rules behind downloads, abridged` · full text: [sad.md](../sad.md)

The review found this order to be the cause of the defect. New rule: the `models` folder of the engine that is confirmed as running here comes first, then the configured root, then the extra folders. The order of new and old folder names stays. T43 corrects `sad.md`.

> | `download` | `name`, `size`, `source`, `destination`, `usedAt` | Every unfinished item still equals the source list and the current destination. One difference voids the whole consent | Per item, when the file is verified |
>
> — `data-model.md §Entities: setup record, consent, abridged` · full text: [data-model.md](../data-model.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

No DB changes.

## API contract

`download list` keeps its shape. Only the value of `items[].destination` changes when the two roots differ.

> | `download.destination_unknown` | The engine does not say where a model folder is |
>
> — `contracts/cli.md §5, download list, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

## Acceptance criteria

### AC-07 (US-03) — authorization, download

> **Given** starter files are missing and the director has not consented to downloading them
> **When** the next step would be a download
> **Then** the agent downloads nothing and shows each file's name, purpose, size, source, destination, and license or access restriction, with the total size and free space, before asking for consent to that exact list
>
> — `spec.md §5, AC-07, verbatim` · full text: [spec.md](../spec.md)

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

## Checklist

- [x] Write the failing test: the configured `models_dir` belongs to an old install, the engine runs from another folder, and both contain model folders — `tests/skills/setup-download.test.cjs`
- [x] Put the confirmed engine root first in `configuredRoots` — `scripts/setup.cjs`
- [x] Keep the configured and extra roots as places to look for existing files, and as destinations when the engine root lacks that folder — `scripts/setup.cjs`

## Edge cases

| Case | Behaviour |
|---|---|
| Configured root and engine root are the same folder | One destination, as before |
| The engine root has no folder for this file | The next known root is used |
| An earlier consent names the old destination | `consent.required` with `changed`; a new list is offered |
| A partial file exists in the old folder | It is left untouched, and the new list starts from zero |

## Definition of Done

- [x] A test in setup-download.test.cjs shows that a stale models_dir gives destinations inside the running engine, and an earlier consent to the old folder no longer applies
- [x] The new tests fail before the change and pass after it
- [x] The whole suite passes: `node --test "tests/skills/*.test.cjs"`
- [x] `node --check` passes for every changed script
- [x] No file under `backend/` or `frontend/` changed
