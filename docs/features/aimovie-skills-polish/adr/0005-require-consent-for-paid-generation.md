---
status: Accepted
owner: "neskor"
reviewers: ["Tech Lead", "Security Lead"]
updated_at: "2026-12-28"
feature_size: "S"
ticket: "none"
---

# 0005 — Require consent for paid generation and refuse paid long takes

- **Status:** Accepted (supersedes [0004](./0004-refuse-non-local-models.md))
- **Date:** 2026-12-28
- **Deciders:** neskor

## Context

ADR-0004 refused every model that is not local. The spec was then clarified: paid work is allowed after the director's consent. The studio adds two dangers of its own. It selects a cloud video model when none is given. While a long take is being checked, it starts the next part, and it also restarts a failed part once without reporting it. A paid long take of N parts can therefore cost up to 2N generations, and the gateway cannot see or stop the extra ones.

## Decision drivers

- Unapproved spending: 0 attempts to start paid work without recorded consent.
- Spec AC-10: a retry after a failure needs new consent.
- Glossary: a paid action is any work not certain to run on the director's own computer.

## Considered options

1. **Consent for paid work, no paid long takes** — the gateway starts a paid generation only with matching consent, refuses paid long takes, and offers separate clips.
2. **Consent for everything, with a 2N limit** — paid long takes are allowed, and the consent names the worst case, including the studio's hidden retries.
3. **Local models only** — ADR-0004 stays in force.

## Decision outcome

**Chosen:** Consent for paid work, no paid long takes. It gives the director the paid work the spec allows and keeps the rule that a retry needs new consent. Option 2 would have to agree to retries in advance. Option 3 contradicts the clarified spec.

A generation counts as free only when all of these are true. Anything else is paid.

- Its model is on the explicit local list in `policy.cjs`.
- The studio does not report the model as a cloud model.
- ComfyUI has a loopback address and is not marked as remote.

## Consequences

**Positive**
- Cloud models and remote ComfyUI servers can be used through the skills.
- The number of submissions made through the skills never exceeds the number agreed.

**Negative**
- Consent needs a counter: one submission uses one generation, even if it fails.
- A paid long take has to be made as separate clips and joined in the edit. A paid long take started elsewhere is never checked. This is an exception to spec AC-12 (SAD §1).
- The studio's cloud drivers may send one submission up to three times when the connection fails. The skills cannot prevent this, so the consent question mentions it. This is an exception to spec AC-10 (SAD §1).

**Neutral**
- `krea2` and custom workflows count as paid, because nothing proves they run locally.
- Paid long takes can be allowed later if the studio stops restarting failed parts by itself.

## Links

- Spec: [spec.md](../spec.md) US-04, AC-10, AC-12, AC-13
- SAD: [sad.md](../sad.md) §4
- Related ADR: [0001](./0001-guard-and-record-in-studio-cjs.md), [0004](./0004-refuse-non-local-models.md)
