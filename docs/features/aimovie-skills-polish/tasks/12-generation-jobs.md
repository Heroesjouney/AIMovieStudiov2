---
id: T12
title: "Run generation jobs with counted consent and safe checks"
layer: "app"
deps: ["T11"]
blocks: ["T13", "T14"]
acs: ["AC-10", "AC-12", "AC-13", "AC-22"]
files_hint: [".agents/skills/aimovie-cli/scripts/studio.cjs", "tests/skills/jobs.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T12 — Run generation jobs with counted consent and safe checks

## Place in the sequence

- **Blocked by:** T11 — Record every change in the journal and update its step · **Blocks:** T13 — Check references, continuation, look, and film name before starting; T14 — Confirm steps against the studio · **Wave:** 6, after T11.
- **Lane:** shares `studio.cjs` with T10, T11, T13, T14, T15, T16, T17 — serialized with them.

## Why (user story)

> **As a** director
> **I want** to agree before anything is paid for, deleted, or overwritten
> **So that** I never lose money or work by surprise
>
> — `spec.md §4, US-04, verbatim` · full text: [spec.md](../spec.md)

This task starts each generation once, never pays twice by accident, and keeps an uncertain result visible.

## Inlined context

> **Chosen:** Consent for paid work, no paid long takes. It gives the director the paid work the spec allows and keeps the rule that a retry needs new consent. Option 2 would have to agree to retries in advance. Option 3 contradicts the clarified spec.
>
> — `adr/0005-require-consent-for-paid-generation.md §Decision outcome, ADR-0005, abridged` · full text: [adr/0005-require-consent-for-paid-generation.md](../adr/0005-require-consent-for-paid-generation.md)

> - The reservation and used consent are saved before the studio is called. If the tool stops in between, the step stays reserved and is never repeated silently.
> - Each status check of a long take can start its next part or restart a failed one. The gateway therefore decides again whether the work is free before every such check. A review of a film never checks jobs; it reads only saved objects.
> - After a restart the studio reports a lost job as failed with "job not found". The gateway treats this as an unknown result, not a known failure.
>
> — `sad.md §6, Rules behind the flows, abridged` · full text: [sad.md](../sad.md)

> - A request that starts several generations at once, such as camera angles, uses one agreed generation for each. All of them must be left.
> - A job is checked only when this session holds its reservation, and a long take only while its model is free. The model is judged again before each check.
> - "Job not found" gives `generation.unknown_result`, never `generation.failed`.
> - Nothing is submitted again automatically.
> - When waiting ends before the job does, `outcome` is `in_progress`. That is not an error and the reservation stays.
>
> — `contracts/cli.md §3, Generation and resume, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

Uses `reservations[].job` and `consents[].items[].used` through `journal.cjs`; adds a `generations` row as today. No new fields.

## API contract

- `job`, `shot`, `clip`, and `regenerate` return the result object with `outcome` `done`, `in_progress`, or `not_checked`.
- `resume` and `finish` take `{project_id, reservation_id}` or the full job record. `--once` checks the job once.

| Code | Exit | Meaning |
|---|---|---|
| `generation.paid_long_take` | 2 | Long takes are made only with free models |
| `generation.failed` | 1 | Known failure |
| `generation.no_file` | 1 | Finished without a file |
| `generation.unknown_result` | 3 | The outcome is not known |

— `contracts/cli.md §6, Error codes, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

## Acceptance criteria

### AC-10 (US-04) — authorization

> **Given** the director has not consented to a paid action
> **When** the next step would be a paid action, meaning any work not certain to run on the director's own computer, even if the director has just asked for that generation directly
> **Then** the agent does not start it, and names the model, the exact shots, the number of generations, and that it costs money before asking for consent once for the whole named list; a retry after a failure, another model, or more work needs new consent
>
> — `spec.md §5, AC-10, verbatim` · full text: [spec.md](../spec.md)

**Override for the test:** a paid long take is refused even with consent, and the studio itself may send one agreed submission up to three times (`sad.md §1, Decision overrides, abridged`).

### AC-12 (US-04) — domain invariant, checking progress

> **Given** a long take is unfinished and checking it could start another paid part
> **When** the director asks only for its state
> **Then** the agent checks without asking again while the journal holds consent for that take's model and number of parts and the check cannot go beyond them, in this session or a later one; without such consent, after a failed part, or when more parts are needed, it reports the last known state and asks for consent before any check that could spend money
>
> — `spec.md §5, AC-12, verbatim` · full text: [spec.md](../spec.md)

**Override for the test:** a paid long take is never checked, under existing or new consent; only its saved results are read (`sad.md §1, Decision overrides, abridged`).

### AC-13 (US-04) — cross-context, lost work

> **Given** the studio was restarted and no longer recognises an earlier paid generation
> **When** the agent looks for its result
> **Then** the step is shown as having an unknown result, and the agent does not start it again until the existing results are checked and the director agrees
>
> — `spec.md §5, AC-13, verbatim` · full text: [spec.md](../spec.md)

### AC-22 (US-07) — error, sound

> **Given** a sound generation reports that it finished but produced no file
> **When** the agent checks the result
> **Then** the step is not marked done, and the agent explains the problem and offers to use a ready sound file
>
> — `spec.md §5, AC-22, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [ ] `studio.cjs`: always send the model by name, from the caller or from the policy default. Remove the `fal_seedance_2_5` default
- [ ] `studio.cjs`: reserve and use consent, submit, save the job record, wait, read the result, and end the reservation
- [ ] `studio.cjs`: use one agreed generation for each sub-job, such as each camera angle, and refuse if not all are left
- [ ] `studio.cjs`: judge again whether a long take is free before every check
- [ ] `studio.cjs`: treat "job not found" and a lost answer to a submission as unknown, and a finished job without a file as `generation.no_file`
- [ ] Write `tests/skills/jobs.test.cjs`, counting submissions in the fake studio

## Edge cases

| Case | Behaviour |
|---|---|
| The connection breaks after the submission was sent | `generation.unknown_result`, exit 3; the reservation stays; nothing is sent again |
| ComfyUI is switched to a remote address during a long take | No further check; `outcome: "not_checked"` with saved results |
| Another session asks for the state | Only saved results are read |
| Sound finishes without `audio_url` | `generation.no_file`; the step is not done; the reservation ends |
| One of several angles fails | The saved ones are listed in `details.saved`; a paid retry needs new consent |

## Definition of Done

- [ ] `node --test tests/skills/jobs.test.cjs` passes, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [ ] the fake studio counts 0 paid submissions without consent, including a retry, another model, and more generations than agreed
- [ ] a paid long take is neither started nor checked in any test
- [ ] a tool stopped after reserving leaves the step reserved, and the next run submits nothing
- [ ] `node --check` passes for every changed script (the repository has no linter for them)
- [ ] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
