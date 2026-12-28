---
id: T7
title: "Report on the computer with the check command"
layer: "app"
deps: ["T5", "T6"]
blocks: ["T10", "T11"]
acs: ["AC-03", "AC-05", "AC-15", "AC-16"]
files_hint: [".agents/skills/aimovie-start/scripts/setup.cjs", "tests/skills/setup-check.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T7 — Report on the computer with the check command

## Place in the sequence

- **Blocked by:** T5 — Judge files, nodes, memory, and the next step from given facts, T6 — Read the engine and confirm that it runs on this computer · **Blocks:** T10 — Offer, agree to, start, follow, and stop a download, T11 — Compare the checksums of files already in place · **Wave:** 4, because it needs the results of T5, T6.
- **Lane:** shares `setup.cjs` with T4, T6, T10, T11, T12, T13, T14 — serialized with them.

## Why (user story)

> **As a** director
> **I want** a plain verdict on my computer and what is missing
> **So that** I can decide whether to spend time and disk space
>
> — `spec.md §4, US-02, verbatim` · full text: [spec.md](../spec.md)

> **As a** director
> **I want** setup to resume and to leave my working configuration alone
> **So that** an interruption or a second run costs me nothing
>
> — `spec.md §4, US-05, verbatim` · full text: [spec.md](../spec.md)

This task gives the director the report and the first step that is not confirmed yet.

## Inlined context

> - Node types are read from the two bundled workflows and compared with what the engine offers. The tool never judges by the name of an installed package.
> - A setting can be changed only in the studio, and its settings panel opens only inside a project. `check` reports whether a project exists. If there is none, the agent asks the director to create one with New Project and open the settings from the gear icon there. Setup does not create a project for this.
> - When the engine's folder is not known and the engine is silent, the agent asks whether it is installed and saves the answer. "Not installed" makes it missing; "installed" leaves it not responding.
>
> — `sad.md §6, Rules behind the check, abridged` · full text: [sad.md](../sad.md)

> | Aspect | Target | Measurement |
> |---|---|---|
> | Check time | ≤ 60 s for the whole check, with the engine running or stopped; files are compared by name, place, size, and modification date | timed automated test |
> | Configuration safety | 100% of existing settings unchanged after 10 repeated runs | automated comparison before and after |
>
> — `spec.md §6, NFR, abridged` · full text: [spec.md](../spec.md)

> A missing file means a first launch. `check` clears `launchChoice` and `refusals`, because the director has asked for setup again.
>
> — `data-model.md §Entities, setup_record, abridged` · full text: [data-model.md](../data-model.md)

A node type that is missing but not in the source list has no `purpose` or `instructions` there. Every node type of both workflows is in today's ComfyUI, so explain such a node as part of ComfyUI itself and link to its official update instructions.

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `folder` | string | optional, absolute path | Saved when the engine answers and is confirmed as running here |
| `installed` | object `{value, at, words}` | optional; `value` is `true` or `false` | The director's answer while the folder is unknown. Removed once `folder` is saved |

— `data-model.md §Entities, engine, abridged` · full text: [data-model.md](../data-model.md)

`check` also sets `startedAt` and clears `launchChoice` and `refusals`.

## API contract

| Field | Values and meaning |
|---|---|
| `scope` | `local`, `remote`, or `unconfirmed`. For the last two, `scopeReasons` lists the failed facts: `address`, `marked_remote`, `program`. The agent says that setup covers only local generation. No download or test is offered |
| `engine.state` | `running`; `not_responding`; `missing` (its known folder is gone, or the director said it is not installed). A missing engine comes with `purpose` and `instructions` |
| `engine.askInstalled` | `true` when the engine is silent and its folder is unknown. The agent asks, then sends `engine_installed` |
| `verdict` | `fits`, `does_not_fit`, `not_proven` |
| `nodes` | Only nodes that are `missing` or `not_checked`. Nothing is installed |
| `files[].blocked` | `null`, `no_entry`, `account`, or `terms`. The director must put this file in place |
| `ready` | All files are verified and all nodes are present |
| `volumes` | Free space on each disk that holds a model folder |
| `settings` | Settings the director would have to change: `{name, current, needed, where}`. The tool never changes them. `hasProject: false` means that the settings panel cannot be opened until the director creates a project |
| `restartNeeded` | The studio's settings are newer than its running server part. The agent warns of a short pause and restarts it |

— `contracts/cli.md §4, check, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

## Acceptance criteria

### AC-03 (US-02) — happy path, check

> **Given** the director accepted setup
> **When** the agent checks the computer
> **Then** the director sees a separate verdict for the image model and the video model (fits, does not fit, or not proven), whether the generation engine responds and runs on this computer, which add-on nodes and starter files are present, missing, or could not be checked, which starter files are present but do not match the approved source list, and how much free space there is, and nothing has been downloaded or changed; if the engine is remote or its location cannot be confirmed, the agent says that setup covers only local generation and offers no downloads
>
> — `spec.md §5, AC-03, verbatim` · full text: [spec.md](../spec.md)

### AC-05 (US-02) — error, missing engine or add-on node

> **Given** a required add-on node is missing, or the generation engine is missing, meaning that its known folder is gone or the director says it is not installed
> **When** the agent reports the check
> **Then** the agent explains in plain words what it is, why it is needed, and where its official instructions are, installs nothing, and offers to continue the check once it is in place
>
> — `spec.md §5, AC-05, verbatim` · full text: [spec.md](../spec.md)

### AC-15 (US-05) — happy path, resume

> **Given** setup stopped partway in an earlier session
> **When** the director returns to it
> **Then** the agent checks what is really in place, tells the director what it is continuing, continues from the first unconfirmed step, and does not download complete files again; earlier download consent still covers the same unfinished files, and any change of file, size, source, or destination needs new consent
>
> — `spec.md §5, AC-15, verbatim` · full text: [spec.md](../spec.md)

### AC-16 (US-05) — domain invariant, existing configuration

> **Given** the studio already has working settings, keys, models, or custom workflows
> **When** setup runs
> **Then** none of them is changed or removed; if a setting must change, the agent shows the old and new value and where the director can change it in the studio, and does not change it itself
>
> — `spec.md §5, AC-16, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [ ] `setup.cjs check [--model M]`: collect facts with `engine.cjs` in parallel, apply the rules of T5, print the report
- [ ] Read node types from the two workflows and model folders from the engine
- [ ] Save the engine folder, and remove confirmations when it has moved or is missing
- [ ] `settings`: old value, new value, and where to change it; `hasProject` from the project list
- [ ] `setup-check.test.cjs`: compare the whole report for each engine state and time it

## Edge cases

| Case | Behaviour |
|---|---|
| The engine accepts a connection and never answers | The report ends within 60 seconds, state `not_responding` |
| The engine is remote | `stop`; no downloads or tests are offered |
| The known folder is gone | `missing`, with purpose and official instructions |
| Setup stopped partway | `nextStep` is the first unconfirmed step |

## Definition of Done

- [ ] `node --test tests/skills/setup-check.test.cjs` passes, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [ ] the timed test passes with the engine running, stopped, and hanging
- [ ] the fake studio received only reading requests
- [ ] `settings.json` is byte for byte the same after the check
- [ ] `node --check` passes for every changed script (the repository has no linter for them)
- [ ] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
