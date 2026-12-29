---
status: Accepted
owner: "neskor"
reviewers: ["Tech Lead", "Security Lead"]
updated_at: "2026-12-28"
feature_size: "S"
ticket: "none"
---

# 0003 — Detect outside changes with result fingerprints

- **Status:** Accepted
- **Date:** 2026-12-28
- **Deciders:** neskor

## Context

The director can change the film in the browser, and a new session must notice it. The studio gives no reliable signal: the update time also changes after a text edit, and files such as a shot's last frame are rewritten under the same path.

## Decision drivers

- Resume accuracy: 100% of the test journals give the expected next step.
- Spec AC-05: affected done steps and their dependents need a recheck.
- Spec AC-09 and AC-30: a change to what a step was made from also needs a recheck.

## Considered options

1. **Result fingerprints** — save the key fields and file checksums of a confirmed result and of what it was made from, then compare them with the studio.
2. **Update time only** — compare the studio's last update time with the saved one.
3. **Agent judgement** — the agent reads both states and decides what changed.

## Decision outcome

**Chosen:** Result fingerprints. They notice a file replaced under the same path, ignore unrelated edits, and give the same answer every time.

A fingerprint has two parts. The result part covers what the step produced. The input part covers what it was made from: the shot description, linked references, and the establishing frame. A change in either part marks the step.

## Consequences

**Positive**
- Marking steps and choosing the next one can be tested automatically.
- The report can name exactly what changed.

**Negative**
- Each kind of done-criterion needs its own list of key fields for the result and the inputs.
- Reading large videos takes time.

**Neutral**
- A step in an older journal has no fingerprint until it is confirmed again.

## Links

- Spec: [spec.md](../spec.md)
- SAD: [sad.md](../sad.md) §4
- Related ADR: [0002](./0002-extend-json-journal-in-place.md)
