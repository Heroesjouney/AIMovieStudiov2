# AI Movie Studio 2 production map

This is a map of checks for each stage in [SKILL.md](../SKILL.md). Repository paths are relative to its root. Re-read the listed sources for the relevant stage and check the current limits.

The five stages below are the `stage` of a step in the plan. They are not the ten steps of the flow: stage 1 covers flow steps 3 to 6, stage 2 step 7, stage 3 step 8, stage 4 step 9, and stage 5 step 10.

## Project state

Run the commands in this section through the CLI from the [aimovie-cli](../../aimovie-cli/SKILL.md) skill. When needed, consult the [API operations](../../aimovie-cli/references/api.md) or [editing and previs](../../aimovie-cli/references/editor.md). Those references' instructions on launching, writing, and generating apply to separate execution.

- When the server is available, check `health`. Find the project with `call list_projects`, then run `call get_project`, `call list_scenes` / `call get_scene`, `call list_assets`, and `call list_shots` / `call get_shot` selectively. For later stages, `call list_videos`, `call list_audio_files`, `call get_previs_scene`, `call get_timeline`, `call list_renders`, and reading driver capabilities are useful. Confirm the method and schema with `routes` and `schema`. Call only read operations. Generation status checks can advance jobs or save results.
- When the CLI or API is unavailable, use the user's attachments and, if you can reliably locate local storage, read the relevant project index files. Check the location against the API code and, for Docker, `DOCKER.md`. Treat files outside the library as candidates once you have checked their contents. A file name alone does not confirm a match. Read only the data you need, without secrets and without changing storage.

## 1. Project, screenplay, and scene

- Check the brief, existing project, description, and shared look, if one is defined. For a scene, check the place, time of day, action or dramatic moment, participants, light, mood, and required format settings. Fields filled with default values may still need a creative decision.
- If there is a screenplay, use the existing breakdown. For a new Fountain (`.fountain`, `.txt`, `.spmd`) or Final Draft (`.fdx`) file, suggest reviewing the breakdown before import. Import creates scenes and saves `script_breakdown`. Plan the storyboard through the scene recipe, establishing frame, and subsequent shots. For a short idea, a draft description and a breakdown of the action into shots are often enough.
- Sources: `README.md` ("How to Use"), `CHANGELOG.md` ("Screenplay Import"), `backend/api/routes_screenplay.py`, `backend/core/logic/screenplay_parser.py`, `backend/core/schemas/scene.py`, `backend/core/schemas/style_bible.py`.

- Use `scene_saved` for a saved scene or `director_confirmed` for a creative decision.

## 2. Library and scene recipe

- Identify the required references from the action: location, characters, significant props, vehicles, style, or effects. Check the primary image (`primary_image`), whether the file is actually available, its link to the scene recipe, and the references of the specific shot. For each reference, explain what is being preserved: appearance, clothing, space, shape, or only style. When images are missing, suggest a suitable existing file, a new reference, or a clarification. If the scene needs no references, let the director confirm it with `no-references`. When a recurring character needs different angles, consider a character sheet or turnaround.
- For storyboarding, the current code prioritizes the establishing frame, locations, other required recipe materials, separately linked images, and previous shots if slots are free. An asset's active primary image takes priority over the link saved in the shot. Qwen Image Edit has three slots in its standard workflow. Check the limit against the active workflow. A missing asset image, or required references exceeding the limit, can stop generation. Suggest priorities for the specific shot or a compatible model with enough slots. Bear in mind that a manual prompt override bypasses the automatic linking instructions.
- Sources: `README.md` ("Features", "How to Use"), `CHANGELOG.md` ("Recipe-to-Storyboard Reference Pipeline"), `backend/api/routes_assets.py`, `backend/api/routes_scenes.py`, `backend/api/routes_shots.py` (`_shot_reference_paths`), `backend/core/logic/prompt_builder.py`, `frontend/src/components/library/AssetDetailPanel.tsx`.

- Use `asset_image_saved` for each needed image and `references_linked` for the scene or shot recipe.

## 3. Establishing frame and storyboard

- Suggest a wide establishing frame as a visual anchor. If one already exists and matches the concept, use it. Check that the generated frame is actually saved as `establishing_frame_path`. Then plan the following shots around actions, dialogue, and cuts with [aimovie-director](../../aimovie-director/SKILL.md), which chooses shot sizes, angles, staging, and camera movement and explains why. For each required shot, describe the action, subject, shot size, angle, and connection to neighboring shots. Use cinematic presets, the 3D shot widget, and 180° axis warnings when they help. After reviewing the images, suggest variations, alternative angles, or regeneration only where they improve the result.
- Sources: `README.md` ("How to Use"), `frontend/src/components/shots/ShotCreatePanel.tsx`, `frontend/src/components/shots/ShotDetail.tsx`, `backend/api/routes_shots.py`.

- Use `establishing_frame_set` for the scene anchor, `shot_saved` for a shot record, and `frame_saved` for a readable storyboard image.

### Storyboard steps

A step has one completion check, so one shot usually needs more than one step.

- Give each shot a stage 3 step with `frame_saved`. If the shot becomes video, add a stage 4 step with `take_approved` that depends on it. Keep the shots in story order.
- Put the whole storyboard row in the `notes` of the frame step: job, start → end, size and angle, camera, seconds, and link to the next shot. Add the scene's list of what must stay identical. Repeat the camera, seconds, and end state in the notes of the take step. For a step that already exists, change notes with the `step` command.
- Make the scene's establishing frame the first image, whatever the story order. The studio takes the first frame saved in a scene as its anchor and does not replace it later. Add a step with `establishing_frame_set` and make the scene's other frame steps depend on it. If the storyboard has a wide shot that shows the place, its frame can serve as the anchor: the `establishing_frame_set` step then depends on that shot's frame step, not the reverse. If the wrong frame became the anchor, set `establishing_frame_path` with `update_scene`.
- After a shot is created, add its `shotId` to the step links. Until then, pass `--step ID` so that the studio command matches the right step.

## 4. Camera, motion, and continuity

- In Camera Director, choose a mode that suits the result and the materials at hand: T2V for text, I2V for motion from a finished frame, R2V for supported references, IA2V for a frame plus audio, and FLF2V for interpolation between images. Check the specific driver, format, duration, and availability of the required models, keys, or ComfyUI. LoRA, Model Override, and custom workflows make sense when a specific look or capability calls for them. A driver appearing in the catalog does not confirm that it can run.
- For complex motion, consider the experimental 3D Camera Previs: arrange objects, plan a trajectory, and suggest using the render as a motion reference if the driver accepts a video reference. For a continuation, check that the last frame of the relevant take is available; with the right configuration, the next video starts from the previous one's last frame. Distinguish it from the establishing frame, which anchors the scene's look. For the experimental Long Take, check `first_last_frame` support, at least two keyframes (image or description), the actions between them, and a compatible segment duration. With continuity enabled, the studio can insert the establishing frame as the first keyframe if no image is set for it. After generation, plan a review of the joins, motion, and character appearance, along with take selection and retakes where needed.
- Sources: `README.md` ("3D Camera Previs", "Continuing Videos", "Available Video Models", "Settings & Configuration", "Required Model Files"), `CHANGELOG.md` ("Long Take Scene Continuity"), `frontend/src/components/camera/CameraDirector.tsx`, `backend/api/routes_shots.py`, `backend/core/drivers/`.

- Use `take_approved` after the director approves the actual saved take. For continuation, use the earlier shot's selected take through the CLI.

## 5. Audio, editing, and export

- Plan lines, voices, ambience, Foley, and music as needed. For Foley, check for a finished video clip; for dialogue, check the text, voice, and timeline position. Use available authorized materials. Plan music with the studio's audio drivers or a file the user supplies. Then arrange the takes on tracks and check trimming, synchronization, audio levels, and the final format.
- Suggest MP4 for viewing, or XML / EDL for handoff to an editor if the required format is supported. For effects, transitions, speed, or a precise audio mix, check the render and export code, because the timeline's capabilities and the saved file may differ. Allow for a final review of the finished file's image and sound.
- Sources: `README.md` ("Audio Tab Overview", "How to Use"), `frontend/src/components/timeline/TimelineEditor.tsx`, `backend/api/routes_audio.py`, `backend/api/routes_timeline.py`, `backend/api/routes_export.py`.

- Use `sound_saved` for available sound, `clips_in_edit` for linked clips, and `export_matches` for a verified finished file. Run `export check` before asking about named losses.
