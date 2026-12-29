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

**Total:** 18 tasks: 4 of size S and 14 of size M. Sizes are relative; none is larger than one day.

T18 was closed by owner decision. The [verification record](../_audit/live-run.md) documents the waived live runs.
