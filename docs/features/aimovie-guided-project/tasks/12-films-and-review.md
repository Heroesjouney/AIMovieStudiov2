---
id: T12
title: "Show all films and the position of one film"
layer: "ports"
deps: ["T1", "T4", "T6"]
blocks: ["T13"]
acs: ["AC-06", "AC-07", "AC-22"]
files_hint: [".agents/skills/aimovie-cli/scripts/studio.cjs", ".agents/skills/aimovie-guide/scripts/journal.cjs", "tests/skills/helpers/fake-studio.cjs", "tests/skills/helpers/film.cjs", "tests/skills/review.test.cjs", "tests/skills/films.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T12 — Show all films and the position of one film

## Place in the sequence

- **Blocked by:** T1 — Store the flow part, plan scenes, and new answers in the journal; T4 — Assign every studio operation to a step and decide whether it may start; T6 — List supported models with their abilities and whether they are installed · **Blocks:** T13 — Create a film's project, or a new one for an existing journal · **Wave:** 3, because it needs the results of T1, T4, T6.
- **Lane:** shares `journal.cjs` with T1, T9, T10, T13, T15, T16; `studio.cjs` with T13, T14, T15, T16, T17, T18; `film.cjs` with T14, T21; `fake-studio.cjs` with T17 — serialized with them.

## Why (user story)

> **As a** director
> **I want** each new session to open at the step where my film stopped
> **So that** I continue without retelling anything
>
> — `spec.md §4, US-03, verbatim` · full text: [spec.md](../spec.md)

This task reads what the studio holds now and tells the agent where the film stopped.

## Inlined context

> ```text
> S->>X: read the projects in the studio
> alt the studio does not answer
>     S-->>C: last known position with its date, no work can start from it
> else there is no film
>     S-->>C: offer to create one
> else there are several films and none was named
>     S-->>C: ask which film
> else the film is known
>     S->>X: read its scenes, shots, library, frames and takes
>     X-->>S: what exists now
>     S->>S: work out the settled, current and missing steps
>     alt the journal has no flow part
>         S-->>C: a film started earlier, its steps are sorted out first
>     else the project is gone
>         S-->>C: scenes and media are gone, the film folder is still there, offer a new project
>         Note over C,S: the film folder is removed only after consent to exactly that
>     else the project exists
>         S->>D: save the position for showing
>         Note over S,D: persists last known position with its date
>         opt a result that finished a step was removed
>             S-->>C: what is missing, only the affected scene returns to that step
>         end
>         opt a storyboard, frame or take has no recorded approval
>             S-->>C: what was found, asked about once
>             C->>S: the director's answer
>             S->>D: save the answer for this version
>             Note over S,D: persists approval, or the answer that it is not approved
>         end
>         S-->>C: film, scene last worked on, its current step, what is needed next, other scenes in brief
>     end
> ```
>
> — `sad.md §6, Return to a film, branches, abridged` · full text: [sad.md](../sad.md)

> | Risk / debt | Severity | Mitigation | Owner |
> |---|---|---|---|
> | The order check adds several reads before each operation | Medium | One set of reads per command, and the timed test in QG-3 | neskor |
>
> — `sad.md §11, Reads before each operation, abridged` · full text: [sad.md](../sad.md)

> | Aspect | Target | Measurement |
> |---|---|---|
> | Finding the current step | ≤ 5 s for a film with 100 shots, with the studio running | timed automated test |
>
> — `spec.md §6, Finding the current step row, abridged` · full text: [spec.md](../spec.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

JSON files only, no SQL migration.

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `lastScene` | object `{sceneId, at}` | optional | The scene last worked on through the tools. Written together with that work |

`{at, flowStep, sceneId, scenes: [{sceneId, name, flowStep}]}`. `sceneId` and `scenes` are present once scenes are under way. It is written by a film review and shown only while the studio is silent. **No check may read it.**

— `data-model.md §lastScene and last position, abridged` · full text: [data-model.md](../data-model.md)

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `storyboard` | object `{approved, version, at, words}` | optional | `version` is the SHA-256 of the ordered shot IDs with the checksums of their frames |

- An approval stays valid when the storyboard changes later; the new version is only marked for another look (AC-18). It is not turned into a refusal.
- A refusal (`approved: false`) covers only its `version`. A changed storyboard is shown again.

— `data-model.md §storyboard, abridged` · full text: [data-model.md](../data-model.md)

## API contract

```json
{"studio": "available", "films": [
  {"key": "project-<sha256>", "projectId": "night_forest", "createdAt": "2026-12-28T18:00:00", "name": "Night Forest",
   "state": "in_flow", "lastPosition": {"at": "2026-12-29T10:00:00.000Z", "flowStep": 8}}]}
```

| `state` | Meaning |
|---|---|
| `in_flow` | The film is in the flow |
| `started_earlier` | Its journal has no flow part, or a studio project has no journal (`key: null`) |
| `project_gone` | The journal's project is no longer in the studio |
| `unknown` | The studio does not answer. `studio` is `unavailable`, and only saved films are listed |

With no film the agent offers to create one; with several it asks which one.

— `contracts/cli.md §4, films, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

| Field | Meaning |
|---|---|
| `state` | As in `films` |
| `position` | See [Position](../contracts/cli.md#position). `null` when the studio does not answer or the film is not in the flow |
| `lastPosition` | Last known position with its date. Shown only while the studio is silent; no work can start from it |
| `scenes` | Every scene in film order: `{planSceneId, sceneId, name, flowStep, needs, inPlan, leftOut, skipped}`. `skipped` lists step numbers |
| `lost` | Results that finished a step and are gone: `{flowStep, scene, object}`. The step is open again for this scene only |
| `found` | Work without a recorded answer: `{"flowStep": 8, "scene", "version", "shots": [{"shotId", "frame"}]}` or `{"flowStep": 9, "scene", "takes": [{"shotId", "takeId", "path"}]}`. The agent shows it and asks once |
| `outsidePlan` | Studio scenes that the approved plan does not contain |
| `unmatched` | Scenes and library items that fit several plan entries by name. Use `match` |
| `models` | The film's models as `{kind, modelId, installed, confirmed}` |
| `skips` | All recorded skips, with words |
| `folder` | Full path of the film folder |
| `intake` | Only for `started_earlier`, see below |

- `recheck` lists later work marked for another look, as today. It does not reopen a flow step (AC-18). The agent mentions it before later work.
- `unapprovedTakes` no longer lists declined takes.
- With `state: "project_gone"` the exit code is 0: the agent says that scenes and media are gone, the film folder is still there, and offers `project` with the `key`.
- For a film with 100 shots, a review takes at most 5 seconds with the studio running.

— `contracts/cli.md §4, review, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

## Acceptance criteria

### AC-06 (US-03) — happy path, returning

> **Given** the studio check is behind and the director has at least one film
> **When** the director opens the studio or asks to continue
> **Then** the agent names the film, its current flow step, and what is needed next; once scenes are under way it names the scene last worked on with that scene's current flow step, and sums up the other scenes in one sentence; with several films it asks which one, and with none it offers to create one
>
> — `spec.md §5, AC-06, verbatim` · full text: [spec.md](../spec.md)

### AC-07 (US-03) — cross-context, the studio has changed

> **Given** something that finished a flow step, such as a scene or a frame, has since been removed in the studio
> **When** the film is opened again
> **Then** that step no longer counts as finished, the agent says what is missing, and the flow returns to that step for the affected scene only
>
> — `spec.md §5, AC-07, verbatim` · full text: [spec.md](../spec.md)

### AC-22 (US-09) — cross-context, the project is deleted in the studio

> **Given** the director deleted the film's project in the studio
> **When** the agent next looks at the film
> **Then** the film folder with its journal and working files is still there, the agent says that the scenes and media are gone, and removes nothing from the film folder without consent; the film returns to the project step, and the agent offers to create a new project linked to the same journal and film folder, with the plan kept and the lost results shown as missing
>
> — `spec.md §5, AC-22, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [x] `studio.cjs`: one function that reads the project, scenes, shots, library, and media once and hands the facts to `flow.cjs`
- [x] `studio.cjs`: the command `films`, without the old test project
- [x] `studio.cjs`: new fields of `review`, except `unmatched` (T15) and `intake` (T16); save `lastPosition`
- [x] `fake-studio.cjs`: a film with 100 shots, deleted media, and a count of requests
- [x] `film.cjs`: builders for a film at each step

## Edge cases

| Case | Behaviour |
|---|---|
| The studio is silent | `lastPosition` with its date, `position` is `null` |
| The project is gone | `project_gone`, exit code 0, nothing removed |
| A frame file is missing although the shot names it | `lost`, and step 8 is open for that scene |
| A studio project has no journal | `started_earlier` with `key: null` |
| Two films have one name | Both are listed, with their IDs and dates |
| The test project of the older setup | Left out |

## Definition of Done

- [x] `node --test tests/skills/films.test.cjs` and `node --test tests/skills/review.test.cjs` pass, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [x] timed test with 100 shots
- [x] one set of studio reads for each command, checked by the request count
- [x] the review sends no change to the studio
- [x] `node --check` passes for every changed script (the repository has no linter for them)
- [x] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
