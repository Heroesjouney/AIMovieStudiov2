---
id: T35
title: "Keep changes outside the plan away from planned steps"
layer: "app"
deps: ["T34"]
blocks: ["T36"]
acs: ["AC-18","AC-19","AC-32"]
files_hint: [".agents/skills/aimovie-cli/scripts/studio.cjs","docs/features/aimovie-skills-polish/contracts/cli.md","tests/skills/recording.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T35 — Keep changes outside the plan away from planned steps

A fix from the [second review of 2026-12-29](../_review/review-2026-12-29-2.md).

## Findings to fix

- **N2** (finding): High. Changing a shot or scene outside the plan completes an unrelated unlinked step, links it to the old object, and returns `outsidePlan: false`. `contracts/cli.md:334` allows it. Use unlinked steps only for work that creates an object or adds the missing result, and correct the contract. Evidence: `studio.cjs:238-243`.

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

### AC-32 (US-06) — cross-context, work outside the plan

> **Given** a film has an approved plan and the director asks for an action that no step covers
> **When** the agent has carried it out, with the consent and reservation that AC-10, AC-11, and AC-14 require for actions that are not safe
> **Then** the work is recorded in the journal's history, the agent proposes matching steps for approval, and the plan and its next step stay unchanged unless the director agrees
>
> — `spec.md §5, AC-32, verbatim` · full text: [spec.md](../spec.md)

## Definition of Done

- [x] changing an object that is not in the plan completes no planned step and is reported as outside the plan, and the contract says so
- [x] the new tests fail before the fix and pass after it
- [x] the whole suite passes: `node --test "tests/skills/*.test.cjs"`
- [x] `node --check` passes for every changed script
- [x] no file under `backend/` or `frontend/` changed
