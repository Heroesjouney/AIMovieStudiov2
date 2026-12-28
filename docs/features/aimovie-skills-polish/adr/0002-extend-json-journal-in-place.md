---
status: Accepted
owner: "neskor"
reviewers: ["Tech Lead", "Security Lead"]
updated_at: "2026-12-28"
feature_size: "S"
ticket: "none"
---

# 0002 — Extend the existing JSON journal in place

- **Status:** Accepted
- **Date:** 2026-12-28
- **Deciders:** neskor

## Context

Each film already has one JSON journal with stages, objects, and history. The feature adds a plan, a draft, consent, and reservations. Several sessions can save at once, and a save can be interrupted.

## Decision drivers

- Data safety: 0 lost or damaged records in 100 interrupted or simultaneous saves.
- Compatibility: 100% of journals from the previous version open without losing history.
- Journal response: ≤ 1 s to list or save with 20 films and 500 generations each.

## Considered options

1. **Extend the JSON file** — new optional parts live in the same file and change in one replacement.
2. **Separate plan file** — history stays as it is, and the plan, consent, and reservations go into a second file.
3. **SQLite database** — the database module built into Node provides transactions and locking.

## Decision outcome

**Chosen:** Extend the JSON file. One replacement keeps the plan, consent, and history consistent, and older journals need no migration.

## Consequences

**Positive**
- A journal without a plan is simply an older journal.
- The file stays readable without tools.

**Negative**
- The whole file is rewritten on every save.
- Locking stays our responsibility. A save must wait a limited time for a busy lock, write the lock owner atomically, and let only one process at a time remove a stale lock. The current code fails at once and lets two processes remove the same stale lock.
- Renaming a film must rename the existing file before replacing it. The current order can leave two files, which makes the journal unreadable.

**Neutral**
- Moving to a database later is possible, but would need a migration of saved journals.

## Links

- Spec: [spec.md](../spec.md)
- SAD: [sad.md](../sad.md) §4
- Related ADR: [0001](./0001-guard-and-record-in-studio-cjs.md), [0003](./0003-detect-changes-with-fingerprints.md)
