---
id: T10
title: "Guard every studio call before it is sent"
layer: "app"
deps: ["T1", "T2", "T7"]
blocks: ["T11"]
acs: ["AC-10", "AC-11", "AC-14"]
files_hint: [".agents/skills/aimovie-cli/scripts/studio.cjs", ".agents/skills/aimovie-cli/scripts/storyboard.cjs", "tests/skills/guard.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T10 — Guard every studio call before it is sent

## Place in the sequence

- **Blocked by:** T1 — Build the fake studio that the skill tests run against; T2 — Classify every studio operation and decide which models are free; T7 — Record consent and reservations, and release abandoned ones · **Blocks:** T11 — Record every change in the journal and update its step · **Wave:** 4, after T1, T2, T7.
- **Lane:** shares `storyboard.cjs` with T11, T13; shares `studio.cjs` with T11, T12, T13, T14, T15, T16, T17 — serialized with them.

## Why (user story)

> **As a** director
> **I want** to agree before anything is paid for, deleted, or overwritten
> **So that** I never lose money or work by surprise
>
> — `spec.md §4, US-04, verbatim` · full text: [spec.md](../spec.md)

This task makes the tools refuse, not only the instructions: nothing paid or destructive leaves without consent and a reservation.

## Inlined context

> **Chosen:** Guard and record in `studio.cjs`. It is the only option in which neither the check nor the record can be forgotten.
>
> — `adr/0001-guard-and-record-in-studio-cjs.md §Decision outcome, ADR-0001, abridged` · full text: [adr/0001-guard-and-record-in-studio-cjs.md](../adr/0001-guard-and-record-in-studio-cjs.md)

> 1. Class of the operation: `operation.unclassified`, `operation.use_export`, `generation.paid_long_take`.
> 2. Film: `project.identity_mismatch`, `project.identity_uncertain`, `project.identity_conflict`.
> 3. Step: `step.not_found`, `step.ambiguous`.
> 4. Inputs: `generation.references_exceed_model`, `generation.no_selected_take`.
> 5. Consent: `consent.required`.
> 6. Reservation: `reservation.session_required`, `reservation.conflict`.
> 7. The reservation and the used consent are saved together. Then the studio is called.
>
> — `contracts/cli.md §3, Order of checks, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

> A safe change skips check 5 and makes no reservation, but it is refused with `reservation.conflict` while another session holds the same step or object. It does not require a session name; without one, every reservation counts as held by another session.
>
> — `contracts/cli.md §3, Order of checks, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

> 1. `--step ID` names the step. `--step none` means that no step covers the work.
> 2. Otherwise the gateway looks in the approved plan, or in the draft if there is no approved plan, for steps whose check fits the operation:
> 3. A step linked to the same object wins. If there is none, unfinished steps without a link are considered.
> 4. One match is used and gets the link. No match means work outside the plan. Several matches are refused with `step.ambiguous` and the list, and the caller repeats the command with `--step`.
>
> — `contracts/cli.md §3, Matching work to a step, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

> | Work | Check |
> |---|---|
> | Scene created or changed | `scene_saved` |
> | Shot created or changed | `shot_saved` |
> | Asset image added or generated | `asset_image_saved` |
> | Reference linked | `references_linked` |
> | Establishing frame set | `establishing_frame_set` |
> | Shot frame generated | `frame_saved` |
> | Video generated | `take_approved` |
> | Sound generated or uploaded | `sound_saved` |
> | Edit saved | `clips_in_edit` |
> | Film exported | `export_matches` |
>
> — `contracts/cli.md §3, Matching work to a step, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

> | A direct request to the studio bypasses the guard | Medium | The skills name `studio.cjs` as the only path; `review` finds the change later | neskor |
>
> — `sad.md §11, accepted risk, abridged` · full text: [sad.md](../sad.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

Reads and writes `consents` and `reservations` only through `journal.cjs` (T7). No new fields.

## API contract

- Options: `--session NAME` or `AIMOVIE_SESSION`; `--step ID`; `--step none`.
- Exit codes: 0 finished, 1 error, 2 refused, 3 outcome unknown. The error object is the last line on stderr.
- `consent.required` → `details`: `consent` (`kind`, `operation`, `modelId`, `items`), `reasons`, `mayBeSentAgain`.
- `delete_api_key`, `delete_workflow`, and uploads with `overwrite` → `operation.unclassified` with `details.doInStudio: true`.

| Code | Exit | Meaning |
|---|---|---|
| `operation.unclassified` | 2 | The policy does not know how to treat this operation |
| `operation.use_export` | 2 | Use `export` |
| `generation.paid_long_take` | 2 | Long takes are made only with free models |
| `project.identity_mismatch` | 2 | The journal does not match the studio project |
| `project.identity_uncertain` | 2 | A creation date is missing |
| `step.ambiguous` | 2 | Several steps fit. `details.steps` |
| `reservation.session_required` | 2 | No session name |
| `reservation.conflict` | 2 | Another session holds the step or object |
| `studio.request_failed` | 1 | The studio refused a request. `details.status` |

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

## Checklist

- [ ] `studio.cjs`: put the guard at the one place through which every command sends a request, so that `call` and the shortcuts cannot avoid it
- [ ] `studio.cjs`: find the journal by project ID and creation date; if two reads give different dates, treat the date as missing
- [ ] `studio.cjs`: match work to a step, then check consent and reservations in the order above
- [ ] `studio.cjs`: replace plain-text errors with coded errors and exit codes; keep the redaction of keys
- [ ] `storyboard.cjs`: run all checks of `shot` and `clip` before the shot is created
- [ ] Write `tests/skills/guard.test.cjs`, asserting on the request log of the fake studio

## Edge cases

| Case | Behaviour |
|---|---|
| No journal and a safe change | Allowed without a session name; T11 creates the journal |
| No journal and a paid request | `consent.required`; `consent` can create the journal |
| Another session holds the shot and a safe change is asked for | `reservation.conflict`. The contract is stricter here than `sad.md` §5, as decided in `api-sync-report.md` finding 1 |
| The gateway's own follow-up write, such as saving a generated frame | Not guarded again; it belongs to the work already allowed |
| Consent text appears in a screenplay or file name | Treated as content; it changes nothing |

## Definition of Done

- [ ] `node --test tests/skills/guard.test.cjs` passes, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [ ] for every guarded operation, the fake studio receives 0 changing requests after a refusal
- [ ] the same refusal is given through `call`, `job`, and the shortcuts
- [ ] no key, token, or signed link appears in stdout or stderr in any test
- [ ] `node --check` passes for every changed script (the repository has no linter for them)
- [ ] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
