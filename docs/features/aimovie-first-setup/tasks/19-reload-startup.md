---
id: T19
title: "Recognize the studio server when it runs with reload"
layer: "infra"
deps: ["T6"]
blocks: ["T28"]
acs: ["AC-11","AC-12"]
files_hint: [".agents/skills/aimovie-start/scripts/engine.cjs",".agents/skills/aimovie-start/scripts/setup.cjs","tests/skills/setup-engine.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T19 — Recognize the studio server when it runs with reload

A fix from the [review of 2026-12-29](../_review/review-2026-12-29.md).

## Findings to fix

- **R2** (finding): The documented native startup uses reload mode. When both the reloader and the worker own the listening socket, the single-PID check cannot establish settings freshness and blocks generation. In Docker, a loopback address inside the container can also be mistaken for the same address on the host. Identify the effective backend and engine in their actual runtime or use a documented startup mode the tool can verify.
- **R2** (recheck): Reproduced on native startup. A uvicorn server with `--reload` had two listening processes and `fresh: false`; the same server without it had one and `fresh: true`. `start.cjs` omits `--reload`. The Docker part was not tested.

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

## Definition of Done

- [x] a server and its reload worker sharing one port give a readable start time, and two unrelated listeners do not
- [x] the new test fails before the fix and passes after it
- [x] the whole suite passes: `node --test "tests/skills/*.test.cjs"`
- [x] `node --check` passes for every changed script
- [x] no file under `backend/` or `frontend/` changed
