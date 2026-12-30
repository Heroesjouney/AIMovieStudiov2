# Epic — aimovie-guided-project

> **Spec:** [spec.md](../spec.md) · **Design:** [sad.md](../sad.md) · **Data model:** [data-model.md](../data-model.md) · **Commands:** [cli.md](../contracts/cli.md) · **ADRs:** [adr/](../adr/)

## Goal

A director gets from the first launch to an approved plan, and on to the finished film, without having to know what comes next. The tool refuses work that jumps ahead, and only the director can skip a step. Each film has its own models and files, and nothing that belongs to a film enters the repository.

## Scope

- **In:** the studio check, engine identification, and model catalogue in `aimovie-start`; the flow rules, journal, decisions, and film files in `aimovie-guide`; the order check, positions, models, and export in `aimovie-cli`; the instructions of all five skills; tests in `tests/skills`.
- **Out:** changes to the studio itself other than the guard in ADR-0005, trial generations, downloads beyond the two starter models, and moving or backing up films (spec §3).

## Task map

```mermaid
flowchart LR
    T1["T1 journal parts"]
    T2["T2 setup record"]
    T3["T3 flow positions"]
    T4["T4 step of operations"]
    T5["T5 Windows engine"]
    T6["T6 model catalogue"]
    T7["T7 studio check"]
    T8["T8 single downloads"]
    T9["T9 idea, plan, models"]
    T10["T10 skips and answers"]
    T11["T11 film files"]
    T12["T12 films and review"]
    T13["T13 project command"]
    T14["T14 order check"]
    T15["T15 match and answers"]
    T16["T16 earlier films"]
    T17["T17 models in work"]
    T18["T18 export by scenes"]
    T19["T19 lead the director"]
    T20["T20 work instructions"]
    T21["T21 whole path tests"]
    T22["T22 live run"]
    T23["T23 gateway guard"]
    T3 --> T4
    T2 --> T6
    T2 --> T7
    T5 --> T7
    T6 --> T7
    T7 --> T8
    T1 --> T9
    T2 --> T9
    T4 --> T9
    T9 --> T10
    T2 --> T11
    T4 --> T11
    T1 --> T12
    T4 --> T12
    T6 --> T12
    T12 --> T13
    T10 --> T14
    T13 --> T14
    T14 --> T15
    T15 --> T16
    T9 --> T17
    T14 --> T17
    T10 --> T18
    T14 --> T18
    T8 --> T19
    T11 --> T19
    T16 --> T19
    T17 --> T19
    T18 --> T19
    T16 --> T20
    T17 --> T20
    T18 --> T20
    T8 --> T21
    T11 --> T21
    T16 --> T21
    T17 --> T21
    T18 --> T21
    T19 --> T22
    T20 --> T22
    T21 --> T22
    T20 --> T23
    T23 --> T22
```

T1, T2, T3, and T5 can start together. T14 to T18 all change `studio.cjs`, so they run one after another even where the graph would allow more.

## Tasks

See [tracker.md](./tracker.md) for status. Machine contract: [tasks.json](../tasks.json).

| # | Task | Layer | Blocked by | DoD (short) |
|---|---|---|---|---|
| [T1](./01-journal-parts.md) | Store the flow part, plan scenes, and new answers in the journal | infra | — | saved samples of the previous version open unchanged, and every new part is accepted when valid and refused when damaged |
| [T2](./02-setup-record-parts.md) | Store the studio check, confirmed models, and left files in the setup record | infra | — | old records open unchanged, each new part is written once and never removed, and all four sources confirm a model |
| [T3](./03-flow-positions.md) | Work out finished, current, and missing steps from given facts | domain | — | every row of the derived values and every needs reason has a passing case, without any network or file access |
| [T4](./04-step-of-operations.md) | Assign every studio operation to a step and decide whether it may start | domain | T3 | every operation in the studio schema has exactly one step rule or is listed as never held back, and each jump ahead names all missing steps |
| [T5](./05-windows-engine.md) | Identify the generation engine on Windows | infra | — | simulated Windows processes give local, remote, and unconfirmed as on the other systems, and a wrong folder is never accepted |
| [T6](./06-model-catalogue.md) | List supported models with their abilities and whether they are installed | infra | T2 | installed is yes, no, or unknown as the engine answers, and never no while it is silent |
| [T7](./07-studio-check.md) | Run the studio check once and record that it passed or was skipped | app | T2, T5, T6 | the check ends within 60 s with the engine running, silent, or hanging, sends only reads, and is not needed again after a pass or a skip |
| [T8](./08-single-downloads.md) | Offer each starter model alone and remove the test generations | app | T7 | the video model can be offered with no image model present, and every removed command gives input.invalid |
| [T9](./09-idea-plan-models.md) | Approve the idea, a plan with scenes and models, and extra models | app | T1, T2, T4 | a plan is approved only after the idea and with both main models and scenes, and links made meanwhile survive the approval |
| [T10](./10-skips-and-answers.md) | Record skips, left-out scenes, declined takes, and ready material | app | T9 | a skip covers exactly the named steps, scene, or film, needs the director's words, and never counts as consent |
| [T11](./11-film-files.md) | Keep a film's working files in its folder and find misplaced ones | app | T2, T4 | nothing is saved where git would track it, and no original is removed before its copy is verified |
| [T12](./12-films-and-review.md) | Show all films and the position of one film | ports | T1, T4, T6 | a film with 100 shots is reviewed within 5 s, and a deleted frame reopens step 8 of its scene only |
| [T13](./13-project-command.md) | Create a film's project, or a new one for an existing journal | ports | T12 | project creates the project, journal, and folder together, and a relinked film keeps its key, folder, plan, and history |
| [T14](./14-order-check.md) | Refuse work that jumps ahead, before anything reaches the studio | ports | T10, T13 | refused work leaves the fake studio without a single change, and a skip opens the order but not the consent |
| [T15](./15-match-and-answers.md) | Tie saved work to the plan and record answers about scenes | ports | T14 | found work is asked about once for each version, and a scene outside the plan waits only at steps 7 to 9 |
| [T16](./16-earlier-films.md) | Bring a film started earlier into the flow | ports | T15 | an earlier film enters the flow in one last write, with one skip for each skipped step and nothing older changed |
| [T17](./17-models-in-work.md) | Use only models the director chose, and confirm them by real results | ports | T9, T14 | no request reaches the studio with a model that nobody chose, and the first saved local result confirms its model for every film |
| [T18](./18-export-scenes.md) | Export the finished film or a draft by the state of its scenes | ports | T10, T14 | only a verified export of every planned scene finishes step 10, and a draft never does |
| [T19](./19-lead-the-director.md) | Lead the director from the first launch through every step | docs | T8, T11, T16, T17, T18 | the instructions cover each common sequence, name only commands and codes that exist, and never offer a test generation |
| [T20](./20-work-instructions.md) | Update the instructions for studio work, staging, and the interface | docs | T16, T17, T18 | every new code of the gateway has its next action in the instructions, and every command named there exists |
| [T21](./21-whole-path-tests.md) | Prove the order, the clean repository, and the speed on whole films | tests | T8, T11, T16, T17, T18 | a whole simulated film leaves 0 new files visible to git, and every operation is refused when it jumps ahead |
| [T22](./22-live-run.md) | Run the flow live on Windows and record what happened | tests | T19, T20, T21, T23 to T41 | live-run.md records 3 of 3 runs without "what next?", 0 film files visible to git, and 10 of 10 prepared requests held back |
| [T23](./23-gateway-guard.md) | Refuse studio changes that go past the gateway | infra | T20 | a change sent past the gateway is refused on both ports, while the gateway and the interface work as before |
| [T24](./24-film-named.md) | Refuse film work that names no project | ports | T14, T21 | every operation that changes film work is refused with the missing project step when no project is named, and the studio receives nothing |
| [T25](./25-real-scene.md) | Judge work by its real scene and its real use | ports | T24 | a shot cannot be worked on under the name of another scene, new results in an earlier film wait for the check and the intake, and a used image is found whatever its name |
| [T26](./26-edit-and-export.md) | Use one rule for the edit and the export | ports | T25 | a settled video step alone opens the edit for a scene, the same rule covers ready material, and a finished film never holds an unready scene |
| [T27](./27-lost-scenes.md) | Report a deleted scene in a film without planned scenes | domain | T12 | a scene deleted in the studio is named as lost and reopens step 6, also with a skipped plan or a plan of the previous version |
| [T28](./28-reach-engine.md) | Reach the engine from Docker and on a slow computer | infra | T17 | local work runs and confirms its model when the studio is in Docker, and slow identification never hides an engine that answers |
| [T29](./29-command-outcomes.md) | Give each command its true outcome | ports | T26, T28 | a job with --model runs to its end, a Cyrillic film name is refused only by the studio, and errors and revisions are true |
| [T30](./30-move-each-file.md) | Move each misplaced file on its own | app | T11 | one file that cannot be moved neither stops the others nor hides what was moved, and a half-finished move can be completed |
| [T31](./31-hook-reach.md) | Recognize ordinary direct changes, and let harmless commands through | infra | T23 | the forms named in the review are refused, the harmless commands named there pass, and Windows paths are tested |
| [T32](./32-live-lists.md) | Test against the real operations and the whole interface | tests | T23 | a new route of the backend or a direct changing request in the interface fails a test |
| [T33](./33-documents.md) | Bring the documents in line with the code | docs | T26, T27, T31 | the guard is in the contract, the architecture, and the spec, and OQ-1 to OQ-4 are closed |
| [T34](./34-file-names.md) | Tie a file to its shot whatever its name | ports | T26 | a file with a Cyrillic name and a space is tied to its shot in the edit and the export, and ready material counts as used |
| [T35](./35-scene-made-again.md) | Let a scene made again take the place of the deleted one | domain | T27 | in a film without planned scenes, a new scene with the same unique name settles the lost one, and other lost scenes stay reported |
| [T36](./36-deleted-project.md) | Recognize a film whose project was deleted | ports | T34 | work in such a film names step 3 and the next move, and a read never keeps the film from getting a new project |
| [T37](./37-honest-drafts.md) | Export a draft only when it shows a ready scene, and name its real file | ports | T36 | a draft without a clip of a ready scene is refused before the render, and a draft that could not be written is not reported as written |
| [T38](./38-engine-token.md) | Use an engine that asks for the token | infra | T28 | local work runs on an engine with a token, and the token is never sent to a program that was not identified |
| [T39](./39-half-finished-saves.md) | Leave no trap for a retry after a half-finished save | ports | T37 | a failed library save leaves no empty item, and a finished import never looks like a failure |
| [T40](./40-link-to-saved.md) | Give the director a link to what was saved | docs | T20 | the instructions for working files and for media ask for the link, and a test checks it |
| [T41](./41-api-file-test.md) | Catch a direct change in the API file of the interface | tests | T32 | a second fetch in api.ts or a new Request anywhere in the interface fails a test |

T24 to T33 fix the findings of the [review](../_review/review-2026-12-30.md). T34 to T41 fix those of the [second review](../_review/review-2026-12-30-2.md). They are not drawn in the task map; their dependencies are in the table.

## Coverage

| Criterion | Tasks |
|---|---|
| AC-01 | T7, T19, T22, T29 |
| AC-02 | T19, T22 |
| AC-03 | T5, T7, T22, T28 |
| AC-04 | T7, T24, T25, T28 |
| AC-05 | T2, T7 |
| AC-06 | T3, T12, T36 |
| AC-07 | T3, T12, T27, T35, T39 |
| AC-08 | T6, T9, T17, T20, T28, T29, T38 |
| AC-09 | T6, T8, T17 |
| AC-10 | T2, T17, T28, T38 |
| AC-11 | T4, T14, T21, T23, T24, T25, T26, T31, T32, T34, T36 |
| AC-12 | T4, T13, T21, T24, T29 |
| AC-13 | T14, T20, T33 |
| AC-14 | T19, T22 |
| AC-15 | T10 |
| AC-16 | T10, T19, T25 |
| AC-17 | T14 |
| AC-18 | T14, T20 |
| AC-19 | T3, T4, T14, T25 |
| AC-20 | T18, T26, T33, T34, T37 |
| AC-21 | T11, T39, T40 |
| AC-22 | T12, T13, T27, T35, T36 |
| AC-23 | T11, T21 |
| AC-24 | T11, T19, T30 |
| AC-25 | T1, T16, T25 |
| AC-26 | T9, T15, T26, T33, T39 |
| AC-27 | T3, T15, T23, T32, T41 |

## Risks / Hard rules

- No file under `backend/` or `frontend/` changes (spec §3), except the files named in T23 (ADR-0005) and the backend test in T32.
- 100% of the operations that create or change film work have a step and are refused when they jump ahead (spec §6).
- A skip never replaces consent (spec AC-17).
- 100% of the journals saved by the previous version open without loss (spec §6).
- All tasks go into one pull request. Between T7 and T20 the instructions and the tools do not match, so no intermediate state is released.
- T22 needs a person and a Windows computer. The feature is not merged before its three runs succeed (spec §7).

## Open before the contract is final

The four questions of the [contract sync report](../contracts/api-sync-report.md) were closed on 2026-12-30 by T33. The tasks followed the contract as written.

| Question | Affects |
|---|---|
| OQ-1: `sad.md` §6 lacks some branches, and says that only ready scenes are exported | T10, T11, T15, T18 |
| OQ-2: the rule about automatic image descriptions is missing in `sad.md` | T17 |
| OQ-3: two open points of the data model are decided only in the contract | T9, T15, T17 |
| OQ-4: whether unused stored material may be deleted early is not confirmed | T14 |

## Third review follow-up

| Task | Findings | Definition of Done |
|---|---|---|
| [T42](./42-export-prerequisites.md) | R38, R39, R45 | All writing export modes wait for film prerequisites. Step 10 shared work needs a saved scene. An audio-only clip never counts as a scene shown in a draft. |
| [T43](./43-film-output.md) | R40, R46 | Apply the film folder destination policy before writing exports or downloads. Give directors links to the saved items. |
| [T44](./44-approved-work.md) | R41, R49 | Use the live catalogue to validate proposed main models. Preserve supported uninstalled models. Work targeting a draft-only step waits for approval. |
| [T45](./45-scene-evidence.md) | R42, R47 | Report missing approved shots and stale downstream work. Guide the director to the next step and perform the misplaced-file scan after journal decisions. |
| [T46](./46-real-film-list.md) | R48 | An empty folder created by a read is absent from the film list unless it has a journal. Keep legacy projects with saved work. |
| [T47](./47-guard-reads.md) | R43, R44 | Classify benign shell commands separately, allow FFmpeg to read stored attachments, and test the middleware against registered routes while checking canonical schema drift. |
