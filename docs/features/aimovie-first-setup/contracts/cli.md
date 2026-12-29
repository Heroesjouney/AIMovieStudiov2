---
status: Draft
owner: "neskor"
reviewers: ["Tech Lead", "Security Lead"]
updated_at: "2026-12-28"
feature_size: "S"
version: "1.0.0"
---

# Command contract — aimovie-first-setup

An agent runs these commands for the director. They lead from an unchecked computer to one proven test image and one test video, and refuse any download, test, or deletion without recorded consent.

This contract is derived from [data-model.md](../data-model.md), [sad.md](../sad.md) §5 and §6, and [spec.md](../spec.md) §5. Field origins and drift findings are in [api-sync-report.md](./api-sync-report.md). Types and constraints of stored fields are defined in the data model and only named here.

| Script | Role | Called by |
|---|---|---|
| `aimovie-start/scripts/setup.cjs` | All setup commands | Agent |
| `aimovie-start/scripts/download.cjs` | Background download process | `setup.cjs` only |
| `aimovie-guide/scripts/progress.cjs` | One new command and one new refusal, see §8 | Agent |

There are no published events. The agent asks for the state of a download or test, so there is no `events.md`.

## 1. Shared rules

These follow the sibling [command contract](../../aimovie-skills-polish/contracts/cli.md) §1, so an agent handles both tools the same way.

### Input

- `answer` and `consent` read one JSON object from stdin. All other commands take only the options listed here.
- An unknown command, option, or field, or a missing one, gives `input.invalid`.
- `words` are the director's own wording, passed as data and never empty. Text from a model page, the studio, or the engine is never used as `words`.

### Output

| Stream | Content |
|---|---|
| stdout | The result as JSON, only when the exit code is 0 |
| stderr | Warnings and progress while running. On a non-zero exit code, the **last line** is the error object on one line |

Fields use camelCase. Sizes are in bytes. Times are ISO 8601 UTC. A value that could not be read is `null`, never a guess.

### Exit codes

| Code | Meaning | What the agent does |
|---|---|---|
| 0 | The command finished. A download or test may still be running, or may have failed: see `state` | Continue |
| 1 | Error or known failure | Explain. A new test needs new consent |
| 2 | Refused by a rule. The requested action did not happen | Do what `details` asks, usually tell or ask the director |
| 3 | The outcome is not known | Do not repeat. Tell the director |

### Error object

```json
{"code":"module.error_name","message":"Plain English sentence","details":{}}
```

`code` is stable. `message` may change. Keys, tokens, account names, and addresses with parameters never appear in any output. For the engine's access token, the tool reports only whether one is set.

### Reaching the studio and the engine

- The tool talks to the studio only on this computer (port 8001). Outside the test project it only reads.
- The engine address comes from the studio's settings and is read again by every command that depends on it.
- Each read has a time limit of 10 seconds, so the whole `check` ends within 60 seconds even if a program accepts the connection and never answers.

## 2. Commands

| Command | Purpose | Writes the record | Criteria |
|---|---|---|---|
| `status` | What to say when the studio is opened | Only to remove a confirmation | AC-01, AC-01b, AC-02, AC-17 |
| `check [--model M]` | Report on this computer and the next step | Yes | AC-03 to AC-06, AC-10b, AC-15, AC-16 |
| `answer` | Save what the director said | Yes | AC-01b, AC-02, AC-05, AC-06, AC-11, AC-17 |
| `consent` | Save agreement to one exact offer | Yes | AC-04, AC-07, AC-11, AC-13, AC-15, AC-20 |
| `download list [--model M]` | Prepare the exact list and offer it | Yes | AC-04, AC-07, AC-08, AC-09, AC-10b, AC-14b |
| `download start` | Start or continue the agreed download | Yes | AC-07 to AC-10b, AC-12, AC-15 |
| `download status` | Progress and result | No | AC-10 |
| `download stop` | Stop and keep what was received | Yes | AC-10, AC-15 |
| `compare [--model M]` | Compare checksums of files already in place | Yes | AC-08, AC-10, AC-10b |
| `test offer [--model M]` | Name the next test or tests and offer them | Yes | AC-04, AC-11, AC-12, AC-14b |
| `test start` | Start the next agreed test | Yes | AC-11, AC-12, AC-14b |
| `test status` | Progress; collects and confirms the result | Yes | AC-11, AC-13, AC-14 |
| `test wait` | Keep waiting for another 30 minutes | Yes | AC-13 |
| `test cancel` | Stop this test only | Yes | AC-13 |
| `finish` | Final report, deletion offer, next skill | Yes | AC-14, AC-14b, AC-18, AC-20 |
| `remove-test-project` | Delete the agreed test project | Yes | AC-20 |

`M` is `image` or `video`. No command changes a studio setting, key, model, or workflow (AC-16).

Every command can fail with `input.invalid`, `record.damaged`, `record.locked`, and `setup.failed`. Commands that read the source list can fail with `sources.invalid`, and those that need the studio with `studio.unavailable`, `studio.unexpected_service`, or `studio.request_failed`. The sections below list only the others.

## 3. Opening the studio

### `status`

Needs neither the studio nor the engine. It compares confirmed files and the engine folder with the disk, without reading whole files.

```json
{
  "ask": "recheck",
  "complete": false,
  "models": {
    "image": {"confirmed": true, "confirmedAt": "2026-12-28T18:00:00.000Z"},
    "video": {"confirmed": false, "removal": {"at": "2026-12-28T19:00:00.000Z", "reason": "file_missing", "detail": "example-video.safetensors"}}
  },
  "changed": ["video"],
  "download": "none",
  "test": "none"
}
```

| `ask` | When | What the agent does |
|---|---|---|
| `first_launch` | Setup was never started and there is no choice to just launch | Asks one question **before** opening the studio: set up or just launch. Says that the check downloads nothing |
| `continue` | Setup is unfinished and continuing was not declined | Opens the studio, says what is confirmed, offers to continue |
| `recheck` | Setup was completed, and a part listed in `changed` has changed since | Opens the studio, names the change, offers to check only that part |
| `null` | Anything else | Opens the studio without an offer |

- `changed` holds only parts whose recheck was not declined. `download` and `test` hold the current state, see §5 and §6.
- If the director does not answer, nothing is saved and the same question returns at the next launch.
- `record.damaged` does not stop the studio from opening. See §9.

### `answer`

Input is exactly one of these. Output is `{"saved": true}`.

| Input | Meaning | Effect |
|---|---|---|
| `{"answer": "just_launch", "words"}` | Only launch the studio, or work only with cloud services | No more offers until the director asks for setup |
| `{"answer": "decline_continue", "words"}` | Do not continue unfinished setup | The reminder stops |
| `{"answer": "decline_recheck", "model", "words"}` | Do not check the changed part | The reminder stops for this change. A later change is offered again |
| `{"answer": "engine_installed", "value": true, "words"}` | Whether the engine is installed | `false` makes the engine missing and removes both confirmations |
| `{"answer": "video_plays", "value": true, "words"}` | Whether the test video plays | `true` confirms the video model, `false` fails the test |

| Code | When |
|---|---|
| `answer.not_asked` | `engine_installed` while the engine folder is known; `video_plays` while no test awaits the director; `decline_recheck` for a model without a change |

A "no" to one step, such as a download, is a pause and is not saved.

## 4. Checking the computer

### `check [--model M]`

Marks setup as started and clears an earlier choice to just launch and earlier refusals. Downloads nothing. With `--model`, only that model is reported.

```json
{
  "scope": "local",
  "engine": {"state": "running", "folder": "/Applications/Example/ComfyUI", "askInstalled": false},
  "models": {
    "image": {
      "verdict": "fits", "reason": null,
      "memory": {"needed": 8000000000, "available": 32000000000},
      "confirmed": false, "ready": false,
      "nodes": [],
      "files": [
        {"name": "example-image.safetensors", "purpose": "Draws the image", "state": "missing", "size": 12000000, "blocked": null}
      ]
    },
    "video": {
      "verdict": "not_proven", "reason": "need_not_established",
      "memory": {"needed": null, "available": 32000000000},
      "confirmed": false, "ready": false,
      "nodes": [{"type": "ExampleNode", "state": "missing", "purpose": "Loads the video model", "instructions": "https://example.test/install"}],
      "files": []
    }
  },
  "volumes": [{"path": "/", "free": 90000000000}],
  "settings": [],
  "restartNeeded": false,
  "hasProject": true,
  "nextStep": "attention",
  "continueWith": "image"
}
```

| Field | Values and meaning |
|---|---|
| `scope` | `local`, `remote`, or `unconfirmed`. For the last two, `scopeReasons` lists the failed facts: `address`, `marked_remote`, `program`. The agent says that setup covers only local generation. No download or test is offered |
| `engine.state` | `running`; `not_responding`; `missing` (its known folder is gone, or the director said it is not installed). A missing engine comes with `purpose` and `instructions` |
| `engine.askInstalled` | `true` when the engine is silent and its folder is unknown. The agent asks, then sends `engine_installed` |
| `verdict` | `fits`, `does_not_fit`, `not_proven` |
| `reason` | `null` when it fits, otherwise `memory_too_small`, `need_not_established`, `memory_unknown`, or `apple_computer` (video only) |
| `nodes` | Only nodes that are `missing` or `not_checked`. Nothing is installed |
| `files[].state` | See below |
| `files[].blocked` | `null`, `no_entry`, `account`, or `terms`. The director must put this file in place |
| `ready` | All files are verified and all nodes are present |
| `volumes` | Free space on each disk that holds a model folder |
| `settings` | Settings the director would have to change: `{name, current, needed, where}`. The tool never changes them. The models folder is listed when no model folder is known, or when a `not_seen` file lies in the configured folder and the running engine has its own; `needed` is then the engine's folder. `hasProject: false` means that the settings panel cannot be opened until the director creates a project |
| `restartNeeded` | The studio's settings are newer than its running server part. The agent warns of a short pause and restarts it |

A studio server in Docker reaches the engine on this computer only as `host.docker.internal`; a loopback address names the container itself. For such an address, `scope` is `unconfirmed` with `scopeReasons: ["address"]`, `settings` holds the current address and `http://host.docker.internal:<same port>`, `askInstalled` is `false`, and `nextStep` is `setting`. Downloads and tests give `engine.not_local`.

| File state | Meaning |
|---|---|
| `installed` | Verified. `checksum` says `match`, or `not_published` when only the size was checked |
| `not_compared` | In place with the right size, but the checksum was not compared yet. Run `compare` |
| `not_seen` | In place with the right size, but the engine that answers does not list it. `path` says where it lies. Named before `not_compared` |
| `mismatch` | In place but different from the approved source list. It stays untouched, and the director can move it |
| `partial` | Setup's own unfinished or damaged download |
| `missing` | An engine that answers does not have it |
| `not_checked` | Not found while the engine is silent, or in place (`path`) while the answering engine did not return its file list. It is not called missing |

`nextStep` is the first unconfirmed step, the same rule for a first check and for continuing later (AC-15):

| `nextStep` | The agent continues with |
|---|---|
| `setting` | The old value, the new value, and where to change it, or a restart of the server part |
| `attention` | The engine, node, or file that needs the director. If the other model can continue, `continueWith` names it |
| `compare` | `compare` |
| `download_resume` | `download start`, without new consent |
| `download_list` | `download list` |
| `test` | `test offer` |
| `finish` | `finish` |
| `stop` | Nothing local can be set up here, see `scope` |

When a verdict is not `fits`, the agent first names the model and the reason, says that success is not guaranteed, and asks whether to try (AC-04). The tool then offers only the image model until a test image is confirmed.

## 5. Consent and downloads

### `consent`

Input: `{"offerId": "offer-<uuid>", "words": "..."}`. The offer comes from `download list`, `test offer`, or `finish`. The director agrees to everything in it; for less, the agent makes a new offer with `--model`.

Output: `{"consentId": "consent-<uuid>", "kind": "download"}`. `kind` is `download`, `test`, or `deletion`.

| Code | When |
|---|---|
| `consent.offer_changed` | The offer was replaced, was already accepted, or does not exist. Show the current offer and ask again |

The tool cannot check that the director really agreed. Saving it truthfully is the agent's duty.

### `download list [--model M]`

```json
{
  "offerId": "offer-00000000-0000-4000-8000-000000000001",
  "items": [
    {
      "name": "example-image.safetensors", "purpose": "Draws the image", "model": "image",
      "size": 12000000,
      "source": "https://models.example.test/example/resolve/0123abc/example-image.safetensors",
      "destination": "/Applications/Example/ComfyUI/models/unet/example-image.safetensors",
      "license": {"name": "Example License", "url": "https://example.test/license"},
      "checksumPublished": true
    }
  ],
  "totalSize": 12000000,
  "volumes": [{"path": "/", "free": 90000000000, "needed": 13200000, "missing": 0}],
  "withheld": [{"model": "video", "reason": "image_first", "files": []}],
  "consentCovers": false
}
```

- `needed` is the size of the listed files plus the 10% reserve, less what partial files already hold.
- `offerId` is `null` when nothing can be offered: there are no `items`, or `volumes[].missing` is above 0. The agent then says how much space is missing. Nothing is deleted to make room (AC-09).
- `consentCovers: true` means that an earlier consent still covers these unfinished files. No offer is made, and `download start` continues.
- `withheld` names each model whose files are not offered:

| `withheld[].reason` | Meaning |
|---|---|
| `blocked_file` | A file has no approved entry, or needs an account or acceptance of terms. `files` holds the name and `blocked` value. No substitute is offered |
| `not_compared` | The director put a blocked file in place. Run `compare` first |
| `mismatch` | A file in place differs from its entry |
| `not_seen` | A file is in place where the engine does not look. It is not downloaded a second time. `check` names its path |
| `image_first` | The video files wait for a confirmed test image |

| Code | When |
|---|---|
| `engine.not_local`, `engine.not_responding`, `engine.missing` | No list is prepared |
| `download.destination_unknown` | The engine does not say where a model folder is |

### `download start`

Starts the background process, or continues unfinished files from the last saved byte. Complete files are not downloaded again. Output is the same as `download status`. If a download is already running, its state is returned and no second process starts.

| Code | `details` |
|---|---|
| `consent.required` | `reasons`: `none_recorded`, `used_up`, or `changed` with the file and the changed `size`, `source`, or `destination`. Run `download list` |
| `download.not_enough_space` | `volumes` as above |
| `download.file_blocked` | `files` with their `blocked` value |
| `file.mismatch` | `files`. They stay untouched |
| `model.not_ready` | `files` that are in place but not seen by the engine. `check` names their paths |
| `model.image_first` | The video files are agreed, but the test image is not confirmed and an earlier verdict or image failure holds them back |
| `engine.not_local`, `engine.not_responding`, `engine.missing` | As for `download list` |
| `download.destination_unknown` | As for `download list` |
| `download.start_failed` | The process did not report itself within 10 seconds. `details.log` |

### `download status`

```json
{
  "state": "running",
  "downloadId": "download-00000000-0000-4000-8000-000000000002",
  "receivedBytes": 6000000,
  "totalSize": 12000000,
  "files": [{"name": "example-image.safetensors", "state": "downloading", "receivedBytes": 6000000, "size": 12000000}],
  "completed": []
}
```

| `state` | Meaning |
|---|---|
| `none` | There is no download |
| `running` | The process is alive. The agent reports progress at least every 60 seconds |
| `stopped` | It ended with unfinished files. `download start` continues without new consent |
| `finished` | Every agreed file is verified |

- `files[].state` is `waiting`, `downloading`, `verifying`, `interrupted`, or `damaged`. The last two have a `reason`: `connection_lost`, `stopped`, `process_died`, `no_space`, `size_mismatch`, `checksum_mismatch`, `name_taken`, `source_refused`, or `host_not_allowed`. Such a file is not installed.
- An interrupted file continues, a damaged one starts from zero.
- `completed` lists verified files with `checksum`: `match` or `not_published`. For the latter, the agent says that only the size was checked.
- A failed file does not make this command fail: the exit code is 0.

### `download stop`

Ends the process and keeps partial files. Output as for `download status`. Without a running download, it changes nothing.

### Background process (`download.cjs`)

`setup.cjs` starts it with the download ID. An agent never starts it. It accepts nothing else, and before each file it checks consent, the source list, the free space, and that every address uses HTTPS and an allowed host. It writes its log to the skill's `runtime` folder.

### `compare [--model M]`

Reads files that are in place and not yet compared, and saves each result as soon as it is known. It needs no consent, because it only reads. A file of 30 GB can take minutes, so this is a separate command: `test start` never does it silently. Progress goes to stderr at least every 10 seconds. An agent with a short command limit runs it in the background. If it is interrupted, finished files keep their result.

Output: `{"files": [{"name": "example-image.safetensors", "checksum": "match"}]}`. `checksum` is `match`, `mismatch`, or `not_published`. A mismatch is a result, not an error: the exit code is 0, and the file stays untouched.

## 6. Tests

### `test offer [--model M]`

```json
{
  "offerId": "offer-00000000-0000-4000-8000-000000000003",
  "items": [{"model": "image", "studioModelId": "z_image", "reason": "not_confirmed"}],
  "videoSeconds": 4,
  "withheld": [{"model": "video", "reason": "image_first"}]
}
```

- Both tests are offered together only when both verdicts are `fits` and both models are ready. Otherwise the video is offered after the image is confirmed.
- `items[].reason` is `not_confirmed`, or `test_image_gone`: images are confirmed, but the test image that the video needs was deleted or changed. A new image test comes first. If it fails, images are no longer confirmed, and the agent says so before asking.
- `withheld[].reason` is `image_first` or `not_ready`.
- `offerId` is `null` when nothing is left to test.

| Code | When |
|---|---|
| `model.not_ready` | No model can be tested. `details.files`, `details.nodes` |
| `file.not_compared` | Run `compare` first. `details.files` |
| `file.mismatch` | `details.files` |
| `engine.not_local`, `engine.not_responding`, `engine.missing`, `engine.restart_needed` | See §7 |
| `test.in_progress` | A test is not finished yet |

### `test start`

Starts the next unused test of the agreed offer: first the image, then, on a second call after it succeeded, the video. The video uses the test image as its first and last frame. Everything that `test offer` checks is checked again.

The consent is marked as used before the studio is called, so one agreement never starts two generations. The whole start has a limit of 90 seconds.

Output:

```json
{
  "testId": "test-00000000-0000-4000-8000-000000000004",
  "model": "image",
  "studioModelId": "z_image",
  "state": "running",
  "startedAt": "2026-12-28T18:00:00.000Z",
  "project": {"id": "setup_test", "name": "Setup test"}
}
```

| Code | Exit | When |
|---|---|---|
| `consent.required` | 2 | `reasons`: `none_recorded`, `used_up`, or `changed` |
| `model.image_first` | 2 | The video is agreed, but the image test of the same consent did not succeed |
| `test.failed` | 1 | The engine or studio refused the job. `details.cause`, or `null` when it is not known |
| `test.unknown_result` | 3 | The answer was lost, or it held no engine job identity. It is never sent again without new consent |
| Codes of `test offer` | 2 | As above |

The studio also reports a connection lost after sending as "Failed to connect". That does not prove that the engine has no job, so the tool treats it as `test.unknown_result`.

### `test status`

Reads the engine's own record of this job. When the job has finished, it collects the result into the test project, checks that it opens, and confirms the model.

```json
{
  "testId": "test-00000000-0000-4000-8000-000000000004",
  "model": "image",
  "state": "succeeded",
  "engine": "responding",
  "elapsedSeconds": 95,
  "waitingLimitReached": false,
  "cause": null,
  "result": {"path": "/assets/generated/example.png", "file": "/Users/test-user/studio/backend/assets/generated/example.png"},
  "nextTest": "video"
}
```

| `state` | Meaning and next step |
|---|---|
| `none` | There was no test |
| `starting` | The start command has not finished. After 120 seconds it counts as left behind and becomes `unknown` |
| `running` | The agent reports progress at least every 60 seconds. If `waitingLimitReached` is `true`, it asks whether to keep waiting |
| `awaiting_director` | The video exists, but the studio could not read a frame. The agent asks whether it plays, then sends `video_plays` |
| `succeeded` | The model is confirmed. The agent shows the result; for a video, it says that little movement is expected |
| `failed` | Not confirmed. `cause` is `null` when it is not known, and the agent says so |
| `stopped` | The director stopped it. Not confirmed |
| `unknown` | The outcome is not known. Earlier confirmations stay |

- `engine` is `responding` or `not_responding`. A silent engine leaves the test `running`.
- If the engine has finished but the studio still calls the job unfinished in three reads, the test is `failed`: the studio found no usable result. A studio error or no answer proves nothing, so the test stays `running`.
- If the studio restarted, or the engine answers but no longer knows the job, the test is `failed` with that cause.
- `nextTest` is `video` when the same consent already covers the video; the agent then calls `test start`. Otherwise it is `null`, and `check` names the next step.
- The exit code is 0 for every state: the state is the answer.

### `test wait` and `test cancel`

`test wait` starts a new 30-minute period. `test cancel` removes a waiting job from the engine's queue, or stops a running one only after reading again that it is this job. Other work there is not touched. Both return the output of `test status`. If the job finished just before the cancellation, the real result is returned. If the engine has finished but the studio cannot hand over the result, `test cancel` tries to collect it once more and otherwise records `stopped`, because nothing is left to cancel.

| Code | When |
|---|---|
| `test.not_running` | There is nothing to wait for or cancel |
| `engine.not_responding` | `test cancel` only. The test stays `running` |

The tool never stops a test by itself.

## 7. Finishing

### `finish`

```json
{
  "complete": false,
  "models": {"image": {"confirmed": true}, "video": {"confirmed": false, "reason": "test_failed"}},
  "deletion": {
    "offerId": "offer-00000000-0000-4000-8000-000000000005",
    "project": {"id": "setup_test", "name": "Setup test"},
    "contents": [{"type": "take", "id": "take-1", "name": "Test video"}],
    "remains": ["The test image in the studio's shared folder", "The engine's own copies"]
  },
  "nextSkill": {"propose": "aimovie-guide", "alternative": "aimovie-tutor", "unavailable": ["video"]}
}
```

- `deletion` is `null` when there is no test project or it is empty. If the studio does not answer, `deletion` is `null` and `deletionReason` is `studio_unavailable`. If the studio answers, but the contents of the project cannot be listed safely, the reason is `contents_unreadable` and no deletion is offered. The rest of the report is still given.
- `contents` lists everything in the project, including anything the director added.
- `unavailable` holds `video`, or `image` and `video`. The agent then says which stages are not available yet and still proposes planning.
- The agent explains what the planning skill does and what to bring. It starts neither skill until the director chooses.

| Code | When |
|---|---|
| `test.in_progress` | A test is not finished yet |

### `remove-test-project`

Compares the project's ID, creation date, and contents with the consent, then deletes it. Output: `{"deleted": true, "remains": []}`. Confirmations stay. If the project is already gone, the output is `{"deleted": false, "alreadyGone": true}` and its identity is cleared. If the director declines, no command is needed.

| Code | When |
|---|---|
| `consent.required` | No unused consent names this project |
| `project.changed` | The contents differ from what the director was told. Nothing is deleted. Run `finish` for a new offer |
| `test.in_progress` | A test still uses the project |

### Engine refusals

Used by `download list`, `download start`, `test offer`, and `test start`:

| Code | `details` and next action |
|---|---|
| `engine.not_local` | `facts`: `address`, `marked_remote`, `program`, or, for tests only, `studio_start`: the start time of the studio's server part could not be read. Explain, leave the setting as it is (AC-12) |
| `engine.restart_needed` | Tests only. The studio may still use an older address. Warn, restart its server part, repeat |
| `engine.not_responding` | Not missing. Ask the director to start it, or start it with the start skill |
| `engine.missing` | `purpose`, `instructions`. Nothing is installed |

## 8. The guide skill (`progress.cjs`)

| Change | Contract | Criteria |
|---|---|---|
| New command `test-project` | Output: `{"testProject": {"id", "createdAt", "name", "requestedAt"}}`, or `{"testProject": null}`. Only reads | AC-19 |
| New refusal | Any command that would create a journal for the test project, or link one to it, gives `project.is_setup_test` (exit 2) | AC-19 |

- When the guide lists films from the studio, it leaves out the project whose ID **and** creation date match. A project with only the same name or ID is a film.
- If `id` is `null`, the creation was interrupted. The guide leaves out an empty project with this `name` created after `requestedAt`.
- If a journal is requested with the test project's ID and no creation date, it is refused too, with `details.missing: "createdAt"`.
- If the setup record is damaged, `test-project` gives `record.damaged`. Other commands print a warning and work as before.
- `list` and `read` keep their output.

## 9. Common sequences

| Situation | Commands |
|---|---|
| First launch, "set up" | `status` → question → open the studio → `check` |
| First launch, "just launch" | `status` → question → `answer` → open the studio |
| Download | `download list` → director agrees → `consent` → `download start` → `download status` until it ends |
| Continue after an interruption | `check` → `download start` |
| Director put a blocked file in place | `check` → `compare` → `download list` |
| Image, then video | `test offer` → director agrees → `consent` → `test start` → `test status` → `test start` or a new `test offer` |
| New attempt after a failure | `test offer` → director agrees → `consent` → `test start` |
| End | `finish` → next skill; if deletion is agreed, `consent` → `remove-test-project` |
| Damaged record | Tell the director that confirmations and consents will be lost, but no model files. If they agree, rename the file named in `details.file` and keep it, then `check` |

After a damaged record is set aside, an existing test project looks like a film. The agent warns about it.

## 10. Error codes

| Code | Exit | Meaning |
|---|---|---|
| `input.invalid` | 1 | Wrong command, option, or field |
| `record.damaged` | 1 | The setup record cannot be read. It is never repaired or replaced silently. `details.file` |
| `record.locked` | 1 | Another process kept writing for more than 5 seconds. `details.lock`, `details.pid` |
| `setup.failed` | 1 | An unexpected error, such as a progress folder that cannot be written |
| `sources.invalid` | 1 | The approved source list cannot be read |
| `studio.unavailable` | 1 | The studio does not respond |
| `studio.unexpected_service` | 2 | Another program answers on the studio's port |
| `studio.request_failed` | 1 | The studio refused a request. `details.status` |
| `engine.not_local` | 2 | A local run is not confirmed |
| `engine.restart_needed` | 2 | The studio's server part must restart first |
| `engine.not_responding` | 2 | The engine is silent |
| `engine.missing` | 2 | The engine is not installed or its folder is gone |
| `answer.not_asked` | 2 | The answer fits no open question |
| `consent.offer_changed` | 2 | The offer is no longer current |
| `consent.required` | 2 | No matching, unused consent |
| `download.not_enough_space` | 2 | Too little free space |
| `download.file_blocked` | 2 | A file may not be downloaded from its source |
| `download.destination_unknown` | 2 | The model folder is not known |
| `download.start_failed` | 1 | The background process did not start |
| `file.mismatch` | 2 | A file in place differs from the approved source list |
| `file.not_compared` | 2 | A checksum must be compared first |
| `model.not_ready` | 2 | Files or nodes are missing, or the engine does not see a file |
| `model.image_first` | 2 | The video waits for a confirmed test image |
| `test.in_progress` | 2 | Another test is not finished |
| `test.not_running` | 2 | There is no unfinished test |
| `test.failed` | 1 | Known failure at the start |
| `test.unknown_result` | 3 | The outcome is not known |
| `project.changed` | 2 | The test project differs from what was agreed |
| `project.is_setup_test` | 2 | The test project cannot have a film journal |

## 11. Compatibility

- `setup.cjs` and `download.cjs` are new. Nothing depends on them yet except the skills changed in the same pull request.
- `progress.cjs` gains one command and one refusal; its existing output stays. Its other errors are still plain text until the sibling feature changes them.
