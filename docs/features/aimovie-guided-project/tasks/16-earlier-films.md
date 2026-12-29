---
id: T16
title: "Bring a film started earlier into the flow"
layer: "ports"
deps: ["T15"]
blocks: ["T19", "T20", "T21"]
acs: ["AC-25"]
files_hint: [".agents/skills/aimovie-cli/scripts/studio.cjs", ".agents/skills/aimovie-guide/scripts/journal.cjs", "tests/skills/intake.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T16 — Bring a film started earlier into the flow

## Place in the sequence

- **Blocked by:** T15 — Tie saved work to the plan and record answers about scenes · **Blocks:** T19 — Lead the director from the first launch through every step; T20 — Update the instructions for studio work, staging, and the interface; T21 — Prove the order, the clean repository, and the speed on whole films · **Wave:** 7, because it needs the results of T15.
- **Lane:** shares `journal.cjs` with T1, T9, T10, T12, T13, T15; `studio.cjs` with T12, T13, T14, T15, T17, T18 — serialized with them.

## Why (user story)

> **As a** director
> **I want** a film begun before this change to enter the flow where it really is
> **So that** I do not repeat finished work
>
> — `spec.md §4, US-11, verbatim` · full text: [spec.md](../spec.md)

This task lets a film from the previous version continue from where it really is.

## Inlined context

> ```text
>     S->>S: work out which steps look finished and which are missing
>     S-->>C: steps that look finished, and each missing earlier step
>     Note over C,S: a plan approved earlier counts as finished, missing models are asked for before the first image or video
>     opt work that creates something is asked for before the answers are saved
>         C->>S: start the work
>         S-->>C: refused, the same question again
>     end
>     loop until every missing step has an answer
>         C->>S: corrections, and do now or skip for each named step
>         S->>D: save the answers
>         Note over S,D: persists confirmed approvals and one skip for each skipped step
>         S-->>C: steps still without an answer, if any
>     end
>     S->>D: complete the flow part of the journal
>     Note over S,D: persists flow part, older content stays as it was
>     alt a step is to be done now
>         S-->>C: the first of these steps
>     else nothing is missing
>         S-->>C: confirmed position and what is needed next
>     end
> end
> ```
>
> — `sad.md §6, Take in a film started earlier, branches, abridged` · full text: [sad.md](../sad.md)

> - A journal without a flow part belongs to a film started earlier. The review reports the steps that look finished and those that are missing. Until the director's answers are saved, everything that creates something is refused.
>
> — `sad.md §6, Rules behind plans and scenes, verbatim` · full text: [sad.md](../sad.md)

> - A plan approved in the previous version names no models, while §5 finishes step 5 only with both main models. "Take in a film started earlier" counts such a plan as finished, and the model is asked for before the first image or video, as after a skipped plan.
> - If the studio creates a project and its journal is not saved, the project has no journal. It then opens as a film started earlier, so no second project is needed.
>
> — `sad.md §6, Flagged for design, verbatim` · full text: [sad.md](../sad.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

JSON files only, no SQL migration.

A journal without `flow`, or with `flow` but without `openedAt`, belongs to a **film started earlier**. Everything that creates something is refused for it.

— `data-model.md §flow, abridged` · full text: [data-model.md](../data-model.md)

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `startedAt` | string | required | Written with the first saved answer |
| `toDo` | array of `{flowStep, scene, at, words}` | default `[]`; `scene` only for steps 6 to 9 | Missing steps that the director chose to do now |

Other answers go straight to their permanent place: a skip to `skips`, an approval to `idea`, `plan`, or the scene and shot rows. When every missing step has an answer, one write sets `openedAt`, removes `intake`, and copies it to the history.

— `data-model.md §intake, verbatim` · full text: [data-model.md](../data-model.md)

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `provenBy` | string | `tool` or `director` | `director` only for a film exported before this feature and confirmed during intake |
| `words` | string | required for `director` | |

— `data-model.md §finished export, provenBy, abridged` · full text: [data-model.md](../data-model.md)

## API contract

```json
{"intake": {"looksFinished": [{"flowStep": 3, "scene": null}, {"flowStep": 6, "scene": {"sceneId": "s1", "name": "Forest"}}],
            "missing": [{"flowStep": 4, "scene": null, "needs": [{"reason": "idea_not_approved"}], "canSkip": true, "extents": ["film"]}],
            "toDo": []}}
```

A plan approved earlier looks finished even without models. Only steps before work that already exists are missing; later steps simply follow.

The agent asks one question about all of them and sends the answers:

```json
{"project_id": "night_forest", "answers": [
  {"flow_step": 4, "answer": "finished", "description": "A quiet night fable in blue tones"},
  {"flow_step": 5, "answer": "skip"},
  {"flow_step": 7, "scene": {"scene_id": "s1"}, "answer": "now"}],
 "words": "The idea is as I told you, skip the plan, and let's do the fox references now"}
```

| `answer` | Effect |
|---|---|
| `skip` | A separate skip. `extent` and `scene` as in `progress.cjs skip` |
| `now` | The step is done first. It is listed in `toDo` |
| `finished` | The director confirms it. Step 4 needs `description`; step 8 `version`; step 9 `takes`; step 10 `file` and `scene_ids`. Other steps are read from the studio and cannot be confirmed by words |

`now` for a step that looks finished is the director's correction, and it is listed in `toDo` too.

Output: `{"key", "revision", "complete", "remaining": [missing step], "toDo": [{flowStep, scene}], "position"}`. While `remaining` is not empty, `complete` is `false`, the answers are kept, and the agent asks about the rest. The last answer puts the film into the flow in one write; nothing older is changed or lost. If the film has no journal, the first answer creates it.

Codes: `flow.already_open` when the film is in the flow; `flow.cannot_skip`, `flow.scene_needed`, and `storyboard.changed` as elsewhere; `studio.unavailable`, with nothing recorded.

— `contracts/cli.md §4, intake, verbatim` · full text: [contracts/cli.md](../contracts/cli.md)

## Acceptance criteria

### AC-25 (US-11) — happy path, a film started earlier

> **Given** a film was started before this change
> **When** the director first opens it afterwards
> **Then** the agent works out the flow step from what the studio and the journal show, and in one question names the steps that look finished and each missing earlier step, asking whether to do it now or skip it; the answer is recorded as a separate skip for each step the director named, and work continues from the confirmed position; nothing finished is redone, and until then no work that creates something starts
>
> — `spec.md §5, AC-25, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [x] `studio.cjs`: the `intake` part of `review`: what looks finished, what is missing before existing work, and what is still to do
- [x] `studio.cjs`: the command `intake`; send each answer to its permanent place
- [x] `journal.cjs`: one write that sets `openedAt`, removes `intake`, and copies it to the history
- [x] `intake.test.cjs`: films with and without a journal, and answers given in two parts

## Edge cases

| Case | Behaviour |
|---|---|
| Only some steps are answered | Answers are kept, `complete` is `false`, creating is still refused |
| A plan approved earlier has no models | Looks finished; the model is asked for later |
| `finished` for a step that the studio decides | Refused; words cannot confirm it |
| The studio is silent | Nothing is recorded |
| There is no journal | The first answer creates it |
| The film is already in the flow | `flow.already_open` |

## Definition of Done

- [x] `node --test tests/skills/intake.test.cjs` passes, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [x] the older content of the journal is compared before and after
- [x] a film exported before this feature can be confirmed as finished
- [x] until `complete`, the fake studio receives no change
- [x] `node --check` passes for every changed script (the repository has no linter for them)
- [x] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
