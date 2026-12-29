---
id: T9
title: "Approve the idea, a plan with scenes and models, and extra models"
layer: "app"
deps: ["T1", "T2", "T4"]
blocks: ["T10", "T17"]
acs: ["AC-08", "AC-26"]
files_hint: [".agents/skills/aimovie-guide/scripts/journal.cjs", ".agents/skills/aimovie-guide/scripts/progress.cjs", "tests/skills/plan.test.cjs", "tests/skills/flow-decisions.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T9 — Approve the idea, a plan with scenes and models, and extra models

## Place in the sequence

- **Blocked by:** T1 — Store the flow part, plan scenes, and new answers in the journal; T2 — Store the studio check, confirmed models, and left files in the setup record; T4 — Assign every studio operation to a step and decide whether it may start · **Blocks:** T10 — Record skips, left-out scenes, declined takes, and ready material; T17 — Use only models the director chose, and confirm them by real results · **Wave:** 3, because it needs the results of T1, T2, T4.
- **Lane:** shares `journal.cjs` with T1, T10, T12, T13, T15, T16; `progress.cjs` with T10, T11 — serialized with them.

## Why (user story)

> **As a** director
> **I want** to choose models when I plan a film
> **So that** different films can use different models
>
> — `spec.md §4, US-04, verbatim` · full text: [spec.md](../spec.md)

This task records the decisions of steps 4 and 5, so that each film carries its own models.

## Inlined context

> - Decisions obey the same order. The journal commands check those that need only the journal: a plan cannot be approved before the idea is approved or skipped. The approval of a storyboard and the answer that a scene needs no references go through the gateway, because only it can read the scene, references, and frames.
>
> — `sad.md §6, Rules behind the order check, verbatim` · full text: [sad.md](../sad.md)

> - An approved plan stays in force while a change to it waits. A scene that the plan does not contain can be saved and edited, but steps 7 to 9 wait for it and it does not count for the finished film.
>
> — `sad.md §6, Rules behind plans and scenes, verbatim` · full text: [sad.md](../sad.md)

> | Concept | Convention | Where defined |
> |---|---|---|
> | Director's words | Every approval, skip, and consent keeps them, and they stay in the history | here |
>
> — `sad.md §8, Director's words row, abridged` · full text: [sad.md](../sad.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

JSON files only, no SQL migration.

**Which model is used:** the model named in the call, otherwise the entry for exactly this kind, otherwise the main image or video model if it can do the work. If none fits, the gateway refuses. It never uses a default. A model named for one shot or image is stored only in that result's history.

Approving a plan with `models` removes the entries `image` and `video` in the same write, so a main model has one place.

— `data-model.md §work model, abridged` · full text: [data-model.md](../data-model.md)

- As with plan steps, a draft holds only the definition. On approval, `sceneId` and `assetId` come from the approved plan, so progress made meanwhile is not lost.
- A draft cannot drop a scene that has a `sceneId`. Such a scene is left out instead.

— `data-model.md §plan and draftPlan, abridged` · full text: [data-model.md](../data-model.md)

## API contract

All writes except `files leave` take `key`, `revision`, and `words`, unless said otherwise, and return the new `key` and `revision`. Those that change the journal add a history entry. All can fail with the journal codes of the studio contract §2.

**Order.** `approve-idea`, `approve`, `model`, and `skip` first check the steps they can see without the studio: the studio check, the project link, the idea, and the plan. A gap gives `flow.step_missing`. For a film started earlier, `skip`, `approve`, and `model` give `flow.intake_needed`.

— `contracts/cli.md §3, Journal commands, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

Input: `{"key", "revision", "description", "words"}`. `description` is the short description of the film and its look. A new approval replaces the old one, which stays in the history. Output adds `finished: [{"flowStep": 4, "scene": null}]`.

It also works while a film started earlier is being sorted out.

— `contracts/cli.md §3, approve-idea, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

```json
{
  "key": "project-<sha256>",
  "revision": 4,
  "note": "First plan for a 15-second film",
  "models": {"image": "z_image", "video": "ltx_video_2_3"},
  "references": [{"id": "fox", "name": "Fox", "type": "character"}],
  "scenes": [{"id": "forest", "name": "Forest", "references": ["fox"]}],
  "steps": [
    {"id": "scene", "stage": "1", "action": "Describe the forest scene", "dependsOn": [],
     "criterion": {"text": "The scene is saved in the studio", "check": "scene_saved"}}
  ]
}
```

- `scenes` and `references` are complete lists in film order, like `steps`. If `models`, `scenes`, or `references` is absent, it is taken from the approved plan.
- `id` is a permanent ID, or a temporary name for something new. Temporary names are unique in the whole draft and come back in `ids`.
- `sceneId` and `assetId` are not accepted. The gateway sets them, see [matching](../contracts/cli.md#matching-saved-work-to-the-plan).
- A draft may be saved without models or scenes, or before the idea is settled. Only approval needs them.
- The approved plan stays in force while a draft waits.

Additional `plan.invalid` faults have the form `{scene, reason, refs}` or `{reference, reason, refs}`:

| `reason` | Meaning |
|---|---|
| `unknown_reference` | A scene names a reference that is not in `references` |
| `drops_saved_scene` | The draft drops a scene that is saved in the studio. Use `leave-out` |
| `duplicate_id` | An ID or temporary name is used twice |

— `contracts/cli.md §3, draft, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

Input is unchanged. The output adds `models` and `finished: [{"flowStep": 5, "scene": null}]`. Links to saved scenes and library items are kept from the plan approved before. The entries `image` and `video` in the film's own models are removed, because the plan now names them.

| Code | When |
|---|---|
| `flow.step_missing` | The idea is neither approved nor skipped |
| `plan.incomplete` | `details.missing` lists `models.image`, `models.video`, or `scenes` |

Approval is not held back by a model that is not installed. `studio.cjs review` shows which work waits for one.

— `contracts/cli.md §3, approve, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

Input: `{"key", "revision", "kind", "modelId", "words"}`. `kind` is a value from the data model: `image`, `video`, `image_with_references`, `camera_angles`, `image_description`, `video_retake`, `long_take`, `voice`, `music`, or `sound_effects`.

It records the model for the whole film and needs no plan approval. A model for one shot or image is not recorded: it is named in that call.

| Code | When |
|---|---|
| `model.main_in_plan` | `kind` is `image` or `video` and the approved plan names the main models. Changing one is a plan change: `draft`, then `approve` |
| `flow.step_missing` | The plan is neither approved nor skipped |

— `contracts/cli.md §3, model, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

## Acceptance criteria

### AC-08 (US-04) — happy path, the film's models

> **Given** the director is at the plan step
> **When** the agent proposes the plan
> **Then** it includes one main image model and one main video model for this film, chosen by the director from those the studio supports, and says of each local model whether it is installed, confirmed, or neither, and of each cloud model that it costs money and sends material to a service; approving the plan records the choice for this film only, and no trial generation is made; the agent uses the main models unless the director names another one for a particular shot or image, which then applies only there and leaves the plan unchanged; before the film's first voice, music, or sound generation the agent asks which model to use, never relying on the studio's default, and records the answer for the film without a new plan approval
>
> — `spec.md §5, AC-08, verbatim` · full text: [spec.md](../spec.md)

### AC-26 (US-07) — cross-context, the approved plan changes

> **Given** the film has an approved plan and work on its scenes is under way
> **When** the director wants to add a scene or change the plan in another way, or the agent finds a scene in the studio that the plan does not contain
> **Then** the last approved plan stays in force and work on everything the change does not touch continues; the agent proposes the change and only what it touches waits for the director's approval; a scene outside the plan can be saved and edited, but its references, frames, and video wait until the director approves adding it, and it does not count as a planned scene for the finished film
>
> — `spec.md §5, AC-26, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [x] `progress.cjs`: allow the new fields of `draft`; add `approve-idea` and `model`
- [x] `journal.cjs`: permanent IDs for new scenes and references, returned in `ids`; absent parts come from the approved plan
- [x] `journal.cjs`: approval keeps `sceneId` and `assetId` and removes the film's own `image` and `video` entries in the same write
- [x] `progress.cjs`: read the setup record and ask `flow.cjs` which earlier step is open
- [x] `plan.test.cjs`: existing plans gain models and scenes where they are approved

## Edge cases

| Case | Behaviour |
|---|---|
| The plan is approved before the idea | `flow.step_missing` with step 4 |
| A draft drops a saved scene | `plan.invalid` with `drops_saved_scene` |
| A draft without models | Saved; only approval is refused with `plan.incomplete` |
| A draft waits while work goes on | The approved plan stays in force |
| `model` with kind `image` and an approved plan | `model.main_in_plan` |
| A film started earlier | `approve` and `model` give `flow.intake_needed`; `approve-idea` works |

## Definition of Done

- [x] `node --test tests/skills/flow-decisions.test.cjs` and `node --test tests/skills/plan.test.cjs` pass, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [x] each code above has a test
- [x] every decision adds a history entry with the director's words and `flowStep`
- [x] approving a plan starts no request to the studio
- [x] `node --check` passes for every changed script (the repository has no linter for them)
- [x] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
