---
id: T26
title: "Finish a download on a disk without hard links"
layer: "infra"
deps: ["T9"]
blocks: ["T28"]
acs: ["AC-10"]
files_hint: [".agents/skills/aimovie-start/scripts/download.cjs","tests/skills/setup-download-process.test.cjs"]
owner: "neskor"
estimate: "S"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T26 — Finish a download on a disk without hard links

A fix from the [review of 2026-12-29](../_review/review-2026-12-29.md).

## Findings to fix

- **R17** (finding): On a disk without hard links a verified download cannot be published and is reported as `connection_lost` on every retry.

## Acceptance criteria

### AC-10 (US-03) — error, interrupted or damaged file

> **Given** a download was interrupted or the finished file does not match its expected size or published checksum
> **When** the agent checks the result
> **Then** the file is not counted as installed, the agent says what happened, and a retry of the same file is possible without new consent and without disturbing files that are already complete; where no checksum is published, the agent says that only the size was checked
>
> — `spec.md §5, AC-10, verbatim` · full text: [spec.md](../spec.md)

## Definition of Done

- [x] a verified file is published without hard links and an existing file is never overwritten
- [x] the new test fails before the fix and passes after it
- [x] the whole suite passes: `node --test "tests/skills/*.test.cjs"`
- [x] `node --check` passes for every changed script
- [x] no file under `backend/` or `frontend/` changed
