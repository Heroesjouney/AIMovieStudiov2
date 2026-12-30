# Studio operations

`node $cli routes` lists every operation. Names match the FastAPI functions; `schema NAME` gives exact fields and required arguments. P, S, K, and A stand for project, scene, shot, and asset IDs. Pass each JSON example with --input or --json.

Contents: [Projects and screenplays](#projects-and-screenplays) · [Library](#library) · [Scenes and storyboards](#scenes-and-storyboards) · [Generation jobs](#generation-jobs) · [Models and configuration](#models-and-configuration)

## Projects and screenplays

| Command | Input | Notes |
| --- | --- | --- |
| `call list_projects`, `call get_project --project P` | — | |
| `project` | `{"name":"Short film","description":"..."}` | Creates the studio project and the journal of the film. The studio builds the ID itself, so use the one from the response. If the result has `identity`, the film was created but a saved journal may match it: ask the director and record the answer with `link-project` or `other-film`. With `project.identity_conflict`, `existing_name` shows the film that already has this name: suggest another name, in any language. |
| `call delete_project` | --project P | Deletes the project directory with all its data. Requires recorded consent. |
| `overview --project P` | — | Project, scenes, shots, assets, images, videos, audio, timeline, previs, and renders. |
| `call preview_screenplay`, `call import_screenplay` | `{"body":{"text":"INT. ROOM - NIGHT\n\nA light flickers.","filename":"draft.fountain"}}` | Import adds scenes and saves script_breakdown. |
| `call upload_screenplay` | `{"form":{"file":"C:/scripts/draft.fdx","dry_run":true}}` | Formats: .fountain, .spmd, .txt, .fdx. |
| `breakdown --project P` | `{"scene_id":"S"}` | Reads the breakdown. Add `"indices":[0,2]` (zero-based) to create those shots. A shot with the same name and description in the scene is reused. |

## Library

| Operation | Input | Notes |
| --- | --- | --- |
| `list_assets` | optional query.asset_type | |
| `get_asset`, `update_asset`, `delete_asset` | path.asset_id | |
| `create_asset` | `{"body":{"name":"Lantern","type":"prop","tags":["night"]}}` | Types: character, location, prop, vehicle, style, effect. |
| `upload_asset` | `{"form":{"file":"C:/refs/lamp.png","asset_type":"prop","name":"Lantern"}}` | Creates an asset with an image. The image is stored without a description, see [descriptions](#models-and-configuration). |
| `upload_image`, `upload_video`, `upload_audio_file`, `upload_audio_reference`, `upload_foley_video` | form.file | Use the returned URL for editing. A voice reference or Foley video with the same name as an existing file replaces it and needs consent. |
| `list_images`, `list_videos`, `list_audio_files`, `list_audio_references`, `list_foley_videos` | — | |
| `delete_image`, `delete_video`, `delete_audio_file`, `delete_audio_reference` | path.filename | |
| `get_waveform`, `get_video_thumbnails` | path.filename | Thumbnails accept query.count from 1 to 20. |
| `save_image_from_url` | query.image_url | |
| `save_generated_image` | body.image_url, name, asset_type, prompt, optional asset_id | Replacing an existing asset image requires recorded consent. Stored without a new description, as above. |

`download --out C:/work/picture.png` with `{"url":"/assets/P/images/picture.png"}` copies a file from local storage and returns its actual path in `file`. If Git would track the requested file, the copy goes to the film's working folder. An existing file is kept.

## Scenes and storyboards

| Operation | Input | Notes |
| --- | --- | --- |
| `list_scenes` | — | |
| `create_scene` | body.name, description, time_of_day, lighting, mood, defaults, reference_assets | |
| `get_scene`, `update_scene`, `delete_scene` | path.scene_id | To change defaults, read the whole object first and extend it. |
| `delete_all_scenes` | — | Deletes the scenes along with their shots. |
| `add_reference_asset`, `remove_reference_asset`, `update_reference_asset_retention` | see `schema` | Prefer `link` below. |
| `sync_recipe_to_shots` | path.scene_id | Replaces the links in every shot of the scene. |
| `list_shots` | optional query.scene_id | |
| `create_shot` | body.name, scene_id, shot_type, description, notes, assets, hidden | Without its own assets, a shot gets the scene's references. |
| `get_shot`, `update_shot`, `delete_shot` | path.shot_id | |
| `reorder_shots` | `{"body":["K2","K1"]}` | IDs in the desired order. |

CLI shortcuts, run directly rather than through `call`:

| Command | Input | Result |
| --- | --- | --- |
| `link --project P` | `{"asset_id":"A","scene_id":"S","retention":"fully_preserved"}` | Links an asset to a scene, or to a shot with shot_id instead of scene_id. `"remove":true` unlinks. Retention: fully_preserved, partially_preserved, attribute_transfer, weak_reference. |
| `duplicate --project P` | `{"shot_id":"K","name":"Copy"}` | Copies the shot, references, and recipe. |
| `shot --project P` | `{"scene_id":"S","body":{"prompt":"Fog over the river","model_id":"qwen_image_edit","seed":42}}` | Creates a shot and generates its image. Pass shot_id to use an existing shot. |
| `regenerate --project P` | shot_id, optional body | Reruns the saved recipe with the overrides in body. |
| `presets SECTION` | — | Panel options. Sections: storyboard, scene, video, image, audio, timeline. |
| `presets` | `{"angle":45,"next_angle":270,"used":[]}` | Axis crossing, reverse angle, and the next coverage shot. |

## Generation jobs

Use `job NAME --project P --input -` with one session name. A model named in `model_id`, or in `generator` for `start_audio_job`, applies to this result only. Leave it out to use the film's model, see [models](#models-and-configuration). A model counts as free when the CLI recognizes its local workflow, the studio does not classify it as cloud, and ComfyUI uses a loopback address without remote mode. Other generation requires paid consent. Replacing existing media also requires consent. Each requested camera angle consumes a generation from the agreed count.

- The CLI polls every 3 seconds for up to 3600 seconds. Set `--interval` and `--timeout` in seconds.
- The result includes the reservation ID while the job runs. To continue, pass `{"project_id":"P","reservation_id":"R"}` to `resume` or `finish` from the same session. Use `--once` for one check. A different session sees saved results.
- A restart can lose a job. For `generation.unknown_result`, read saved results with `review` before asking the director about release or another attempt.

### Images

| Job | Input | Status operation | Saved by the CLI |
| --- | --- | --- | --- |
| `generate_image` | see the example below | check_status | Saved in the library, or as an asset when save is specified |
| `generate_asset_sheet`, `generate_character_sheet`, `generate_turnaround_sheet` | body.asset_id | check_status | The sheet and a link to it in the original asset |
| `analyze_character` | body.asset_id | check_analysis_status | metadata.description as the asset description |
| `generate_shot_frame` | body.shot_id, prompt, model_id, width, height, seed, reference_image_paths, extra_params, horizontal_angle, vertical_angle, zoom, composition_preset | check_generation_status | Library image and frame_image_path |
| `generate_shot_variation` | body.source_shot_id, name, prompt, model_id | check_generation_status | Library image and frame_image_path |
| `generate_camera_angles` | `{"body":{"shot_id":"K","model_id":"qwen_multiangle","angles":["front","side_left","overhead"]}}` | check_angles_status for each sub_job_id in sub_jobs | Successful angles in angle_images |

```json
{"query":{"prompt":"A brass lamp","width":1024,"height":1024,"extra_params":{"steps":24}},"save":{"name":"Lamp","asset_type":"prop"}}
```

- `generate_image`: pass `--for reference` for the library or `--for frame` with `--scene ID`. body is an array of reference paths. A save.asset_type other than location adds a white background, as in the generation panel.
- If `generation.references_exceed_model` lists too many references, offer one of the models in `details.models` or fewer references. Qwen Image Edit accepts up to three unique images including the establishing frame, linked assets, and explicit images.
- `generate_camera_angles`: run it with `job`; `call` refuses it. The source is the shot's frame or body.source_image_path. Do not use the 3d_camera method: it needs 3d_camera_multiview.json and driver state that persists between requests, which the current installation does not provide.

### Video

| Job | Input | Status operation |
| --- | --- | --- |
| `generate_shot_video` | body.shot_id, prompt, model_id, mode, duration_seconds, plus the mode inputs below | check_video_status |
| `generate_retake` | query.shot_id, start_seconds, end_seconds, prompt, model_id | check_video_status |
| `generate_long_take` | body.shot_id, prompt, keyframe_paths, keyframe_prompts, segment_duration, model_id | check_long_take_status |
| `render_video` | query.prompt, model_id | check_render_status |

| Mode | Inputs |
| --- | --- |
| i2v | first_frame_path, optional last_frame_path |
| r2v | reference_image_paths, reference_video_path, reference_audio_path |
| ia2v | a frame and audio |

- `clip --project P` is the shortcut for shot video. It accepts shot_id, or creates a shot if it is omitted (hidden when there is no scene_id). Add `direction` with style, framing, lens, lighting, and composition text to prepend to body.prompt.
- Camera Director passes camera_movement, aspect_ratio, and extra_params. skip_continuity turns off automatic references from the previous shot.
- For a continuation, pass `{"continue_from":"K","body":{"prompt":"The camera follows the hiker"}}` to `clip`. The studio reselects the earlier shot's selected take to refresh its last frame, even if a rejected take previously overwrote that frame. If there is no selected take, select one before continuing. `generation.no_file` with that shot_id means the studio could not write the last frame: nothing was sent and the consent is still unused.
- The first take becomes active. Record the director's take approval separately before confirming its plan step. `select_video_take` and `delete_video_take` use query.shot_id and take_id. `cleanup_stale_video_refs` removes stale references.
- `generate_long_take` needs at least two keyframes (image or description) and a model with first_last_frame. Each status check can advance generation or retry a segment. The CLI refuses paid long takes and reads only saved results if the model ceases to be local. Offer separate clips for paid models.
- `render_video` does not create takes; use `generate_shot_video` for those.

### Audio

| Operation | Input | Notes |
| --- | --- | --- |
| `job start_audio_job` | body.generator, text, clip_name, language, reference_audio_filename, voice_id, duration_seconds; for Foley, input_video_filename or input_video_url | Status: get_audio_job_status. Saves to the library. |

For a voice example, pass `{"body":{"text":"We reached the river.","clip_name":"Narration"}}` to `job start_audio_job` with `--kind voice` and `--for sound`. A spoken line that a video is made from takes `--for video` and `--scene ID` instead. If a completed job produces no readable sound file, it returns `generation.no_file`. Keep the step open and offer to upload a ready sound file with `call upload_audio_file`.

Before deletion, media replacement, or rearranging existing timeline clips, record consent for the named work and use the same session name when repeating the refused command after approval.

## Models and configuration

`models --project P` lists the models with what is known about each: the kinds of work it can do, whether it is installed and confirmed on this computer, whether it needs consent, and whether it sends material to a service. `{"kind":"voice"}` limits the list. Choosing a model starts no generation.

The CLI uses the model named in the call, then the film's model for exactly this kind of work, then the film's main image or video model if it can do the work. Otherwise it asks. It never picks one itself. An answer for the whole film is saved with `model` in the [journal CLI](../../aimovie-guide/references/progress.md), an answer for one result is named in the call.

| Code | Next action |
| --- | --- |
| `model.not_chosen` | The film has no model for this work. Show those in `models` with what is known about each, and ask which one to use, here or for the whole film |
| `model.cannot_do` | Say why from `reason`, and offer those in `models` |
| `model.not_installed` | Only this work waits. For a `starter` model, offer the download with `setup.cjs download list --model image` or `video`. For another one, name the files and folders in `install` |
| `engine.not_responding` | ComfyUI is silent, so call nothing missing. Offer to start it. Only work with local models waits |
| `model.first_use` | Say that this model has made nothing on this computer yet, then repeat with `--first-use-told`. This is news, not a question of consent |
| `generation.paid_long_take` | Offer separate clips |

- When a result has `confirmedModel`, say that this model now works on this computer, for every film.
- `generate_turnaround_sheet` and `analyze_character` each use one fixed model of the studio. It still has to be chosen, with `--model` or for the film.
- Library images are stored without a description by the studio until the film's model for `image_description` is the one the studio uses for that. If ComfyUI then runs on another computer, storing an image needs consent as paid work.

| Operation | Input | Notes |
| --- | --- | --- |
| `get_all_drivers`, `get_image_drivers`, `get_audio_drivers`, `get_video_drivers` | — | Drivers, categories, limits, and capabilities. Check driver_id before generating. |
| `list_loras`, `list_models` | — | |
| `upload_lora`, `upload_model`, `upload_model_to_subdir` | form.file; query.subdirectory for a subdirectory | Use studio settings for an overwrite. |
| `get_api_keys` | — | Shows status only. |
| `save_api_key` | body.key_name, value | Pass secrets through stdin. |
| `delete_api_key` | path.key_name | Use studio settings. |
| `get_comfy_config` | — | Reports whether a token is present. |
| `save_comfy_config` | body.url, is_remote, auth_token, models_dir, loras_dir, checkpoints_dir, extra_model_dirs | Merged into the current configuration. Pass secrets through stdin. |
| `list_workflows` | — | |
| `analyze_workflow` | body.workflow_json | |
| `check_workflow_models` | body.models from the analysis | |
| `register_workflow` | body.driver_id, display_name, category, workflow_json, supported_features | Changes workflow files and studio settings. Only when requested. |
| `delete_workflow` | path.driver_id | Use studio settings. |
