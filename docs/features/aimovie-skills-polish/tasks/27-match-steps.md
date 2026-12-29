---
id: T27
title: "Credit work to the step it belongs to"
layer: "app"
deps: ["T11","T12"]
blocks: ["T32"]
acs: ["AC-18","AC-19"]
files_hint: [".agents/skills/aimovie-cli/scripts/studio.cjs","tests/skills/recording.test.cjs","tests/skills/confirm.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T27 — Credit work to the step it belongs to

A fix from the [review of 2026-12-29](../_review/review-2026-12-29.md).

## Findings to fix

- **R16** (finding): High. Work is credited to another step in the same scene, even a finished one, because a shared parent scene counts as a match. Linking to a shot never matches its step, and a linked `clips_in_edit` step is reported as outside the plan. Match the object being created or changed and prefer unfinished steps. Reproduced. Evidence: `.agents/skills/aimovie-cli/scripts/studio.cjs:170`, `.agents/skills/aimovie-cli/scripts/studio.cjs:210`.
- **R19** (finding): Medium. A generated library image never links its asset, so its step cannot be confirmed. Link the saved asset ID. Reproduced. Evidence: `.agents/skills/aimovie-cli/scripts/studio.cjs:974`, `.agents/skills/aimovie-cli/scripts/studio.cjs:1084`.

## Acceptance criteria

### AC-18 (US-06) — happy path

> **Given** a film with a journal, with only a draft plan, or with no journal yet
> **When** the director creates, changes, or generates something through any of the skills
> **Then** the matching step and its scene or shot link are updated as part of that work, without a duplicate entry for a planned shot; a film without a journal gets one without a plan at the first change and the work goes into its history, and with only a draft plan the work goes into the history and the matching draft step is marked done once confirmed, while the draft still awaits approval
>
> — `spec.md §5, AC-18, verbatim` · full text: [spec.md](../spec.md)

### AC-19 (US-06) — domain invariant

> **Given** an action finished but its done-criterion has not been confirmed in the studio
> **When** the agent updates the journal
> **Then** the step is not marked done, a step that produces a take also needs the director's recorded approval of that take, and the journal refuses to close a stage or film that has any step not done or skipped; a step is skipped only when the director agrees, with the reason recorded
>
> — `spec.md §5, AC-19, verbatim` · full text: [spec.md](../spec.md)

## Definition of Done

- [x] two steps in one scene each get their own work, and a generated library image completes its step
- [x] the new tests fail before the fix and pass after it
- [x] the whole suite passes: `node --test "tests/skills/*.test.cjs"`
- [x] `node --check` passes for every changed script
- [x] no file under `backend/` or `frontend/` changed
