---
id: T1
title: "Build the fake engine, file source, and record builders for the setup tests"
layer: "tests"
deps: []
blocks: ["T6", "T9"]
acs: ["AC-06", "AC-10"]
files_hint: ["tests/skills/helpers/fake-engine.cjs", "tests/skills/helpers/file-source.cjs", "tests/skills/helpers/setup-records.cjs", "tests/skills/setup-fakes.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T1 — Build the fake engine, file source, and record builders for the setup tests

## Place in the sequence

- **Blocked by:** nothing · **Blocks:** T6 — Read the engine and confirm that it runs on this computer, T9 — Download and verify files in a background process · **Wave:** 1, because it needs no other task.
- **Lane:** own lane.

## Why (user story)

> **As a** director
> **I want** a plain verdict on my computer and what is missing
> **So that** I can decide whether to spend time and disk space
>
> — `spec.md §4, US-02, verbatim` · full text: [spec.md](../spec.md)

> **As a** director
> **I want** the agent to download the needed files after I agree
> **So that** I do not search for them or put them in the wrong place
>
> — `spec.md §4, US-03, verbatim` · full text: [spec.md](../spec.md)

This task builds the stand-ins that later tests use to prove that a silent engine is not reported as missing files and a damaged download is not reported as installed.

## Inlined context

> | Concept | Convention | Where defined |
> |---|---|---|
> | Tests | A fake studio, a fake engine, and a local file source with small sample files | here |
>
> — `sad.md §8, Tests, abridged` · full text: [sad.md](../sad.md)

> - **How verify:** automated tests with a local file source count requests, stop the download process 20 times at different points, serve damaged files and redirects to other hosts, and simulate a full disk.
> - **How verify:** automated tests with a simulated silent engine, an engine that fails a video while the studio still says "processing", and a simulated clock. Before merge, 3 of 3 consecutive live runs end with a confirmed image and 1 test video of ≤ 5 s.
> - **How verify:** an automated comparison before and after. The fake studio fails the test if it receives any operation outside the test project other than reading. A further test puts a non-ComfyUI program on the engine's port.
> - **How verify:** a timed automated test, including an engine that accepts a connection and never answers.
>
> — `sad.md §10, QG-1 to QG-4, abridged` · full text: [sad.md](../sad.md)

> - Local execution needs three facts: the studio's engine address points to this computer (loopback, or `host.docker.internal` in the documented Docker setup), the studio does not mark it as remote, and the program listening on that port here is ComfyUI. A tunnel to another computer fails the third fact. If a fact cannot be read, the run counts as not confirmed.
>
> — `sad.md §6, Rules behind the check, abridged` · full text: [sad.md](../sad.md)

> Builder functions in `tests/skills` create records and source lists. Names are invented, sample files are a few kilobytes, and sources use a local server and `example.test`.
>
> — `data-model.md §Test fixtures, abridged` · full text: [data-model.md](../data-model.md)

Found in the code on 2026-12-28: `tests/skills/helpers/fake-studio.cjs` already serves the studio API, takes `comfyConfig`, counts requests, and overrides one operation with `respond`. Reuse it unchanged; the sibling feature `aimovie-skills-polish` depends on it.

The studio reads ComfyUI at `/prompt`, `/history/{prompt_id}`, `/object_info/{node}`, and `/view`. `/system_stats`, `/queue`, and `/interrupt` are ComfyUI's own addresses.

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

| Fixture | Used for |
|---|---|
| No record, just-launch choice, started, declined, completed | AC-01, AC-01b, AC-02 |
| Completed record with a missing file, a changed file, a missing engine folder, and a silent engine | AC-06, AC-17 |
| Consents that match, are used up, or differ in one of file, size, source, destination | AC-07, AC-15 |
| Source list with an incomplete entry, an account-only file, and no checksum | AC-08, AC-10 |
| Partial files: interrupted, damaged, renamed but not recorded, and with a process that died | AC-10, AC-15 |
| Tests in each state, including `starting` left behind | AC-13 |
| Test project: recorded, creation interrupted, and another project with the same name | AC-19, AC-20 |

— `data-model.md §Test fixtures, abridged` · full text: [data-model.md](../data-model.md)

## API contract

Internal — no API surface.

## Acceptance criteria

### AC-06 (US-02) — cross-context, engine does not answer

> **Given** the generation engine is not responding
> **When** the agent checks the starter files
> **Then** the engine is called not responding rather than missing, the director is asked whether it is installed if its folder is not known, files that cannot be confirmed are shown as not checked rather than missing, no download of them is offered on that basis, and models confirmed earlier stay confirmed
>
> — `spec.md §5, AC-06, verbatim` · full text: [spec.md](../spec.md)

### AC-10 (US-03) — error, interrupted or damaged file

> **Given** a download was interrupted or the finished file does not match its expected size or published checksum
> **When** the agent checks the result
> **Then** the file is not counted as installed, the agent says what happened, and a retry of the same file is possible without new consent and without disturbing files that are already complete; where no checksum is published, the agent says that only the size was checked
>
> — `spec.md §5, AC-10, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [ ] `helpers/fake-engine.cjs`: run the fake as its own process from a temporary `ComfyUI` folder with a `main.py`, so that finding the program behind a port is tested for real; script its nodes, folders, memory, queue, and history, and log requests
- [ ] `helpers/file-source.cjs`: a local HTTPS server with byte ranges; it can cut the connection at a byte, change content, ignore ranges, redirect, and answer 401 or 403. Create its test certificate while the test runs
- [ ] `helpers/setup-records.cjs`: builders for setup records and source lists, with invented names and files of a few kilobytes
- [ ] `setup-fakes.test.cjs`: one test for each behaviour above

## Edge cases

| Case | Behaviour |
|---|---|
| The engine accepts a connection and never answers | The fake holds the connection until the test ends |
| Another program holds the engine's port | A mode without ComfyUI's answers and without its `main.py` |
| A test stops early | The engine process, servers, and temporary folders are removed |

## Definition of Done

- [ ] `node --test tests/skills/setup-fakes.test.cjs` passes, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [ ] each failure mode of the engine and the file source has a test
- [ ] no test reaches an address outside this computer
- [ ] `fake-studio.cjs` is unchanged
- [ ] `node --check` passes for every changed script (the repository has no linter for them)
- [ ] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
