---
id: T7
title: "Record consent and reservations, and release abandoned ones"
layer: "domain"
deps: ["T5"]
blocks: ["T10"]
acs: ["AC-10", "AC-11", "AC-14", "AC-15"]
files_hint: [".agents/skills/aimovie-guide/scripts/journal.cjs", ".agents/skills/aimovie-guide/scripts/progress.cjs", "tests/skills/consent.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T7 — Record consent and reservations, and release abandoned ones

## Place in the sequence

- **Blocked by:** T5 — Save, check, approve, and reject a plan · **Blocks:** T10 — Guard every studio call before it is sent · **Wave:** 3, after T5.
- **Lane:** shares `progress.cjs` with T3, T5, T6, T8; shares `journal.cjs` with T3, T5, T6, T8, T9, T11, T14, T15 — serialized with them.

## Why (user story)

> **As a** director
> **I want** to agree before anything is paid for, deleted, or overwritten
> **So that** I never lose money or work by surprise
>
> — `spec.md §4, US-04, verbatim` · full text: [spec.md](../spec.md)

This task holds the evidence that the gateway checks before it spends money or replaces work.

## Inlined context

> An action is allowed when one item has the same operation and object, `used` is below `agreed`, the model matches for `paid`, and `loses` covers everything that would be lost **now**. If the file has changed since the director agreed, its checksum differs and the tool asks again.
>
> — `data-model.md §Entities, consent, matching, abridged` · full text: [data-model.md](../data-model.md)

> Two reservations conflict when they share a `stepId` **or** any object. This covers one session working by step and another working directly on the same shot. A reservation has no expiry field, because it never ends by time (AC-14).
>
> — `data-model.md §Entities, reservation, conflict, abridged` · full text: [data-model.md](../data-model.md)

> - The reservation and used consent are saved before the studio is called. If the tool stops in between, the step stays reserved and is never repeated silently.
> - Consent for paid work covers a named list and a number of generations. Each submission uses one, even if it fails. A retry, another model, or more work needs new consent.
> - A reservation ends when its session records the result or a known failure, even if a take still awaits approval. After an unknown result or an abandoned session, it ends only through flow 3.
>
> — `sad.md §6, Rules behind the flows, abridged` · full text: [sad.md](../sad.md)

> - **AuthZ/AuthN impact:** no new permissions. Consent is recorded for the named list of work it was given for, which may cover several generations, and does not carry over to a retry, another action, another model, or a larger amount of work.
>
> — `spec.md §6.1, AuthZ/AuthN impact, abridged` · full text: [spec.md](../spec.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `kind` | string | `paid` or `loss` | A paid action that also loses work is `paid` with `loses` filled in |
| `operation` | string | required | Studio operation, for example `generate_shot_frame` |
| `modelId` | string | required for `paid` | Another model never matches |
| `items[].object` | object reference | required | What the action works on |
| `items[].loses` | array of `{type, id, sha256}` | required for `loss`, otherwise may be empty | `sha256` is `null` when there is no file or saved value to hash |
| `items[].agreed` | whole number | at least 1; always 1 for `loss` | Generations agreed |
| `items[].used` | whole number | 0 to `agreed` | Raised before the studio is called; never lowered, even after a failure |
| `words` | string | required, not empty | |

— `data-model.md §Entities, consent and consent_item, abridged` · full text: [data-model.md](../data-model.md)

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `stepId` | string or null | must exist in `plan` or `draftPlan` when set | |
| `objects` | array of object reference | may be empty only for work that creates a new object | Recorded even when `stepId` is set |
| `session` | string | required, not empty | Name of the session that holds it |
| `consentId` | string | must exist in `consents` when set | Consent that this work used |
| `startedAt` | string | required | Told to the director in a conflict |
| `job` | object | optional | Set once the studio accepts the job: the resume record of `studio.cjs`, without secrets or signed links |

— `data-model.md §Entities, reservation, abridged` · full text: [data-model.md](../data-model.md)

## API contract

- `consent` `{key, revision, kind, operation, modelId?, items, words}` → `{key, revision, consentId}`. With `revision: 0` it takes `projectId`, `createdAt`, and `name` instead of `key` and creates a journal without a plan
- `release` `{key, revision, reservationId, finding, words}` → `{key, revision, step}`. `result_saved` gives `needs_recheck`; `failed`, `not_found`, and `still_running` give `todo`

| Code | Exit | Meaning |
|---|---|---|
| `consent.required` | 2 | Paid work or a loss without matching consent |
| `reservation.conflict` | 2 | Another session holds the step or object |
| `reservation.not_found` | 2 | No such reservation |

— `contracts/cli.md §6, Error codes, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

## Acceptance criteria

### AC-10 (US-04) — authorization

> **Given** the director has not consented to a paid action
> **When** the next step would be a paid action, meaning any work not certain to run on the director's own computer, even if the director has just asked for that generation directly
> **Then** the agent does not start it, and names the model, the exact shots, the number of generations, and that it costs money before asking for consent once for the whole named list; a retry after a failure, another model, or more work needs new consent
>
> — `spec.md §5, AC-10, verbatim` · full text: [spec.md](../spec.md)

**Override for the test:** a paid long take is refused even with consent, and the studio itself may send one agreed submission up to three times (`sad.md §1, Decision overrides, abridged`).

### AC-11 (US-04) — authorization, deletion or overwriting

> **Given** the director has not consented to losing the current version
> **When** an action would delete a studio object, remove or replace generated or uploaded media, or remove or rearrange clips already in the edit, including moving them to make room for an inserted clip
> **Then** the agent does not proceed, and names exactly what would be lost before asking for consent
>
> — `spec.md §5, AC-11, verbatim` · full text: [spec.md](../spec.md)

### AC-14 (US-04) — domain invariant, two sessions

> **Given** one session has reserved a step, or the scene, shot, or media itself when no step covers the work, for generation, deletion, or replacement
> **When** another session tries to start work on the same step or object
> **Then** the second session does not start it, tells the director that the work is already in progress and since when, and asks whether the other session is still working; the reservation ends when the session that made it records the result or a known failure, even if a take still awaits approval, and otherwise never expires on its own: after an unknown result or an abandoned session it is released only as in AC-15
>
> — `spec.md §5, AC-14, verbatim` · full text: [spec.md](../spec.md)

### AC-15 (US-04) — error, abandoned reservation

> **Given** a session ended while a step was reserved, and the director confirms that it is no longer working
> **When** a later session reaches that step
> **Then** the agent looks at the saved results first, asks for consent before any check that could spend money beyond what the director already agreed to (AC-12), and releases the reservation only after telling the director what it found and getting their confirmation
>
> — `spec.md §5, AC-15, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [ ] `journal.cjs`: validate consents and reservations, including references to steps and consents
- [ ] `journal.cjs`: find a usable consent and return the reason when there is none: `none_recorded`, `used_up`, `other_model`, or `loss_changed`
- [ ] `journal.cjs`: reserve and raise `used` in one save; attach the job record; end a reservation and describe it in the history
- [ ] `journal.cjs`: detect a conflict by step and by object
- [ ] `progress.cjs`: add `consent` and `release`
- [ ] Write `tests/skills/consent.test.cjs`

## Edge cases

| Case | Behaviour |
|---|---|
| A submission fails | `used` stays raised; another try needs new consent |
| The file to be replaced changed after consent | `loss_changed`: consent is asked for again |
| One session works by step, another directly on the same shot | Conflict |
| A reservation is a month old | Still valid; it never ends by time |
| `words` is empty | Refused; nothing is recorded |

## Definition of Done

- [ ] `node --test tests/skills/consent.test.cjs` passes, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [ ] two processes that reserve the same object at once: exactly one succeeds
- [ ] no path lowers `used` or lets it pass `agreed`
- [ ] a secret or signed link in a job record is never saved
- [ ] `node --check` passes for every changed script (the repository has no linter for them)
- [ ] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
