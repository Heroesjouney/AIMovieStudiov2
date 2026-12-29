# Tracker — aimovie-skills-polish

> Status of every task in the epic. `implement` updates **Status** and **Step** after every
> subagent it runs (and commits them with the task), so this table shows where the run is right now.
> Status: `todo` · `in_progress` · `blocked` · `review` · `done`.
> Step: `SELECT` · `RED` · `GREEN` · `REFACTOR` · `GATE` · `REVIEW` · `COMMIT` (`—` before the task starts).
> A `blocked` row carries its reason in Step, e.g. `GATE — lint red after 3 retries`.

| # | Task | Layer | Owner | Estimate | Blocked by | Status | Step |
|---|---|---|---|---|---|---|---|
| [T1](./01-fake-studio.md) | Build the fake studio that the skill tests run against | tests | neskor | M | — | done | COMMIT |
| [T2](./02-operation-policy.md) | Classify every studio operation and decide which models are free | domain | neskor | M | — | done | COMMIT |
| [T3](./03-journal-storage.md) | Move journal storage into a module with safe locking and film identity | infra | neskor | M | — | done | COMMIT |
| [T4](./04-start-and-tutor.md) | Report start problems by code and align the start and tutor skills | ports | neskor | M | — | done | COMMIT |
| [T5](./05-plan-and-approval.md) | Save, check, approve, and reject a plan | domain | neskor | M | T3 | done | COMMIT |
| [T6](./06-step-and-take-approval.md) | Update steps, record take approvals, and protect computed fields | domain | neskor | M | T5 | done | COMMIT |
| [T7](./07-consent-and-reservations.md) | Record consent and reservations, and release abandoned ones | domain | neskor | M | T5 | done | COMMIT |
| [T8](./08-link-journal-to-film.md) | Link a mismatched journal or mark it as another film | domain | neskor | S | T5 | done | COMMIT |
| [T9](./09-fingerprints.md) | Compute fingerprints and mark steps that need a recheck | domain | neskor | M | T5 | done | COMMIT |
| [T10](./10-gateway-guard.md) | Guard every studio call before it is sent | app | neskor | M | T1, T2, T7 | done | COMMIT |
| [T11](./11-gateway-recording.md) | Record every change in the journal and update its step | app | neskor | M | T9, T10 | done | COMMIT |
| [T12](./12-generation-jobs.md) | Run generation jobs with counted consent and safe checks | app | neskor | M | T11 | done | COMMIT |
| [T13](./13-generation-inputs.md) | Check references, continuation, look, and film name before starting | app | neskor | M | T12 | done | COMMIT |
| [T14](./14-confirm-steps.md) | Confirm steps against the studio | app | neskor | M | T6, T12 | done | COMMIT |
| [T15](./15-review-film.md) | Review a film and an abandoned reservation | app | neskor | M | T8, T14 | done | COMMIT |
| [T16](./16-export-check.md) | Check the edit before export and hand it to an editor | app | neskor | M | T6, T11 | done | COMMIT |
| [T17](./17-export-film.md) | Export the film or a draft and check the file | app | neskor | M | T14, T16 | done | COMMIT |
| [T18](./18-cli-instructions.md) | Rewrite the CLI skill and its references for the new commands | docs | neskor | M | T13, T15, T17 | done | COMMIT |
| [T19](./19-guide-instructions.md) | Rewrite the guide skill around the saved plan | docs | neskor | M | T18 | done | COMMIT |
| [T20](./20-live-run.md) | Run one film from idea to export in the real studio | tests | neskor | M | T4, T19 | done | COMMIT |
| [T21](./21-fake-studio-models.md) | Make the fake studio check jobs by model and offer local generation | tests | neskor | S | T1 | done | COMMIT |
| [T22](./22-guard-uploads.md) | Guard uploads that caption remotely or replace a file | app | neskor | M | T10 | done | COMMIT |
| [T23](./23-loss-scope.md) | Name every affected object in consent and reservations | app | neskor | M | T10, T12 | done | COMMIT |
| [T24](./24-collect-results.md) | Collect finished turnaround sheets and sounds | app | neskor | S | T12, T21 | done | COMMIT |
| [T25](./25-abandoned-jobs.md) | Find saved results of abandoned and partly finished jobs | app | neskor | M | T15, T21 | done | COMMIT |
| [T26](./26-draft-progress.md) | Keep progress when a draft is revised or a reservation ends | domain | neskor | M | T6, T7, T11 | done | COMMIT |
| [T27](./27-match-steps.md) | Credit work to the step it belongs to | app | neskor | M | T11, T12 | done | COMMIT |
| [T28](./28-reopen-steps.md) | Reopen steps when what they were made from changes | app | neskor | M | T9, T13 | done | COMMIT |
| [T29](./29-film-identity.md) | Link projects without a date and check names before creation | app | neskor | S | T8, T10 | done | COMMIT |
| [T30](./30-continuation-source.md) | Continue only from the selected take | app | neskor | M | T13 | done | COMMIT |
| [T31](./31-export-proof.md) | Check every render and name sound that export loses | app | neskor | M | T16, T17 | done | COMMIT |
| [T32](./32-command-contract.md) | Refuse unknown fields and align commands with the contract | app | neskor | M | T18, T22, T23, T24, T25, T26, T27, T28, T29, T30, T31 | done | COMMIT |
| [T33](./33-missing-tests.md) | Test the studio start, the tutor instructions, and hidden keys | tests | neskor | S | T4 | done | COMMIT |
| [T34](./34-step-fingerprints.md) | Tie a clip or reference step to its own objects | app | neskor | M | T27, T28 | done | COMMIT |
| [T35](./35-work-outside-plan.md) | Keep changes outside the plan away from planned steps | app | neskor | M | T34 | done | COMMIT |
| [T36](./36-continuation-record.md) | Keep the planned step and the source shot of a continuation | app | neskor | M | T30, T35 | done | COMMIT |
| [T37](./37-studio-description.md) | Accept the first description that the studio writes | app | neskor | S | T34 | done | COMMIT |
| [T38](./38-full-losses.md) | Name every loss and keep the previous state | app | neskor | M | T23 | done | COMMIT |
| [T39](./39-results-and-reasons.md) | Collect every saved result and report the real outcome | app | neskor | M | T24, T25, T32 | done | COMMIT |
| [T40](./40-locked-films.md) | Unlock undated films, angles, and repeated exports | app | neskor | M | T29, T31, T32 | done | COMMIT |

**Total:** 40 tasks: 6 of size S and 34 of size M. Sizes are relative; none is larger than one day. T21 to T33 fix the findings of the [review](../_review/review-2026-12-29.md). T34 to T40 fix the findings of the [second review](../_review/review-2026-12-29-2.md).
