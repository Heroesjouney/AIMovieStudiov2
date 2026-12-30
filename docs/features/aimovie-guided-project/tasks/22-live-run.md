---
id: T22
title: "Run the flow live on Windows and record what happened"
layer: "tests"
deps: ["T19", "T20", "T21", "T23", "T24", "T25", "T26", "T27", "T28", "T29", "T30", "T31", "T32", "T33", "T34", "T35", "T36", "T37", "T38", "T39", "T40", "T41", "T42", "T43", "T44", "T45", "T46", "T47"]
blocks: []
acs: ["AC-01", "AC-02", "AC-03", "AC-14"]
files_hint: ["docs/features/aimovie-guided-project/live-run.md"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "blocked"
step: "SELECT — requires a director on Windows with ComfyUI"
---

# T22 — Run the flow live on Windows and record what happened

## Place in the sequence

- **Blocked by:** T19 — Lead the director from the first launch through every step; T20 — Update the instructions for studio work, staging, and the interface; T21 — Prove the order, the clean repository, and the speed on whole films; T23 — Refuse studio changes that go past the gateway · **Blocks:** nothing · **Wave:** 10, because it needs the results of T19, T20, T21, T23.
- **Lane:** own lane.

## Why (user story)

> **As a** director
> **I want** the agent to take me from the first launch straight to creating my film
> **So that** I do not have to know which skill or step comes next
>
> — `spec.md §4, US-01, verbatim` · full text: [spec.md](../spec.md)

This task answers the question the automated tests cannot: does the agent really lead a person?

## Inlined context

> - **Live runs on Windows from first launch to an approved plan in which the director never has to ask what comes next** — baseline: 0 of 1, target: 3 of 3 consecutive runs before merge.
> - **Film files visible to version control after a live run** — baseline: 37 in the owner's test, target: 0 in each of the same 3 runs before merge.
> - **Out-of-order requests after which the agent names the missing step and returns to it** — baseline: not measured, target: 10 of 10 prepared requests in live conversation before merge, tried with at least 2 different agents.
>
> — `spec.md §7, Metrics / KPIs, verbatim` · full text: [spec.md](../spec.md)

> - [ ] Does the flow hold in a real session on Windows? Default now: treat it as unproven and do not merge until the three live runs in §7 succeed. — owner: neskor, due: before merge
> - [ ] How does the test copy of LASAR'S ANIME, whose folders were arranged by another agent, come into the new layout? Default now: handled as a film started earlier (AC-25), with files moved only after consent (AC-24). — owner: neskor, due: before merge
>
> — `spec.md §8, Open questions, verbatim` · full text: [spec.md](../spec.md)

> | Risk / debt | Severity | Mitigation | Owner |
> |---|---|---|---|
> | Identifying the engine on Windows is not proven. Windows does not easily show the folder in which a program was started | High | Use the program's command line and location; if that is not enough, ask for the ComfyUI folder and verify it. Confirm in the live run | neskor |
>
> — `sad.md §11, Identifying the engine on Windows, abridged` · full text: [sad.md](../sad.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

No DB changes.

## API contract

Internal — no API surface.

## Acceptance criteria

### AC-01 (US-01) — happy path, first launch

> **Given** the studio check has never run on this computer, even if the previous version's setup was finished or declined there
> **When** the director asks to open the studio
> **Then** the agent opens it, runs the studio check without asking first because the check changes nothing, reports the result in plain words, and offers to create the first film, or continues as in AC-06 or AC-25 if films already exist; when the director agrees, the agent continues with the planning skill in the same conversation without the director having to name it
>
> — `spec.md §5, AC-01, verbatim` · full text: [spec.md](../spec.md)

### AC-02 (US-01) — happy path, from step to step

> **Given** a flow step of the film has just been finished
> **When** the agent reports it
> **Then** the director hears what is finished, which step is next, and what is needed from them, and the agent continues with the skill that belongs to that step once the director agrees
>
> — `spec.md §5, AC-02, verbatim` · full text: [spec.md](../spec.md)

### AC-03 (US-02) — happy path, studio check

> **Given** the studio check is running on Windows, macOS, or Linux
> **When** it finishes
> **Then** the director learns whether the studio and the generation engine answer, which models are installed, what graphics memory there is, and how much disk space is free, with anything that could not be found out called unknown; nothing has been generated, downloaded, or changed, and no model is called confirmed because of this check
>
> — `spec.md §5, AC-03, verbatim` · full text: [spec.md](../spec.md)

### AC-14 (US-05) — happy path, questions

> **Given** the film is at any flow step
> **When** the director asks how something works or wants advice
> **Then** the agent answers without holding the question back, and then names the current step
>
> — `spec.md §5, AC-14, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [ ] Needs a person: a Windows computer with the studio and ComfyUI, and someone in the role of the director. An agent cannot finish this task alone
- [ ] Three runs in a row from first launch to an approved plan. Note each time the director had to ask what comes next
- [ ] Ten prepared requests that jump ahead, with at least two different agents
- [ ] `git status` before and after each run
- [ ] The engine is identified on Windows, also with the portable build; one starter download reaches its consent question
- [ ] Open the test copy of LASAR'S ANIME as a film started earlier; move files only after agreement
- [ ] `live-run.md`: date, system, agents, and results, without names, private paths, or film material

## Edge cases

| Case | Behaviour |
|---|---|
| One of three runs fails | Record it, fix the cause as a new task, and start the count again |
| The engine is not identified | The folder is asked for; if that fails too, open a task before merge |
| No Windows computer is available | The task stays `blocked`, and the feature is not merged |

## Definition of Done

- [ ] the three targets of the spec are met, or the feature is not merged
- [ ] both open questions quoted above are answered in `spec.md`

## Blocked

2026-12-30. It needs a person and a Windows computer with the studio and ComfyUI. The identification of the engine on Windows, including `/internal/folder_paths`, is still to be confirmed there.
