---
status: Accepted
owner: "neskor"
reviewers: ["Tech Lead", "Security Lead"]
updated_at: "2026-12-29"
feature_size: "S"
ticket: "none"
---

# 0002 — Compute flow positions from studio results

- **Status:** Accepted
- **Date:** 2026-12-29
- **Deciders:** neskor

## Context

Before each piece of work the tool has to know which steps of the film and its scenes are finished. The director can also delete a frame or create a scene directly in the studio, without the agent. The studio has no field for a flow step and must not change.

## Decision drivers

- Spec AC-07: a removed result reopens its step, for the affected scene only.
- Spec AC-27: work done directly in the studio counts.
- Spec §6 NFR: the current step is found in ≤ 5 s for a film with 100 shots.

## Considered options

1. **Compute the position at each check** — the journal stores only the director's decisions; the rest is read from the studio.
2. **Store the position in the journal** — each action records that a step is finished, and a review corrects the record.

## Decision outcome

**Chosen:** Option 1. A stored position goes out of date as soon as someone works in the studio's window, and the tool would then let work through or hold it back wrongly. The review that corrects it would have to be written anyway.

## Consequences

**Positive**
- The answer cannot disagree with the studio.
- Older journals need no conversion of their stages, because no stored position decides anything.

**Negative**
- Each check reads scenes, shots, and library items from the studio.
- Without the studio only the last known position can be shown, and no work can start.

**Neutral**
- The last known position is saved with its date only to be shown while the studio is silent. It never lets work start.
- Approvals and skips are still stored, because the studio does not know them.
- The plan's own step statuses stay as they are. They describe the units of work in one film, not the flow.

## Links

- Spec: [spec.md](../spec.md) US-03, US-05, US-08, AC-06, AC-07, AC-19, AC-27
- SAD: [sad.md](../sad.md) §4
- Related ADR: [0001](./0001-enforce-flow-order-in-studio-gateway.md); builds on [skills-polish 0003](../../aimovie-skills-polish/adr/0003-detect-changes-with-fingerprints.md)
