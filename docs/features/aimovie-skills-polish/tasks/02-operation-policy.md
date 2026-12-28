---
id: T2
title: "Classify every studio operation and decide which models are free"
layer: "domain"
deps: []
blocks: ["T10"]
acs: ["AC-10", "AC-11"]
files_hint: [".agents/skills/aimovie-cli/scripts/policy.cjs", "tests/skills/policy.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T2 — Classify every studio operation and decide which models are free

## Place in the sequence

- **Blocked by:** nothing · **Blocks:** T10 — Guard every studio call before it is sent · **Wave:** 1, because it needs no other task.
- **Lane:** own lane.

## Why (user story)

> **As a** director
> **I want** to agree before anything is paid for, deleted, or overwritten
> **So that** I never lose money or work by surprise
>
> — `spec.md §4, US-04, verbatim` · full text: [spec.md](../spec.md)

This task decides what counts as paid, as losing work, or as safe; the gateway only applies the answer.

## Inlined context

> The tools stay small scripts with two shared modules. Commands parse input and print results; the modules hold the rules. The rules have no network access, so they can be tested without the studio.
>
> — `sad.md §5, Building block view, abridged` · full text: [sad.md](../sad.md)

> | Class | Examples | Behaviour |
> |---|---|---|
> | Safe | new scene, reworded description, linked reference, another selected take, a clip added to the end or an empty place of the edit, a new establishing frame while the old one stays in the studio | Runs at once; the previous value goes into the history |
> | Loses work | delete, replace a frame or uploaded media, remove or rearrange clips, move clips to make room for another | Needs recorded consent for the named objects and a reservation |
> | Free generation | image, video, sound, or long take on a free model | Needs a reservation; also consent if it replaces existing media |
> | Paid generation | image, video, or sound on any other model | Needs a reservation and consent with generations left for this model and object. If it also replaces media, the consent names that loss too |
> | Paid long take | long take on any other model | Refused, with an offer of separate clips |
> | Job check | status of an image, video, sound, or long-take job | Runs only for the session that holds the job's reservation, or before an abandoned reservation is released (§6 flow 3), because a check can save a take or start the next part; the result is recorded. A long take on a paid model is never checked: only its saved results are read |
> | Unknown | an operation missing from the table | Refused until it is classified |
>
> — `sad.md §5, Operation classes, abridged` · full text: [sad.md](../sad.md)

> A generation counts as free only when all of these are true. Anything else is paid.
> - Its model is on the explicit local list in `policy.cjs`.
> - The studio does not report the model as a cloud model.
> - ComfyUI has a loopback address and is not marked as remote.
> - `krea2` and custom workflows count as paid, because nothing proves they run locally.
>
> — `adr/0005-require-consent-for-paid-generation.md §Decision outcome, ADR-0005, abridged` · full text: [adr/0005-require-consent-for-paid-generation.md](../adr/0005-require-consent-for-paid-generation.md)

> - `update_shot`, `update_asset`, and `save_generated_image` lose work when they replace an image or video that is already there. Text, links, and take selection are safe.
> - `update_scene` with another `establishing_frame_path` is safe while the old file stays in the studio.
> - Saving an edit is safe when every existing clip keeps its content and place and each new clip stands at the end or in an empty place. Anything else loses work.
>
> — `contracts/cli.md §3, Data rules, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

No DB changes.

## API contract

| Class | Operations |
|---|---|
| Read | `health_check`, `root`, `list_projects`, `get_project`, `list_videos`, `list_images`, `list_assets`, `get_asset`, `get_waveform`, `get_video_thumbnails`, `list_scenes`, `get_scene`, `list_shots`, `get_shot`, `get_all_drivers`, `get_image_drivers`, `get_video_drivers`, `get_audio_drivers`, `list_loras`, `list_models`, `list_audio_files`, `list_audio_references`, `list_foley_videos`, `get_timeline`, `list_renders`, `get_api_keys`, `get_comfy_config`, `list_workflows`, `analyze_workflow`, `check_workflow_models`, `preview_screenplay`, `get_previs_scene` |
| Safe | `create_project`, `create_asset`, `create_scene`, `create_shot`, `upload_video`, `upload_image`, `upload_asset`, `upload_audio_file`, `upload_audio_reference`, `upload_foley_video`, `save_image_from_url`, `add_reference_asset`, `remove_reference_asset`, `update_reference_asset_retention`, `sync_recipe_to_shots`, `reorder_shots`, `select_video_take`, `import_screenplay`, `upload_screenplay`, `save_previs_scene`, `render_previs_to_mp4` |
| Loses work | `delete_project`, `delete_asset`, `delete_image`, `delete_video`, `delete_audio_file`, `delete_audio_reference`, `delete_scene`, `delete_all_scenes`, `delete_shot`, `delete_video_take`, `cleanup_stale_video_refs` |
| Depends on data: safe, or loses work | `update_scene`, `update_shot`, `update_asset`, `save_generated_image`, `save_timeline`, `save_timeline_post` |
| Generation, free or paid by model | `generate_image`, `generate_asset_sheet`, `generate_character_sheet`, `generate_turnaround_sheet`, `analyze_character`, `generate_shot_frame`, `generate_shot_variation`, `generate_camera_angles`, `generate_shot_video`, `generate_retake`, `render_video`, `start_audio_job`, `generate_tts` |
| Long take, free or refused by model | `generate_long_take` |
| Job check | `check_status`, `check_generation_status`, `check_angles_status`, `check_video_status`, `check_long_take_status`, `check_analysis_status`, `check_render_status`, `get_audio_job_status`, `get_render_status`, `download_video` |
| Export, only through `export` | `render_timeline`, `export_edl`, `export_xml` |
| Studio-wide, belongs to no film | `save_api_key`, `delete_api_key`, `save_comfy_config`, `upload_lora`, `upload_model`, `upload_model_to_subdir`, `register_workflow`, `delete_workflow` |

— `contracts/cli.md §3, Classes of the current studio operations, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

## Acceptance criteria

### AC-10 (US-04) — authorization

> **Given** the director has not consented to a paid action
> **When** the next step would be a paid action, meaning any work not certain to run on the director's own computer, even if the director has just asked for that generation directly
> **Then** the agent does not start it, and names the model, the exact shots, the number of generations, and that it costs money before asking for consent once for the whole named list; a retry after a failure, another model, or more work needs new consent
>
> — `spec.md §5, AC-10, verbatim` · full text: [spec.md](../spec.md)

**Override for the test:** a paid long take is refused even with consent, and the studio itself may send one agreed submission up to three times (`sad.md §1, Decision overrides, abridged`).

### AC-11 (US-04) — authorization, deletion or overwriting

> **Given** the director has not consented to losing the current version
> **When** an action would delete a studio object, remove or replace generated or uploaded media, or remove or rearrange clips already in the edit, including moving them to make room for an inserted clip
> **Then** the agent does not proceed, and names exactly what would be lost before asking for consent
>
> — `spec.md §5, AC-11, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [ ] Create `policy.cjs` without network or file access: `classify(operation, before, after)` and `isFree(modelId, drivers, comfyConfig)`
- [ ] Copy the operation table above; compare edits clip by clip (content, track, start, trim) for the two timeline saves
- [ ] Start the local list from the models in `backend/core/drivers/__init__.py`: `qwen_image`, `z_image`, `flux2`, `qwen_image_edit`, `qwen_multiangle`, `flux2_kontext`, `ltx_video_2_3`, `wan_video`, `minimax_h3`, `comfy_audio`, `minimax_music3`, `chatterbox_tts`, `hunyuan_foley`. Keep a model only after checking that its workflow uses local model files. Leave out `krea2` and `fish_speech`, whose server address may be remote
- [ ] Add the gateway's own default model for each generation operation, always a local one
- [ ] Test the table against `references/openapi.json`: every operation has exactly one class

## Edge cases

| Case | Behaviour |
|---|---|
| ComfyUI is on another computer, or `is_remote` is true | Every model counts as paid |
| A listed model is reported as `cloud` by the studio | It counts as paid |
| A model is unknown, or is a custom workflow that the studio labels local | It counts as paid |
| A clip is added in the middle and others move | The edit loses work |
| A frame is generated for a shot that already has one | Generation that also replaces media; the loss is named |

## Definition of Done

- [ ] `node --test tests/skills/policy.test.cjs` passes, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [ ] a test fails if the schema gains an operation that the table does not have
- [ ] tests cover every row of the edge-case table
- [ ] `policy.cjs` makes no network or file call
- [ ] `node --check` passes for every changed script (the repository has no linter for them)
- [ ] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
