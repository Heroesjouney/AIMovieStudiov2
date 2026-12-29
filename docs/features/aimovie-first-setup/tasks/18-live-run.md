---
id: T18
title: "Prove setup in three live runs"
layer: "tests"
deps: ["T3", "T15", "T16", "T17"]
blocks: []
acs: ["AC-11", "AC-18", "AC-19", "AC-20"]
files_hint: ["docs/features/aimovie-first-setup/_audit/live-run.md"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T18 — Prove setup in three live runs

**Waived, not proven (2026-12-29).** The project owner waived live runs during development and asked to close this task. **0 live runs** were performed. The status is `done` only because no other status exists for a waived task. The waiver does not cover the merge: one successful live run is still required before it (`spec.md` §8). The checklist below describes live evidence that was not collected. See the [verification record](../_audit/live-run.md) for the waiver, automated coverage, and draft studio reports.

## Place in the sequence

- **Blocked by:** T3 — Create the approved source list and check it against the studio workflows, T15 — Keep the test project out of the films and journals, T16 — Write the setup instructions and the first-launch question, T17 — Test the whole path for safety and repetition · **Blocks:** nothing · **Wave:** 10, because it needs the results of T3, T15, T16, T17.
- **Lane:** own lane.

## Why (user story)

> **As a** director
> **I want** a real test image and a short test video
> **So that** I can trust the studio before starting a film
>
> — `spec.md §4, US-04, verbatim` · full text: [spec.md](../spec.md)

> **As a** director
> **I want** the next skill proposed with an explanation
> **So that** I can move from setup to my film
>
> — `spec.md §4, US-06, verbatim` · full text: [spec.md](../spec.md)

This task answers the question that no fake can: whether the starter set really works in the studio.

## Inlined context

> - **Setups that end with a confirmed image and video** — baseline: 0 (no guided setup), target: 3 of 3 consecutive live runs before merge, on any computer whose hardware is recorded with the result.
> - **Terminal commands the director has to type** — baseline: not applicable, target: 0 for every step the agent performs, before merge.
> - **Starter files with a verified source, size, and license** — baseline: 0%, target: 100% before merge.
>
> — `spec.md §7, KPIs, abridged` · full text: [spec.md](../spec.md)

> - [ ] Does the two-frame video model produce a clip the studio accepts in a live run? Default now: treat it as unproven and do not merge until one run succeeds. — owner: neskor, due: before sdd:implement
> - [ ] What memory does the two-frame video model really need, and does it run on Apple computers? Default now: the video verdict is "not proven" on every Apple computer and wherever the need is not established, and an attempt is allowed after a warning. — owner: neskor, due: before sdd:implement
>
> — `spec.md §8, Open questions, abridged` · full text: [spec.md](../spec.md)

> | Risk / debt | Severity | Mitigation | Owner |
> |---|---|---|---|
> | Does the two-frame video model produce a clip the studio accepts | Open question | Resolve before `sdd:implement`; default is to treat it as unproven and not merge until one live run succeeds | neskor |
> | Who confirms setup on Windows | Open question | Resolve after merge; the pull request states that Windows was not tested | neskor |
>
> — `sad.md §11, open questions, abridged` · full text: [sad.md](../sad.md)

The five files are about 60 GB, so the first run needs about 66 GB free with the reserve. Later runs may reuse the files. Ask the owner before downloading and before each test: this is their computer and their consent.

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

No DB changes.

## API contract

No new command.

## Acceptance criteria

### AC-11 (US-04) — happy path, test

> **Given** all files and add-on nodes of the model being tested are in place and the generation engine sees them, whether or not the other model is ready
> **When** the director agrees to the named test generation or generations
> **Then** the agent makes one test image first and, once it has succeeded and the video model is ready, one short test video in the test project with the named local models, using the test image as both the first and the last frame of the video, confirms that both open, shows them to the director, and says that little movement in the video is expected
>
> — `spec.md §5, AC-11, verbatim` · full text: [spec.md](../spec.md)

### AC-18 (US-06) — happy path, next skill

> **Given** setup is complete
> **When** the agent gives its final report
> **Then** the agent proposes the planning skill as the next step, explains what it will do and what the director should bring, names the interface tutor as the alternative for learning the studio first, and launches neither until the director chooses
>
> — `spec.md §5, AC-18, verbatim` · full text: [spec.md](../spec.md)

### AC-19 (US-06) — cross-context, films stay separate

> **Given** the test project still exists
> **When** the director later asks about their films or where they stopped
> **Then** the test project is not presented as a film and has no film journal
>
> — `spec.md §5, AC-19, verbatim` · full text: [spec.md](../spec.md)

### AC-20 (US-06) — authorization, removing the test project

> **Given** setup has shown the test results and is ending, complete or partly working
> **When** the agent gives its final report
> **Then** the agent offers to delete the test project, names exactly what would be lost, and deletes it only after consent; if the director declines, the project stays and is reused by a later test, and in both cases the setup record keeps what was confirmed
>
> — `spec.md §5, AC-20, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [ ] Agree with the owner on the computer and on the downloads
- [ ] Run setup three times in a row, each from a new setup record, only through the agent
- [ ] `_audit/live-run.md`: hardware, versions, times, memory used, results, and any word or step that confused the director
- [ ] Check that the guide leaves the test project out, then delete it with consent
- [ ] Give the owner the texts for the two studio defects of `spec.md` §8; send nothing without approval

## Edge cases

| Case | Behaviour |
|---|---|
| The video is not accepted by the studio | The task is blocked and the feature is not merged |
| A run fails | The count of three starts again after the cause is fixed |
| The computer cannot run the video model | Record it and use another computer; do not lower the target |
| An existing setup record is present | Set it aside with the owner's agreement and restore it afterwards |

## Definition of Done

- [ ] the record of three runs is saved, with the hardware
- [ ] the director typed no terminal command
- [ ] the security review of `spec.md` §6.1 has a result
- [ ] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
