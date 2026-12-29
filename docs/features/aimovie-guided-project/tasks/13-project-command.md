---
id: T13
title: "Create a film's project, or a new one for an existing journal"
layer: "ports"
deps: ["T12"]
blocks: ["T14"]
acs: ["AC-12", "AC-22"]
files_hint: [".agents/skills/aimovie-cli/scripts/studio.cjs", ".agents/skills/aimovie-guide/scripts/journal.cjs", "tests/skills/project.test.cjs", "tests/skills/identity.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T13 — Create a film's project, or a new one for an existing journal

## Place in the sequence

- **Blocked by:** T12 — Show all films and the position of one film · **Blocks:** T14 — Refuse work that jumps ahead, before anything reaches the studio · **Wave:** 4, because it needs the results of T12.
- **Lane:** shares `journal.cjs` with T1, T9, T10, T12, T15, T16; `studio.cjs` with T12, T14, T15, T16, T17, T18 — serialized with them.

## Why (user story)

> **As a** director
> **I want** the agent to take me from the first launch straight to creating my film
> **So that** I do not have to know which skill or step comes next
>
> — `spec.md §4, US-01, verbatim` · full text: [spec.md](../spec.md)

> **As a** director
> **I want** everything the agent makes for my film kept with that film
> **So that** I can find it and films never mix
>
> — `spec.md §4, US-09, verbatim` · full text: [spec.md](../spec.md)

This task makes the project, the journal, its flow part, and the film folder appear together.

## Inlined context

> ```text
> alt the studio check has neither passed nor been skipped
>     S-->>C: refused, the studio check comes first
> else the film is new
>     S->>X: create the project in the studio
>     X-->>S: project identity
>     S->>D: create the film folder and the journal
>     Note over S,D: persists journal with its flow part and project identity
>     S-->>C: project, path of the film folder, next step
> else the journal exists and its project is gone
>     S->>X: create a new project in the studio
>     X-->>S: project identity
>     S->>D: link the new project to the same journal
>     Note over S,D: persists project link, while the key, folder, plan and history stay
>     S-->>C: plan kept, lost results shown as missing
> else the studio does not answer or the outcome is unknown
>     S-->>C: nothing recorded, look for the project in the studio before trying again
> end
> ```
>
> — `sad.md §6, Create the film's project or link a new one, branches, abridged` · full text: [sad.md](../sad.md)

> - After the project is deleted in the studio, the journal and files stay. A new project is linked to the same journal, whose key and folder never change.
>
> — `sad.md §6, Rules behind files, verbatim` · full text: [sad.md](../sad.md)

> - If the studio creates a project and its journal is not saved, the project has no journal. It then opens as a film started earlier, so no second project is needed.
>
> — `sad.md §6, Flagged for design, verbatim` · full text: [sad.md](../sad.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

JSON files only, no SQL migration.

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `openedAt` | string | required unless `intake` is present | When the film entered the flow. A new film gets it together with its journal |

— `data-model.md §flow.openedAt, abridged` · full text: [data-model.md](../data-model.md)

| Value | Rule |
|---|---|
| Step 3 finished | `projectId` is in the studio with the same identity, and the journal exists |

— `data-model.md §Derived values, Step 3 finished, abridged` · full text: [data-model.md](../data-model.md)

| Path | Rule |
|---|---|
| `<film key>/*.json` | Exactly one file, the journal |
| `<film key>/files/` | Working files of any type, including JSON. No list is kept in the journal; the folder is the list |

The key never changes, even when a new studio project is linked. The studio's scenes, shots, library, frames, takes, sound, and edit are never copied here.

— `data-model.md §film folder, abridged` · full text: [data-model.md](../data-model.md)

## API contract

```json
{"name": "Night Forest", "description": "A fox crosses a river at night"}
```

A new project for a film whose project is gone:

```json
{"key": "project-<sha256>", "revision": 21, "words": "Yes, make a new project for it"}
```

`name` is then optional and defaults to the film's name. The journal keeps its key, folder, plan, and history, and lost results show up as missing in `review`. Done plan steps become `needs_recheck`, as with `link-project`.

Output: `{"key", "revision", "projectId", "name", "folder", "linked": false, "finished": [{"flowStep": 3, "scene": null}], "position"}`. If another journal may be this film, `identity` is returned as in the studio contract.

| Code | Exit | When |
|---|---|---|
| `flow.step_missing` | 2 | The studio check has neither passed nor been skipped |
| `project.identity_conflict` | 2 | The studio would reuse an existing ID, or the old project of this journal still exists |
| `studio.unavailable` | 1 | Nothing was sent or recorded |
| `project.unknown_result` | 3 | The answer was lost and nothing was recorded. Look at `films` before trying again |
| `journal.not_recorded` | 1 | The project exists, but its journal could not be saved. It opens as a film started earlier, so no second project is needed |

`call create_project` is refused with `operation.unclassified` and `details.useInstead: "project"`.

— `contracts/cli.md §4, project, verbatim` · full text: [contracts/cli.md](../contracts/cli.md)

## Acceptance criteria

### AC-12 (US-05) — domain invariant, no work without a film

> **Given** there is no project for the film yet
> **When** the director asks for a scene, image, video, sound, or trial of any kind
> **Then** the agent offers to create the project first and makes nothing before it exists; this step cannot be skipped
>
> — `spec.md §5, AC-12, verbatim` · full text: [spec.md](../spec.md)

### AC-22 (US-09) — cross-context, the project is deleted in the studio

> **Given** the director deleted the film's project in the studio
> **When** the agent next looks at the film
> **Then** the film folder with its journal and working files is still there, the agent says that the scenes and media are gone, and removes nothing from the film folder without consent; the film returns to the project step, and the agent offers to create a new project linked to the same journal and film folder, with the plan kept and the lost results shown as missing
>
> — `spec.md §5, AC-22, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [x] `studio.cjs`: the command `project` for both inputs; `call create_project` points to it
- [x] `journal.cjs`: create a journal with `flow.openedAt`; link a new project without changing key, folder, plan, or history
- [x] `studio.cjs`: after a lost answer, record nothing and report `project.unknown_result`
- [x] `project.test.cjs`: both inputs, each code, and the state after each failure

## Edge cases

| Case | Behaviour |
|---|---|
| The studio check is open | `flow.step_missing` with step 2, nothing is sent |
| The answer of the studio is lost | Exit code 3, never sent again automatically |
| The project was made but the journal was not saved | `journal.not_recorded`; it opens as a film started earlier |
| The old project still exists | `project.identity_conflict` |
| A new project for an old journal | Plan kept; done plan steps become `needs_recheck` |

## Definition of Done

- [x] `node --test tests/skills/project.test.cjs` passes, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [x] each code in the table above has a test
- [x] the fake studio receives at most one `create_project` for each call
- [x] existing tests that create films use the new command or the film builder
- [x] `node --check` passes for every changed script (the repository has no linter for them)
- [x] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
