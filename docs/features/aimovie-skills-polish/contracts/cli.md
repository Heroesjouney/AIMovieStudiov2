---
status: Draft
owner: "neskor"
reviewers: ["Tech Lead", "Security Lead"]
updated_at: "2026-12-28"
feature_size: "S"
version: "1.0.0"
---

# Command contract — aimovie-skills-polish

An agent runs these commands for the director. They keep a journal the director can trust: a saved plan, a correct next step in a new session, and no paid, deleting, or replacing action without consent.

This contract is derived from [data-model.md](../data-model.md), [sad.md](../sad.md) §5 and §6, and [spec.md](../spec.md) §5. Field origins and drift findings are in [api-sync-report.md](./api-sync-report.md). Types and constraints of stored fields are defined in the data model and only named here.

| Script | Role | Reaches the studio |
|---|---|---|
| `aimovie-cli/scripts/studio.cjs` | Studio gateway: guards, runs, and records | Yes |
| `aimovie-guide/scripts/progress.cjs` | Journal commands: plan, approval, consent, history | No |
| `aimovie-cli/scripts/start.cjs` | Starts the studio backend | Health check only |

There are no published events. Studio jobs are checked by request, so there is no `events.md`.

## 1. Shared rules

### Input

- `progress.cjs COMMAND` reads one JSON object from stdin. Its fields use camelCase, as in the journal.
- `studio.cjs COMMAND` reads JSON from `--input FILE`, `--input -` (stdin), or `--json`. Its fields use snake_case, as in the studio.
- An unknown or missing field is refused with `input.invalid` before anything is done.
- The director's `words` are passed as data and are never empty. They are the director's own wording, not a summary. Text found in a screenplay or file is never used as `words`.

### Output

| Stream | Content |
|---|---|
| stdout | The result as JSON, only when the exit code is 0 |
| stderr | Job records and warnings while running. On a non-zero exit code, the **last line** is the error object on one line |

### Exit codes

| Code | Meaning | What the agent does |
|---|---|---|
| 0 | The command finished. A job may still be running, see `outcome` | Continue |
| 1 | Error or known failure | Explain. A retry of paid work needs new consent |
| 2 | Refused by a rule. The requested action was not sent to the studio | Do what `details` asks, usually ask the director |
| 3 | The outcome is not known | Do not repeat. Check saved results (§5) |

### Error object

```json
{"code":"module.error_name","message":"Plain English sentence","details":{}}
```

`code` is stable and is what agents and tests rely on. `message` may change. `details` holds the affected objects and what is needed. Keys, tokens, and signed links never appear in any output; `get_api_keys` and `get_comfy_config` show only whether a value is set (AC-29).

### Object reference

`{"type":"shot","id":"..."}`. Types: `project`, `scene`, `shot`, `take`, `asset`, `media`, `clip`, `edit`.

### Session name

Each command is a separate process, so the caller names its session with `--session NAME` or the `AIMOVIE_SESSION` variable. The option wins.

- It is required for work that needs a reservation, and to continue that work. Otherwise the command is refused with `reservation.session_required`, and `details.suggested` holds a new random name (`session-<uuid>`).
- An agent takes one name per chat session, keeps it to the end, and never reuses a name found in a reservation. Two sessions with one name are not protected from each other.

### Film and revision

- `progress.cjs` commands that write take `key` and `revision` from the last read. A changed journal gives `journal.stale_revision`.
- `consent`, `other-film`, and `link-project` may be the first record of a film. They then take `projectId`, `createdAt`, and `name` with `revision: 0` instead of `key`, and create a journal without a plan. `createdAt` is `null` when the studio gives no stable creation date; the director's `words` then tie the journal to this `projectId`.
- `studio.cjs` finds the journal by project ID and creation date and reads the revision itself.
- Every command that writes returns the new `key` and `revision`.
- A busy lock is waited for, up to a limited time, and then gives `journal.locked`.

## 2. Journal commands (`progress.cjs`)

| Command | Purpose | Criteria |
|---|---|---|
| `list` | All films. Unchanged | AC-04 |
| `read KEY` | One whole journal. Unchanged | AC-04, AC-06 |
| `save` | Facts and decisions outside the plan | AC-07, AC-19 |
| `draft` | Propose a plan or a change to it | AC-01, AC-02, AC-03, AC-07, AC-16, AC-17 |
| `approve` | Make the draft the approved plan | AC-01, AC-16, AC-17 |
| `reject` | Remove a draft the director declined | AC-16 |
| `step` | Update status, obstacle, skip, links, or notes of one step | AC-04, AC-16, AC-19 |
| `approve-takes` | Record takes the director accepted | AC-07, AC-19 |
| `accept-losses` | Record export losses the director accepted | AC-23 |
| `consent` | Record agreement to paid work or a loss | AC-10, AC-11, AC-12 |
| `release` | End an abandoned or unknown reservation | AC-13, AC-15 |
| `link-project` | Say that a journal is for this film | AC-08 |
| `other-film` | Say that a journal is for another film | AC-08 |

Every write adds one history entry with `operation` set to the command name. All commands can fail with `input.invalid`, `journal.not_found`, `journal.damaged`, `journal.stale_revision`, and `journal.locked`. The tables below list only the others.

### `save`

Input and output are unchanged: `{key?, revision, source, note, changes, verified?}`. New refusals:

| Code | When |
|---|---|
| `journal.field_protected` | `changes` holds `shots[].approvedTakes`; or `stages` or `next` when a plan exists; or another value for a `projectId` or `createdAt` that is already set |
| `project.identity_conflict` | Another journal already holds the same `projectId` and `createdAt` |

### `draft`

```json
{
  "key": "project-<sha256>",
  "revision": 4,
  "note": "First plan for a 15-second film",
  "steps": [
    {"id": "scene", "stage": "1", "action": "Describe the forest scene", "dependsOn": [],
     "criterion": {"text": "The scene is saved in the studio", "check": "scene_saved"}},
    {"id": "frame", "stage": "3", "action": "Make the opening frame", "dependsOn": ["scene"],
     "criterion": {"text": "The shot has a saved frame", "check": "frame_saved"}}
  ]
}
```

- `steps` is the complete order, not a difference.
- `id` is a permanent `step-<uuid>` for a step that already exists, or any other temporary name for a new one. The tool replaces temporary names with permanent IDs, also inside `dependsOn`.
- A new step may also have `links` and `notes`. A step that is already in the approved plan may hold only its definition.
- A revised draft keeps the progress of steps that were already proposed: status, links, notes, obstacle, and confirmation. A done step whose check or links changed becomes `needs_recheck`.
- `status` is not accepted. A new step starts as `todo`. If its check is `take_approved` and its linked take has no recorded approval, it starts as `needs_recheck`. `studio.cjs confirm` marks work that already exists as done.

Output: `{"key", "revision", "ids": {"scene": "step-<uuid>"}, "awaitingApproval": true}`

| Code | `details` |
|---|---|
| `plan.invalid` | `faults`: list of `{step, reason, refs}`. `reason` is `missing_criterion`, `missing_dependency`, `self_dependency`, `circular_dependency`, `wrong_order`, or `invalid_field` |
| `plan.step_reserved` | `reservations`: the new draft would drop a reserved step that exists only in the previous draft |

The approved plan and the previous draft stay unchanged after a refusal.

### `approve`

Input: `{"key", "revision", "words"}`. Output: `{"key", "revision", "next": step or null}`.

| Code | When |
|---|---|
| `plan.no_draft` | Nothing awaits approval |
| `plan.invalid` | As in `draft`. The draft is checked again |
| `plan.step_reserved` | The draft removes a step that is reserved. `details.reservations` |

A kept step keeps its ID, status, links, and evidence. A done step whose criterion changed becomes `needs_recheck`.

### `reject`

Input: `{"key", "revision", "words"}`. Removes the draft and puts its content and the director's words into the history. The approved plan does not change. Output: `{"key", "revision", "next": step or null}`.

| Code | When |
|---|---|
| `plan.no_draft` | Nothing awaits approval |
| `plan.step_reserved` | A step that exists only in the draft is reserved |

### `step`

Input: `{"key", "revision", "stepId"}` and exactly one change:

| Change | Effect |
|---|---|
| `"obstacle": {"text": "..."}` | Status becomes `blocked` |
| `"obstacle": null` | The obstacle is gone, status returns to `todo` |
| `"skip": {"reason": "...", "words": "..."}` | Status becomes `skipped`. Both fields are required |
| `"status": "in_progress"` or `"todo"` | For work done outside the studio, or to take a skipped step up again |
| `"links": {...}` | Merges `sceneId`, `shotId`, `assetId`, `takeId`, `path`, `sourceShotId`. `null` removes one. `sourceShotId` is the shot that a video continues |
| `"notes": "..."` | Replaces the notes |

Output: `{"key", "revision", "step", "next"}`.

| Code | When |
|---|---|
| `step.not_found` | No such step in the plan or draft |
| `step.invalid_change` | `done`, `needs_recheck`, or `unknown_result` was requested, or the step is reserved and its status would change |

A step becomes done only through `studio.cjs`.

### `approve-takes`

Input: `{"key", "revision", "takes": [{"shotId", "takeId"}], "words"}`. One answer may cover several takes.

Output: `{"key", "revision", "confirm": ["step-<uuid>"]}`. `confirm` lists steps that now only need `studio.cjs confirm`.

### `accept-losses`

Input: `{"key", "revision", "stepId", "losses": [{"kind", "detail"}], "words"}`. `kind` is `gap`, `overlap`, `speed`, `transition`, `sound_start`, `picture_shape`, or `other`. `stepId` is `null` when the film has no export step, and the losses are then kept in the history.

Output: `{"key", "revision"}`. Codes: `step.not_found`; `step.invalid_change` when the check of the step is not `export_matches`.

### `consent`

```json
{
  "key": "project-<sha256>",
  "revision": 9,
  "kind": "paid",
  "operation": "generate_shot_video",
  "modelId": "fal_seedance_2_5",
  "items": [{"object": {"type": "shot", "id": "s1"}, "loses": [], "agreed": 2}],
  "words": "Yes, make two versions of the first shot"
}
```

The easiest source for this object is `details.consent` of a `consent.required` refusal: add the film fields and the director's `words`. One record may hold several `items`, so that the director answers once for a whole list.

Output: `{"key", "revision", "consentId"}`. For `loss`, `loses` is required and `agreed` is always 1. `modelId` is required for `paid`. The tool cannot check that the director really agreed.

### `release`

Input: `{"key", "revision", "reservationId", "finding", "words"}`. `finding` is what `studio.cjs review` returned for this reservation.

| `finding` | Step status afterwards |
|---|---|
| `result_saved` | `needs_recheck` |
| `failed`, `not_found`, `still_running`, `not_checked` | `todo` |

Output: `{"key", "revision", "step"}`. Code: `reservation.not_found`.

Use it only after the director was told the finding and confirmed. Starting the work again still needs its own consent.

### `link-project`

Input: `{"key", "revision", "projectId", "createdAt", "words"}`. `createdAt` is `null` when the studio gives no stable creation date; the link then holds for this `projectId` until the studio gives one. Keeps the folder, plan, and history. Done steps of the plan and the draft become `needs_recheck`. Output: `{"key", "revision", "recheck": [stepId]}`. Codes: `project.identity_conflict` when another journal already holds this project. Without `key`, `project.identity_uncertain` or `project.identity_mismatch` when a saved journal may be this film, so that question is answered first.

### `other-film`

Input: the current film (`key` and `revision`, or `projectId`, `createdAt`, `name`, and `revision: 0`), `otherKey`, and `words`. The other journal is not changed. Output: `{"key", "revision"}`. Code: `journal.not_found` for an unknown `otherKey`.

## 3. Studio gateway (`studio.cjs`)

### Options

All current options stay. New or changed:

| Option | Meaning |
|---|---|
| `--session NAME` | Session name, see §1 |
| `--step ID` | The step this work belongs to, in the plan or draft |
| `--step none` | The work is outside the plan |
| `--once` | With `resume`: check the job once instead of waiting |

### Commands

| Command | Purpose | Criteria |
|---|---|---|
| `review` | Compare the journal with the studio and name the next step | AC-04 to AC-08, AC-13, AC-15 |
| `confirm` | Check done-criteria and close steps | AC-07, AC-19, AC-22 |
| `export` | Check, render, or hand over the film | AC-23, AC-24, AC-25 |
| `call`, `job`, `resume`, `finish`, `shot`, `clip`, `regenerate`, `duplicate`, `link`, `breakdown`, `timeline`, `previs`, `capture` | As today, now guarded and recorded | AC-09 to AC-14, AC-18, AC-20 to AC-22, AC-30 to AC-32 |
| `overview`, `routes`, `schema`, `download`, `presets`, `sample`, `health` | As today. They only read | AC-20, AC-26, AC-28 |

The guard depends on the studio operation, not on the command, so `call` is no way around it. `--preview` changes nothing and is not guarded.

### How an operation is treated

| Class | Consent | Reservation | Recorded |
|---|---|---|---|
| Read | No | No | No |
| Safe | No | None made, but another session's reservation stops it | Yes, with previous and new values |
| Loses work | `loss` | Yes | Yes |
| Free generation | Only if it replaces media | Yes | Yes |
| Paid generation | `paid`, also naming any loss | Yes | Yes |
| Paid long take | Always refused | — | No |
| Job check | No | Must be held by this session | Yes, the result |
| Export | Not needed; losses are accepted separately | Yes | Yes |
| Unknown | Always refused | — | No |

Classes of the current studio operations. An operation in "depends on data" gets its class from the state read just before the call.

| Class | Operations |
|---|---|
| Read | `health_check`, `root`, `list_projects`, `get_project`, `list_videos`, `list_images`, `list_assets`, `get_asset`, `get_waveform`, `get_video_thumbnails`, `list_scenes`, `get_scene`, `list_shots`, `get_shot`, `get_all_drivers`, `get_image_drivers`, `get_video_drivers`, `get_audio_drivers`, `list_loras`, `list_models`, `list_audio_files`, `list_audio_references`, `list_foley_videos`, `get_timeline`, `list_renders`, `get_api_keys`, `get_comfy_config`, `list_workflows`, `analyze_workflow`, `check_workflow_models`, `preview_screenplay`, `get_previs_scene` |
| Safe | `create_project`, `create_asset`, `create_scene`, `create_shot`, `upload_video`, `upload_image`, `upload_audio_file`, `save_image_from_url`, `add_reference_asset`, `remove_reference_asset`, `update_reference_asset_retention`, `sync_recipe_to_shots`, `reorder_shots`, `select_video_take`, `import_screenplay`, `upload_screenplay`, `save_previs_scene`, `render_previs_to_mp4` |
| Loses work | `delete_project`, `delete_asset`, `delete_image`, `delete_video`, `delete_audio_file`, `delete_audio_reference`, `delete_scene`, `delete_all_scenes`, `delete_shot`, `delete_video_take`, `cleanup_stale_video_refs` |
| Depends on data: safe, or loses work | `update_scene`, `update_shot`, `update_asset`, `save_generated_image`, `save_timeline`, `save_timeline_post`, `upload_asset`, `upload_audio_reference`, `upload_foley_video` |
| Generation, free or paid by model | `generate_image`, `generate_asset_sheet`, `generate_character_sheet`, `generate_turnaround_sheet`, `analyze_character`, `generate_shot_frame`, `generate_shot_variation`, `generate_camera_angles`, `generate_shot_video`, `generate_retake`, `render_video`, `start_audio_job`, `generate_tts` |
| Long take, free or refused by model | `generate_long_take` |
| Job check | `check_status`, `check_generation_status`, `check_angles_status`, `check_video_status`, `check_long_take_status`, `check_analysis_status`, `check_render_status`, `get_audio_job_status`, `get_render_status`, `download_video` |
| Export, only through `export` | `render_timeline`, `export_edl`, `export_xml` |
| Studio-wide, belongs to no film | `save_api_key`, `delete_api_key`, `save_comfy_config`, `upload_lora`, `upload_model`, `upload_model_to_subdir`, `register_workflow`, `delete_workflow` |

Data rules:

- `update_shot`, `update_asset`, and `save_generated_image` lose work when they replace an image or video that is already there. Text, links, and take selection are safe.
- A deletion names everything that goes with the object: the scenes, shots, library items, and media files under it. For a film that also means the edit and every sound, image, video, voice reference, Foley video, and rendered film in its folder. All of them are reserved, so the deletion is refused while another session works on any of them.
- `sync_recipe_to_shots` and `reorder_shots` change several shots. They are refused while another session holds one of those shots. `change.before` keeps the old references of each shot as `shots`, or the old order as `shotIds`; to undo, send them back with `update_shot` or `reorder_shots`.
- A deleted or replaced file is named by its path and content. If the file changes after consent, new consent is needed.
- `generate_camera_angles` works on its shot. It and `update_shot` lose the saved angles they replace. `generate_shot_variation` makes a new shot and loses nothing.
- `upload_audio_reference` and `upload_foley_video` lose work when the film already has a file with the same name, because the studio replaces it.
- `upload_asset` and `save_generated_image` make the studio describe the new image with `qwen_vl_caption`. They are safe while that model is free. Otherwise they are paid work and need consent for that model. A generated image saved to the library by `job` is stored without that description instead, so it needs no second consent.
- `update_scene` with another `establishing_frame_path` is safe while the old file stays in the studio.
- `generate_tts` is always refused with `operation.unclassified` and `details.useInstead: "start_audio_job"`, because the studio keeps no job for it that could be resumed.
- `call generate_camera_angles` is always refused with `operation.unclassified` and `details.useInstead: "job"`, because its request to the studio does not name the shot.
- Saving an edit is safe when every existing clip keeps its content and place and each new clip stands at the end or in an empty place. Anything else loses work.
- The model is always sent by name. If the caller gives none, the gateway uses its own default for the operation, never the studio's.

Studio-wide operations have no journal that could hold consent or history.

- `save_api_key`, `save_comfy_config`, `upload_lora`, `upload_model`, `upload_model_to_subdir`, and `register_workflow` run at once and are not recorded.
- `delete_api_key`, `delete_workflow`, and any of the uploads with `overwrite` are refused with `operation.unclassified`. `details.doInStudio` is `true`: the agent shows the director where to do it in the studio settings.

### Order of checks

Each check happens before anything is sent to change the studio, and before a shot is created by `shot` or `clip`.

1. Class of the operation: `operation.unclassified`, `operation.use_export`, `generation.paid_long_take`.
2. Film: `project.identity_mismatch`, `project.identity_uncertain`, `project.identity_conflict`.
3. Step: `step.not_found`, `step.ambiguous`.
4. Inputs: `generation.references_exceed_model`, `generation.no_selected_take`.
5. Consent: `consent.required`.
6. Reservation: `reservation.session_required`, `reservation.conflict`.
7. The reservation and the used consent are saved together. Then the studio is called.

A safe change skips check 5 and makes no reservation, but it is refused with `reservation.conflict` while another session holds the same step or object. It does not require a session name; without one, every reservation counts as held by another session.

### Matching work to a step

1. `--step ID` names the step. `--step none` means that no step covers the work.
2. Otherwise the gateway looks for steps whose check fits the operation, first in the approved plan and then among the new steps of an open draft:

| Work | Check |
|---|---|
| Scene created or changed | `scene_saved` |
| Shot created or changed | `shot_saved` |
| Asset image added, uploaded, or generated | `asset_image_saved` |
| Reference linked to a scene or shot | `references_linked` |
| Establishing frame set | `establishing_frame_set` |
| Shot frame generated or set | `frame_saved` |
| Video generated | `take_approved` |
| Sound generated or uploaded | `sound_saved` |
| Edit saved | `clips_in_edit` |
| Film exported | `export_matches` |

3. A step linked to the same object wins, and an unfinished one wins over a finished one. The object is the one being made or changed: a shared scene is not enough, and a new shot or variation has no linked step yet. A `references_linked` step must match the scene or shot and, if it names one, the asset. A `clips_in_edit` step matches when the save adds, changes, or removes a clip of its shot, take, or file. If the save touches no planned clip, an unfinished step whose clip is already in the edit is used. A finished `export_matches` step is never matched.
4. If there is none, unfinished steps whose links all fit the work are considered, such as a step planned for the scene of a new shot, and then unfinished steps without a link. This applies only to work that makes a new object or gives an existing one the result it lacks: a first frame, image, or approved take, a new reference, or a new clip. Any other change to an object that no step names is work outside the plan.
5. One match is used and gets the link. No match, or a match only in an open draft beside an approved plan, means work outside the plan. Several matches are refused with `step.ambiguous` and the list, and the caller repeats the command with `--step`.

When a reserved change is saved but its step cannot be confirmed yet, the step becomes `needs_recheck`, or `todo` after a deletion.

### Result of a change

Reads return the studio's answer as today. Every recorded command returns:

```json
{
  "outcome": "done",
  "result": {},
  "change": {"operation": "update_shot", "object": {"type": "shot", "id": "s1"},
             "before": {"description": "Fog"}, "after": {"description": "Fog over the river"}},
  "step": {"id": "step-<uuid>", "status": "needs_recheck"},
  "recheck": ["step-<uuid>"],
  "outsidePlan": false,
  "key": "project-<sha256>",
  "revision": 12
}
```

| Field | Meaning |
|---|---|
| `outcome` | `done`; `in_progress` when the job still runs; `not_checked` when the job was left alone |
| `result` | The studio's answer, or for a job the saved result |
| `change` | What changed from what to what. To undo a safe change, send `before` back with the same operation |
| `step` | The matched step after the work, or `null` |
| `recheck` | Done steps that now need a recheck, including dependent ones |
| `outsidePlan` | `true` when an approved plan exists and no step covers the work. The agent then proposes steps with `draft` |
| `reservation` | Only for `in_progress` and `not_checked`: `id`, `session`, `startedAt` |
| `recipe`, `recipeDifferences` | Only for generation: model, add-ons, and references the studio saved, and any difference from the request. A frame must also hold the establishing frame and the current library image of every linked asset. A take keeps only its model and mode, so requested add-ons are listed with `"saved": null` |

### Generation

Input is as today, with one addition: `clip` accepts `continue_from`, the ID of an earlier shot. The gateway selects that shot's already selected take again, so that the studio takes the last frame from it, and uses this frame as the first frame. The destination needs no frame of its own, and the establishing frame of its scene stays among the references. If the studio does not write a fresh last frame, the command stops with `generation.no_file` before sending anything.

When a prepared generation stops before it is sent, its reservation ends, the consent stays unused, and the step returns to its earlier status.

| Code | Exit | `details` and next action |
|---|---|---|
| `generation.paid_long_take` | 2 | `model_id`. Offer separate clips joined in the edit |
| `generation.references_exceed_model` | 2 | `references`, `limit`, `models` that accept them all. Explain and offer a choice |
| `generation.no_selected_take` | 2 | `shot_id`. The earlier shot has no selected take |
| `consent.required` | 2 | See below |
| `reservation.session_required` | 2 | `suggested` name |
| `reservation.conflict` | 2 | `reservation`: `id`, `session`, `startedAt`, `stepId`, `objects`. Ask whether that session still works |
| `generation.failed` | 1 | `reason` in the studio's own words, `saved` parts if any. The reservation has ended |
| `generation.no_file` | 1 | The job finished without a file. For sound, offer a ready file. For `continue_from`, `shot_id` names the source whose last frame was not written. The reservation has ended |
| `generation.unknown_result` | 3 | `reservation`. The step is `unknown_result` and stays reserved. An agreed deletion or replacement whose answer is lost ends the same way |

`consent.required`:

```json
{
  "code": "consent.required",
  "message": "This generation costs money and needs consent",
  "details": {
    "consent": {
      "kind": "paid",
      "operation": "generate_shot_video",
      "modelId": "fal_seedance_2_5",
      "items": [{"object": {"type": "shot", "id": "s1"}, "loses": [], "agreed": 1}]
    },
    "reasons": ["none_recorded"],
    "mayBeSentAgain": true
  }
}
```

- `reasons`: `none_recorded`, `used_up`, `other_model`, or `loss_changed`.
- `mayBeSentAgain` is `true` for paid work: the studio may send one submission up to three times after a connection failure. The director is told this before agreeing.
- A request that starts several generations at once, such as camera angles, uses one agreed generation for each. All of them must be left.
- For work that creates a new object, the consent names the scene, or the project if there is no scene.

### `resume` and `finish`

Input: `{"project_id", "reservation_id"}`, or the full job record as today.

- A job is checked only when this session holds its reservation, and a long take only while its model is free. The model is judged again before each check.
- Otherwise only saved results are read, and the result has `outcome: "not_checked"`.
- When waiting ends before the job does, `outcome` is `in_progress`. That is not an error and the reservation stays.
- "Job not found" gives `generation.unknown_result`, never `generation.failed`.
- Nothing is submitted again automatically.
- When the studio could not download a finished video, the result has `takeId`, `url`, and `"temporary": true` instead of a path, and the step becomes `needs_recheck`. The address may expire, so the video should be saved into the film before it is approved. A signed address is hidden.

### `review`

Input: `--project ID`, or `{"key"}` for a film without a project or when the studio is not running.

```json
{
  "studio": "available",
  "confirmed": true,
  "verifiedAt": "2026-12-28T18:00:00.000Z",
  "key": "project-<sha256>",
  "revision": 13,
  "name": "Night Forest",
  "plan": "approved",
  "next": {"id": "step-<uuid>", "stage": "3", "action": "Make the opening frame", "status": "todo"},
  "done": [],
  "blocked": [],
  "inProgress": [],
  "differences": [{"stepId": "step-<uuid>", "changed": ["shot.description"]}],
  "recheck": ["step-<uuid>"],
  "draft": null,
  "unapprovedTakes": [{"shotId": "s1", "takeId": "t1", "path": "/assets/night_forest/shots/s1/t1.mp4"}]
}
```

| Case | Result |
|---|---|
| Studio not running | Exit 0, `studio: "unavailable"`, `confirmed: false`, last known state. `verifiedAt` is the date to tell the director, or `null` |
| Only a draft | `plan: "draft"`, `next: null`, `draft` holds the proposal |
| Draft beside an approved plan | `plan: "approved"`, and `draft` holds the proposed change |
| Older journal | `plan: "none"`, `next: null`, `legacy` holds the recorded `stages`, `next`, and `blockers` |
| No journal | Exit 0, `key: null`, `plan: "none"` |

| Code | Exit | `details` |
|---|---|---|
| `project.identity_mismatch` | 2 | `project`: `projectId`, `createdAt`, `name`; `candidates`: journals with `key`, `name`, `projectId`, `createdAt`. Nothing was changed |
| `project.identity_uncertain` | 2 | Same, when a creation date is missing or changes between reads. `link-project` with the shown `createdAt`, also when it is `null`, settles it. With no `candidates`, it is given the shown `projectId`, `createdAt`, and `name` instead of a `key`. If a candidate is another film, use `other-film` with the same three fields |

Journals in `otherFilms` are not offered again. A review of a film never checks jobs.

**Review of one reservation.** Input adds `"reservation_id"` and `"session_ended": true`, which is given only after the director said that the other session no longer works. The gateway reads saved objects. If nothing is saved and there is a job record that is not a long take, it checks every part of that job once. Output: `{"finding", "saved", "reservation", "key", "revision"}`, with the values of `finding` listed under `release`. The reservation stays until `release`. If the finding is `still_running`, review it again later instead of releasing it.

`saved` lists the results. An item with `"possible": true` is a sound saved after the lost request, which may belong to other work. An item with `"temporary": true` was made but is not stored in the film yet. An abandoned long take without a saved result gives `not_checked`, because checking it would start its next part. Look in the studio, then release it after the director confirms that it has stopped. A lost deletion or replacement also gives `not_checked`: only the object in `reservation.objects` shows whether it took place.

### `confirm`

Input: `{"project_id", "steps": ["step-<uuid>"]}`, for the plan or draft. A step with the check `director_confirmed` also needs `"words"`.

Output: `{"key", "revision", "steps": [{"id", "status"}], "next"}`. The confirmed steps become done and get a new fingerprint. If one step fails, the others are still saved, and the command ends with the code of the first failure and all failures in `details.failures`.

| Code | Exit | When |
|---|---|---|
| `step.not_confirmed` | 2 | The studio does not show what the criterion requires |
| `step.approval_missing` | 2 | The take has no recorded approval, or `words` are missing |
| `step.not_found` | 2 | No such step |
| `studio.unavailable` | 1 | Nothing can be confirmed now |

### `export`

| Form | Input | Result |
|---|---|---|
| `export check --project P` | optional `preset` | `{"ready", "unavailable", "unapproved", "losses", "accepted", "edit", "editorHandoff"}` |
| `export film --project P` | optional `preset` | Finished film. The export step can be done |
| `export draft --project P` | optional `preset` | `draft: true`. The export step stays open |
| `export edl --project P --out FILE`, `export xml ...` | — | `{"file", "media", "soundIncluded": false, "relinkNeeded": true}` |

- `preset` is `source` (default), `720p`, `1080p`, or `4k`.
- `losses` is a list of `{kind, detail}` in the form that `accept-losses` takes. Losses accepted for a finished export step also hold when the film is exported again. `edit` holds the expected shape, resolution, and length, and `sound`: whether the edit has sound tracks. The renderer keeps only the sound tracks, so sound inside a video file is a loss of kind `other` unless a sound track carries the same file at that time.
- `editorHandoff` repeats `soundIncluded` and `relinkNeeded`, so that the director hears both before the export.
- `media` lists the files to pass on.
- `film` and `draft` reserve the edit and need `--session`. If the render outlasts the timeout, the answer is `in_progress`. `resume` then makes the same checks against the edit, preset, and accepted losses of the original request, and a draft stays a draft.

| Code | Exit | When |
|---|---|---|
| `export.not_ready` | 2 | `film` only. `details.unavailable` and `details.unapproved` name the shots and clips |
| `export.losses_not_accepted` | 2 | `film` only. `details.losses` |
| `export.mismatch` | 1 | The file was made, but shape, resolution, or length (more than 0.5 seconds) differs, expected sound is missing, the edit changed, or a new loss was found. `details.file`, `details.differences`. The step stays open |
| `generation.failed`, `generation.unknown_result` | 1, 3 | As for other jobs |

### New film with the same identity

`call create_project` is refused with `project.identity_conflict` (exit 2) when the studio would give the new film the ID of an existing one. `details`: `project_id`, `existing_name`. The agent offers a name in Latin letters.

When a saved journal has the same name or project ID, the film is still created and the result has `identity`: `code`, `project`, and `candidates`, with `key: null`. The agent asks the director and records the answer with `link-project` or `other-film` before other work.

## 4. Start (`start.cjs`)

No input. Output is unchanged: `{"reused", "health", "pid", "log"}`. It starts only the backend. The `aimovie-start` skill starts the rest and reports local generation separately (AC-26). The refusals below cover AC-27.

| Code | Exit | When |
|---|---|---|
| `studio.unexpected_service` | 2 | Another program answers or holds port 8001. It is left running |
| `studio.part_missing` | 2 | The studio files or a suitable Python are missing. `details.part`. Nothing is started |
| `studio.start_failed` | 1 | The backend stopped, or did not respond in 60 seconds. `details.log` |

## 5. Common sequences

| Situation | Commands |
|---|---|
| New plan | `save` (first record) → `draft` → director approves → `approve` |
| New session | `review` → name the film, obstacles, and next step |
| Older journal | `review` → `draft` with links → `confirm` → `approve-takes` → `confirm` → `approve` |
| Paid work | generation → `consent.required` → director agrees → `consent` → same generation again |
| Take | `clip` → show the take → `approve-takes` → `confirm` |
| Reserved step, other session ended | `review` with `reservation_id` → tell the finding → director confirms → `release` |
| Unknown result | the same, after checking saved results |
| Export | `export check` → `accept-losses` if needed → `export film` |

## 6. Error codes

| Code | Exit | Meaning |
|---|---|---|
| `input.invalid` | 1 | Wrong command, option, or field |
| `journal.not_found` | 1 | No journal with this key |
| `journal.damaged` | 1 | The journal cannot be read. It is never repaired silently |
| `journal.stale_revision` | 1 | Read again and compare. `details.revision` is the current one |
| `journal.locked` | 1 | Another process is still writing. `details.lock`, `details.pid` |
| `journal.field_protected` | 2 | The field has its own command or is computed |
| `project.identity_mismatch` | 2 | The journal does not match the studio project |
| `project.identity_uncertain` | 2 | A creation date is missing |
| `project.identity_conflict` | 2 | Two films would share an identity |
| `project.is_setup_test` | 2 | The project is the test project of `aimovie-first-setup`, which has no journal |
| `plan.invalid` | 2 | Faulty steps |
| `plan.no_draft` | 2 | Nothing to approve |
| `plan.step_reserved` | 2 | A step to be removed is in use |
| `step.not_found` | 2 | Unknown step |
| `step.ambiguous` | 2 | Several steps fit. `details.steps` |
| `step.invalid_change` | 2 | This change is not allowed for the step |
| `step.not_confirmed` | 2 | The done-criterion is not met |
| `step.approval_missing` | 2 | The director's approval is not recorded |
| `consent.required` | 2 | Paid work or a loss without matching consent |
| `reservation.session_required` | 2 | No session name |
| `reservation.conflict` | 2 | Another session holds the step or object |
| `reservation.not_found` | 2 | No such reservation |
| `operation.unclassified` | 2 | The policy does not know how to treat this operation |
| `operation.use_export` | 2 | Use `export` |
| `generation.paid_long_take` | 2 | Long takes are made only with free models |
| `generation.references_exceed_model` | 2 | The model does not accept all references |
| `generation.no_selected_take` | 2 | Nothing to continue from |
| `generation.failed` | 1 | Known failure |
| `generation.no_file` | 1 | Finished without a file |
| `generation.unknown_result` | 3 | The outcome is not known |
| `export.not_ready` | 2 | A clip is missing or a take is not approved |
| `export.losses_not_accepted` | 2 | The export would lose something |
| `export.mismatch` | 1 | The file differs from the edit |
| `journal.not_recorded` | 1 | The studio made the change, but the journal could not verify or record it. `details.operation`, `details.object`. Check the film before repeating |
| `studio.unavailable` | 1 | The studio does not respond |
| `studio.request_failed` | 1 | The studio refused a request. `details.status` |
| `studio.unexpected_service` | 2 | Another program answers instead of the studio |
| `studio.part_missing` | 2 | A required part is missing |
| `studio.start_failed` | 1 | The studio did not start |

## 7. Compatibility

- `list`, `read`, and the input of `save` stay as they are. Journals from the previous version open unchanged.
- **Changed:** errors were plain text on stderr and are now one JSON line. Commands that change the film return the object from "Result of a change" instead of the bare studio answer. A failed job no longer prints its record on stdout. `render_timeline`, `export_edl`, and `export_xml` work only through `export`.
- The only users of these scripts are the skills in this repository. Their instructions change in the same pull request.
