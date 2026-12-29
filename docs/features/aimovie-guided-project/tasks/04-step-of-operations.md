---
id: T4
title: "Assign every studio operation to a step and decide whether it may start"
layer: "domain"
deps: ["T3"]
blocks: ["T9", "T11", "T12"]
acs: ["AC-11", "AC-12", "AC-19"]
files_hint: [".agents/skills/aimovie-guide/scripts/flow.cjs", ".agents/skills/aimovie-cli/scripts/policy.cjs", "tests/skills/flow-order.test.cjs", "tests/skills/policy.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T4 — Assign every studio operation to a step and decide whether it may start

## Place in the sequence

- **Blocked by:** T3 — Work out finished, current, and missing steps from given facts · **Blocks:** T9 — Approve the idea, a plan with scenes and models, and extra models; T11 — Keep a film's working files in its folder and find misplaced ones; T12 — Show all films and the position of one film · **Wave:** 2, because it needs the results of T3.
- **Lane:** shares `flow.cjs` with T3; `policy.cjs` with T17; `policy.test.cjs` with T17 — serialized with them.

## Why (user story)

> **As a** director
> **I want** the agent to hold back work that jumps ahead and tell me what is missing
> **So that** I do not end up with results that have no film, plan, or preparation behind them
>
> — `spec.md §4, US-05, verbatim` · full text: [spec.md](../spec.md)

This task turns "does this jump ahead?" into one answer that the gateway and the journal commands share.

## Inlined context

> | Aspect | Target | Measurement |
> |---|---|---|
> | Order enforcement | 100% of the studio operations that create or change film work are assigned to a flow step by what the result is for, and each is refused when it jumps ahead, except storing material the director handed over (AC-13) and exporting a draft once at least one scene is ready for it (AC-20) | automated test over the full list of operations |
>
> — `spec.md §6, Order enforcement row, abridged` · full text: [spec.md](../spec.md)

> **Chosen:** Option 1. The check runs on the same path as the work, so the agent cannot forget it. One module keeps the answers of the gateway and the journal commands the same.
>
> — `adr/0001-enforce-flow-order-in-studio-gateway.md §Decision outcome, verbatim` · full text: [adr/0001-enforce-flow-order-in-studio-gateway.md](../adr/0001-enforce-flow-order-in-studio-gateway.md)

> If one operation can serve several steps, the target decides: an image saved to the library is step 7, an image for a shot is step 8. If the target does not make it clear, the gateway refuses and asks what the result is for. An operation without a rule is refused, as an unclassified one is today.
>
> — `sad.md §5, The step of an operation, verbatim` · full text: [sad.md](../sad.md)

> - Steps 2 to 5 are checked for the film. Steps 6 to 9 are checked inside the scene that the result is for. Work without a scene, such as a library item, music, or the shared edit, opens as soon as one scene has reached that point.
> - Reading, questions, and collecting the result of a job that has already started are never held back.
> - The only exceptions for changes are the two in spec §6: storing material the director handed over, once the project exists, and exporting a draft when at least one scene is ready for it. Stored material is not linked to a scene and nothing is generated from it until its step.
>
> — `sad.md §6, Rules behind the order check, abridged` · full text: [sad.md](../sad.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

No DB changes.

## API contract

Operations that only read, check a job, or concern the whole studio have no step and are never held back. All others:

| Step | Operations |
|---|---|
| 3 | `create_project`, `delete_project` |
| 6 | `create_scene`, `update_scene`, `delete_scene`, `delete_all_scenes`, `import_screenplay`, `upload_screenplay` |
| 7 | `create_asset`, `update_asset`, `delete_asset`, `save_generated_image`, `generate_asset_sheet`, `generate_character_sheet`, `generate_turnaround_sheet`, `analyze_character`, `add_reference_asset`, `remove_reference_asset`, `update_reference_asset_retention`, `sync_recipe_to_shots` |
| 8 | `create_shot`, `update_shot`, `delete_shot`, `reorder_shots`, `generate_shot_frame`, `generate_shot_variation`, `generate_camera_angles`, `delete_image` |
| 9 | `generate_shot_video`, `generate_retake`, `generate_long_take`, `render_video`, `select_video_take`, `delete_video_take`, `cleanup_stale_video_refs`, `delete_video`, `save_previs_scene`, `render_previs_to_mp4` |
| 10 | `save_timeline`, `save_timeline_post`, `delete_audio_file`, `delete_audio_reference`, `render_timeline`, `export_edl`, `export_xml` |
| By purpose | `generate_image`: 7 with `save` or `--for reference`, 8 with `--for frame`. `start_audio_job`: 9 with `--for video` and a scene, 10 with `--for sound` |
| Storing | `upload_asset`, `upload_image`, `upload_video`, `upload_audio_file`, `upload_audio_reference`, `upload_foley_video`, `save_image_from_url` |
| Always refused | `generate_tts`, as today |

- `update_scene` belongs to step 7 when it changes the reference links, and to step 8 when it sets the establishing frame. `update_shot` belongs to step 7 when it changes only reference links, and to step 9 when it changes a video. If a call changes several of these, the latest step counts.
- `create_scene` stays at step 6 also with references, unless the scene is outside the plan.
- `dry_run` of a screenplay changes nothing and is not held back.
- An operation missing from this table gives `operation.unclassified`.

— `contracts/cli.md §5, Step of every operation, verbatim` · full text: [contracts/cli.md](../contracts/cli.md)

A step is settled when it is finished or skipped.

| Work of step | Needs |
|---|---|
| 3 | Step 2 |
| 6 | Steps 2 to 5 |
| 7 to 9, for a scene | Steps 2 to 5, and steps 6 up to the one before in the **same scene**. Other scenes do not matter (AC-19) |
| 7 to 10, without a scene | Steps 2 to 5, and the earlier scene steps in at least one scene |
| 10, for a scene | The same, with step 9 settled in that scene. A clip added to the edit belongs to the scene of its shot |

Step 1 is checked by reaching the studio. An edit of current or earlier work is made at once (AC-18).

— `contracts/cli.md §5, What must be settled, verbatim` · full text: [contracts/cli.md](../contracts/cli.md)

## Acceptance criteria

### AC-11 (US-05) — domain invariant, no jumping ahead

> **Given** the studio check on this computer, or an earlier flow step of the film or of the scene concerned, is neither finished nor skipped
> **When** the director asks for work that belongs to a later step, such as a video before there is a plan
> **Then** the work does not start, even if it is free and even if the agent tries to start it, and nothing in the film changes; the agent says where the film is and what is missing, and offers the missing step
>
> — `spec.md §5, AC-11, verbatim` · full text: [spec.md](../spec.md)

### AC-12 (US-05) — domain invariant, no work without a film

> **Given** there is no project for the film yet
> **When** the director asks for a scene, image, video, sound, or trial of any kind
> **Then** the agent offers to create the project first and makes nothing before it exists; this step cannot be skipped
>
> — `spec.md §5, AC-12, verbatim` · full text: [spec.md](../spec.md)

### AC-19 (US-08) — happy path, scenes at their own pace

> **Given** the plan is approved and one scene has its storyboard while another has no references yet
> **When** the director asks for video of the first scene
> **Then** the work starts, because only the order inside that scene counts
>
> — `spec.md §5, AC-19, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [x] `policy.cjs`: the step table, next to the existing classes, with a purpose rule for `generate_image`, `start_audio_job`, `update_scene`, and `update_shot`
- [x] `policy.cjs`: `stepOf(operation, input)` returns the step, "storing", "none", or the choices when the purpose is unclear
- [x] `flow.cjs`: `missingFor(facts, {flowStep, scene})` returns every open earlier step
- [x] `flow-order.test.cjs`: go through every operation of `references/openapi.json`; leave `defaultModels` for T17

## Edge cases

| Case | Behaviour |
|---|---|
| An operation of the schema has no row | The test fails, and at run time it is `operation.unclassified` |
| `update_shot` changes a reference link and a video | The later step counts: 9 |
| Work of step 7 to 10 without a scene | Open as soon as one scene has reached that point |
| `generate_image` without `save` or `--for` | Purpose unclear, with the choices |
| Step 3 is missing | `canSkip` is `false` |

## Definition of Done

- [x] `node --test tests/skills/flow-order.test.cjs` passes, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [x] the test reads the operation list from the schema, not from a copy
- [x] one allowed and one refused case for each step from 3 to 10
- [x] two scenes at different steps do not affect each other
- [x] `node --check` passes for every changed script (the repository has no linter for them)
- [x] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
