# Tracker — aimovie-first-setup

> Status of every task in the epic. `implement` updates **Status** and **Step** after every
> subagent it runs (and commits them with the task), so this table shows where the run is right now.
> Status: `todo` · `in_progress` · `blocked` · `review` · `done`.
> Step: `SELECT` · `RED` · `GREEN` · `REFACTOR` · `GATE` · `REVIEW` · `COMMIT` (`—` before the task starts).
> A `blocked` row carries its reason in Step, e.g. `GATE — lint red after 3 retries`.

| # | Task | Layer | Owner | Estimate | Blocked by | Status | Step |
|---|---|---|---|---|---|---|---|
| [T1](./01-fake-engine.md) | Build the fake engine, file source, and record builders for the setup tests | tests | neskor | M | — | done | COMMIT |
| [T2](./02-setup-record.md) | Store the setup record with a lock, validation, and safe replacement | infra | neskor | M | — | done | COMMIT |
| [T3](./03-source-list.md) | Create the approved source list and check it against the studio workflows | infra | neskor | S | — | done | COMMIT |
| [T4](./04-status-and-answer.md) | Decide what to say when the studio opens, and save the director's answers | app | neskor | M | T2 | done | COMMIT |
| [T5](./05-check-rules.md) | Judge files, nodes, memory, and the next step from given facts | domain | neskor | M | T2, T3 | done | COMMIT |
| [T6](./06-local-run.md) | Read the engine and confirm that it runs on this computer | infra | neskor | M | T1, T4 | done | COMMIT |
| [T7](./07-check-command.md) | Report on the computer with the check command | app | neskor | M | T5, T6 | done | COMMIT |
| [T8](./08-consent-rules.md) | Decide what may be offered, agreed to, and downloaded | domain | neskor | M | T5 | done | COMMIT |
| [T9](./09-download-process.md) | Download and verify files in a background process | infra | neskor | M | T1, T8 | done | COMMIT |
| [T10](./10-download-commands.md) | Offer, agree to, start, follow, and stop a download | app | neskor | M | T7, T9 | done | COMMIT |
| [T11](./11-compare-command.md) | Compare the checksums of files already in place | app | neskor | S | T7 | done | COMMIT |
| [T12](./12-start-test.md) | Offer a test and start it in the test project | app | neskor | M | T10, T11 | done | COMMIT |
| [T13](./13-follow-test.md) | Follow a test, confirm the model, and cancel only that test | app | neskor | M | T12 | done | COMMIT |
| [T14](./14-finish-and-remove.md) | Give the final report and delete the test project after consent | app | neskor | M | T13 | done | COMMIT |
| [T15](./15-guide-skips-test-project.md) | Keep the test project out of the films and journals | ports | neskor | S | T2 | done | COMMIT |
| [T16](./16-start-instructions.md) | Write the setup instructions and the first-launch question | docs | neskor | M | T14 | done | COMMIT |
| [T17](./17-whole-path-tests.md) | Test the whole path for safety and repetition | tests | neskor | S | T14 | done | COMMIT |
| [T18](./18-live-run.md) | Prove setup in three live runs (**waived by the owner, 0 live runs**) | tests | neskor | M | T3, T15, T16, T17 | done | COMMIT |
| [T19](./19-reload-startup.md) | Recognize the studio server when it runs with reload | infra | neskor | M | T6 | done | COMMIT |
| [T20](./20-model-folder-choice.md) | Choose one model folder when old and new folder names both exist | app | neskor | S | T10 | done | COMMIT |
| [T21](./21-compare-keeps-truth.md) | Remove a confirmation when a compared or downloaded file differs, and compare linked files | app | neskor | M | T11 | done | COMMIT |
| [T22](./22-next-step.md) | Lead a one-model check to a step that is allowed | domain | neskor | S | T7, T8 | done | COMMIT |
| [T23](./23-collect-result.md) | Collect a finished test reliably and name its real cause | app | neskor | M | T13 | done | COMMIT |
| [T24](./24-cancel-fallback.md) | Cancel a test on ComfyUI versions without the job cancel route | app | neskor | M | T23 | done | COMMIT |
| [T25](./25-refused-start.md) | Tell a refused test start from a lost one | app | neskor | M | T12, T13 | done | COMMIT |
| [T26](./26-disk-without-links.md) | Finish a download on a disk without hard links | infra | neskor | S | T9 | done | COMMIT |
| [T27](./27-guidance.md) | Complete the director guidance and show the test shots | docs | neskor | M | T16 | done | COMMIT |
| [T28](./28-risky-code-tests.md) | Test process detection, media proof, the worker launch, and repeated setup | tests | neskor | M | T19, T20, T21, T22, T23, T24, T25, T26, T27 | done | COMMIT |
| [T29](./29-architecture-sync.md) | Describe compare and the corrected rules in the architecture | docs | neskor | S | T28 | done | COMMIT |
| [T30](./30-engine-model-folder.md) | Download into the models folder of the running ComfyUI | app | neskor | M | — | done | COMMIT |
| [T31](./31-unseen-files.md) | Name files that ComfyUI does not see, and the setting behind them | app | neskor | M | T30 | done | COMMIT |
| [T32](./32-text-encoder-folder.md) | Find the video text encoder in the older clip folder | app | neskor | S | — | done | COMMIT |
| [T33](./33-submission-time-limit.md) | Give the test submission its own time limit | app | neskor | S | — | done | COMMIT |
| [T34](./34-uncollected-result.md) | End a finished test whose result the studio cannot collect | app | neskor | M | — | done | COMMIT |
| [T35](./35-docker-engine-address.md) | Refuse a loopback engine address when the studio runs in Docker | infra | neskor | M | — | done | COMMIT |
| [T36](./36-compare-wrong-size.md) | End the confirmation when compare finds a file of another size | app | neskor | S | — | done | COMMIT |
| [T37](./37-stopped-image-test.md) | Treat a stopped image test like a failed one | domain | neskor | S | — | done | COMMIT |
| [T38](./38-older-test-consent.md) | Ignore test agreements older than the latest attempt | domain | neskor | S | — | done | COMMIT |
| [T39](./39-finish-reasons.md) | Give finish its real reason and document setup.failed | app | neskor | S | — | done | COMMIT |
| [T40](./40-clean-engine-errors.md) | Remove names, addresses, and tokens from engine errors | app | neskor | S | — | done | COMMIT |
| [T41](./41-missing-guidance.md) | Tell the director about uncertainty, free space, and the risk of a repeat | docs | neskor | S | T31, T34, T35, T39 | done | COMMIT |
| [T42](./42-close-open-questions.md) | Bring open questions and the waived live runs up to date | docs | neskor | S | — | done | COMMIT |
| [T43](./43-corrected-path.md) | Test the corrected path as a whole and update the architecture | tests | neskor | M | T30, T31, T32, T33, T34, T35, T36, T37, T38, T39, T40, T41, T42 | done | COMMIT |

**Total:** 43 tasks: 17 of size S and 26 of size M. Sizes are relative; none is larger than one day. T19 to T29 fix the findings of the [first review](../_review/review-2026-12-29.md), and T30 to T43 those of the [second](../_review/review-2026-12-29-2.md).

T18 was waived by owner decision, not proven: 0 live runs were performed, and one successful run is still required before merge. See the [verification record](../_audit/live-run.md).
