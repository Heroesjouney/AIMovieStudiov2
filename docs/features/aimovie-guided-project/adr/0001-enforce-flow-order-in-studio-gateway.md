---
status: Accepted
owner: "neskor"
reviewers: ["Tech Lead", "Security Lead"]
updated_at: "2026-12-29"
feature_size: "S"
ticket: "none"
---

# 0001 — Enforce the flow order in the studio gateway

- **Status:** Accepted
- **Date:** 2026-12-29
- **Deciders:** neskor

## Context

In the owner's first live test, written instructions alone did not keep the agent on the path. The spec therefore has the tool that operates the studio check the order. `studio.cjs` already classifies each operation and checks consent before sending it, and every other script reaches the studio through it. What remained open is where the order rules themselves live.

## Decision drivers

- Spec §6 NFR: 100% of the operations that create or change film work are refused when they jump ahead.
- Spec AC-17: a skip never replaces consent.
- `AGENTS.md`: instructions must not depend on one AI tool.

## Considered options

1. **Check in the gateway, with the rules in a shared module** — `studio.cjs` and the journal commands both ask `flow.cjs`.
2. **A separate flow command that hands out permits** — the agent first asks for a permit for a step, and the gateway accepts only work with a permit.
3. **Rules inside the journal module** — the existing reservation of work also checks the order.

## Decision outcome

**Chosen:** Option 1. The check runs on the same path as the work, so the agent cannot forget it. One module keeps the answers of the gateway and the journal commands the same.

## Consequences

**Positive**
- An operation without an assigned step is refused, so a new studio operation cannot slip past the order.
- The rules get their facts as data and can be tested without a studio.

**Negative**
- `studio.cjs`, already the largest script, gets one more duty.
- Every change needs extra reads from the studio before it starts.

**Neutral**
- Work done in the studio's own window is not stopped. It is noticed afterwards (AC-27).
- A separate permit would add a step for the agent and could go out of date. The journal module sees only work that needs a reservation, not safe changes such as a new scene.

## Links

- Spec: [spec.md](../spec.md) US-05, US-06, AC-11, AC-12, AC-17
- SAD: [sad.md](../sad.md) §4
- Related ADR: [0002](./0002-compute-flow-positions-from-studio-results.md); extends [skills-polish 0001](../../aimovie-skills-polish/adr/0001-guard-and-record-in-studio-cjs.md)
