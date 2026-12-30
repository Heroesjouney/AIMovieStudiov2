---
name: aimovie-cli
description: Operate the local AI Movie Studio 2 through a CLI, without screen access. Use for tasks inside the studio, including work with projects, screenplays, the library, scenes, storyboards, generation, cameras, 3D previs, audio, editing, export, and model settings.
---

# AI Movie Studio CLI

Carry out tasks yourself through the local FastAPI backend and the studio's modules. Reply in the user's language, defaulting to Ukrainian. When working with a project, do not open a browser, capture the screen, or edit storage files by hand. To launch the interface itself, use [aimovie-start](../aimovie-start/SKILL.md). To plan or resume a whole film, use [aimovie-guide](../aimovie-guide/SKILL.md). To explain the interface, use [aimovie-tutor](../aimovie-tutor/SKILL.md). In this skill, “the director” is the user.

## Startup

Run commands from the repository root. They work in PowerShell and in bash or zsh; only setting a variable differs (`$cli = '...'` or `cli='...'`). Node 24 and an installed studio checkout are required. For an installation elsewhere, set AIMOVIE_ROOT. The CLI connects to http://127.0.0.1:8001. Specify a different local port with --base or AIMOVIE_URL.

```powershell
$cli = './.agents/skills/aimovie-cli/scripts/studio.cjs'
node $cli health
node $cli call list_projects
```

If the backend is unavailable, start only the backend with `node ./.agents/skills/aimovie-cli/scripts/start.cjs` and check health. The script reuses a healthy server, looks for Python in the project's .venv or venv and then on PATH (override with AIMOVIE_PYTHON), and writes logs to this skill's runtime directory. If a sandbox blocks local loopback, request permission for the specific local command. `models --project P` shows which models can be used and whether ComfyUI answers. Start ComfyUI when needed by following the aimovie-start instructions.

## Working with data

- Find exact IDs with `call list_projects`, `call list_scenes --project ID`, `call list_shots --project ID`, or `overview --project ID`. Narrow large results with ConvertFrom-Json and Select-Object in PowerShell, or jq elsewhere. If a name is ambiguous, clarify the target.
- `routes shots` lists operations matching a name or path. `schema create_shot` returns parameters, nested schemas, types, and defaults. Both commands support --offline, which uses the schema snapshot in references/openapi.json. Calls use the live schema.
- `call OPERATION` accepts an object with path, query, body, or form. --project automatically puts project_id in the right field. An unknown field name is refused before anything is done. Pass data as UTF-8 JSON through --input FILE, --input -, or --json. For arbitrary text, these patterns are convenient.

```powershell
@{body=@{name='Kitchen'; time_of_day='night'}} | ConvertTo-Json -Depth 30 -Compress | node $cli call create_scene --project demo --input -
```

```bash
node $cli call create_scene --project demo --input - <<'JSON'
{"body":{"name":"Kitchen","time_of_day":"night"}}
JSON
```

- List the films with `films`. Create one with `project` and `{"name":"Night Forest","description":"..."}`, which also makes its journal and folder.
- Use `review --project P` before resuming a film. For a saved journal while the studio is down, pass its key as JSON to `review`. Report the verification date, confirmed work, obstacles, and the next move. A draft awaits approval.
- Keep one unique `--session NAME` per conversation, or set AIMOVIE_SESSION. Use `--step ID` to resolve an ambiguous match and `--step none` for work outside the approved plan. Journal changes appear in the command result.
- Generate with `job`, `shot`, `clip`, or `regenerate`. Pass `--submit-only` to submit without waiting. Keep the reservation ID and use `resume` or `finish` with `{"project_id":"P","reservation_id":"R"}`. Pass `--once` for one status check. An unfinished job stays reserved.
- After showing takes, record the director's answer with `approve-takes` in the [journal CLI](../aimovie-guide/references/progress.md). Use `confirm` with `{"project_id":"P","steps":["step-ID"]}` to verify the steps in the studio. A director-confirmed step also needs the director's words.
- Before saving an edit, use `timeline --preview` to inspect the change. Ask the director to refresh an open project before making further browser edits, because an open tab can autosave an older version.
- Use `export check --project P` before rendering and report any missing files, unapproved takes, and losses. Use the [export workflow](references/editor.md#export) for a finished film, a draft, or an editing handoff.

## The order of work

A film goes through [ten steps](../aimovie-guide/SKILL.md#the-ten-steps). Every command that changes a film returns `position`, `nextMove`, and `finished`. Follow them as [aimovie-guide](../aimovie-guide/SKILL.md#lead-from-step-to-step) describes, also when the director asked for one thing only. Before new work, the CLI checks that the earlier steps are finished or skipped.

- **Edits.** Make a safe edit of existing work, such as renaming a scene, at once, without a question about the flow. If the result has `recheck`, mention what to look at again before later work. It does not reopen a step.
- **Material that comes early.** When the director hands over references, clips, or sounds, store them with the upload operations as soon as the film has a project, say at which step they will be used (`usedAtStep`), give a link to the saved item using the returned media URL such as `primary_image`, `image_url`, `video_url`, or `audio_url`, and return to the current step. Prefix a relative media URL with the studio's address. Do not link them to a scene or generate from them yet. Texts and screenplays go to the film folder with `files save`.
- **Work that exists already.** If a refusal or `review` names `found` work, show it and ask once, instead of making it again.
- **Answers about a scene.** After showing a storyboard, record the answer with `storyboard-answer` and `{"project_id":"P","scene_id":"S","version":"...","approved":true,"words":"..."}`. The `version` comes from `review`. If the director confirms that a scene needs no references, use `no-references`.
- **Links to the plan.** A saved scene or library item is tied to the plan entry with the same name. Use `--plan-scene ID` or `--plan-reference ID` to name the entry, or `none` for work outside the plan. `match` sets a link afterwards.
- **Pending plan changes.** If the gateway returns `plan.approval_needed`, show the proposed work for the named step and ask the director to approve the change. Unaffected work in the approved plan can continue.

| Option | When |
| --- | --- |
| `--for reference`, `frame`, `video`, or `sound` | The operation does not show what the result is for, as with `generate_image` and `start_audio_job` |
| `--scene ID` | The operation does not name the scene |
| `--kind voice`, `music`, or `sound_effects` | Always with `start_audio_job` |
| `--model ID` | A model for this result only, when the operation has no field for it |
| `--first-use-told` | The director has heard that this model is used here for the first time |

### Refusals

Say in plain words what is missing and what the director can do now, then repeat the same command after their answer. Never send refused work another way.

| Code | Next action |
| --- | --- |
| `flow.step_missing` | Name every step in `missing` and offer the first one. The director can also [skip](../aimovie-guide/references/flow.md#skips) those you named. If step 3 is missing, offer to create the project |
| `gateway.required` | The studio got a change past this tool, and nothing changed. Send it again as `node ./.agents/skills/aimovie-cli/scripts/studio.cjs call OPERATION`, and do not copy the header of another client. If the director sees this in the studio's own window, ask them to reload the page |
| `flow.intake_needed` | The film was started earlier. [Sort out its steps](../aimovie-guide/references/flow.md#a-film-started-earlier) in one question |
| `flow.already_open` | The film is already sorted out. Run `review` |
| `flow.cannot_skip`, `flow.scene_needed` | An answer to `intake` skips a step that cannot be skipped, or does not name its scene. Ask again about that step |
| `flow.purpose_unclear` | Repeat with `--for` and one of `choices`, or with `--scene` if `needsScene` is true. Ask only if the request does not tell |
| `plan.scene_outside` | The scene can be saved and edited, but its references, frames, and video wait for a plan change. Offer a draft with this scene |
| `plan.ambiguous_match` | Several entries fit. Show `candidates`, ask, and name one with `--plan-scene` or `--plan-reference` |
| `plan.match_refused` | Read `reason`, show the names, and ask |
| `storyboard.changed`, `storyboard.no_shots` | Show the storyboard as it is now and ask again, or create the shots first |
| `scene.has_references` | The scene does use references. Name and link them |
| `project.unknown_result` | It is not known whether the project was created. Look at `films` before trying again |

Codes about models are in [models and configuration](references/api.md#models-and-configuration), and those about unfinished scenes in the [export workflow](references/editor.md#export).

## Storyboard frames and clips

- Before creating shots or generating their frames or clips, read [from storyboard to studio](../aimovie-director/references/studio.md). It covers presets whose framing differs from their label, the establishing frame, and `first_frame_path` for a cut to a new angle. Do this for a direct request too.
- Follow exact settings the user gave. If the request leaves the staging or the breakdown into shots open, use [aimovie-director](../aimovie-director/SKILL.md) first.
- If the plan step has storyboard notes, build the prompt from them.

## Consent and errors

Read the last JSON line on stderr. The exit code tells you whether the command finished (0), failed (1), was refused before the action (2), or has an unknown result (3).

- For `consent.required`, read `details.consent`. If `cost` is `cloud`, the work costs money and sends material to a service. If it is `not_proven_free`, the model runs locally, but the tool cannot prove that it is free. Say which operation, objects, model, and number of generations the director would approve. Name anything that would be removed or replaced. A paid submission may be sent up to three times by the studio after a connection failure and can incur additional charges. Ask once for the named list. Record the answer with `consent` in the journal CLI and retry only after agreement.
- For `generation.failed`, name the cause if `reason` has one, otherwise say that it is not known. Offer to try again or to choose another model for the film. Changing a main model is a change to the plan.
- A failed generation, a different model, additional generations, or a different version of material to be replaced needs fresh consent. Keep secrets in local settings or stdin and show only whether keys are set.
- For `reservation.conflict`, tell the director which work is in progress and since when. When they confirm the session ended, run `review` with the reservation ID and `session_ended: true`. Report the finding and record their decision with `release`. If the job is still running, check it again later.
- For `generation.unknown_result`, use the same recovery flow. Read saved results before considering another submission.

- For `journal.not_recorded`, the studio made the change but it is missing from the journal. Look at the object in `details` before repeating the command.
- If a failed library save names an `emptyItem`, the studio kept a new item without its image. Store the image with `upload_image` and set it as `primary_image` of that item with `update_asset` instead of making a second one.

## Reference by task

- [API and workflows](references/api.md) for projects, the library, generation, uploads, models, keys, and statuses.
- [Editing and previs](references/editor.md) for editor commands, trajectories, rendering, and export.

Local sign-in to the studio is disabled through AUTH_ENABLED. Tab selection, playback, interface zoom, and temporary browser state exist only in the current session. To work with what they show, use project data, frames, audio, and files. After an external change, the user can refresh the open project to see the result.
