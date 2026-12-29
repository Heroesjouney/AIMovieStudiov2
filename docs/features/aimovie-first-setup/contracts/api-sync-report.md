---
status: Draft
owner: "neskor"
reviewers: ["Tech Lead", "Security Lead"]
updated_at: "2026-12-28"
feature_size: "S"
---

# Contract sync report — aimovie-first-setup

Contract: [cli.md](./cli.md). The form comes from `target_surfaces: [cli]` in `sad.md`. Sources: `data-model.md`, `sad.md` §5 and §6, `spec.md` §4 and §5, ADR-0001 to 0003, the sibling [command contract](../../aimovie-skills-polish/contracts/cli.md), and the current scripts and studio code. There is no `events.md`, because the feature publishes no events: the state of a background download is read from the setup record.

## Section A — field origins

Fields with the same origin share a row. **high**: a field of the data model. **medium**: computed, or response-only. **low**: taken only from a sequence message.

| Field | Origin | Confidence |
|---|---|---|
| all director answers: `words` | data-model.md → `words` of choice, refusal, engine `installed`, consent | high |
| `status.ask`, `changed` | data-model.md → Derived values | high |
| `status.models[]` → `confirmedAt`, `removal`; `complete` | data-model.md → model_state, confirmation `at`; Derived values | high |
| `answer` → `just_launch`, `decline_continue`, `decline_recheck` | data-model.md → `launchChoice`, `refusals[].kind` | high |
| `answer` → `engine_installed`, `value` | data-model.md → engine `installed` | high |
| `answer` → `video_plays` | data-model.md → test `awaiting_director`, confirmation `provenBy` | high |
| `check.scope`, `scopeReasons` | sad.md §6 → Rules behind the check, three facts | medium |
| `check.engine.state`, `askInstalled` | spec AC-05, AC-06; same rules | medium |
| `check.engine.folder` | data-model.md → engine `folder` | high |
| `verdict`, `reason`, `memory.available` | spec AC-03, AC-04; same rules | medium |
| `memory.needed` | data-model.md → source model `memory.bytes` | high |
| `nodes[]` → `type`, `purpose`, `instructions` | data-model.md → source model `nodes` | high |
| `files[]` → `name`, `purpose`, `size` | data-model.md → source file | high |
| `files[].state` | spec AC-03, AC-06, AC-10b; data-model.md → checked_file rules | medium |
| `files[].blocked` → `account`, `terms`; `no_entry` | data-model.md → source file `access`; incomplete entry | high |
| `volumes[]` → `free`, `needed`, `missing` | spec AC-09, §6 reserve | medium |
| `settings[]`, `restartNeeded`, `hasProject` | spec AC-16; sad.md §6 → rules, "Continue or repeat setup" | medium |
| `check.nextStep`, `continueWith` | sad.md §6 "Continue or repeat setup" branches; spec AC-08 | medium |
| `offerId`, `consentId`, consent `kind` | data-model.md → offer, consent | high |
| `download list` → `items[]` | data-model.md → consent item, source file `license`, `sha256` | high |
| `totalSize`, `consentCovers` | spec AC-07, AC-15 | medium |
| `withheld[]` | spec AC-04, AC-08, AC-14b | medium |
| `downloadId`, download `files[]` → `state`, `receivedBytes`, `reason` | data-model.md → download, partial_file | high |
| download `state`: `none`, `running`, `stopped`, `finished` | data-model.md → Derived values; `endedAt` | medium |
| `completed[].checksum`, `compare` → `checksum` | data-model.md → checked_file `checksum` | high |
| `test offer` → `items[]` `model`, `studioModelId` | data-model.md → consent item of kind `test` | high |
| `items[].reason` → `test_image_gone` | data-model.md → Derived values, Open points | medium |
| `videoSeconds` | sad.md §6 → Rules behind tests | medium |
| `testId`, test `state`, `startedAt`, `cause`, `result.path` | data-model.md → test, confirmation `result` | high |
| `waitingLimitReached`, `elapsedSeconds` | data-model.md → `waitFrom`, `startedAt` | medium |
| `result.file` | derived: the full path, so that the agent can show the file | medium |
| `test status` → `engine`, `nextTest` | sad.md §6 critical flow 2 and "Test the image, then the video" | medium |
| `finish.deletion` → `project`, `contents` | data-model.md → test_project, consent item `contents` | high |
| `contents[].name` | spec AC-20: "names exactly what would be lost" | medium |
| `remains` | sad.md §6 → Rules behind the record and the test project | low |
| `nextSkill` | spec AC-14, AC-18 | medium |
| `test-project` → `id`, `createdAt`, `name`, `requestedAt` | data-model.md → test_project | high |

The **low** row depends on where the studio and the engine keep copies. Confirm it in `implement`.

## Section B — drift checklist

| # | Point | Result |
|---|---|---|
| 1 | Command ↔ data model (core) | ✓ Every command reads or writes the setup record or the source list. `compare` writes `files` |
| 2 | Error code ↔ repo definition (core) | ✓ No error registry found: today's errors are plain text. The codes are this contract's proposal, with names and exit codes as in the sibling contract. Run `--reconcile` once the code defines them |
| 3 | Validation ↔ constraint (core) | ✓ States, reasons, kinds, and checksum values match the model |
| 4 | Contract ↔ sequences (supporting) | ✗ Every §6 branch has a result or a code, but one command and some refusals have no branch. See findings 1 to 4 |

### Coverage

- Checked by script: all 23 criteria are referenced, all 28 error codes in the text are in the code table and the reverse, and all JSON examples parse.
- AC-16 is met by absence: no command changes a setting.
- AC-18 is met partly by the start skill's wording. The tool only gives the facts.
- `download stop` has no criterion of its own. It comes from ADR-0002 and serves AC-10 and AC-15.

## Findings

| # | Finding | Resolution (neskor, 2026-12-28) |
|---|---|---|
| 1 | §6 compares checksums inside the start of a test, but §8 says that commands return quickly, and a file of 30 GB can take minutes | Separate command `compare`; `test start` refuses with `file.not_compared`. See OQ-1 |
| 2 | No source says how to set a damaged setup record aside (open point of the data model) | No command. The agent renames the file after the director agrees, and keeps it |
| 3 | §6 has no branch for: a damaged or locked record, an outdated offer, stopping a download, deleting the project during a test, and a new image test when the test image is gone | Saved as an open question. The rules are in the data model or in this contract. See OQ-2 |
| 4 | `sad.md` gives "Answer about the director's films" to `progress.cjs`, which would read the studio's projects. That script does not reach the studio | `progress.cjs test-project` gives the identity, and the guide skill compares it with the studio's list. Decided in this stage, to be confirmed in review. See OQ-3 |

## Decisions made here

These go beyond the sources and should be confirmed in review.

| Topic | Decision |
|---|---|
| Subcommands | `download` and `test` are split, because §5 gives each several actions. `list` and `offer` create the stored offers |
| Failed downloads and tests | The status commands end with 0, because the state is the answer |
| `starting` left behind (open point of the data model) | The start has 90 seconds. After 120 seconds the test becomes `unknown` |
| Test image gone before the video (open point of the data model) | A new image test is offered first. The agent says beforehand that a failure removes the image confirmation |
| Lost connection to the engine | The studio reports it as a failure even when the job may have been sent (read in `comfy_image.py` and `comfy_video.py`). The tool treats it as unknown |
| Unfinished video files after a failed image test | `download start` does not continue them. This is the stricter reading of AC-14b |
| Test project ID without a creation date | A journal is refused, because the project cannot be told apart |

## Open questions

| # | Question | Owner | Due |
|---|---|---|---|
| OQ-1 | **Resolved 2026-12-29 in `sad.md` §5 and §6.** Add `compare` to the §5 command table, and move the checksum comparison before the start of a test in §6 | `design`, `sequences` (neskor) | before the contract is finalized |
| OQ-2 | Add the missing branches of finding 3 to §6 | `sequences` (neskor) | before the contract is finalized |
| OQ-3 | **Resolved 2026-12-29 in `sad.md` §6.** Correct "Answer about the director's films": the guide skill, not `progress.cjs`, reads the studio's projects | `sequences` (neskor) | before the contract is finalized |
| OQ-4 | Add `test-project` and `project.is_setup_test` to the sibling's command contract, so that its new journal commands and `studio.cjs` also refuse the test project | sibling `api` (neskor) | before the contract is finalized |
