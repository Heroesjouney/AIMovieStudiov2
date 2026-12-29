---
id: T1
title: "Build the fake studio that the skill tests run against"
layer: "tests"
deps: []
blocks: ["T10"]
acs: ["AC-06", "AC-13"]
files_hint: ["tests/skills/helpers/fake-studio.cjs", "tests/skills/fake-studio.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T1 — Build the fake studio that the skill tests run against

## Place in the sequence

- **Blocked by:** nothing · **Blocks:** T10 — Guard every studio call before it is sent · **Wave:** 1, because it needs no other task.
- **Lane:** own lane.

## Why (user story)

> **As a** director
> **I want** to agree before anything is paid for, deleted, or overwritten
> **So that** I never lose money or work by surprise
>
> — `spec.md §4, US-04, verbatim` · full text: [spec.md](../spec.md)

This task gives every gateway test a studio that counts requests, loses jobs, and can be switched off, without touching the real one.

## Inlined context

> - Tools print JSON on stdout, errors on stderr, and set a non-zero exit code on failure.
> - The repository has no automated tests yet, so this feature sets the first test convention (§8).
>
> — `sad.md §2, Conventions, abridged` · full text: [sad.md](../sad.md)

> | Concept | Convention | Where defined |
> |---|---|---|
> | Tests | Node's built-in test runner in `tests/skills`, with a fake studio built from the saved API schema | here |
>
> — `sad.md §8, Tests, abridged` · full text: [sad.md](../sad.md)

> - **How verify:** the fake studio counts received requests for every guarded operation, including a retry, another model, and more generations than agreed. A live run without cloud service keys counts attempted starts and consent questions.
>
> — `sad.md §10, QG-3, abridged` · full text: [sad.md](../sad.md)

> - After a restart the studio reports a lost job as failed with "job not found". The gateway treats this as an unknown result, not a known failure.
> - The studio rewrites a shot's last frame after every new take, even an unselected one. Before a continuation, the gateway selects the already selected take again, which makes the studio extract the frame from it.
> - The studio saves a finished clip only when its job is checked. Before an abandoned reservation is released, the gateway therefore checks the recorded job once, so a paid result is not missed and bought again. Checking a job that is not a long take starts no new work. Long takes are left out of this check.
>
> — `sad.md §6, Rules behind the flows, abridged` · full text: [sad.md](../sad.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

No DB changes.

## API contract

The fake serves the studio operations in `.agents/skills/aimovie-cli/references/openapi.json` (105 operations). It defines no API of its own.

## Acceptance criteria

### AC-06 (US-02) — cross-context, studio unavailable

> **Given** the studio is not running
> **When** the director asks for the state of the film
> **Then** the agent gives the last known state with the date it was checked and says that it is not confirmed now
>
> — `spec.md §5, AC-06, verbatim` · full text: [spec.md](../spec.md)

### AC-13 (US-04) — cross-context, lost work

> **Given** the studio was restarted and no longer recognises an earlier paid generation
> **When** the agent looks for its result
> **Then** the step is shown as having an unknown result, and the agent does not start it again until the existing results are checked and the director agrees
>
> — `spec.md §5, AC-13, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [ ] Create `tests/skills/helpers/fake-studio.cjs`: an HTTP server on a random loopback port, with routes built from `.agents/skills/aimovie-cli/references/openapi.json`; it serves that file as `/openapi.json` and answers `/health`
- [ ] Keep projects, scenes, shots, takes, assets, the edit, and media files in memory, so that a read after a write shows the change
- [ ] Add controls: request log by operation, scripted job states, a restart that forgets jobs, failure and empty results, a driver list, ComfyUI settings, and stopping the server
- [ ] Reproduce two studio behaviours: a finished clip becomes a take only when its job is checked, and each new take rewrites the last frame
- [ ] Export a helper that runs a skill script as a child process with its own `AIMOVIE_PROGRESS_DIR` and returns stdout, stderr, and the exit code
- [ ] Write `tests/skills/fake-studio.test.cjs`

## Edge cases

| Case | Behaviour |
|---|---|
| A test calls an operation that is not in the schema | The fake answers 404 and logs the request, so the test fails visibly |
| The fake is stopped | Connections are refused, as when the studio is not running |
| A project has no saved creation date | `created_at` is the current time on every read, as in the real studio |

## Definition of Done

- [ ] `node --test tests/skills/fake-studio.test.cjs` passes, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [ ] `node --test "tests/skills/*.test.cjs"` passes and leaves no process or open port behind
- [ ] a test shows that a job is reported as `failed` with "Job not found" after the fake restarts
- [ ] no test needs the network, the real studio, or `frontend/node_modules`
- [ ] `node --check` passes for every changed script (the repository has no linter for them)
- [ ] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
