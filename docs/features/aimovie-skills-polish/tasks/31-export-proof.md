---
id: T31
title: "Check every render and name sound that export loses"
layer: "app"
deps: ["T16","T17"]
blocks: ["T32"]
acs: ["AC-23","AC-24"]
files_hint: [".agents/skills/aimovie-cli/scripts/studio.cjs","docs/features/aimovie-skills-polish/contracts/cli.md","tests/skills/export-check.test.cjs","tests/skills/export-film.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T31 — Check every render and name sound that export loses

A fix from the [review of 2026-12-29](../_review/review-2026-12-29.md).

## Findings to fix

- **R7** (finding): A timed-out render resumes through generic generation handling, which reports success and releases the reservation without verifying the output or preserving draft status. Reproduced with one render submission: `resume` returned `done` and the export step had no file link and needed a recheck. Persist the export intent and route both completion paths through the same verifier. Evidence: `.agents/skills/aimovie-cli/scripts/studio.cjs:1076`, `.agents/skills/aimovie-cli/scripts/studio.cjs:1544`, `.agents/skills/aimovie-cli/scripts/studio.cjs:1587`.
- **R8** (finding): Final export can pass with missing sound. The renderer discards embedded track audio unless it is also on an audio track. The gateway neither reports that loss nor uses the probed output audio stream when evaluating a render. Disclose the known loss and refuse to mark a render complete when expected audio is absent. Evidence: `frontend/src/components/timeline/TimelineEditor.tsx:929`, `backend/api/routes_timeline.py:176`, `.agents/skills/aimovie-cli/scripts/studio.cjs:1415`, `.agents/skills/aimovie-cli/scripts/studio.cjs:1587`.

## Acceptance criteria

### AC-23 (US-08) — happy path

> **Given** the edit contains approved takes and sound
> **When** the director asks for the finished film
> **Then** before exporting, the agent confirms that every clip is available and names anything in the edit that the studio's export would lose, such as gaps, overlaps, speed changes, transitions, the start position of sound, or the picture shape, and offers to adjust the edit or hand it to an editor; export is marked done only when the result has the edit's aspect ratio, is at the edit's resolution or one the director chose, its length is within 0.5 seconds of the edit's length, and the director has accepted every named loss, with the accepted losses recorded in the journal; a loss that was not named beforehand keeps the export step open
>
> — `spec.md §5, AC-23, verbatim` · full text: [spec.md](../spec.md)

### AC-24 (US-08) — error

> **Given** a clip in the edit is missing, or is a take that the director has not approved; uploaded video, stills, previs renders, and sound need no approval and only have to be available
> **When** the director asks for export
> **Then** the agent stops before exporting and names the affected shots; if the director still wants the export, the result is called a draft and the export step stays open
>
> — `spec.md §5, AC-24, verbatim` · full text: [spec.md](../spec.md)

## Definition of Done

- [x] a resumed render passes the same checks as a direct one, and lost sound is named before export
- [x] the new tests fail before the fix and pass after it
- [x] the whole suite passes: `node --test "tests/skills/*.test.cjs"`
- [x] `node --check` passes for every changed script
- [x] no file under `backend/` or `frontend/` changed
