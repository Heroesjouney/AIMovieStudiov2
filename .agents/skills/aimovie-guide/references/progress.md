# Progress journal

Run `node ./.agents/skills/aimovie-guide/scripts/progress.cjs list` from the repository root, then `read KEY` for the journal you need. Pass one UTF-8 JSON object on stdin for writes. Use the latest `key` and `revision` and keep the new values returned. An identity match uses the project ID and creation date. The folder key remains stable after renaming or linking.

| Command | Input and use |
| --- | --- |
| `save` | `key`, `revision`, `source`, `note`, and `changes`. Use for facts outside the plan, including the film name, goal, or blockers. A new film is created with `studio.cjs project`, not here. |
| `approve-idea` | `key`, `revision`, `description`, and `words`. The description covers the film and its look. |
| `draft` | `key`, `revision`, `note`, `models`, and the complete ordered `scenes`, `references`, and `steps`. Use temporary names for new entries and permanent IDs for existing ones. A list you leave out is taken from the approved plan. |
| `approve`, `reject` | `key`, `revision`, and `words`. Apply or decline the pending draft after the director answers. |
| `model` | `key`, `revision`, `kind`, `modelId`, and `words`. Records a model of the film for one kind of work, without a new plan approval. A model for one result only is named in that call instead. |
| `skip` | `key`, `revision`, `steps`, and `words`. Skips steps of the flow, see [skips](flow.md#skips). |
| `leave-out`, `bring-back` | `key`, `revision`, `scenes`, and `words`. Takes a scene out of the finished film, or puts it back. Nothing is deleted. |
| `step` | `key`, `revision`, `stepId`, and one change. Set `obstacle` with text or clear it with null. Use its `skip` field with a reason and words to skip one unit of work in the plan, set status to todo or in_progress, or update links or notes. |
| `approve-takes` | `key`, `revision`, `takes` as shotId and takeId pairs, and `words`. Run the studio's `confirm` for returned step IDs. |
| `decline-takes` | `key`, `revision`, `takes`, and `words`. These takes are not asked about again. |
| `ready-material` | `key`, `revision`, `items` as shotId and path pairs, and `words`. Uses a file in the studio for a shot instead of a take. A null path removes the choice. |
| `accept-losses` | `key`, `revision`, `stepId` or null, the exact `losses` from export check, and `words`. |
| `consent` | Add the current journal identity and `words` to the `details.consent` from a refusal. For a new film, use projectId, createdAt, name, and revision 0. |
| `release` | `key`, `revision`, `reservationId`, the review's `finding`, and `words`. |
| `link-project` | `key`, `revision`, `projectId`, `createdAt`, and `words`. Keeps the journal and marks done steps for recheck. For `project.identity_uncertain` without candidates, ask the director whether this is their film, then send the shown `projectId`, `createdAt`, and `name` with `revision: 0` instead of `key`. |
| `other-film` | Current film identity, `otherKey`, and `words`. Records that the other journal is a different film. Pass `createdAt: null` as shown when the studio gives no creation date. |

Use the director's own words for approval, refusal, consent, release, and accepted losses. A plan derives the stage and next action from step statuses. Use the plan commands for those steps and the studio command to confirm their criteria.

Idea approval, plan approval, take approval, and ready material return `reviewNeeded`. Refresh the film with `studio.cjs review` and run `files find` after these decisions. The live review supplies the next move and calls out lost work and changed storyboards.

A first plan looks like this:

```json
{"key":"KEY","revision":4,"note":"First plan","models":{"image":"MODEL_ID","video":"MODEL_ID"},"references":[{"id":"fox","name":"Fox","type":"character"}],"scenes":[{"id":"river","name":"River","references":["fox"]}],"steps":[{"id":"scene","stage":"1","action":"Save the river scene","dependsOn":[],"criterion":{"text":"Scene exists in the studio","check":"scene_saved"}}]}
```

A skip names a step and its scene: `{"key":"KEY","revision":9,"steps":[{"flowStep":7,"scene":{"sceneId":"S"}},{"flowStep":8,"extent":"film"}],"words":"Skip the references here, and storyboards everywhere"}`. Scenes in `skip`, `leave-out`, and `bring-back` are named by `planSceneId` or `sceneId`.

The kinds of work for `model` are `image`, `video`, `image_with_references`, `camera_angles`, `image_description`, `video_retake`, `long_take`, `voice`, `music`, and `sound_effects`.

In a plan, a new step can also carry `notes`, a string, and `links`.

If the revision changed, read again before retrying. If a journal is damaged, report its key and leave its data in place. Keep credentials, signed links, and full API responses out of notes and history.

## The film's files

Each film has a folder beside its journal. Git does not see it. Images, clips, and sounds for the film go into the studio; texts and other working files go here.

| Command | Input and use |
| --- | --- |
| `files folder KEY` | Shows the folder, its contents, and `version`. You may write working files straight into `filesFolder`, unless `tracked` is true. |
| `files save` | `key`, `name`, `kind` (`working_file` or `screenplay`), and `text` or the full path `source`. Add `place` only if the director asked for another folder. If `askedPlaceTracked` is true, say that the file went into the film folder, because git would see it in the place they asked for. |
| `files find` | No input. Run it when a film is opened and when a step is finished. It names images, videos, sounds, and documents that lie in the repository and may belong to a film. |
| `files move` | `key`, `files`, and `words`. Moves the named files into the film's folder. Name the files in `kept` that stayed where they were. With `not_removed`, the film already has a copy: repeat the move when the original is free. |
| `files leave` | `files` and `words`. These files are not named again. |
| `files remove-folder` | `key`, `version`, and `words`. Deletes the journal and the working files. Use it only when the director asks, after naming the film and everything `files folder` shows, and say that there is no backup. |

After saving, give the director a link to the saved item. Use the full path in `file` after `files save`, the file itself if you wrote it into `filesFolder`, or the returned media URL for images, clips, and sounds. Use the studio's address to make relative media URLs clickable.

Ask before moving anything that `files find` names, because it may belong to someone's work on the studio. If `film` is null, ask which film it belongs to. Without an answer, move nothing and ask again next time.
