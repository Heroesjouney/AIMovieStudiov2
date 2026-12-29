---
id: T42
title: "Bring open questions and the waived live runs up to date"
layer: "docs"
deps: []
blocks: ["T43"]
acs: ["AC-08", "AC-11"]
files_hint: ["docs/features/aimovie-first-setup/spec.md", "docs/features/aimovie-first-setup/sad.md", "docs/features/aimovie-first-setup/data-model.md", "docs/features/aimovie-first-setup/tasks/18-live-run.md", "docs/features/aimovie-first-setup/tasks/tracker.md", "docs/features/aimovie-first-setup/tasks/_epic.md"]
owner: "neskor"
estimate: "S"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T42 — Bring open questions and the waived live runs up to date

## Place in the sequence

- **Blocked by:** — · **Blocks:** T43 — Test the corrected path as a whole and update the architecture · **Wave:** 1, needs only finished tasks.
- **Lane:** shares files with T37 — serialized.

## Why (user story)

> **As a** director
> **I want** a real test image and a short test video
> **So that** I can trust the studio before starting a film
>
> — `spec.md §4, US-04, verbatim` · full text: [spec.md](../spec.md)

This task keeps the documents honest about what a real result has proven.

## Inlined context

> **S12.** Two open questions in `spec.md` §8 were due before implementation and remain open. The source question is answered but not closed. T18 is `done` although its definition of done requires three live runs and the owner waived them. Set new due dates, close the answered question, and mark T18 as waived.
>
> Evidence: Read. `spec.md:248-250`, `tasks.json`, `_audit/live-run.md`
>
> — `_review/review-2026-12-29-2.md §Findings, S12, verbatim` · full text: [review](../_review/review-2026-12-29-2.md)

In the review, script paths are relative to `.agents/skills/aimovie-start/`, and line numbers refer to revision `ffe71a9`.

> Close the source question, move the other two to "before merge", and mark T18 as waived by the owner.
>
> — `_review/review-2026-12-29-2.md §Dispositions, S12, abridged` · full text: [_review/review-2026-12-29-2.md](../_review/review-2026-12-29-2.md)

> - [x] Does the two-frame video model produce a clip the studio accepts in a live run? Default now: treat it as unproven and do not merge until one run succeeds. — owner: neskor, due: before sdd:implement
>
> — `spec.md §8, Open questions, abridged` · full text: [spec.md](../spec.md)

The waiver covers this development stage only. The rule not to merge before one successful run stays. The five sources, sizes, checksums, and licenses are in `sources.json` and `tasks/03-source-list.md`.

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

> Their sizes, checksums, licenses, and sources are still open (spec §8) and are not filled in here.
>
> — `data-model.md §Entities: approved source list, note, abridged` · full text: [data-model.md](../data-model.md)

Replace this sentence with a pointer to `sources.json`. No field changes.

## API contract

Internal — no API surface.

## Acceptance criteria

### AC-08 (US-03) — domain invariant, approved sources

> **Given** a needed file is not in the approved source list, or its source requires an account or acceptance of terms
> **When** the agent prepares the download list
> **Then** the agent does not download that file, does not look for a substitute, offers none of that model's other files until the blocked file is in place, and explains what the director would have to do, while the other model can continue; a file the director puts in place is accepted only if it matches the size and any published checksum in the approved source list, so a model whose file has no approved entry stays unavailable
>
> — `spec.md §5, AC-08, verbatim` · full text: [spec.md](../spec.md)

### AC-11 (US-04) — happy path, test

> **Given** all files and add-on nodes of the model being tested are in place and the generation engine sees them, whether or not the other model is ready
> **When** the director agrees to the named test generation or generations
> **Then** the agent makes one test image first and, once it has succeeded and the video model is ready, one short test video in the test project with the named local models, using the test image as both the first and the last frame of the video, confirms that both open, shows them to the director, and says that little movement in the video is expected
>
> — `spec.md §5, AC-11, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [x] Tick the source question and name where the answer is; set the video and memory questions to "before merge" — `spec.md` §8
- [x] Make the same three changes in §11, and close its question about add-on nodes: every node type of both workflows is part of ComfyUI (`tasks/03-source-list.md`) — `sad.md`
- [x] Correct the sentence above — `data-model.md`
- [x] State the waiver and the 0 live runs in the task and its rows; keep `status: done`, because no other status exists for it — `tasks/18-live-run.md`, `tasks/tracker.md`, `tasks/_epic.md`

## Edge cases

| Case | Behaviour |
|---|---|
| A reader opens only the tracker | It shows that T18 was waived, not proven |
| A question about the live run | It stays open and blocks the merge |

## Definition of Done

- [x] No question in spec.md §8 or sad.md §11 is due before a finished stage, node --test "tests/skills/setup-sources.test.cjs" passes, and every T18 row says waived
- [x] The whole suite passes: `node --test "tests/skills/*.test.cjs"`
- [x] No file under `backend/` or `frontend/` changed
