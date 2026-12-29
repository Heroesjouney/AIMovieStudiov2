---
id: T43
title: "Test the corrected path as a whole and update the architecture"
layer: "tests"
deps: ["T30", "T31", "T32", "T33", "T34", "T35", "T36", "T37", "T38", "T39", "T40", "T41", "T42"]
blocks: []
acs: ["AC-11", "AC-15", "AC-19"]
files_hint: ["tests/skills/setup-path.test.cjs", "tests/skills/setup-guide.test.cjs", "docs/features/aimovie-first-setup/sad.md", "docs/features/aimovie-first-setup/data-model.md"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T43 — Test the corrected path as a whole and update the architecture

## Place in the sequence

- **Blocked by:** T30 — Download into the models folder of the running ComfyUI, T31 — Name files that ComfyUI does not see, and the setting behind them, T32 — Find the video text encoder in the older clip folder, T33 — Give the test submission its own time limit, T34 — End a finished test whose result the studio cannot collect, T35 — Refuse a loopback engine address when the studio runs in Docker, T36 — End the confirmation when compare finds a file of another size, T37 — Treat a stopped image test like a failed one, T38 — Ignore test agreements older than the latest attempt, T39 — Give finish its real reason and document setup.failed, T40 — Remove names, addresses, and tokens from engine errors, T41 — Tell the director about uncertainty, free space, and the risk of a repeat, T42 — Bring open questions and the waived live runs up to date · **Blocks:** — · **Wave:** 4.
- **Lane:** shares files with T37, T42 — serialized.

## Why (user story)

> **As a** director
> **I want** setup to resume and to leave my working configuration alone
> **So that** an interruption or a second run costs me nothing
>
> — `spec.md §4, US-05, verbatim` · full text: [spec.md](../spec.md)

This task proves that the fixes work together and describes them in the architecture.

## Inlined context

> **S1.** The download destination prefers the studio's `models_dir` over the models folder of the running ComfyUI. With a stale setting, about 20 GB goes to a folder ComfyUI does not read. `check` then returns `attention`, and `test offer` returns `model.not_ready`, both without a cause. Before the R8 fix this layout was refused. Prefer the folder of the confirmed engine, report a differing setting with its old and new value, and name files that ComfyUI does not see. Update the order in `sad.md`.
>
> Evidence: Reproduced by both reviewers. `scripts/setup.cjs:101-106,198-205,291-292`, `sad.md:314`
>
> — `_review/review-2026-12-29-2.md §Findings, S1, verbatim` · full text: [review](../_review/review-2026-12-29-2.md)

In the review, script paths are relative to `.agents/skills/aimovie-start/`, and line numbers refer to revision `ffe71a9`.

> - A file goes to the first known folder: the configured models root before the others, and the current folder name before the old one.
> the studio's engine address points to this computer (loopback, or `host.docker.internal` in the documented Docker setup)
>
> — `sad.md §6, rules to correct, abridged` · full text: [sad.md](../sad.md)

> Linking a journal to the test project without a creation date, which the sibling now allows for films, is still refused with `project.is_setup_test`.
> No repository test covers this case.
>
> — `_review/review-2026-12-29-2.md §Recheck at `f8b9734`, AC-19, abridged` · full text: [_review/review-2026-12-29-2.md](../_review/review-2026-12-29-2.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

No new fields. Add to `data-model.md` the consent condition from T38.

## API contract

> - If a journal is requested with the test project's ID and no creation date, it is refused too, with `details.missing: "createdAt"`.
>
> — `contracts/cli.md §8, progress.cjs, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

## Acceptance criteria

### AC-11 (US-04) — happy path, test

> **Given** all files and add-on nodes of the model being tested are in place and the generation engine sees them, whether or not the other model is ready
> **When** the director agrees to the named test generation or generations
> **Then** the agent makes one test image first and, once it has succeeded and the video model is ready, one short test video in the test project with the named local models, using the test image as both the first and the last frame of the video, confirms that both open, shows them to the director, and says that little movement in the video is expected
>
> — `spec.md §5, AC-11, verbatim` · full text: [spec.md](../spec.md)

### AC-15 (US-05) — happy path, resume

> **Given** setup stopped partway in an earlier session
> **When** the director returns to it
> **Then** the agent checks what is really in place, tells the director what it is continuing, continues from the first unconfirmed step, and does not download complete files again; earlier download consent still covers the same unfinished files, and any change of file, size, source, or destination needs new consent
>
> — `spec.md §5, AC-15, verbatim` · full text: [spec.md](../spec.md)

### AC-19 (US-06) — cross-context, films stay separate

> **Given** the test project still exists
> **When** the director later asks about their films or where they stopped
> **Then** the test project is not presented as a film and has no film journal
>
> — `spec.md §5, AC-19, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [x] Run setup from a stale `models_dir` to two confirmed models — `tests/skills/setup-path.test.cjs`
- [x] Add the refusal of `link-project` with `createdAt: null` — `tests/skills/setup-guide.test.cjs`
- [x] Correct the folder order, the Docker address, files that are not seen, uncollected results, the stopped image, and the age of a test consent in §5 and §6 — `sad.md`
- [x] Add the consent condition — `data-model.md`

## Edge cases

| Case | Behaviour |
|---|---|
| The new path test passes at once | Confirm that it fails with the scripts from before T30 |
| A flow diagram changes | It still parses |

## Definition of Done

- [x] Setup-path.test.cjs completes setup from a stale models folder, setup-guide.test.cjs refuses a link without a date, and sad.md states the corrected rules
- [x] The whole suite passes: `node --test "tests/skills/*.test.cjs"`
- [x] `node --check` passes for every changed script
- [x] No file under `backend/` or `frontend/` changed
