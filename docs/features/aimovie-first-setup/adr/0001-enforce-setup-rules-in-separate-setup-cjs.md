---
status: Accepted
owner: "neskor"
reviewers: ["Tech Lead", "Security Lead"]
updated_at: "2026-12-28"
feature_size: "S"
ticket: "none"
---

# 0001 — Enforce setup rules in a separate setup.cjs

- **Status:** Accepted
- **Date:** 2026-12-28
- **Deciders:** neskor

## Context

Setup downloads third-party files, starts generations, and can delete a project. The spec requires the tool itself to refuse any of these without recorded consent. The sibling feature decided that every studio change goes through `studio.cjs`, which records it in a film journal and creates one if none exists. The test project must have no film journal (AC-19), so the two rules conflict.

## Decision drivers

- Spec §6.1: the setup tool itself refuses an action without matching consent, a file outside the approved source list, and a test not confirmed as local.
- Spec AC-19: the test project is not a film and has no film journal.
- The sibling's guard and journal modules are designed but not built.

## Considered options

1. **A separate `setup.cjs`** — it holds the setup rules and calls the studio directly, but only for the test project.
2. **`setup.cjs` through `studio.cjs`** — setup keeps its own consent rules, and `studio.cjs` gains a mode that skips the journal for a test project.

## Decision outcome

**Chosen:** A separate `setup.cjs`. It does not depend on the sibling's unfinished work and leaves no bypass in the code that protects films.

## Consequences

**Positive**
- All setup rules are in one place and can be tested alone.
- The protection of films has no special mode.

**Negative**
- The sibling's rule about `studio.cjs` gains one written exception.
- A small part of the request code exists twice.

**Neutral**
- The tool allows only a fixed set of studio operations and has none that changes a setting.
- `progress.cjs` must refuse a film journal for the recorded test project.

## Links

- Spec: [spec.md](../spec.md) §6.1, AC-07, AC-12, AC-16, AC-19, AC-20
- SAD: [sad.md](../sad.md) §4
- Related ADR: [0003](./0003-keep-setup-record-beside-film-journals.md), sibling [0001](../../aimovie-skills-polish/adr/0001-guard-and-record-in-studio-cjs.md)
