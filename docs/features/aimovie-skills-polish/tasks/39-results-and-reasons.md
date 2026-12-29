---
id: T39
title: "Collect every saved result and report the real outcome"
layer: "app"
deps: ["T24","T25","T32"]
blocks: []
acs: ["AC-13","AC-15","AC-22"]
files_hint: [".agents/skills/aimovie-cli/scripts/studio.cjs",".agents/skills/aimovie-guide/scripts/journal.cjs","tests/skills/jobs.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T39 — Collect every saved result and report the real outcome

A fix from the [second review of 2026-12-29](../_review/review-2026-12-29-2.md).

## Findings to fix

- **N7** (finding): Medium. A refused shot variation returns `journal.not_recorded` ("The studio made the change") instead of `generation.failed`, because only the top-level `status` is read. Read the nested `generation` too. Evidence: `studio.cjs:812`, `studio.cjs:1012-1019`, `backend/api/routes_shots.py:1050`.
- **N8** (finding): Medium. An image submitted without waiting under a name with `&`, `?`, or `#` can never be collected: the journal drops the name as if it were a link, and the reservation stays. `description` is lost for every name. Filter only link fields, and keep the description. Evidence: `journal.cjs:756`, `studio.cjs:1414-1422`.
- **N9** (finding): Medium. A saved sound with `#` in its name, or a take that the studio left at the provider's address, is reported as `generation.no_file`. The step returns to `todo`, so the director may pay again. Encode path segments, and report a take kept at a remote address. Evidence: `studio.cjs:399-402`, `studio.cjs:1361-1366`, `backend/api/routes_shots.py:1174-1188`.
- **N14** (finding): Low. The studio's reason for a failure is replaced by `failed` or `submission_failed`. Pass on `error_message`, `error`, or `message`. Evidence: `studio.cjs:1047`, `studio.cjs:1311`.
- **N15** (finding): Low. After HTTP 500 on an approved upload, the step stays `in_progress` and the error does not name the reservation. By reading, deletions follow the same path. Return the unknown outcome with exit code 3 and set `unknown_result`. Evidence: `studio.cjs:968-975`.

## Acceptance criteria

### AC-13 (US-04) — cross-context, lost work

> **Given** the studio was restarted and no longer recognises an earlier paid generation
> **When** the agent looks for its result
> **Then** the step is shown as having an unknown result, and the agent does not start it again until the existing results are checked and the director agrees
>
> — `spec.md §5, AC-13, verbatim` · full text: [spec.md](../spec.md)

### AC-15 (US-04) — error, abandoned reservation

> **Given** a session ended while a step was reserved, and the director confirms that it is no longer working
> **When** a later session reaches that step
> **Then** the agent looks at the saved results first, asks for consent before any check that could spend money beyond what the director already agreed to (AC-12), and releases the reservation only after telling the director what it found and getting their confirmation
>
> — `spec.md §5, AC-15, verbatim` · full text: [spec.md](../spec.md)

### AC-22 (US-07) — error, sound

> **Given** a sound generation reports that it finished but produced no file
> **When** the agent checks the result
> **Then** the step is not marked done, and the agent explains the problem and offers to use a ready sound file
>
> — `spec.md §5, AC-22, verbatim` · full text: [spec.md](../spec.md)

## Definition of Done

- [x] names with special characters are collected, remote takes are reported, and refused or lost work names its real outcome
- [x] the new tests fail before the fix and pass after it
- [x] the whole suite passes: `node --test "tests/skills/*.test.cjs"`
- [x] `node --check` passes for every changed script
- [x] no file under `backend/` or `frontend/` changed
