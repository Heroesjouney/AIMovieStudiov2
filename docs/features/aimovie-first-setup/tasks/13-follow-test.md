---
id: T13
title: "Follow a test, confirm the model, and cancel only that test"
layer: "app"
deps: ["T12"]
blocks: ["T14"]
acs: ["AC-11", "AC-13", "AC-14"]
files_hint: [".agents/skills/aimovie-start/scripts/setup.cjs", ".agents/skills/aimovie-start/scripts/setup-rules.cjs", "tests/skills/setup-test-status.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T13 — Follow a test, confirm the model, and cancel only that test

## Place in the sequence

- **Blocked by:** T12 — Offer a test and start it in the test project · **Blocks:** T14 — Give the final report and delete the test project after consent · **Wave:** 7, because it needs the results of T12.
- **Lane:** shares `setup.cjs` with T4, T6, T7, T10, T11, T12, T14; shares `setup-rules.cjs` with T2, T3, T4, T5, T8, T12, T14 — serialized with them.

## Why (user story)

> **As a** director
> **I want** a real test image and a short test video
> **So that** I can trust the studio before starting a film
>
> — `spec.md §4, US-04, verbatim` · full text: [spec.md](../spec.md)

This task turns a finished generation into proof, and a failed one into a plain explanation.

## Inlined context

> - The tool decides from ComfyUI's own record whether a test failed. If the studio restarted and lost the job, the test failed with that known cause, even if the engine finished.
> - At the waiting limit the tool asks, and it never stops a test by itself. "Keep waiting" starts a new 30-minute period.
> - Cancelling uses the saved job identity. A waiting job is removed from the queue by identity. A running job is stopped only after the tool has just read that it is the one running.
> - An image opens when the whole file can be read as an image. A video opens when the studio could extract a frame from it. If the studio cannot do that, the director is asked whether the video plays, and `answer` records it.
>
> — `sad.md §6, Rules behind tests, abridged` · full text: [sad.md](../sad.md)

> | Aspect | Target | Measurement |
> |---|---|---|
> | Waiting limit | progress reported at least every 60 s during downloads and tests; for tests only, the director is asked whether to keep waiting after 30 min without a result and every 30 min after that | automated test with a simulated silent engine |
>
> — `spec.md §6, NFR, abridged` · full text: [spec.md](../spec.md)

> - At most one test in the record is in a state that is not final.
> - `starting` left behind by a command that ended becomes `unknown`. It is never submitted again.
> - "Waiting limit reached" is not stored. It is computed from `waitFrom`.
>
> — `data-model.md §Entities, test, abridged` · full text: [data-model.md](../data-model.md)

Found in the code on 2026-12-28: the studio stores a video take only when its status is read, and `check_video_status` needs `model_id=ltx_video_2_3`. An image goes to `/assets/generated/`; `save-generated` puts a copy into the test project.

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `at` | string | required | |
| `studioModelId` | string | required | For example `z_image` or `ltx_video_2_3` |
| `testId` | string | required | The test that proved it |
| `provenBy` | string | `tool` or `director` | `director` when the studio could not extract a frame and the director said that the video plays |
| `result` | object `{path, sha256}` | required | The video test needs the image as its first and last frame. The file may be gone later; the confirmation stays |

— `data-model.md §Entities, confirmation, abridged` · full text: [data-model.md](../data-model.md)

`completedAt` is set in the write that first leaves both models confirmed.

## API contract

| `state` | Meaning and next step |
|---|---|
| `starting` | The start command has not finished. After 120 seconds it counts as left behind and becomes `unknown` |
| `running` | The agent reports progress at least every 60 seconds. If `waitingLimitReached` is `true`, it asks whether to keep waiting |
| `awaiting_director` | The video exists, but the studio could not read a frame. The agent asks whether it plays, then sends `video_plays` |
| `succeeded` | The model is confirmed. The agent shows the result; for a video, it says that little movement is expected |
| `failed` | Not confirmed. `cause` is `null` when it is not known, and the agent says so |
| `stopped` | The director stopped it. Not confirmed |
| `unknown` | The outcome is not known. Earlier confirmations stay |

— `contracts/cli.md §6, test status, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

| Code | When |
|---|---|
| `test.not_running` | There is nothing to wait for or cancel |
| `engine.not_responding` | `test cancel` only. The test stays `running` |

— `contracts/cli.md §6, test wait and test cancel, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

- `answer` gains `video_plays`: `true` confirms the video model, `false` fails the test.

## Acceptance criteria

### AC-11 (US-04) — happy path, test

> **Given** all files and add-on nodes of the model being tested are in place and the generation engine sees them, whether or not the other model is ready
> **When** the director agrees to the named test generation or generations
> **Then** the agent makes one test image first and, once it has succeeded and the video model is ready, one short test video in the test project with the named local models, using the test image as both the first and the last frame of the video, confirms that both open, shows them to the director, and says that little movement in the video is expected
>
> — `spec.md §5, AC-11, verbatim` · full text: [spec.md](../spec.md)

### AC-13 (US-04) — error, failed or silent test

> **Given** a test generation fails, or the director chooses to stop when asked at the waiting limit
> **When** the agent reports it
> **Then** the agent names the cause if it is known, says plainly when it is not, does not start the test again without the director's agreement, and does not call that model ready; a stopped test is cancelled in the generation engine without touching any other work there, and while the director chooses to wait the test counts as unfinished, not failed
>
> — `spec.md §5, AC-13, verbatim` · full text: [spec.md](../spec.md)

### AC-14 (US-04) — happy path, partly working

> **Given** the test image succeeded and the test video did not
> **When** setup ends for now
> **Then** the setup record shows images as confirmed and video as not confirmed, setup is not called complete, and the agent still proposes the planning skill for the plan and storyboard while saying that the video stage is not available yet
>
> — `spec.md §5, AC-14, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [ ] `test status`: read the engine's queue and history for this job, collect the result through the studio, and check that it opens
- [ ] Confirm the model, or save the failure with a shortened cause without addresses
- [ ] `test wait` and `test cancel`: read the running job again just before stopping it
- [ ] `answer video_plays` for a video without a readable frame
- [ ] `setup-test-status.test.cjs`: each state, a simulated clock for 30 minutes, and other work in the queue

## Edge cases

| Case | Behaviour |
|---|---|
| The studio says "processing" but the engine failed | `failed`, with the engine's cause |
| The studio restarted and lost the job | `failed` with that cause, even if the engine finished |
| The engine is silent | The test stays `running` |
| The job finishes just before the cancellation | The real result is returned |

## Definition of Done

- [ ] `node --test tests/skills/setup-test-status.test.cjs` passes, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [ ] each state in the table has a test
- [ ] other jobs in the fake engine finish after a cancellation
- [ ] a video that failed leaves the image confirmed
- [ ] `node --check` passes for every changed script (the repository has no linter for them)
- [ ] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
