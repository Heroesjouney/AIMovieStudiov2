---
id: T6
title: "List supported models with their abilities and whether they are installed"
layer: "infra"
deps: ["T2"]
blocks: ["T7", "T12"]
acs: ["AC-08", "AC-09"]
files_hint: [".agents/skills/aimovie-start/scripts/models.cjs", "tests/skills/models.test.cjs", "tests/skills/helpers/fake-engine.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T6 — List supported models with their abilities and whether they are installed

## Place in the sequence

- **Blocked by:** T2 — Store the studio check, confirmed models, and left files in the setup record · **Blocks:** T7 — Run the studio check once and record that it passed or was skipped; T12 — Show all films and the position of one film · **Wave:** 2, because it needs the results of T2.
- **Lane:** own lane.

## Why (user story)

> **As a** director
> **I want** to choose models when I plan a film
> **So that** different films can use different models
>
> — `spec.md §4, US-04, verbatim` · full text: [spec.md](../spec.md)

This task tells the director which models can be chosen and what is known about each, without fixing any model in the tools.

## Inlined context

> **Chosen:** Option 1. It works with whatever the director has installed now or later, and keeps the choice with them. The other two decide in advance which kinds of models a film needs.
>
> — `adr/0004-ask-director-for-models-instead-of-defaults.md §Decision outcome, verbatim` · full text: [adr/0004-ask-director-for-models-instead-of-defaults.md](../adr/0004-ask-director-for-models-instead-of-defaults.md)

> - The catalogue takes the supported models and their abilities from the studio and the installed files from the engine. A model is installed only when the engine lists all its files. A silent engine, or a model whose files cannot be determined, gives "unknown", never "missing".
> - A local model outside the list of free models can be chosen, but it still counts as paid: the agent says that the tool cannot prove it is free and asks for consent. A long take on such a model stays refused, as today.
>
> — `sad.md §6, Rules behind models, abridged` · full text: [sad.md](../sad.md)

> - The studio's own model check calls every file missing when the engine is silent.
>
> — `sad.md §2, Technical constraints, verbatim` · full text: [sad.md](../sad.md)

> | Risk / debt | Severity | Mitigation | Owner |
> |---|---|---|---|
> | For some supported models the needed files cannot be determined, for example Wan Video or custom workflows | Medium | They are shown as "unknown", never as installed or missing | neskor |
>
> — `sad.md §11, Files that cannot be determined, abridged` · full text: [sad.md](../sad.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

JSON files only, no SQL migration.

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `kind` | string | required, unique | See below |
| `modelId` | string | required | The studio's own ID |

| `kind` | Work |
|---|---|
| `image`, `video` | Main models. Here only when the plan has no `models`: it was skipped, or approved in the previous version |
| `image_with_references` | Images and frames that must keep a look |
| `camera_angles`, `image_description` | Camera angles; describing an image |
| `video_retake`, `long_take` | A retake; a long take |
| `voice`, `music`, `sound_effects` | Sound |

— `data-model.md §work model, kinds, abridged` · full text: [data-model.md](../data-model.md)

| Value | Rule |
|---|---|
| Confirmed model | In `confirmedModels`; or in an old `models.*.confirmation`; or in an old test that succeeded; or a completed row with this `modelId` in any journal's `generations` |

— `data-model.md §Derived values, Confirmed model, abridged` · full text: [data-model.md](../data-model.md)

## API contract

```json
{"engine": "running", "models": [
  {"modelId": "z_image", "name": "Z-Image", "type": "image", "local": true, "kinds": ["image"], "maxReferences": 0,
   "installed": "yes", "confirmed": false, "starter": "image", "needsConsent": false, "sendsMaterial": false, "install": null}],
 "film": [{"kind": "image", "modelId": "z_image"}]}
```

| Field | Meaning |
|---|---|
| `kinds` | Kinds of work it can do, as in `progress.cjs model` |
| `installed` | `yes` when the engine lists all its files, `no` when one is missing, `unknown` when the engine is silent or the files cannot be determined. `null` for a cloud model |
| `confirmed` | It has already produced a saved result on this computer, also in an earlier film or the older setup test. `null` for a cloud model |
| `starter` | `image` or `video` when the agent can download it with `setup.cjs download list --model`, otherwise `null` |
| `needsConsent` | It costs money, or the tool cannot prove that it is free |
| `sendsMaterial` | Material leaves this computer |
| `install` | For a model with `installed: "no"` that is not a starter: `{"files": [{"name", "folder"}]}` the director has to put in place |

Choosing models starts no generation.

— `contracts/cli.md §4, Model object, verbatim` · full text: [contracts/cli.md](../contracts/cli.md)

The kind follows from the operation. Image work with at least one reference image is `image_with_references`, otherwise `image`. `analyze_character` is `image_description`, and like `generate_turnaround_sheet` it has one fixed model in the studio, so only that model can be chosen for it. These two have no model field, so a model for one result is named with `--model`.

— `contracts/cli.md §6, Models in real work, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

## Acceptance criteria

### AC-08 (US-04) — happy path, the film's models

> **Given** the director is at the plan step
> **When** the agent proposes the plan
> **Then** it includes one main image model and one main video model for this film, chosen by the director from those the studio supports, and says of each local model whether it is installed, confirmed, or neither, and of each cloud model that it costs money and sends material to a service; approving the plan records the choice for this film only, and no trial generation is made; the agent uses the main models unless the director names another one for a particular shot or image, which then applies only there and leaves the plan unchanged; before the film's first voice, music, or sound generation the agent asks which model to use, never relying on the studio's default, and records the answer for the film without a new plan approval
>
> — `spec.md §5, AC-08, verbatim` · full text: [spec.md](../spec.md)

### AC-09 (US-04) — error, the chosen model is not installed

> **Given** the director chose a local model that is not installed
> **When** the agent checks it
> **Then** for a starter model the agent offers the download under the existing consent rules, on its own and whether or not the other starter model is installed or confirmed, saying beforehand if it is not proven that this computer can run it; for any other model it explains what the director has to install; the plan can still be approved, and only the work that needs this model waits
>
> — `spec.md §5, AC-09, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [x] `models.cjs`: build model objects from the driver list, the engine's file lists, the setup record, and rows of the journals, all given or read through injected readers
- [x] `models.cjs`: find the needed files from the studio's own workflows in `backend/core/workflows` with the existing `workflowFacts`; read only
- [x] `models.cjs`: kinds of work from the driver's features and reference limits
- [x] `models.cjs`: `starter` from `references/sources.json`; `needsConsent` from the existing list of free models
- [x] `models.test.cjs`: running, silent, and partly answering engine

## Edge cases

| Case | Behaviour |
|---|---|
| The engine is silent | Every local model is `unknown`, never `no` |
| `wan_video` or a custom workflow | `unknown` when its files cannot be determined |
| One of several files is missing | `no`, and `install` names the file and folder |
| A cloud model | `installed` and `confirmed` are `null`; it needs consent and sends material |
| A local model outside the free list | `needsConsent` is `true` |

## Definition of Done

- [x] `node --test tests/skills/models.test.cjs` passes, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [x] the fake engine and studio receive only reads
- [x] every driver in the studio's current list gets at least one kind or is named in the test as having none
- [x] no file under `backend/` changes
- [x] `node --check` passes for every changed script (the repository has no linter for them)
- [x] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
