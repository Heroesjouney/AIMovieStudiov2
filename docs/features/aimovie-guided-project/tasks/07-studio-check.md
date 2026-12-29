---
id: T7
title: "Run the studio check once and record that it passed or was skipped"
layer: "app"
deps: ["T2", "T5", "T6"]
blocks: ["T8"]
acs: ["AC-01", "AC-03", "AC-04", "AC-05"]
files_hint: [".agents/skills/aimovie-start/scripts/setup.cjs", ".agents/skills/aimovie-start/scripts/setup-rules.cjs", ".agents/skills/aimovie-start/references/setup.md", "tests/skills/setup-check.test.cjs", "tests/skills/setup-status.test.cjs", "tests/skills/setup-check-rules.test.cjs", "tests/skills/setup-instructions.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "L"   # justified: four criteria meet in one command, and its output is the contract the agent speaks from
status: "done"
step: "COMMIT"
---

# T7 — Run the studio check once and record that it passed or was skipped

## Place in the sequence

- **Blocked by:** T2 — Store the studio check, confirmed models, and left files in the setup record; T5 — Identify the generation engine on Windows; T6 — List supported models with their abilities and whether they are installed · **Blocks:** T8 — Offer each starter model alone and remove the test generations · **Wave:** 3, because it needs the results of T2, T5, T6.
- **Lane:** shares `setup-rules.cjs` with T2, T8; `setup.cjs` with T8; `setup.md` with T8, T19; `setup-instructions.test.cjs` with T8, T19 — serialized with them.

## Why (user story)

> **As a** director
> **I want** one general check that the studio works, at the first launch only
> **So that** later launches take me straight to my film
>
> — `spec.md §4, US-02, verbatim` · full text: [spec.md](../spec.md)

This task replaces the first-setup questions with one general check that asks nothing and changes nothing.

## Inlined context

> ```text
> Agent->>Check: run the check
> Check->>Studio: does it answer
> Check->>Engine: does it answer, how much graphics memory
> Check->>Check: how much disk space is free
> Check->>Models: what is installed
> alt both answer
>     Check->>Record: check passed
>     Check-->>Agent: report, with unknown facts called unknown
>     Agent-->>Director: reports and offers the first film
> else the engine is missing or silent
>     Check-->>Agent: what is wrong and how to fix it
>     Agent-->>Director: offers to fix it now or to skip
>     alt fixed
>         Agent->>Check: run the check again
>     else skipped
>         Agent->>Check: record the skip with the words
>         Check->>Record: check skipped for this computer
>     else neither
>         Agent-->>Director: work on films waits, looking and asking stay possible
>     end
> ```
>
> — `sad.md §6, Critical flow 2, steps of the check, abridged` · full text: [sad.md](../sad.md)

> - A repeated check that the director asked for reports a problem but does not close the flow again.
>
> — `sad.md §6, Rules behind the order check, verbatim` · full text: [sad.md](../sad.md)

> | Aspect | Target | Measurement |
> |---|---|---|
> | Studio check time | ≤ 60 s, with the generation engine running or stopped | timed automated test |
> | Studio check side effects | 0 generations, 0 downloads, 0 changed settings | automated test |
>
> — `spec.md §6, Studio check rows, abridged` · full text: [spec.md](../spec.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

JSON files only, no SQL migration.

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `passedAt` | string | at least one of the two | First time that the studio and the engine both answered |
| `skip` | object `{at, words}` | at least one of the two | Covers every film on this computer |

- Absent means that the check runs at the next launch. This also holds when the old setup was finished or declined, and when a check found a problem that was neither fixed nor skipped.
- Neither field is ever removed. A repeated check that finds a problem reports it and changes nothing here.
- The report (memory, disk space, installed models) is not stored, because it would go out of date.

— `data-model.md §studioCheck, abridged` · full text: [data-model.md](../data-model.md)

## API contract

| Command | Purpose | Writes the record | Criteria |
|---|---|---|---|
| `status` | Whether the check has passed or been skipped | No | AC-01, AC-05 |
| `check` | Check the studio and the engine | Yes | AC-01, AC-03, AC-04, AC-05 |
| `skip-check` | Record that the director skipped the check | Yes | AC-04, AC-15 |
| `answer` | Say whether the engine is installed, or where it is | Yes | AC-04 |

— `contracts/cli.md §2, commands, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

```json
{"check": "needed", "passedAt": null, "skippedAt": null, "download": "none"}
```

| `check` | When | What the agent does |
|---|---|---|
| `needed` | Never passed or skipped on this computer, whatever the older setup recorded | Opens the studio and runs `check` without asking |
| `passed` | `passedAt` is set | Goes straight to the films. The check is not offered |
| `skipped` | Only the skip is recorded | The same |

— `contracts/cli.md §2, status, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

No input. Generates nothing, downloads nothing, and changes no setting. It ends within 60 seconds, whether or not the engine answers. The first time that both the studio and the engine answer, `passedAt` is saved.

```json
{
  "check": "passed",
  "passed": true,
  "studio": {"state": "running"},
  "engine": {"state": "running", "scope": "local", "folder": "/Applications/Example/ComfyUI", "ask": null},
  "models": [{"modelId": "z_image", "name": "Z-Image", "installed": "yes", "confirmed": false}],
  "graphicsMemory": {"total": 16000000000},
  "volumes": [{"path": "/", "free": 90000000000}],
  "problems": [],
  "settings": [], "restartNeeded": false, "hasProject": true
}
```

| Field | Meaning |
|---|---|
| `check` | State for this computer after the run, as in `status` |
| `passed` | Result of this run. After a repeated check it may be `false` while `check` stays `passed` or `skipped`: the agent reports the problem, and the flow stays open |
| `studio.state` | `running` or `not_responding`. In the second case nothing is known about the engine, and its state is `not_checked` |
| `engine.state` | `running`, `not_responding`, `missing`, or `not_checked` |
| `engine.scope` | `local`, `remote`, or `unconfirmed`. An engine that answers passes the check with any scope; only downloads need `local` |
| `engine.ask` | `installed` when a silent engine has no known folder. `folder` when the engine answers but its folder could not be found, as may happen on Windows. Otherwise `null`. The agent asks and sends `answer` |
| `models` | Local models the studio supports, as [model objects](../contracts/cli.md#model-object) with these four fields. `confirmed` comes from earlier results, never from this check |
| `graphicsMemory`, `volumes` | `null` means unknown, and the agent says so. An unknown value does not prevent passing |
| `problems` | List of `{code, message, fix}`. `code` is `studio.unavailable`, `studio.unexpected_service`, `engine.missing`, or `engine.not_responding`; `fix` says what to do |
| `settings`, `restartNeeded`, `hasProject` | As in the setup contract §4. The tool never changes a setting |

A problem is a result, not an error: the exit code is 0. The agent then offers to fix it now and run `check` again, or to skip. If the director does neither, the next launch repeats the check.

— `contracts/cli.md §2, check, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

Input: `{"words"}`. Output: `{"check": "skipped"}`. Covers every film on this computer. If the check has already passed or been skipped, nothing is written and the current state is returned.

— `contracts/cli.md §2, skip-check, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

| Input | Effect |
|---|---|
| `{"answer": "engine_installed", "value": true, "words"}` | `false` makes the engine `missing`. Confirmed models stay confirmed |
| `{"answer": "engine_folder", "path": "...", "words"}` | The folder is saved only after it is verified as the ComfyUI folder of the program that answers |

| Code | When |
|---|---|
| `answer.not_asked` | `engine.ask` does not ask this |
| `engine.folder_not_verified` | The folder is not ComfyUI, or not the one that answers. `details.reason` |

— `contracts/cli.md §2, answer, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

## Acceptance criteria

### AC-01 (US-01) — happy path, first launch

> **Given** the studio check has never run on this computer, even if the previous version's setup was finished or declined there
> **When** the director asks to open the studio
> **Then** the agent opens it, runs the studio check without asking first because the check changes nothing, reports the result in plain words, and offers to create the first film, or continues as in AC-06 or AC-25 if films already exist; when the director agrees, the agent continues with the planning skill in the same conversation without the director having to name it
>
> — `spec.md §5, AC-01, verbatim` · full text: [spec.md](../spec.md)

### AC-03 (US-02) — happy path, studio check

> **Given** the studio check is running on Windows, macOS, or Linux
> **When** it finishes
> **Then** the director learns whether the studio and the generation engine answer, which models are installed, what graphics memory there is, and how much disk space is free, with anything that could not be found out called unknown; nothing has been generated, downloaded, or changed, and no model is called confirmed because of this check
>
> — `spec.md §5, AC-03, verbatim` · full text: [spec.md](../spec.md)

### AC-04 (US-02) — error, something does not work

> **Given** the generation engine is missing or does not answer
> **When** the studio check reports it
> **Then** the agent says what is wrong and how to fix it, and offers a choice: fix it now, or skip this step and go on to the film, knowing that local images and video will wait until it is fixed; until the check has passed or the director has skipped it, work of step 3 and later waits for every film on this computer, while looking at films and asking questions stay possible
>
> — `spec.md §5, AC-04, verbatim` · full text: [spec.md](../spec.md)

### AC-05 (US-02) — domain invariant, checked once

> **Given** the studio check has passed or the director skipped it
> **When** the studio is opened again
> **Then** the check does not run again and is not offered; it runs again only when the director asks for it; if the check found a problem and the director neither fixed nor skipped it, the next launch repeats the check and the choice from AC-04; a generation engine that stops answering later is reported at the moment it is needed
>
> — `spec.md §5, AC-05, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [x] `setup.cjs`: new output of `status` and `check`; add `skip-check` and the answer `engine_folder`
- [x] `setup.cjs`: a time limit over the whole check, with parallel reads
- [x] `setup.cjs`: models from `models.cjs`; graphics memory and disk space as `null` when unknown
- [x] `setup-rules.cjs`: drop the launch questions and next steps that nothing reads any more
- [x] `references/setup.md` and `setup-instructions.test.cjs`: the changed rows. The test compares the guide with the older contract today; point it at both contracts

## Edge cases

| Case | Behaviour |
|---|---|
| The old setup was finished or declined | `needed` |
| The studio does not answer | `not_responding`; the engine is `not_checked`; exit code 0 |
| Memory or disk space is unknown | `null`, and the check still passes |
| A repeated check finds a problem | `passed` is `false`, `check` stays `passed` |
| The engine hangs | The check ends within 60 seconds |
| `skip-check` after a pass | Nothing is written |

## Definition of Done

- [x] `node --test tests/skills/setup-check.test.cjs` passes, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [x] timed test with a running, stopped, and hanging engine
- [x] the fake studio and engine fail the test on anything but a read
- [x] the same kinds of answers for simulated Windows, macOS, and Linux
- [x] `node --check` passes for every changed script (the repository has no linter for them)
- [x] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
