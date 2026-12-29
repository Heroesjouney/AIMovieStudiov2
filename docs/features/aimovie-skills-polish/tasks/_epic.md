# Epic — aimovie-skills-polish

> **Spec:** [spec.md](../spec.md) · **Design:** [sad.md](../sad.md) · **Data model:** [data-model.md](../data-model.md) · **Commands:** [cli.md](../contracts/cli.md) · **ADRs:** [adr/](../adr/)

## Goal

A director can stop at any point and continue in a new session from the correct next step. Nothing is paid for, deleted, or replaced without consent, and every instruction in the skills matches what the studio really does.

## Scope

- **In:** the journal module and its commands, the studio gateway and its policy, `start.cjs`, the instructions of the start, tutor, CLI, and guide skills, and the first automated tests in `tests/skills`.
- **Out:** changes to the studio itself, teaching studio development, automatic judgement of artistic quality, and coordinating several directors. The craft content of `aimovie-director` is also out: the spec was written before that skill was added.

## Task map

```mermaid
flowchart LR
    T1["T1 fake studio"]
    T2["T2 policy"]
    T3["T3 journal storage"]
    T4["T4 start and tutor"]
    T5["T5 plan"]
    T6["T6 steps and approvals"]
    T7["T7 consent and reservations"]
    T8["T8 film identity"]
    T9["T9 fingerprints"]
    T10["T10 guard"]
    T11["T11 recording"]
    T12["T12 jobs"]
    T13["T13 inputs"]
    T14["T14 confirm"]
    T15["T15 review"]
    T16["T16 export check"]
    T17["T17 export film"]
    T18["T18 CLI docs"]
    T19["T19 guide docs"]
    T20["T20 live run"]
    T3 --> T5
    T5 --> T6
    T5 --> T7
    T5 --> T8
    T5 --> T9
    T1 --> T10
    T2 --> T10
    T7 --> T10
    T9 --> T11
    T10 --> T11
    T11 --> T12
    T12 --> T13
    T6 --> T14
    T12 --> T14
    T8 --> T15
    T14 --> T15
    T6 --> T16
    T11 --> T16
    T14 --> T17
    T16 --> T17
    T13 --> T18
    T15 --> T18
    T17 --> T18
    T18 --> T19
    T4 --> T20
    T19 --> T20
```

T1 to T4 can start together. After that, most work runs in order, because T3 and T5 to T9 change `journal.cjs`, and T10 to T17 change `studio.cjs`. An arrow shows what a task needs; tasks that share a file run one at a time even without an arrow.

## Tasks

See [tracker.md](./tracker.md) for status. Machine contract: [tasks.json](../tasks.json).

| # | Task | Layer | Blocked by | DoD (short) |
|---|---|---|---|---|
| [T1](./01-fake-studio.md) | Build the fake studio that the skill tests run against | tests | — | the fake serves the schema, logs requests, and loses jobs after a restart |
| [T2](./02-operation-policy.md) | Classify every studio operation and decide which models are free | domain | — | all 105 operations classified once; free only by the three ADR-0005 rules |
| [T3](./03-journal-storage.md) | Move journal storage into a module with safe locking and film identity | infra | — | 100 interrupted or parallel saves lose nothing; two films with one ID stay apart |
| [T4](./04-start-and-tutor.md) | Report start problems by code and align the start and tutor skills | ports | — | three start codes tested; every interface name in the tutor exists |
| [T5](./05-plan-and-approval.md) | Save, check, approve, and reject a plan | domain | T3 | faulty plans refused by name; approval keeps identity, status, and links |
| [T6](./06-step-and-take-approval.md) | Update steps, record take approvals, and protect computed fields | domain | T5 | no journal command can close a step, stage, or film without evidence |
| [T7](./07-consent-and-reservations.md) | Record consent and reservations, and release abandoned ones | domain | T5 | one winner for a parallel reservation; used consent never comes back |
| [T8](./08-link-journal-to-film.md) | Link a mismatched journal or mark it as another film | domain | T5 | linking keeps plan and history; the other film's file never changes |
| [T9](./09-fingerprints.md) | Compute fingerprints and mark steps that need a recheck | domain | T5 | each done check detects its own changes and ignores unrelated ones |
| [T10](./10-gateway-guard.md) | Guard every studio call before it is sent | app | T1, T2, T7 | zero changing requests reach the fake studio after a refusal |
| [T11](./11-gateway-recording.md) | Record every change in the journal and update its step | app | T9, T10 | each change leaves one history entry and the right step status |
| [T12](./12-generation-jobs.md) | Run generation jobs with counted consent and safe checks | app | T11 | paid submissions never exceed the agreed number; lost jobs become unknown |
| [T13](./13-generation-inputs.md) | Check references, continuation, look, and film name before starting | app | T12 | limits reported before submission; continuation uses the selected take |
| [T14](./14-confirm-steps.md) | Confirm steps against the studio | app | T6, T12 | all 11 done checks have a passing and a failing test |
| [T15](./15-review-film.md) | Review a film and an abandoned reservation | app | T8, T14 | every test journal gives the expected next step; a film review checks no job |
| [T16](./16-export-check.md) | Check the edit before export and hand it to an editor | app | T6, T11 | every loss kind is named before export; the check only reads |
| [T17](./17-export-film.md) | Export the film or a draft and check the file | app | T14, T16 | export closes only when shape, resolution, length, and losses check out |
| [T18](./18-cli-instructions.md) | Rewrite the CLI skill and its references for the new commands | docs | T13, T15, T17 | every documented operation, command, and code exists and behaves as described |
| [T19](./19-guide-instructions.md) | Rewrite the guide skill around the saved plan | docs | T18 | the guide uses review, draft, and approve; no hand-set stages with a plan |
| [T20](./20-live-run.md) | Run one film from idea to export in the real studio | tests | T4, T19 | five of five stages verified live; zero paid submissions |
| [T21](./21-fake-studio-models.md) | Make the fake studio check jobs by model and offer local generation | tests | T1 | a status check with the wrong model gets no job, and gateway tests can run local generation |
| [T22](./22-guard-uploads.md) | Guard uploads that caption remotely or replace a file | app | T10 | zero uploads reach a remote captioner or replace a same-name file without consent, and the contract says so |
| [T23](./23-loss-scope.md) | Name every affected object in consent and reservations | app | T10, T12 | deleting a parent respects reserved children, angles name their shot, and consent ends when the file changes |
| [T24](./24-collect-results.md) | Collect finished turnaround sheets and sounds | app | T12, T21 | a finished sheet and an immediately finished sound are both saved with one submission |
| [T25](./25-abandoned-jobs.md) | Find saved results of abandoned and partly finished jobs | app | T15, T21 | saved frames, sounds, angles, and takes are found in every time zone, and a long take has a documented way out |
| [T26](./26-draft-progress.md) | Keep progress when a draft is revised or a reservation ends | domain | T6, T7, T11 | a revised draft keeps confirmed and reserved steps, and no step stays in progress without a reservation |
| [T27](./27-match-steps.md) | Credit work to the step it belongs to | app | T11, T12 | two steps in one scene each get their own work, and a generated library image completes its step |
| [T28](./28-reopen-steps.md) | Reopen steps when what they were made from changes | app | T9, T13 | a new frame, asset image, or source take reopens dependent steps, and saved video recipes are checked |
| [T29](./29-film-identity.md) | Link projects without a date and check names before creation | app | T8, T10 | a refused creation leaves no project, and a confirmed link is not asked about again |
| [T30](./30-continuation-source.md) | Continue only from the selected take | app | T13 | a stale or missing last frame stops before consent is spent, and the establishing frame is still used |
| [T31](./31-export-proof.md) | Check every render and name sound that export loses | app | T16, T17 | a resumed render passes the same checks as a direct one, and lost sound is named before export |
| [T32](./32-command-contract.md) | Refuse unknown fields and align commands with the contract | app | T18, T22, T23, T24, T25, T26, T27, T28, T29, T30, T31 | a misspelled field is refused by name, and help, errors, and the contract agree |
| [T33](./33-missing-tests.md) | Test the studio start, the tutor instructions, and hidden keys | tests | T4 | each of the three criteria has a test that fails when the behaviour is removed |
| [T34](./34-step-fingerprints.md) | Tie a clip or reference step to its own objects | app | T27, T28 | three clip steps and two reference steps done in turn each complete and never reopen one another |
| [T35](./35-work-outside-plan.md) | Keep changes outside the plan away from planned steps | app | T34 | changing an object that is not in the plan completes no planned step and is reported as outside the plan, and the contract says so |
| [T36](./36-continuation-record.md) | Keep the planned step and the source shot of a continuation | app | T30, T35 | a failed or interrupted continuation keeps its step on the new shot, and a resumed one still knows its source and recipe differences |
| [T37](./37-studio-description.md) | Accept the first description that the studio writes | app | T34 | the background description does not reopen a finished image step, and a later edit of it still does |
| [T38](./38-full-losses.md) | Name every loss and keep the previous state | app | T23 | film deletion names its edit and media, and syncing or reordering respects reservations and records the old values |
| [T39](./39-results-and-reasons.md) | Collect every saved result and report the real outcome | app | T24, T25, T32 | names with special characters are collected, remote takes are reported, and refused or lost work names its real outcome |
| [T40](./40-locked-films.md) | Unlock undated films, angles, and repeated exports | app | T29, T31, T32 | an undated film can be started or refused as another film, angles run only as a job, and accepted losses hold for the next export |

T21 to T33 fix the findings of the [review](../_review/review-2026-12-29.md). T34 to T40 fix the findings of the [second review](../_review/review-2026-12-29-2.md). They are not drawn in the task map; their dependencies are in the table.

## Risks / Hard rules

- The studio does not change: no task edits `backend/` or `frontend/`.
- Journal rules and the policy make no network calls. Only `studio.cjs` changes the film.
- No paid work without recorded consent, and no paid long take at all ([ADR-0005](../adr/0005-require-consent-for-paid-generation.md)).
- 0 lost records in 100 interrupted or simultaneous saves, and at most 1 second to list or save with 20 films and 500 generations each (`spec.md` §6).
- Keys, tokens, and signed links never appear in a journal, output, or test.
- Tests of the `timeline` and `previs` commands need `npm ci` in `frontend/`. All other tests must run without it.

## Decisions made in this breakdown

| Topic | Decision |
|---|---|
| Accepted losses without an export step | Kept in the history entry, as `data-model.md` proposes (T6, T17) |
| Studio project without a saved creation date | Two reads with different dates mean that there is no date, as `data-model.md` proposes (T10, T15) |
| Safe change to an object that another session holds | Refused, as in `cli.md`; `sad.md` §5 does not say so yet (`api-sync-report.md`, OQ-1) |
| `fish_speech` | Counts as paid, because its server may be on another computer (T2) |

## Open questions

| Question | Default now | Needed before |
|---|---|---|
| AC-23 wants the film within 0.5 seconds of the edit's length, but the studio removes gaps and ignores speed changes. An accepted loss of that kind can therefore keep the export step open for good. Should the length be compared after subtracting accepted losses? | Follow AC-23 as written; the agent offers to close the gap in the edit | T17 |
| `sad.md` and `spec.md` still lack the points OQ-1 to OQ-4 of `api-sync-report.md` | `cli.md` applies | T10 |
| Is a local video model available? | Use ready media; take generation stays unverified | T20 |
