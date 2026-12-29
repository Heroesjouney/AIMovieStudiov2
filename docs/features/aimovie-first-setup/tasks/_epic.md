# Epic — aimovie-first-setup

> **Spec:** [spec.md](../spec.md) · **Design:** [sad.md](../sad.md) · **Data model:** [data-model.md](../data-model.md) · **Commands:** [cli.md](../contracts/cli.md) · **ADRs:** [adr/](../adr/)

## Goal

A director goes from an unchecked computer to one real test image and one short test video without a terminal. Nothing is downloaded, generated, or deleted without recorded consent, and a model is called ready only after its result opens.

## Scope

- **In:** the setup tool, its rules, and the download process in `aimovie-start`; the approved source list; one command and one refusal in `progress.cjs`; the instructions of the start and guide skills; tests in `tests/skills`.
- **Out:** cloud generation, installing the engine or add-on nodes, repairing the studio's own workflows and checks, and choosing a model for each shot.

## Task map

```mermaid
flowchart LR
    T1["T1 setup test fakes"]
    T2["T2 setup record"]
    T3["T3 source list"]
    T4["T4 status and answer"]
    T5["T5 check rules"]
    T6["T6 local run"]
    T7["T7 check command"]
    T8["T8 consent rules"]
    T9["T9 download process"]
    T10["T10 download commands"]
    T11["T11 compare command"]
    T12["T12 start a test"]
    T13["T13 follow a test"]
    T14["T14 finish and remove"]
    T15["T15 guide skips test project"]
    T16["T16 start instructions"]
    T17["T17 whole path tests"]
    T18["T18 live runs"]
    T2 --> T4
    T2 --> T5
    T3 --> T5
    T1 --> T6
    T4 --> T6
    T5 --> T7
    T6 --> T7
    T5 --> T8
    T1 --> T9
    T8 --> T9
    T7 --> T10
    T9 --> T10
    T7 --> T11
    T10 --> T12
    T11 --> T12
    T12 --> T13
    T13 --> T14
    T2 --> T15
    T14 --> T16
    T14 --> T17
    T3 --> T18
    T15 --> T18
    T16 --> T18
    T17 --> T18
```

T1, T2, and T3 have no dependencies. T2 and T3 share `setup-rules.cjs`, so one of them runs beside T1 and the other follows. T15 can run beside the main path as soon as T2 is done. Most other work runs in order, because it changes `setup.cjs` or `setup-rules.cjs`. An arrow shows what a task needs; tasks that share a file run one at a time even without an arrow.

### Fixes from the second review

T30 to T43 fix findings S1 to S12 of the [second review](../_review/review-2026-12-29-2.md). Everything they build on is finished.

```mermaid
flowchart LR
    T30["T30 engine model folder"]
    T31["T31 unseen files"]
    T32["T32 text encoder folder"]
    T33["T33 submission limit"]
    T34["T34 uncollected result"]
    T35["T35 Docker address"]
    T36["T36 compare wrong size"]
    T37["T37 stopped image test"]
    T38["T38 older test consent"]
    T39["T39 finish reasons"]
    T40["T40 clean engine errors"]
    T41["T41 missing guidance"]
    T42["T42 open questions"]
    T43["T43 corrected path"]
    T30 --> T31
    T31 --> T41
    T34 --> T41
    T35 --> T41
    T39 --> T41
    T30 --> T43
    T31 --> T43
    T32 --> T43
    T33 --> T43
    T34 --> T43
    T35 --> T43
    T36 --> T43
    T37 --> T43
    T38 --> T43
    T39 --> T43
    T40 --> T43
    T41 --> T43
    T42 --> T43
```

T42 changes only documents, so it can run beside any other task before T43 except T37, which also edits `data-model.md`. Most of the others change `setup.cjs`, so they run one at a time even without an arrow. A good order is T30, T31, T35, T34, T33, T36, T37, T38, T32, T39, T40, T41, T43.

## Tasks

See [tracker.md](./tracker.md) for status. Machine contract: [tasks.json](../tasks.json).

| # | Task | Layer | Blocked by | DoD (short) |
|---|---|---|---|---|
| [T1](./01-fake-engine.md) | Build the fake engine, file source, and record builders for the setup tests | tests | — | every failure the setup tests need can be produced on demand |
| [T2](./02-setup-record.md) | Store the setup record with a lock, validation, and safe replacement | infra | — | 100 parallel or interrupted writes lose nothing; a damaged record is refused |
| [T3](./03-source-list.md) | Create the approved source list and check it against the studio workflows | infra | — | five approved entries; a test compares them with both workflows |
| [T4](./04-status-and-answer.md) | Decide what to say when the studio opens, and save the director's answers | app | T2 | every record state gives the expected question |
| [T5](./05-check-rules.md) | Judge files, nodes, memory, and the next step from given facts | domain | T2, T3 | every verdict, file state, and next step has a test |
| [T6](./06-local-run.md) | Read the engine and confirm that it runs on this computer | infra | T1, T4 | anything but a proven local engine is refused |
| [T7](./07-check-command.md) | Report on the computer with the check command | app | T5, T6 | the full report in 60 s or less; only the record changes |
| [T8](./08-consent-rules.md) | Decide what may be offered, agreed to, and downloaded | domain | T5 | any difference voids a consent; blocked files are never offered |
| [T9](./09-download-process.md) | Download and verify files in a background process | infra | T1, T8 | 20 interruptions leave no incomplete file under a real name |
| [T10](./10-download-commands.md) | Offer, agree to, start, follow, and stop a download | app | T7, T9 | no request before consent; a stopped download continues |
| [T11](./11-compare-command.md) | Compare the checksums of files already in place | app | T7 | each file is read once; a mismatch leaves it unchanged |
| [T12](./12-start-test.md) | Offer a test and start it in the test project | app | T10, T11 | one consent starts one generation per model, only locally |
| [T13](./13-follow-test.md) | Follow a test, confirm the model, and cancel only that test | app | T12 | only a file that opens confirms a model; cancelling is exact |
| [T14](./14-finish-and-remove.md) | Give the final report and delete the test project after consent | app | T13 | deletion needs matching identity and contents |
| [T15](./15-guide-skips-test-project.md) | Keep the test project out of the films and journals | ports | T2 | no journal for the test project; same-named films still work |
| [T16](./16-start-instructions.md) | Write the setup instructions and the first-launch question | docs | T14 | every command and code is documented and exists |
| [T17](./17-whole-path-tests.md) | Test the whole path for safety and repetition | tests | T14 | 10 runs change nothing outside the test project |
| [T18](./18-live-run.md) | Prove setup in three live runs | tests | T3, T15, T16, T17 | 3 of 3 live runs give an image and a video. **T18 was waived by the owner, 0 live runs** |
| [T19](./19-reload-startup.md) | Recognize the studio server when it runs with reload | infra | T6 | a server and its reload worker sharing one port give a readable start time, and two unrelated listeners do not |
| [T20](./20-model-folder-choice.md) | Choose one model folder when old and new folder names both exist | app | T10 | a layout with all four folders gives a download offer with one exact destination per file |
| [T21](./21-compare-keeps-truth.md) | Remove a confirmation when a compared or downloaded file differs, and compare linked files | app | T11 | a replaced file loses its confirmation in the same write, and a linked model file is compared |
| [T22](./22-next-step.md) | Lead a one-model check to a step that is allowed | domain | T7, T8 | a video-only check reaches the test when images are confirmed, and video is not suggested while it is withheld |
| [T23](./23-collect-result.md) | Collect a finished test reliably and name its real cause | app | T13 | a job that finishes between two reads and a lost first reply both end as succeeded, and an engine error keeps its cleaned text |
| [T24](./24-cancel-fallback.md) | Cancel a test on ComfyUI versions without the job cancel route | app | T23 | waiting and running tests are cancelled by identity on an older engine and other jobs stay |
| [T25](./25-refused-start.md) | Tell a refused test start from a lost one | app | T12, T13 | a refusal before or at submission is failed, a lost answer stays unknown, and a failed image leaves neither model confirmed |
| [T26](./26-disk-without-links.md) | Finish a download on a disk without hard links | infra | T9 | a verified file is published without hard links and an existing file is never overwritten |
| [T27](./27-guidance.md) | Complete the director guidance and show the test shots | docs | T16 | the instructions name each missing next action, the settings advice can appear, and the test shots are visible |
| [T28](./28-risky-code-tests.md) | Test process detection, media proof, the worker launch, and repeated setup | tests | T19, T20, T21, T22, T23, T24, T25, T26, T27 | the real process, media, and launch code runs in tests, and setup repeats ten times on one studio |
| [T29](./29-architecture-sync.md) | Describe compare and the corrected rules in the architecture | docs | T28 | sad.md lists compare, and its flows match the contract |
| [T30](./30-engine-model-folder.md) | Download into the models folder of the running ComfyUI | app | — | a test in setup-download.test.cjs shows that a stale models_dir gives destinations inside the running engine, and an earlier consent to the old folder no longer applies |
| [T31](./31-unseen-files.md) | Name files that ComfyUI does not see, and the setting behind them | app | T30 | tests in setup-check.test.cjs and setup-check-rules.test.cjs show that model.not_ready and attention always name a file, a node, or a setting |
| [T32](./32-text-encoder-folder.md) | Find the video text encoder in the older clip folder | app | — | tests in setup-check.test.cjs and setup-download.test.cjs find Gemma in clip and offer clip as the destination when it is the only folder |
| [T33](./33-submission-time-limit.md) | Give the test submission its own time limit | app | — | a test in setup-test-start.test.cjs shows that a reply slower than the read limit still gives a running test, and that the whole start ends within its limit |
| [T34](./34-uncollected-result.md) | End a finished test whose result the studio cannot collect | app | — | tests in setup-test-status.test.cjs show that both cases reach a final state, and that finish and test offer then work |
| [T35](./35-docker-engine-address.md) | Refuse a loopback engine address when the studio runs in Docker | infra | — | tests in setup-engine.test.cjs and setup-check.test.cjs cover all four pairs, and the refused pair names the needed address without using a consent |
| [T36](./36-compare-wrong-size.md) | End the confirmation when compare finds a file of another size | app | — | a test in setup-compare.test.cjs shows that finish no longer reports complete after compare finds another size |
| [T37](./37-stopped-image-test.md) | Treat a stopped image test like a failed one | domain | — | a test in setup-test-status.test.cjs shows that a stopped image test leaves neither model confirmed and an unknown one changes nothing |
| [T38](./38-older-test-consent.md) | Ignore test agreements older than the latest attempt | domain | — | tests in setup-consent-rules.test.cjs and setup-test-start.test.cjs show that a second start after a failure sends no generation |
| [T39](./39-finish-reasons.md) | Give finish its real reason and document setup.failed | app | — | tests in setup-finish.test.cjs and setup-instructions.test.cjs tell the two reasons apart and find setup.failed in both documents |
| [T40](./40-clean-engine-errors.md) | Remove names, addresses, and tokens from engine errors | app | — | a table test in setup-test-status.test.cjs finds no name, address, or token in the output or the record, and keeps ordinary messages |
| [T41](./41-missing-guidance.md) | Tell the director about uncertainty, free space, and the risk of a repeat | docs | T31, T34, T35, T39 | setup-instructions.test.cjs fails if any of the three statements is missing from its section |
| [T42](./42-close-open-questions.md) | Bring open questions and the waived live runs up to date | docs | — | no question in spec.md §8 or sad.md §11 is due before a finished stage, node --test "tests/skills/setup-sources.test.cjs" passes, and every T18 row says waived |
| [T43](./43-corrected-path.md) | Test the corrected path as a whole and update the architecture | tests | T30, T31, T32, T33, T34, T35, T36, T37, T38, T39, T40, T41, T42 | setup-path.test.cjs completes setup from a stale models folder, setup-guide.test.cjs refuses a link without a date, and sad.md states the corrected rules |

## Risks / Hard rules

- The studio does not change: no task edits `backend/` or `frontend/`.
- `setup-rules.cjs` makes no network calls. Only `setup.cjs` calls the studio, and it changes only the test project.
- No download, test, or deletion without a matching, unused consent, and no file from outside the approved source list.
- A silent engine never means a missing file, and an incomplete file never counts as installed.
- Keys and tokens never appear in the setup record, output, logs, or tests.
- `aimovie-skills-polish` is being built on the same branch. Its T4 also changes `aimovie-start/SKILL.md`, and its T3 and T5 to T8 change `progress.cjs`. T15 and T16 must not run at the same time as those.

## Decisions made in this breakdown

| Topic | Decision |
|---|---|
| Reading the engine and processes | A new module, `engine.cjs`, which `sad.md` §5 does not list (T6) |
| Findings OQ-1 to OQ-4 of `api-sync-report.md` | `cli.md` applies until `sad.md` is corrected |
| A finished test that the studio cannot collect | Three `processing` answers in one command mean `failed`; after studio errors the director can stop the test (T34) |
| A file that ComfyUI does not see | New state `not_seen`; the file is not downloaded again (T31) |
| Order of building | `consent` is built with the download commands and reused for tests and deletion (T10) |

## Open questions

| Question | Default now | Needed before |
|---|---|---|
| Does the owner approve the five sources? `spec.md` §8 wanted this before `sdd:tasks`. Official pages gave a size, checksum, and license for each file on 2026-12-28; T3 lists them | An entry that is not approved stays out, and its model stays unavailable | T3 is done |
| Which hosts may a download be redirected to? Hugging Face answered from `us.aws.cdn.hf.co`, and other regions may differ | List the exact hosts seen; refuse any other | T3 is done |
| Which nodes need an add-on? `sad.md` §11 wanted this before `sdd:tasks`. All node types of both workflows are in ComfyUI's own source as of 2026-12-28, while `sad.md` names the LTXVideo add-on by default | Explain a missing node as an outdated ComfyUI, and link to its update instructions | T7 |
| How is the server part's start time read in the Docker setup? It belongs to a container, and `sad.md` §6 refuses a test when it cannot be read, although AC-12 accepts Docker | Ask Docker for the container's start time; if that fails, the run is not confirmed | T6 |
| Does the two-frame video work, and how much memory does it need? `spec.md` §8 wants both before merge | The verdict is "not proven"; T18 was waived with 0 live runs, so there is no merge until one live run succeeds | merge |
