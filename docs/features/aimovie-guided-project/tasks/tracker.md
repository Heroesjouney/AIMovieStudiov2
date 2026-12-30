# Tracker — aimovie-guided-project

> Status of every task in the epic. `implement` updates **Status** and **Step** after every
> subagent it runs (and commits them with the task), so this table shows where the run is right now.
> Status: `todo` · `in_progress` · `blocked` · `review` · `done`.
> Step: `SELECT` · `RED` · `GREEN` · `REFACTOR` · `GATE` · `REVIEW` · `COMMIT` (`—` before the task starts).
> A `blocked` row carries its reason in Step, e.g. `GATE — lint red after 3 retries`.

| # | Task | Layer | Owner | Estimate | Blocked by | Status | Step |
|---|---|---|---|---|---|---|---|
| [T1](./01-journal-parts.md) | Store the flow part, plan scenes, and new answers in the journal | infra | neskor | M | — | done | COMMIT |
| [T2](./02-setup-record-parts.md) | Store the studio check, confirmed models, and left files in the setup record | infra | neskor | S | — | done | COMMIT |
| [T3](./03-flow-positions.md) | Work out finished, current, and missing steps from given facts | domain | neskor | M | — | done | COMMIT |
| [T4](./04-step-of-operations.md) | Assign every studio operation to a step and decide whether it may start | domain | neskor | M | T3 | done | COMMIT |
| [T5](./05-windows-engine.md) | Identify the generation engine on Windows | infra | neskor | M | — | done | COMMIT |
| [T6](./06-model-catalogue.md) | List supported models with their abilities and whether they are installed | infra | neskor | M | T2 | done | COMMIT |
| [T7](./07-studio-check.md) | Run the studio check once and record that it passed or was skipped | app | neskor | M | T2, T5, T6 | done | COMMIT |
| [T8](./08-single-downloads.md) | Offer each starter model alone and remove the test generations | app | neskor | M | T7 | done | COMMIT |
| [T9](./09-idea-plan-models.md) | Approve the idea, a plan with scenes and models, and extra models | app | neskor | M | T1, T2, T4 | done | COMMIT |
| [T10](./10-skips-and-answers.md) | Record skips, left-out scenes, declined takes, and ready material | app | neskor | M | T9 | done | COMMIT |
| [T11](./11-film-files.md) | Keep a film's working files in its folder and find misplaced ones | app | neskor | M | T2, T4 | done | COMMIT |
| [T12](./12-films-and-review.md) | Show all films and the position of one film | ports | neskor | M | T1, T4, T6 | done | COMMIT |
| [T13](./13-project-command.md) | Create a film's project, or a new one for an existing journal | ports | neskor | M | T12 | done | COMMIT |
| [T14](./14-order-check.md) | Refuse work that jumps ahead, before anything reaches the studio | ports | neskor | M | T10, T13 | done | COMMIT |
| [T15](./15-match-and-answers.md) | Tie saved work to the plan and record answers about scenes | ports | neskor | M | T14 | done | COMMIT |
| [T16](./16-earlier-films.md) | Bring a film started earlier into the flow | ports | neskor | M | T15 | done | COMMIT |
| [T17](./17-models-in-work.md) | Use only models the director chose, and confirm them by real results | ports | neskor | M | T9, T14 | done | COMMIT |
| [T18](./18-export-scenes.md) | Export the finished film or a draft by the state of its scenes | ports | neskor | M | T10, T14 | done | COMMIT |
| [T19](./19-lead-the-director.md) | Lead the director from the first launch through every step | docs | neskor | M | T8, T11, T16, T17, T18 | done | COMMIT |
| [T20](./20-work-instructions.md) | Update the instructions for studio work, staging, and the interface | docs | neskor | S | T16, T17, T18 | done | COMMIT |
| [T21](./21-whole-path-tests.md) | Prove the order, the clean repository, and the speed on whole films | tests | neskor | M | T8, T11, T16, T17, T18 | done | COMMIT |
| [T22](./22-live-run.md) | Run the flow live on Windows and record what happened | tests | neskor | M | T19, T20, T21, T23 to T47 | blocked | SELECT — requires a director on Windows with ComfyUI |
| [T23](./23-gateway-guard.md) | Refuse studio changes that go past the gateway | infra | neskor | M | T20 | done | COMMIT |
| [T24](./24-film-named.md) | Refuse film work that names no project | ports | neskor | S | T14, T21 | done | COMMIT |
| [T25](./25-real-scene.md) | Judge work by its real scene and its real use | ports | neskor | S | T24 | done | COMMIT |
| [T26](./26-edit-and-export.md) | Use one rule for the edit and the export | ports | neskor | S | T25 | done | COMMIT |
| [T27](./27-lost-scenes.md) | Report a deleted scene in a film without planned scenes | domain | neskor | S | T12 | done | COMMIT |
| [T28](./28-reach-engine.md) | Reach the engine from Docker and on a slow computer | infra | neskor | S | T17 | done | COMMIT |
| [T29](./29-command-outcomes.md) | Give each command its true outcome | ports | neskor | S | T26, T28 | done | COMMIT |
| [T30](./30-move-each-file.md) | Move each misplaced file on its own | app | neskor | S | T11 | done | COMMIT |
| [T31](./31-hook-reach.md) | Recognize ordinary direct changes, and let harmless commands through | infra | neskor | S | T23 | done | COMMIT |
| [T32](./32-live-lists.md) | Test against the real operations and the whole interface | tests | neskor | S | T23 | done | COMMIT |
| [T33](./33-documents.md) | Bring the documents in line with the code | docs | neskor | S | T26, T27, T31 | done | COMMIT |
| [T34](./34-file-names.md) | Tie a file to its shot whatever its name | ports | neskor | S | T26 | done | COMMIT |
| [T35](./35-scene-made-again.md) | Let a scene made again take the place of the deleted one | domain | neskor | S | T27 | done | COMMIT |
| [T36](./36-deleted-project.md) | Recognize a film whose project was deleted | ports | neskor | S | T34 | done | COMMIT |
| [T37](./37-honest-drafts.md) | Export a draft only when it shows a ready scene, and name its real file | ports | neskor | S | T36 | done | COMMIT |
| [T38](./38-engine-token.md) | Use an engine that asks for the token | infra | neskor | S | T28 | done | COMMIT |
| [T39](./39-half-finished-saves.md) | Leave no trap for a retry after a half-finished save | ports | neskor | S | T37 | done | COMMIT |
| [T40](./40-link-to-saved.md) | Give the director a link to what was saved | docs | neskor | S | T20 | done | COMMIT |
| [T41](./41-api-file-test.md) | Catch a direct change in the API file of the interface | tests | neskor | S | T32 | done | COMMIT |
| [T42](./42-export-prerequisites.md) | Enforce export prerequisites and count picture coverage | ports | neskor | M | T37 | done | COMMIT |
| [T43](./43-film-output.md) | Keep output paths and media links tied to the film | ports | neskor | M | T42, T40 | done | COMMIT |
| [T44](./44-approved-work.md) | Validate the chosen models and keep proposed work pending | app | neskor | M | T39, T38 | done | COMMIT |
| [T45](./45-scene-evidence.md) | Keep scene completion evidence and report the next move | domain | neskor | M | T44, T35 | done | COMMIT |
| [T46](./46-real-film-list.md) | Show projects that exist or have journals | ports | neskor | M | T36, T45 | done | COMMIT |
| [T47](./47-guard-reads.md) | Keep harmless reads working and test registered routes | infra | neskor | M | T31, T41 | done | COMMIT |

**Total:** 47 tasks, at most 37 person-days of the usual sizing (S = half a day, M = up to one day).
