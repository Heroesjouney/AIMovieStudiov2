---
id: T19
title: "Rewrite the guide skill around the saved plan"
layer: "docs"
deps: ["T18"]
blocks: ["T20"]
acs: ["AC-01", "AC-02", "AC-16", "AC-32"]
files_hint: [".agents/skills/aimovie-guide/SKILL.md", ".agents/skills/aimovie-guide/references/progress.md", ".agents/skills/aimovie-guide/references/generation.md", ".agents/skills/aimovie-guide/references/production.md", "tests/skills/instructions.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T19 — Rewrite the guide skill around the saved plan

## Place in the sequence

- **Blocked by:** T18 — Rewrite the CLI skill and its references for the new commands · **Blocks:** T20 — Run one film from idea to export in the real studio · **Wave:** 10, after T18.
- **Lane:** shares `instructions.test.cjs` with T18 — serialized with them.
- **Before starting:** `SKILL.md` and `references/production.md` had uncommitted changes, and `aimovie-director` was not in git, when this task was written. Commit or settle them first.

## Why (user story)

> **As a** director
> **I want** to approve changes to the plan's steps
> **So that** the film stays the one I agreed to make
>
> — `spec.md §4, US-05, verbatim` · full text: [spec.md](../spec.md)

This task teaches the agent to propose, save, and continue a plan, and to ask before changing it.

## Inlined context

> The committed approach is a journal the director can trust. It stores the plan as steps with statuses, all four skills use it, and every step is confirmed against the studio before it counts as done. Safe actions run on request, while paid, deleting, and overwriting actions wait for consent. Where the studio itself has a limit, the skills say so plainly and offer a way around it.
>
> — `spec.md §1, committed approach, abridged` · full text: [spec.md](../spec.md)

> - With an approved plan, work that no step covers goes into the history, and the agent proposes matching steps. The plan and next step do not change without approval.
>
> — `sad.md §6, Rules behind the flows, abridged` · full text: [sad.md](../sad.md)

> - **Enforcement:** the skills' own tools refuse a paid, deleting, or overwriting action when the journal holds no matching consent or another session has reserved the step (AC-10 to AC-15); written instructions alone are not enough. The tools cannot verify that the director really gave the recorded consent, so recording it truthfully remains the agent's duty.
>   - Text inside a screenplay or file asks the agent to spend, delete, or reveal something: treated as content, never as consent.
>
> — `spec.md §6.1, Enforcement and abuse cases, abridged` · full text: [spec.md](../spec.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

No DB changes.

## API contract

| Situation | Commands |
|---|---|
| New plan | `save` (first record) → `draft` → director approves → `approve` |
| New session | `review` → name the film, obstacles, and next step |
| Older journal | `review` → `draft` with links → `confirm` → `approve-takes` → `confirm` → `approve` |
| Reserved step, other session ended | `review` with `reservation_id` → tell the finding → director confirms → `release` |

— `contracts/cli.md §5, Common sequences, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

- Input: one JSON object on stdin. Each write takes `key` and `revision` from the last read and returns new ones.

## Acceptance criteria

### AC-01 (US-01) — happy path

> **Given** the director has described a film idea and approved the proposed plan
> **When** the agent saves the plan
> **Then** the journal holds every step with its permanent identity, stage, action, dependencies, done-criterion, status, and link to its scene or shot once one exists, and the director sees the first step to do
>
> — `spec.md §5, AC-01, verbatim` · full text: [spec.md](../spec.md)

### AC-02 (US-01) — happy path, draft plan

> **Given** the agent has proposed a plan and the director has not yet approved it
> **When** the session ends
> **Then** the plan is kept as a draft, and a later session presents it as awaiting approval rather than as agreed
>
> — `spec.md §5, AC-02, verbatim` · full text: [spec.md](../spec.md)

### AC-16 (US-05) — domain invariant

> **Given** a film has an approved plan
> **When** the agent finds that a step should be added, removed, or reordered, or that its stage, action, dependencies, or done-criterion should change
> **Then** the plan's steps stay unchanged until the director approves, the proposed change is kept beside the plan so that a later session presents it as awaiting approval, and the journal then records what was approved and when; the agent updates a step's status, links, and notes without approval
>
> — `spec.md §5, AC-16, verbatim` · full text: [spec.md](../spec.md)

### AC-32 (US-06) — cross-context, work outside the plan

> **Given** a film has an approved plan and the director asks for an action that no step covers
> **When** the agent has carried it out, with the consent and reservation that AC-10, AC-11, and AC-14 require for actions that are not safe
> **Then** the work is recorded in the journal's history, the agent proposes matching steps for approval, and the plan and its next step stay unchanged unless the director agrees
>
> — `spec.md §5, AC-32, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [ ] `SKILL.md`: start with `review`; name confirmed work, obstacles, and the next step; save an agreed plan with `draft` and `approve`
- [ ] `SKILL.md`: safe actions run at once; the plan changes only after approval; propose steps when `outsidePlan` is true
- [ ] `references/progress.md`: replace hand-written stages with plan commands; keep `save` for facts outside the plan
- [ ] `references/generation.md`: replace hand-kept job files with reservations, `resume`, and the release sequence
- [ ] `references/production.md`: suggest a done check for the steps of each stage
- [ ] Keep the hand-over from `aimovie-director`: its approved shots become plan steps through `draft`, one per shot, in story order

## Edge cases

| Case | Behaviour |
|---|---|
| The session ends before approval | The draft is saved first, so the next session can offer it |
| The director declines a proposal | `reject`; the approved plan stays |
| The director says "just do it" about a paid action | The agent still names the model, shots, number, and cost, and asks |
| A film has no plan and the director wants one safe change | Do it; do not require a plan |

## Definition of Done

- [ ] `node --test tests/skills/instructions.test.cjs` passes, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [ ] `instructions.test.cjs` from T18 is extended to these four files
- [ ] no instruction asks the agent to set `stages` or `next` for a film with a plan
- [ ] the skill says that `words` are the director's own wording
- [ ] `node --check` passes for every changed script (the repository has no linter for them)
- [ ] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
