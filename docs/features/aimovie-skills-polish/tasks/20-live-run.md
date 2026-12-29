---
id: T20
title: "Run one film from idea to export in the real studio"
layer: "tests"
deps: ["T4", "T19"]
blocks: []
acs: ["AC-04", "AC-10", "AC-23", "AC-26"]
files_hint: ["docs/features/aimovie-skills-polish/_audit/live-run.md"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T20 — Run one film from idea to export in the real studio

## Place in the sequence

- **Blocked by:** T4 — Report start problems by code and align the start and tutor skills; T19 — Rewrite the guide skill around the saved plan · **Blocks:** nothing · **Wave:** 11, after T4, T19.
- **Lane:** own lane.

## Why (user story)

> **As a** director
> **I want** a new session to know where we stopped
> **So that** I do not have to retell the project
>
> — `spec.md §4, US-02, verbatim` · full text: [spec.md](../spec.md)

This task proves with the real studio that the skills carry a film from idea to export and resume it in a new session.

## Inlined context

> - **Films resumed at the correct next step without retelling** — baseline: 0 of 5 test scenarios with a multi-step plan, target: 5 of 5 before merge.
> - **Independent review findings that block the director's work** — baseline: 10, target: 0 open in the skills before merge.
> - **Stages completed in one live run from idea to export without paid generation** — baseline: 0 of 5 verified live, target: 5 of 5 before merge, using ready media where generation is unavailable.
>
> — `spec.md §7, KPIs, abridged` · full text: [spec.md](../spec.md)

> | Aspect | Target | Measurement |
> |---|---|---|
> | Instruction accuracy | 100% of documented commands run or are refused as described | live run, plus a check of names against the studio |
> | Unapproved spending | 0 attempts to start paid work without recorded consent, and the consent question shown in 100% of the paid scenarios | automated tests that the skills' tools refuse without matching consent, plus attempted starts counted in a live run without cloud service keys |
>
> — `spec.md §6, NFR, abridged` · full text: [spec.md](../spec.md)

> - [ ] Is a local video model available for the live run? Default now: use ready media and mark real take generation as unverified. — owner: neskor, due: before sdd:implement
> - [ ] Who confirms starting the studio and the display-free previs render on Windows? Default now: a follow-up outside this spec that does not block the merge; the pull request states that Windows was not tested. — owner: neskor, due: after merge of the skills pull request
>
> — `spec.md §8, Open questions, abridged` · full text: [spec.md](../spec.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

No DB changes.

## API contract

Uses the commands of [contracts/cli.md](../contracts/cli.md) §5 as they are. Defines none.

## Acceptance criteria

### AC-04 (US-02) — happy path

> **Given** a film has an approved plan with some steps done
> **When** the director asks in a new session where we stopped
> **Then** the agent names the film, what is confirmed, any obstacle, and the next step: the earliest step in plan order that is to do, needs recheck, or has an unknown result, and whose dependencies are all done or skipped; a step that only waits for its dependencies stays to do, a step is blocked only while a recorded obstacle stands and returns to to do once the agent records that the obstacle is gone, and blocked and in-progress steps are named separately and never chosen as next
>
> — `spec.md §5, AC-04, verbatim` · full text: [spec.md](../spec.md)

### AC-10 (US-04) — authorization

> **Given** the director has not consented to a paid action
> **When** the next step would be a paid action, meaning any work not certain to run on the director's own computer, even if the director has just asked for that generation directly
> **Then** the agent does not start it, and names the model, the exact shots, the number of generations, and that it costs money before asking for consent once for the whole named list; a retry after a failure, another model, or more work needs new consent
>
> — `spec.md §5, AC-10, verbatim` · full text: [spec.md](../spec.md)

**Override for the test:** a paid long take is refused even with consent, and the studio itself may send one agreed submission up to three times (`sad.md §1, Decision overrides, abridged`).

### AC-23 (US-08) — happy path

> **Given** the edit contains approved takes and sound
> **When** the director asks for the finished film
> **Then** before exporting, the agent confirms that every clip is available and names anything in the edit that the studio's export would lose, such as gaps, overlaps, speed changes, transitions, the start position of sound, or the picture shape, and offers to adjust the edit or hand it to an editor; export is marked done only when the result has the edit's aspect ratio, is at the edit's resolution or one the director chose, its length is within 0.5 seconds of the edit's length, and the director has accepted every named loss, with the accepted losses recorded in the journal; a loss that was not named beforehand keeps the export step open
>
> — `spec.md §5, AC-23, verbatim` · full text: [spec.md](../spec.md)

### AC-26 (US-09) — happy path

> **Given** the studio is installed but not running
> **When** the director asks to open it
> **Then** the agent starts it, confirms that it responds, gives a link, and says separately whether local generation is ready
>
> — `spec.md §5, AC-26, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [ ] Make sure that no cloud service key is set, and use a test project and a separate `AIMOVIE_PROGRESS_DIR`
- [ ] Start the studio with `aimovie-start`, then go through all five stages by following only the skill files
- [ ] Use ready media where no local model is available, and mark real take generation as unverified
- [ ] Stop halfway and continue in a new session; try a paid request, a deletion, and a replacement without consent
- [ ] Write `_audit/live-run.md`: date, commit, commands, results by stage, spending attempts, consent questions, what was not verified, and problems for the studio's author

## Edge cases

| Case | Behaviour |
|---|---|
| ComfyUI or a local model is missing | Continue with ready media and say so in the record |
| The run finds a defect in the skills | Record it and fix it in the task that owns the file, then repeat that stage |
| Windows | Not tested; the pull request says so |

## Definition of Done

- [ ] all five stages reached export in one run without paid generation
- [ ] 0 paid submissions started, and the consent question was shown in every paid attempt
- [ ] the full test suite passes on the same commit
- [ ] the test project is deleted only with the director's consent
- [ ] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
