---
status: Superseded by 0005
owner: "neskor"
reviewers: ["Tech Lead", "Security Lead"]
updated_at: "2026-12-28"
feature_size: "S"
ticket: "none"
---

# 0004 — Refuse models that are not local

- **Status:** Superseded by [0005](./0005-require-consent-for-paid-generation.md)
- **Date:** 2026-12-28
- **Deciders:** neskor

## Context

The spec describes consent for paid actions, but the owner works only with local models. The danger remains, because the studio selects a cloud video model when none is given. The studio's "local" label does not prove that work is free: it stays the same when ComfyUI runs on a remote server.

## Decision drivers

- Unapproved spending: 0 attempts to start paid work without recorded consent.
- Glossary: a paid action is any work not certain to run on the director's own computer.
- The owner works only with local models.

## Considered options

1. **Refuse everything that is not local** — the gateway accepts only models on an explicit list, and only while ComfyUI runs on this computer.
2. **Local model by default** — the tools choose a local model when none is given but do not block a cloud model. This would need an override of the spending target.
3. **Consent for paid actions** — the gateway records consent for a named list of paid work and tracks its use, as the spec describes.

## Decision outcome

**Chosen:** Refuse everything that is not local. It meets the spending target with one check and avoids consent tracking that the owner would not use.

## Consequences

**Positive**
- Accidental spending through the skills is ruled out for known operations.
- A long take needs no count of paid parts, although checking it can start or repeat a part.

**Negative**
- Cloud models and remote ComfyUI servers cannot be used through the skills.
- Custom workflows and `krea2` are refused, because nothing proves they run locally.
- The spec must be aligned (SAD §1 override and §11).

**Neutral**
- Consent for paid work can be added to the gateway later without changing the journal format.

## Links

- Spec: [spec.md](../spec.md)
- SAD: [sad.md](../sad.md) §4
- Related ADR: [0001](./0001-guard-and-record-in-studio-cjs.md)
