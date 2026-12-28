---
status: Accepted
owner: "neskor"
reviewers: ["Tech Lead", "Security Lead"]
updated_at: "2026-12-28"
feature_size: "S"
ticket: "none"
---

# 0001 — Guard and record every studio change in studio.cjs

- **Status:** Accepted
- **Date:** 2026-12-28
- **Deciders:** neskor

## Context

The skills change the film through `studio.cjs`, but nothing stops an agent from deleting a scene or replacing a finished frame. Work done there also never reaches the journal unless the agent remembers to record it. The studio has no undo for deletion and cannot be changed by this feature.

## Decision drivers

- Protection of existing work (SAD §1 goal 3, spec AC-11).
- Spec §6.1: the tools must refuse; written instructions alone are not enough.
- Spec US-06: progress is recorded whichever skill does the work.

## Considered options

1. **Guard and record in `studio.cjs`** — the gateway checks consent and reservations before a change and writes the result to the journal after it.
2. **Guard in `studio.cjs`, the agent records** — the gateway refuses unsafe work, and the agent saves progress with a separate command.
3. **Written rules only** — the skills ask the agent to get consent, and no tool enforces it. This would need an override of spec §6.1.

## Decision outcome

**Chosen:** Guard and record in `studio.cjs`. It is the only option in which neither the check nor the record can be forgotten.

## Consequences

**Positive**
- Every skill gets the same protection and history.
- Safe actions still run at once.

**Negative**
- `studio.cjs` depends on the journal module in `aimovie-guide`, so the skills must be installed together.
- A table of operation classes must be maintained, and unknown operations are refused.

**Neutral**
- A direct request to the studio still bypasses the guard. `review` finds such changes later.

## Links

- Spec: [spec.md](../spec.md)
- SAD: [sad.md](../sad.md) §4
- Related ADR: [0002](./0002-extend-json-journal-in-place.md), [0005](./0005-require-consent-for-paid-generation.md)
