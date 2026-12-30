---
id: T17
title: "Use only models the director chose, and confirm them by real results"
layer: "ports"
deps: ["T9", "T14"]
blocks: ["T19", "T20", "T21"]
acs: ["AC-08", "AC-09", "AC-10"]
files_hint: [".agents/skills/aimovie-cli/scripts/studio.cjs", ".agents/skills/aimovie-cli/scripts/storyboard.cjs", ".agents/skills/aimovie-cli/scripts/policy.cjs", "tests/skills/helpers/fake-studio.cjs", "tests/skills/models-in-work.test.cjs", "tests/skills/inputs.test.cjs", "tests/skills/jobs.test.cjs", "tests/skills/policy.test.cjs", "tests/skills/consent.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T17 — Use only models the director chose, and confirm them by real results

## Place in the sequence

- **Blocked by:** T9 — Approve the idea, a plan with scenes and models, and extra models; T14 — Refuse work that jumps ahead, before anything reaches the studio · **Blocks:** T19 — Lead the director from the first launch through every step; T20 — Update the instructions for studio work, staging, and the interface; T21 — Prove the order, the clean repository, and the speed on whole films · **Wave:** 6, because it needs the results of T9, T14.
- **Lane:** shares `policy.cjs` with T4; `policy.test.cjs` with T4; `studio.cjs` with T12, T13, T14, T15, T16, T18; `fake-studio.cjs` with T12; `storyboard.cjs` with T14; `jobs.test.cjs` with T14 — serialized with them.

## Why (user story)

> **As a** director
> **I want** to choose models when I plan a film
> **So that** different films can use different models
>
> — `spec.md §4, US-04, verbatim` · full text: [spec.md](../spec.md)

This task removes the default models and asks the director at the moment a model is needed.

## Inlined context

> - When no model is named, the gateway uses the film's model for that kind of work. If the film has none, or its model cannot do the work, the gateway refuses and lists the models that can, with what is known about each. The agent asks the director. If nothing suitable is installed, it offers a starter model to download, if one can do the work, or explains what to install.
> - The director's answer applies to that shot or image, or to the film if they say so. An answer for the film adds a model for that kind of work and needs no new plan approval. Changing a main model is a change to the plan and needs approval.
> - A local model outside the list of free models can be chosen, but it still counts as paid: the agent says that the tool cannot prove it is free and asks for consent. A long take on such a model stays refused, as today.
> - Before a local model's first use on this computer, the gateway reports that it is the first. After a failure it gives the cause if it is known, and the agent offers to try again or to choose another model.
> - The first saved result of a local model confirms it in the setup record. An earlier film's recorded result and a confirmation from the previous version's setup test count too.
>
> — `sad.md §6, Rules behind models, verbatim` · full text: [sad.md](../sad.md)

> - The starter image model, Z-Image, draws from text only. Frames that must keep a character's look need a model that accepts reference images.
>
> — `sad.md §2, Technical constraints, verbatim` · full text: [sad.md](../sad.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

JSON files only, no SQL migration.

**Which model is used:** the model named in the call, otherwise the entry for exactly this kind, otherwise the main image or video model if it can do the work. If none fits, the gateway refuses. It never uses a default. A model named for one shot or image is stored only in that result's history.

— `data-model.md §work model, which model is used, abridged` · full text: [data-model.md](../data-model.md)

- Written after the result is recorded in the journal, and only if the model ran on an engine on this computer.
- No film name or key is kept here.

— `data-model.md §confirmedModels[], abridged` · full text: [data-model.md](../data-model.md)

If the tool stops between saving a result in the journal and in `confirmedModels`, the journal row still confirms the model. Older films therefore need no conversion.

— `data-model.md §Derived values, abridged` · full text: [data-model.md](../data-model.md)

## API contract

`models` takes `--project P` and optionally `{"kind"}`. Without a project it lists all models the studio supports.

— `contracts/cli.md §4, models, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

| Option | Meaning |
|---|---|
| `--kind KIND` | Kind of sound for `start_audio_job`: `voice`, `music`, or `sound_effects`. Required there |
| `--model ID` | The model for this result, when the operation has no field for it |
| `--first-use-told` | The director has heard that this is the model's first use here |

— `contracts/cli.md §5, New options, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

- The studio describes a new library image by itself with one fixed model. The gateway stores the image **without** that description until the film's model for `image_description` is this model. This also applies to `save_generated_image` and changes the rule in the studio contract §3.

— `contracts/cli.md §5, Storing material, automatic description, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

| Field | Meaning |
|---|---|
| `confirmedModel` | Model ID, when this result confirmed a local model on this computer |

— `contracts/cli.md §5, confirmedModel, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

The gateway has no default models. It uses, in this order:

1. the model named in the call, for this result only;
2. the film's model for exactly this kind of work;
3. the main image or video model, if it can do the work.

The kind follows from the operation. Image work with at least one reference image is `image_with_references`, otherwise `image`. `analyze_character` is `image_description`, and like `generate_turnaround_sheet` it has one fixed model in the studio, so only that model can be chosen for it. These two have no model field, so a model for one result is named with `--model`.

— `contracts/cli.md §6, Models in real work, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

| Code | Exit | `details` and next action |
|---|---|---|
| `model.not_chosen` | 2 | `kind`, `models` that can do it, as [model objects](../contracts/cli.md#model-object). Ask the director. An answer for the film is saved with `progress.cjs model`, an answer for one result is named in the call |
| `model.cannot_do` | 2 | The same, with `modelId` and `reason` |
| `model.not_installed` | 2 | `modelId`, `starter`, `install`. Only this work waits. Offer the download or explain what to install |
| `engine.not_responding` | 2 | `modelId`. The engine is silent, so nothing is called missing. Only this work waits |
| `model.first_use` | 2 | `modelId`. Tell the director that this is its first use on this computer, then repeat with `--first-use-told` |
| `consent.required` | 2 | As today, with `details.cost`: `cloud`, or `not_proven_free` for a local model that is not on the list of free ones |
| `generation.failed` | 1 | As today, with `modelId`. `reason` is `null` when the cause is not known. Offer to try again or to choose another model for the film, which for a main model is a plan change |

- A model with `installed: "unknown"` is not refused while the engine answers.
- A first use is announced, not consented to. The announcement is not stored: until a result is saved, each start of this model stops once.
- The first saved result confirms the model for every film, but only if the engine runs on this computer.
- A long take on a model that is not proven free stays refused.

— `contracts/cli.md §6, codes and rules, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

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

### AC-10 (US-04) — cross-context, the first real result

> **Given** a film's local model has not yet produced anything on this computer
> **When** it is first used for a real frame or take
> **Then** the agent says beforehand that this is its first use; a saved result makes the model confirmed for every film on this computer, and a saved result from an earlier film or from the previous version's setup test counts too; after a failure the agent names the cause if it is known and offers to try again or to choose another model for the film, which changes the plan and needs the director's approval
>
> — `spec.md §5, AC-10, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [x] `policy.cjs`: remove `defaultModels`; keep the list of free models. `studio.cjs` line `defaultModels[operation]` in `main` needs another test for generation
- [x] `studio.cjs`: find the kind of work, choose the model in the given order, and run the model checks before the inputs and consent
- [x] `studio.cjs`: the command `models`, and the options `--model`, `--kind`, and `--first-use-told`
- [x] `studio.cjs`: after the journal has the result, confirm the local model in the setup record; never hold both locks
- [x] `studio.cjs`: store a library image without the automatic description until its model is chosen for the film

## Edge cases

| Case | Behaviour |
|---|---|
| The main image model cannot take references | `model.cannot_do` with the models that can |
| The engine is silent | `engine.not_responding`; nothing is called missing |
| `installed` is `unknown` and the engine answers | The work may start |
| First use | Stops once, and starts with `--first-use-told` |
| The tool stops between the two records | The journal row still confirms the model |
| The engine is remote | The result does not confirm the model on this computer |
| A long take on a model not proven free | Refused |

## Definition of Done

- [x] `node --test tests/skills/models-in-work.test.cjs` passes, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [x] a search of the scripts finds no default model
- [x] each code in the table above has a test
- [x] a skip or a recorded model never replaces consent for paid work
- [x] `node --check` passes for every changed script (the repository has no linter for them)
- [x] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
