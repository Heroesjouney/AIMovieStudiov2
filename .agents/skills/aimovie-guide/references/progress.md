# Progress journal

Run `node ./.agents/skills/aimovie-guide/scripts/progress.cjs list` from the repository root, then `read KEY` for the journal you need. Pass one UTF-8 JSON object on stdin for writes. Use the latest `key` and `revision` and keep the new values returned. An identity match uses the project ID and creation date. The folder key remains stable after renaming or linking.

| Command | Input and use |
| --- | --- |
| `save` | `revision`, `source`, `note`, and `changes`. Use for facts outside the plan, including the film name, goal, or blockers. Start with revision 0 and omit the key. |
| `draft` | `key`, `revision`, `note`, and the complete ordered `steps`. Use temporary names for new steps and permanent IDs for existing ones. |
| `approve`, `reject` | `key`, `revision`, and `words`. Apply or decline the pending draft after the director answers. |
| `step` | `key`, `revision`, `stepId`, and one change. Set `obstacle` with text or clear it with null. Use `skip` with reason and words, set status to todo or in_progress, or update links or notes. |
| `approve-takes` | `key`, `revision`, `takes` as shotId and takeId pairs, and `words`. Run the studio's `confirm` for returned step IDs. |
| `accept-losses` | `key`, `revision`, `stepId` or null, the exact `losses` from export check, and `words`. |
| `consent` | Add the current journal identity and `words` to the `details.consent` from a refusal. For a new film, use projectId, createdAt, name, and revision 0. |
| `release` | `key`, `revision`, `reservationId`, the review's `finding`, and `words`. |
| `link-project` | `key`, `revision`, `projectId`, `createdAt`, and `words`. Keeps the journal and marks done steps for recheck. For `project.identity_uncertain` without candidates, ask the director whether this is their film, then send the shown `projectId`, `createdAt`, and `name` with `revision: 0` instead of `key`. |
| `other-film` | Current film identity, `otherKey`, and `words`. Records that the other journal is a different film. Pass `createdAt: null` as shown when the studio gives no creation date. |

Use the director's own words for approval, refusal, consent, release, and accepted losses. A plan derives the stage and next action from step statuses. Use the plan commands for those steps and the studio command to confirm their criteria.

For a new concept, pass `{"revision":0,"source":"user","note":"Agreed on the concept","changes":{"name":"Night Forest","goal":"15-second film, 16:9"}}` to `save`. Use the returned key and revision for `draft`. A new step can also carry `notes`, a string, and `links`. One step definition looks like `{"id":"scene","stage":"1","action":"Save the river scene","dependsOn":[],"criterion":{"text":"Scene exists in the studio","check":"scene_saved"}}`.

If the revision changed, read again before retrying. If a journal is damaged, report its key and leave its data in place. Keep credentials, signed links, and full API responses out of notes and history.
