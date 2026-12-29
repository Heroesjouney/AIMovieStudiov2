---
id: T41
title: "Tell the director about uncertainty, free space, and the risk of a repeat"
layer: "docs"
deps: ["T31", "T34", "T35", "T39"]
blocks: ["T43"]
acs: ["AC-03", "AC-04"]
files_hint: [".agents/skills/aimovie-start/references/setup.md", "tests/skills/setup-instructions.test.cjs"]
owner: "neskor"
estimate: "S"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T41 — Tell the director about uncertainty, free space, and the risk of a repeat

## Place in the sequence

- **Blocked by:** T31 — Name files that ComfyUI does not see, and the setting behind them, T34 — End a finished test whose result the studio cannot collect, T35 — Refuse a loopback engine address when the studio runs in Docker, T39 — Give finish its real reason and document setup.failed · **Blocks:** T43 — Test the corrected path as a whole and update the architecture · **Wave:** 3.
- **Lane:** shares files with T31, T34, T35, T39 — serialized.

## Why (user story)

> **As a** director
> **I want** a plain verdict on my computer and what is missing
> **So that** I can decide whether to spend time and disk space
>
> — `spec.md §4, US-02, verbatim` · full text: [spec.md](../spec.md)

This task adds the three statements that the director needs in order to decide.

## Inlined context

> **S8.** The instructions omit three statements: that success is not guaranteed, the free space in the check report, and that a failed repeat of the image test removes the image confirmation. Add them with assertions.
>
> Evidence: Read. `references/setup.md:13-23,35`, `contracts/cli.md:214,337`
>
> — `_review/review-2026-12-29-2.md §Findings, S8, verbatim` · full text: [review](../_review/review-2026-12-29-2.md)

In the review, script paths are relative to `.agents/skills/aimovie-start/`, and line numbers refer to revision `ffe71a9`.

> says that success is not guaranteed, and asks whether to try
>
> — `spec.md §5, AC-04, abridged` · full text: [spec.md](../spec.md)

All wording for the director lives in `references/setup.md`; the tool returns only the facts.

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

No DB changes.

## API contract

> When a verdict is not `fits`, the agent first names the model and the reason, says that success is not guaranteed, and asks whether to try (AC-04).
> | `volumes` | Free space on each disk that holds a model folder |
>
> — `contracts/cli.md §4, check, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

> If it fails, images are no longer confirmed, and the agent says so before asking.
>
> — `contracts/cli.md §6, test offer, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

## Acceptance criteria

### AC-03 (US-02) — happy path, check

> **Given** the director accepted setup
> **When** the agent checks the computer
> **Then** the director sees a separate verdict for the image model and the video model (fits, does not fit, or not proven), whether the generation engine responds and runs on this computer, which add-on nodes and starter files are present, missing, or could not be checked, which starter files are present but do not match the approved source list, and how much free space there is, and nothing has been downloaded or changed; if the engine is remote or its location cannot be confirmed, the agent says that setup covers only local generation and offers no downloads
>
> — `spec.md §5, AC-03, verbatim` · full text: [spec.md](../spec.md)

### AC-04 (US-02) — error, unsuitable computer

> **Given** the verdict for the image model or the video model is "does not fit" or "not proven"
> **When** the agent reports the check
> **Then** the agent names the affected model and what does not fit or is not proven, says that success is not guaranteed, and asks whether to try; if the director agrees, only the image model is downloaded and tested first, and the video model is offered only after the test image succeeds
>
> — `spec.md §5, AC-04, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [x] Write failing assertions for the three statements, each in its own section — `tests/skills/setup-instructions.test.cjs`
- [x] Say that success is not guaranteed before asking whether to try — `references/setup.md`
- [x] Report free space from `volumes` in every check — `references/setup.md`
- [x] For `test_image_gone`, say before asking that a failed or stopped repeat removes both confirmations (S6) — `references/setup.md`
- [x] Read the additions of T31, T34, T35, and T39 as one text and remove contradictions

## Edge cases

| Case | Behaviour |
|---|---|
| Every file is already in place | Free space is still reported |
| Free space could not be read | The agent says that it is unknown |

## Definition of Done

- [x] Setup-instructions.test.cjs fails if any of the three statements is missing from its section
- [x] The new tests fail before the change and pass after it
- [x] The whole suite passes: `node --test "tests/skills/*.test.cjs"`
- [x] `node --check` passes for every changed script
- [x] No file under `backend/` or `frontend/` changed
