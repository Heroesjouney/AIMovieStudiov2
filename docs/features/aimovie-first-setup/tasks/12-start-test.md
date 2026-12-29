---
id: T12
title: "Offer a test and start it in the test project"
layer: "app"
deps: ["T10", "T11"]
blocks: ["T13"]
acs: ["AC-11", "AC-12", "AC-14b"]
files_hint: [".agents/skills/aimovie-start/scripts/setup.cjs", ".agents/skills/aimovie-start/scripts/setup-rules.cjs", "tests/skills/setup-test-start.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T12 — Offer a test and start it in the test project

## Place in the sequence

- **Blocked by:** T10 — Offer, agree to, start, follow, and stop a download, T11 — Compare the checksums of files already in place · **Blocks:** T13 — Follow a test, confirm the model, and cancel only that test · **Wave:** 6, because it needs the results of T10, T11.
- **Lane:** shares `setup.cjs` with T4, T6, T7, T10, T11, T13, T14; shares `setup-rules.cjs` with T2, T3, T4, T5, T8, T13, T14 — serialized with them.

## Why (user story)

> **As a** director
> **I want** a real test image and a short test video
> **So that** I can trust the studio before starting a film
>
> — `spec.md §4, US-04, verbatim` · full text: [spec.md](../spec.md)

This task sends the two real generations that prove the models.

## Inlined context

> - One consent may name both tests only when both verdicts are "fits" and both models are ready. Otherwise the video test is offered separately after the image is confirmed. The video never starts before that. Each consent is used once per test, even if the test fails.
> - The image uses Z-Image Turbo. The video uses the studio's LTX Video 2.3 model with the test image as both the first and the last frame, which selects the two-frame workflow. The tool requests 4 seconds, because the workflow adds one frame and a request for 5 seconds would exceed the limit.
> - The consent is marked as used before the submission. If the answer to a submission is lost, the test counts as unknown and is never sent again without new consent.
>
> — `sad.md §6, Rules behind tests, abridged` · full text: [sad.md](../sad.md)

> - The test project has a name that says it is a setup test. If that name is taken by a project the record does not know, the tool picks another name and leaves that project alone.
> - The project is identified by its ID and creation date, so a later project with the same name is not mistaken for it.
>
> — `sad.md §6, Rules behind the record, abridged` · full text: [sad.md](../sad.md)

> | Aspect | Target | Measurement |
> |---|---|---|
> | Test size | 1 test video of ≤ 5 s | live run |
>
> — `spec.md §6, NFR, abridged` · full text: [spec.md](../spec.md)

> The studio also reports a connection lost after sending as "Failed to connect". That does not prove that the engine has no job, so the tool treats it as `test.unknown_result`.
>
> — `contracts/cli.md §6, test start, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

Found in the code on 2026-12-28: `generate_image` returns `metadata.prompt_id` and needs no project; `generate_shot_video` needs a shot, and with `last_frame_path` the studio uses the two-frame workflow. Set `skip_continuity` so that no other frame is used.

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `id` | string | required, `test-<uuid>` | |
| `state` | string | required | See below |
| `startedAt` | string | required | Written before the studio is called |
| `shotId`, `studioJobId` | string | set when known | |
| `engineJobId` | string | required for `running` | ComfyUI's `prompt_id`. The studio returns it only in the answer to the submission, so it is saved at once. Cancelling and reading the result depend on it |
| `waitFrom` | string | required for `running` | Start of the current 30-minute period. "Keep waiting" moves it to now |

— `data-model.md §Entities, test, abridged` · full text: [data-model.md](../data-model.md)

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `name` | string | required | Says that this is a setup test |
| `requestedAt` | string | required | Written before the studio is asked to create the project |
| `id`, `createdAt` | string | set together after creation | `createdAt` is the studio's text unchanged; it has no time zone. Both must match, because the studio builds the ID from the name and can reuse it |

— `data-model.md §Entities, test_project, abridged` · full text: [data-model.md](../data-model.md)

## API contract

- `test offer [--model M]` → `offerId`, `items`, `videoSeconds`, `withheld`.
- `test start` → `testId`, `model`, `studioModelId`, `state`, `startedAt`, `project`.

| Code | Exit | When |
|---|---|---|
| `consent.required` | 2 | `reasons`: `none_recorded`, `used_up`, or `changed` |
| `model.image_first` | 2 | The video is agreed, but the image test of the same consent did not succeed |
| `test.failed` | 1 | The engine or studio refused the job. `details.cause`, or `null` when it is not known |
| `test.unknown_result` | 3 | The answer was lost, or it held no engine job identity. It is never sent again without new consent |

— `contracts/cli.md §6, test start, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

- `test offer` also gives `model.not_ready`, `file.not_compared`, `file.mismatch`, and `test.in_progress`, plus the engine refusals of T6.

## Acceptance criteria

### AC-11 (US-04) — happy path, test

> **Given** all files and add-on nodes of the model being tested are in place and the generation engine sees them, whether or not the other model is ready
> **When** the director agrees to the named test generation or generations
> **Then** the agent makes one test image first and, once it has succeeded and the video model is ready, one short test video in the test project with the named local models, using the test image as both the first and the last frame of the video, confirms that both open, shows them to the director, and says that little movement in the video is expected
>
> — `spec.md §5, AC-11, verbatim` · full text: [spec.md](../spec.md)

### AC-12 (US-04) — domain invariant, local only

> **Given** the studio is set to use a remote generation engine, or it cannot be confirmed that the test would run on the director's own computer, which requires both an engine address that points to this computer (including the one used by the documented Docker setup) and the engine's program found running on it
> **When** the test would start
> **Then** the agent does not start it, explains why, and leaves that setting as it is
>
> — `spec.md §5, AC-12, verbatim` · full text: [spec.md](../spec.md)

### AC-14b (US-04) — error, failed test image

> **Given** the test image did not succeed
> **When** the agent reports it
> **Then** the video model is neither tested nor newly downloaded, both models stay not confirmed, the agent offers one new image attempt that needs consent, and it still proposes the planning skill for work that needs no generation
>
> — `spec.md §5, AC-14b, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [ ] `setup-rules.cjs`: which tests may be offered, and when the video may start
- [ ] `test offer`: store the offer, including a new image test when the test image is gone
- [ ] Create or reuse the test project; complete an interrupted creation; pick another name if it is taken
- [ ] `test start`: check again, use up the consent, save `starting`, submit, and save the engine's job identity at once
- [ ] `setup-test-start.test.cjs`: both models, a lost answer, a second start, and each refusal

## Edge cases

| Case | Behaviour |
|---|---|
| The answer to the submission is lost | `test.unknown_result`; never sent again without new consent |
| The image test of the same consent failed | `model.image_first` |
| A director's project has the same name | It is left alone; the tool picks another name |
| The engine becomes remote between offer and start | `engine.not_local`; nothing is sent |

## Definition of Done

- [ ] `node --test tests/skills/setup-test-start.test.cjs` passes, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [ ] two starts at the same time send one generation
- [ ] the fake studio received changes only for the test project
- [ ] the video request has equal first and last frames and `duration_seconds` 4
- [ ] `node --check` passes for every changed script (the repository has no linter for them)
- [ ] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
