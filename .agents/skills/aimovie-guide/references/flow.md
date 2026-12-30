# Leading through the steps

`studio.cjs` commands belong to the [CLI](../../aimovie-cli/SKILL.md), `setup.cjs` to the [studio check](../../aimovie-start/references/setup.md), and the others to `progress.cjs`, see the [journal commands](progress.md).

## Commands for each step

| Situation | Commands |
| --- | --- |
| First launch | `setup.cjs status`, open the studio, `setup.cjs check`, `films`, `project` |
| Later launch | `setup.cjs status`, `films`, `review`, `files find` |
| New film | `project` with `{"name":"Night Forest","description":"A fox crosses a river at night"}` |
| Idea and plan | `approve-idea`, `models`, `draft`, `approve` |
| A scene needs no references | The director confirms it: `no-references` |
| Storyboard is ready to show | `review` for its `version`, show it, `storyboard-answer` |
| Work found in the studio | `review`, show it, then `storyboard-answer`, `approve-takes`, or `decline-takes` |
| The director brings their own clip for a shot | Save it in the studio, then `ready-material` |
| New scene in an approved plan | `create_scene`, `draft`, `approve`, and `match` if the name did not match |
| Main model fails | `draft` with another model, `approve`, then the same work again |
| First sound, or work the main model cannot do | The director chooses, `model`, then the same command again |
| Starter model is missing | `setup.cjs download list --model image` or `video`, consent, `setup.cjs download start` |
| Finished film | `export check`, settle or leave out scenes, `accept-losses` if needed, `export film` |
| Project was deleted | `review` with the `key`, then `project` with the `key` |

Material that the director hands over early is stored at once, as soon as the project exists. Say at which step it will be used (`usedAtStep`).

## When work is held back

`flow.step_missing` lists every missing step in `missing`, with what each one `needs`. Turn the reasons into plain words and offer two ways on: do the missing step now, or skip it. If `found` is not empty, that work exists already and only needs the director's answer, so show it first.

## Skips

- Only the director skips, and only steps you named. Say what going past each one means: without references a character may look different in every shot; without a storyboard the first video shows whether the staging works.
- `skip` covers one scene unless the director says that it is for the whole film. A skip for one scene or film never applies to another.
- Step 2 is skipped with `setup.cjs skip-check`. Steps 1, 3, and 10 cannot be skipped. For step 10, offer a draft.
- After a skipped plan the film has no main models, so each kind of work asks for one first.
- Paid, deleting, and overwriting work still asks for consent.

## A film started earlier

`review` returns `intake`: steps that look finished in `looksFinished`, and `missing` ones before work that already exists. Ask about all of them in one question. For each missing step the director can skip it, do it now, or say that it was finished. Send the answers with `intake`:

```json
{"project_id":"P","answers":[{"flow_step":4,"answer":"finished","description":"A quiet night fable in blue tones"},{"flow_step":5,"answer":"skip"},{"flow_step":7,"scene":{"scene_id":"S"},"answer":"now"}],"words":"The idea is as I told you, skip the plan, and let's do the references now"}
```

- `finished` needs proof for some steps: `description` for step 4, `version` for step 8, `takes` for step 9, and `file` with `scene_ids` for step 10. Other steps are read from the studio.
- While `remaining` is not empty, ask about the rest. When `complete` is true, the film is in the flow. Nothing older is lost.
- Until then, edits of existing work go through and new work gives `flow.intake_needed`.

## Codes and what to do

| Code | Next action |
| --- | --- |
| `flow.step_missing` | Name the missing steps. Do them or ask about a skip, then repeat the command |
| `flow.intake_needed` | Sort out the film as described above |
| `flow.already_open` | The film is already sorted out. Run `review` |
| `flow.cannot_skip` | Say why: a project is always needed, the studio check has its own command, and the last step ends with a file |
| `flow.scene_needed` | Ask which scene the skip is for, or whether it is for the whole film |
| `plan.incomplete` | Ask for the main models or scenes in `missing`, then save the draft again |
| `plan.match_refused` | Read `reason`: the entry is not in the plan, not in the studio, or already linked. Show the names and ask |
| `model.main_in_plan` | Changing a main model changes the plan: `draft`, then `approve` |
| `storyboard.changed` | Show the storyboard as it is now and ask again |
| `storyboard.no_shots` | Create the scene's shots first |
| `scene.has_references` | Name the references the scene uses. Link them, or change the plan |
| `take.already_approved` | The director approved this take before. Ask which take they mean |
| `project.unknown_result` | It is not known whether the project was created. Run `films` before trying again |
| `journal.not_recorded` | The project exists. Do not create a second one: open it as a film started earlier |
| `file.name_taken` | Choose another name with the director. Nothing is overwritten |
| `file.not_found` | The file could not be read. Ask for its location |
| `file.folder_tracked` | Git would see the film folder, so nothing is saved there. Ask to move `AIMOVIE_PROGRESS_DIR` out of the repository |
| `file.folder_changed` | Show the contents again and ask again |
