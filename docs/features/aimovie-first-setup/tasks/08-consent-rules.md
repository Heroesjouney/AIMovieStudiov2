---
id: T8
title: "Decide what may be offered, agreed to, and downloaded"
layer: "domain"
deps: ["T5"]
blocks: ["T9"]
acs: ["AC-07", "AC-08", "AC-09", "AC-14b", "AC-15"]
files_hint: [".agents/skills/aimovie-start/scripts/setup-rules.cjs", "tests/skills/setup-consent-rules.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T8 — Decide what may be offered, agreed to, and downloaded

## Place in the sequence

- **Blocked by:** T5 — Judge files, nodes, memory, and the next step from given facts · **Blocks:** T9 — Download and verify files in a background process · **Wave:** 3, because it needs the results of T5.
- **Lane:** shares `setup-rules.cjs` with T2, T3, T4, T5, T12, T13, T14 — serialized with them.

## Why (user story)

> **As a** director
> **I want** the agent to download the needed files after I agree
> **So that** I do not search for them or put them in the wrong place
>
> — `spec.md §4, US-03, verbatim` · full text: [spec.md](../spec.md)

This task holds the rules that stand between an offer and a download.

## Inlined context

> - A file is blocked when it has no approved entry, or when its source needs an account or acceptance of terms. The tool offers none of that model's other files until the director has put the blocked file in place and it matches its entry. The other model can continue.
> - Consent covers a list of file, size, source, and destination. Any difference voids it. Retries and later sessions use the same consent until the files are complete.
> - The free space must cover the listed files plus the reserve. The check runs before the start and before each file.
> - While either verdict is not "fits", or after a failed test image, the tool offers no video files until a test image is confirmed.
>
> — `sad.md §6, Rules behind downloads, abridged` · full text: [sad.md](../sad.md)

> A consent is an accepted offer: `id` (`consent-<uuid>`), `kind`, `items`, `words` (required, not empty), and `at`. Accepting removes the offer.
> - `source` is the full address with its fixed revision; `destination` is the absolute path of the final file.
> - `usedAt` is absent until used and is never cleared. A complete file that later disappears needs new consent.
>
> — `data-model.md §Entities, consent, abridged` · full text: [data-model.md](../data-model.md)

> | Aspect | Target | Measurement |
> |---|---|---|
> | Free-space reserve | ≥ 10% above the total size of the listed files | automated test |
>
> — `spec.md §6, NFR, abridged` · full text: [spec.md](../spec.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `id` | string | required, `offer-<uuid>` | The `consent` command names it |
| `kind` | string | `download`, `test`, `deletion` | A new offer replaces the one of the same kind |
| `items` | array | at least 1 | Same shape as the consent items |
| `at` | string | required | |

— `data-model.md §Entities, offer, abridged` · full text: [data-model.md](../data-model.md)

| `kind` | Item fields | Allowed when | Used up |
|---|---|---|---|
| `download` | `name`, `size`, `source`, `destination`, `usedAt` | Every unfinished item still equals the source list and the current destination. One difference voids the whole consent | Per item, when the file is verified |
| `test` | `model`, `studioModelId`, `usedAt` | The item is unused and the model ID is the same | Per item, before the submission, even if the test then fails |
| `deletion` | `projectId`, `createdAt`, `name`, `contents`, `usedAt` | Identity and contents equal what the director was told | Before the deletion |

— `data-model.md §Entities, consent, abridged` · full text: [data-model.md](../data-model.md)

## API contract

Reasons these rules return to T10 and T12:

| `withheld[].reason` | Meaning |
|---|---|
| `blocked_file` | A file has no approved entry, or needs an account or acceptance of terms. `files` holds the name and `blocked` value. No substitute is offered |
| `not_compared` | The director put a blocked file in place. Run `compare` first |
| `mismatch` | A file in place differs from its entry |
| `image_first` | The video files wait for a confirmed test image |

— `contracts/cli.md §5, withheld, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

- `consent.required` with `reasons`: `none_recorded`, `used_up`, or `changed`.
- `consent.offer_changed` when the offer is not the current one.

## Acceptance criteria

### AC-07 (US-03) — authorization, download

> **Given** starter files are missing and the director has not consented to downloading them
> **When** the next step would be a download
> **Then** the agent downloads nothing and shows each file's name, purpose, size, source, destination, and license or access restriction, with the total size and free space, before asking for consent to that exact list
>
> — `spec.md §5, AC-07, verbatim` · full text: [spec.md](../spec.md)

### AC-08 (US-03) — domain invariant, approved sources

> **Given** a needed file is not in the approved source list, or its source requires an account or acceptance of terms
> **When** the agent prepares the download list
> **Then** the agent does not download that file, does not look for a substitute, offers none of that model's other files until the blocked file is in place, and explains what the director would have to do, while the other model can continue; a file the director puts in place is accepted only if it matches the size and any published checksum in the approved source list, so a model whose file has no approved entry stays unavailable
>
> — `spec.md §5, AC-08, verbatim` · full text: [spec.md](../spec.md)

### AC-09 (US-03) — error, not enough space

> **Given** the free space is smaller than the listed files plus the reserve
> **When** the agent prepares the download
> **Then** the download does not start, and the agent says how much space is missing and deletes nothing to make room
>
> — `spec.md §5, AC-09, verbatim` · full text: [spec.md](../spec.md)

### AC-14b (US-04) — error, failed test image

> **Given** the test image did not succeed
> **When** the agent reports it
> **Then** the video model is neither tested nor newly downloaded, both models stay not confirmed, the agent offers one new image attempt that needs consent, and it still proposes the planning skill for work that needs no generation
>
> — `spec.md §5, AC-14b, verbatim` · full text: [spec.md](../spec.md)

### AC-15 (US-05) — happy path, resume

> **Given** setup stopped partway in an earlier session
> **When** the director returns to it
> **Then** the agent checks what is really in place, tells the director what it is continuing, continues from the first unconfirmed step, and does not download complete files again; earlier download consent still covers the same unfinished files, and any change of file, size, source, or destination needs new consent
>
> — `spec.md §5, AC-15, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [ ] `setup-rules.cjs`: build the download offer and the withheld models
- [ ] Accept an offer into a consent, with the director's words
- [ ] Match a consent to a download, a test, or a deletion, and name every difference
- [ ] Space needed: listed files plus 10%, less what partial files already hold
- [ ] `setup-consent-rules.test.cjs`: one test for each field that can differ and each withheld reason

## Edge cases

| Case | Behaviour |
|---|---|
| The offer was replaced before the director agreed | `consent.offer_changed` |
| A complete file disappeared later | New consent is needed |
| A blocked file was put in place but not compared | `not_compared`; the other files of the model wait |
| The image test failed with video files unfinished | They are not continued |

## Definition of Done

- [ ] `node --test tests/skills/setup-consent-rules.test.cjs` passes, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [ ] each consent kind has a passing, a used-up, and a changed case
- [ ] `words` can never be empty
- [ ] the functions import no network or file module
- [ ] `node --check` passes for every changed script (the repository has no linter for them)
- [ ] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
