---
id: T31
title: "Name files that ComfyUI does not see, and the setting behind them"
layer: "app"
deps: ["T30"]
blocks: ["T41", "T43"]
acs: ["AC-03", "AC-11", "AC-16"]
files_hint: [".agents/skills/aimovie-start/scripts/setup.cjs", ".agents/skills/aimovie-start/scripts/setup-rules.cjs", ".agents/skills/aimovie-start/references/setup.md", "docs/features/aimovie-first-setup/contracts/cli.md", "tests/skills/setup-check.test.cjs", "tests/skills/setup-check-rules.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T31 — Name files that ComfyUI does not see, and the setting behind them

## Place in the sequence

- **Blocked by:** T30 — Download into the models folder of the running ComfyUI · **Blocks:** T41 — Tell the director about uncertainty, free space, and the risk of a repeat, T43 — Test the corrected path as a whole and update the architecture · **Wave:** 2.
- **Lane:** shares files with T30, T32, T33, T34, T35, T36, T37, T38, T39, T40, T41 — serialized.

## Why (user story)

> **As a** director
> **I want** a plain verdict on my computer and what is missing
> **So that** I can decide whether to spend time and disk space
>
> — `spec.md §4, US-02, verbatim` · full text: [spec.md](../spec.md)

This task replaces a dead end without a reason by the named file, its folder, and the setting to change.

## Inlined context

> **S1.** The download destination prefers the studio's `models_dir` over the models folder of the running ComfyUI. With a stale setting, about 20 GB goes to a folder ComfyUI does not read. `check` then returns `attention`, and `test offer` returns `model.not_ready`, both without a cause. Before the R8 fix this layout was refused. Prefer the folder of the confirmed engine, report a differing setting with its old and new value, and name files that ComfyUI does not see. Update the order in `sad.md`.
>
> Evidence: Reproduced by both reviewers. `scripts/setup.cjs:101-106,198-205,291-292`, `sad.md:314`
>
> — `_review/review-2026-12-29-2.md §Findings, S1, verbatim` · full text: [review](../_review/review-2026-12-29-2.md)

In the review, script paths are relative to `.agents/skills/aimovie-start/`, and line numbers refer to revision `ffe71a9`.

> Only an engine that answers can prove a file or node missing.
>
> — `sad.md §6, Rules behind the check, abridged` · full text: [sad.md](../sad.md)

> if a setting must change, the agent shows the old and new value and where the director can change it in the studio, and does not change it itself
>
> — `spec.md §5, AC-16, abridged` · full text: [spec.md](../spec.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

No DB changes.

## API contract

New values, added to `contracts/cli.md` in this task:

- `files[].state`: `not_seen` — the approved file is in place, but the engine that answers does not list it. The report adds `path`.
- `withheld[].reason` of `download list`: `not_seen`. The file is not downloaded a second time.
- `settings[]`: an entry for the models folder with `current` and `needed`, only when such a file lies in the configured root and that root is not the engine's own.

> | `settings` | Settings the director would have to change: `{name, current, needed, where}`. The tool never changes them. `hasProject: false` means that the settings panel cannot be opened until the director creates a project |
>
> — `contracts/cli.md §4, check, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

## Acceptance criteria

### AC-03 (US-02) — happy path, check

> **Given** the director accepted setup
> **When** the agent checks the computer
> **Then** the director sees a separate verdict for the image model and the video model (fits, does not fit, or not proven), whether the generation engine responds and runs on this computer, which add-on nodes and starter files are present, missing, or could not be checked, which starter files are present but do not match the approved source list, and how much free space there is, and nothing has been downloaded or changed; if the engine is remote or its location cannot be confirmed, the agent says that setup covers only local generation and offers no downloads
>
> — `spec.md §5, AC-03, verbatim` · full text: [spec.md](../spec.md)

### AC-11 (US-04) — happy path, test

> **Given** all files and add-on nodes of the model being tested are in place and the generation engine sees them, whether or not the other model is ready
> **When** the director agrees to the named test generation or generations
> **Then** the agent makes one test image first and, once it has succeeded and the video model is ready, one short test video in the test project with the named local models, using the test image as both the first and the last frame of the video, confirms that both open, shows them to the director, and says that little movement in the video is expected
>
> — `spec.md §5, AC-11, verbatim` · full text: [spec.md](../spec.md)

### AC-16 (US-05) — domain invariant, existing configuration

> **Given** the studio already has working settings, keys, models, or custom workflows
> **When** setup runs
> **Then** none of them is changed or removed; if a setting must change, the agent shows the old and new value and where the director can change it in the studio, and does not change it itself
>
> — `spec.md §5, AC-16, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [x] Write failing rule tests for `not_seen` in `fileReport`, `modelStep`, and `downloadSelection` — `tests/skills/setup-check-rules.test.cjs`
- [x] Write a failing check of the layout from S1: verified files only in the old root — `tests/skills/setup-check.test.cjs`
- [x] Report `not_seen` when `seen` is `false` for a file on disk whose size matches the approved entry; a `mismatch` stays a `mismatch` — `scripts/setup-rules.cjs`
- [x] Add the settings entry, and include `not_seen` files in `model.not_ready` — `scripts/setup.cjs`
- [x] Document the state and what the director can do: move the file or change the setting — `contracts/cli.md`, `references/setup.md`

## Edge cases

| Case | Behaviour |
|---|---|
| The engine did not answer the file list | The state is not `not_seen`; an unread list proves nothing |
| The configured root differs, but the engine sees every file | No settings entry, because extra model folders are legitimate |
| The file is seen after the director moves it | `compare` runs again for the new path, then the test is offered |
| A file is in place, not compared, and not seen | `not_seen` is named first, so that a large file is not read in vain |

## Definition of Done

- [x] Tests in setup-check.test.cjs and setup-check-rules.test.cjs show that model.not_ready and attention always name a file, a node, or a setting
- [x] The new tests fail before the change and pass after it
- [x] The whole suite passes: `node --test "tests/skills/*.test.cjs"`
- [x] `node --check` passes for every changed script
- [x] No file under `backend/` or `frontend/` changed
