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
| [T18](./18-live-run.md) | Prove setup in three live runs | tests | neskor | M | T3, T15, T16, T17 | done | COMMIT |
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

**Total:** 29 tasks: 8 of size S and 21 of size M. Sizes are relative; none is larger than one day. T19 to T29 fix the findings of the [review](../_review/review-2026-12-29.md).

T18 was closed by owner decision. The [verification record](../_audit/live-run.md) documents the waived live runs.
