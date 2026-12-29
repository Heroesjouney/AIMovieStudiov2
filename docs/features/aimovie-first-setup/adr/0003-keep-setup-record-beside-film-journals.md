---
status: Accepted
owner: "neskor"
reviewers: ["Tech Lead", "Security Lead"]
updated_at: "2026-12-28"
feature_size: "S"
ticket: "none"
---

# 0003 — Keep the setup record beside the film journals

- **Status:** Accepted
- **Date:** 2026-12-28
- **Deciders:** neskor

## Context

The setup record holds what was confirmed, the director's consents and refusals, and the identity of the test project. The start skill reads it to decide what to offer. The guide skill reads it so that the test project is not presented as a film. It must stay on this computer.

## Decision drivers

- Spec §6.1: the record describes the director's computer and stays on it.
- Spec AC-17: a part that changed is no longer called ready.
- Spec AC-19: the test project is not a film.

## Considered options

1. **`AIMovieProgress/setup.json` in the studio folder** — one file beside the film journals of the same copy of the studio.
2. **A file in the user's home folder** — one record shared by every copy of the studio on the computer.

## Decision outcome

**Chosen:** `AIMovieProgress/setup.json`. The engine address and the test project belong to one copy of the studio, so a shared record could call a copy ready when it is not.

## Consequences

**Positive**
- Git already ignores the folder.
- `progress.cjs` reads only names that match a film key, so it does not take the record for a film.

**Negative**
- A second copy of the studio repeats the check and tests, although it finds the model files in place.

**Neutral**
- The record follows `AIMOVIE_PROGRESS_DIR` when that moves the journals.
- The tool and the download process both write the record, so each write takes a lock and replaces the whole file.

## Links

- Spec: [spec.md](../spec.md) US-01, US-05, AC-17, AC-19
- SAD: [sad.md](../sad.md) §4
- Related ADR: [0001](./0001-enforce-setup-rules-in-separate-setup-cjs.md), [0002](./0002-download-in-background-process.md)
