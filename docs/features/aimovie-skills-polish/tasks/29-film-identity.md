---
id: T29
title: "Link projects without a date and check names before creation"
layer: "app"
deps: ["T8","T10"]
blocks: ["T32"]
acs: ["AC-08"]
files_hint: [".agents/skills/aimovie-guide/scripts/journal.cjs",".agents/skills/aimovie-cli/scripts/studio.cjs","tests/skills/identity.test.cjs","tests/skills/inputs.test.cjs"]
owner: "neskor"
estimate: "S"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T29 — Link projects without a date and check names before creation

A fix from the [review of 2026-12-29](../_review/review-2026-12-29.md).

## Findings to fix

- **R18** (finding): Medium. `create_project` can exit as refused after the project was created, when a journal with the same name exists. Check before creating, or return the project with the question. Reproduced. Evidence: `.agents/skills/aimovie-cli/scripts/studio.cjs:805`, `.agents/skills/aimovie-guide/scripts/journal.cjs:931`.
- **R26** (finding): Medium. A studio project without a stable creation date stays locked even after the director links it. Accept the confirmed link. Reproduced. Evidence: `.agents/skills/aimovie-cli/scripts/studio.cjs:181`, `.agents/skills/aimovie-guide/scripts/journal.cjs:923`.

## Acceptance criteria

### AC-08 (US-02) — domain invariant

> **Given** two films share a name or a studio identity, or a journal belongs to a different copy of the studio
> **When** the agent looks for the film's journal
> **Then** the agent does not mix their records, explains the mismatch, and asks the director which film is meant; if the director confirms that the journal is for this film, it is linked to the current project with its plan and history kept and its done steps shown as needing a recheck, otherwise it stays unchanged, and the answer is recorded so that the same question is not asked again
>
> — `spec.md §5, AC-08, verbatim` · full text: [spec.md](../spec.md)

## Definition of Done

- [x] a refused creation leaves no project, and a confirmed link is not asked about again
- [x] the new tests fail before the fix and pass after it
- [x] the whole suite passes: `node --test "tests/skills/*.test.cjs"`
- [x] `node --check` passes for every changed script
- [x] no file under `backend/` or `frontend/` changed
