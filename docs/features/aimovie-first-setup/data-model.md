---
status: Draft
owner: "neskor"
reviewers: ["Tech Lead", "Security Lead"]
updated_at: "2026-12-29"
feature_size: "S"
---

# Data model — aimovie-first-setup

There is no database, so this feature has **no SQL migrations**. It adds two JSON files:

- **Setup record:** `AIMovieProgress/setup.json`, local and ignored by git ([ADR-0003](./adr/0003-keep-setup-record-beside-film-journals.md)). It holds what happened on this computer.
- **Approved source list:** `.agents/skills/aimovie-start/references/sources.json`, kept in git and changed only by review. It holds what may be downloaded.

Entities below are objects inside these files, and types are JSON types.

## ER diagram

```mermaid
erDiagram
    SETUP_RECORD ||--o| CHOICE : "just launch"
    SETUP_RECORD ||--o{ REFUSAL : keeps
    SETUP_RECORD ||--o| ENGINE : "knows"
    SETUP_RECORD ||--|{ MODEL_STATE : "image and video"
    SETUP_RECORD ||--o{ CHECKED_FILE : compared
    SETUP_RECORD ||--o{ OFFER : "awaits consent"
    SETUP_RECORD ||--o{ CONSENT : records
    SETUP_RECORD ||--o| DOWNLOAD : "current"
    SETUP_RECORD ||--o| TEST_PROJECT : owns
    MODEL_STATE ||--o| CONFIRMATION : "proven by"
    MODEL_STATE ||--o| TEST : "latest attempt"
    CONSENT ||--|{ CONSENT_ITEM : names
    CONSENT ||--o{ TEST : permits
    CONSENT ||--o{ DOWNLOAD : permits
    DOWNLOAD ||--|{ PARTIAL_FILE : fetches
    SOURCE_LIST ||--|{ SOURCE_MODEL : lists
    SOURCE_MODEL ||--|{ SOURCE_FILE : needs
    SOURCE_MODEL ||--o| MODEL_STATE : describes
    SOURCE_FILE ||--o| CHECKED_FILE : "compared with"

    SETUP_RECORD {
        string createdAt
        string updatedAt
        string startedAt
        string completedAt
    }
    CHOICE {
        string at
        string words
    }
    REFUSAL {
        string kind
        string model FK
        string at
        string words
    }
    ENGINE {
        string folder
        object installed
    }
    MODEL_STATE {
        string id PK
        object removal
    }
    CONFIRMATION {
        string at
        string studioModelId
        string provenBy
        object result
    }
    TEST {
        string id PK
        string consentId FK
        string state
        string studioJobId
        string engineJobId
        string waitFrom
    }
    CHECKED_FILE {
        string name PK
        string path
        number size
        string modifiedAt
        string checksum
    }
    OFFER {
        string id PK
        string kind
        array items
        string at
    }
    CONSENT {
        string id PK
        string kind
        string words
        string at
    }
    CONSENT_ITEM {
        string name
        string usedAt
    }
    DOWNLOAD {
        string id PK
        string consentId FK
        object process
        string endedAt
    }
    PARTIAL_FILE {
        string name PK
        string partialPath
        string state
        number receivedBytes
    }
    TEST_PROJECT {
        string id PK
        string createdAt PK
        string name
    }
    SOURCE_LIST {
        array hosts
    }
    SOURCE_MODEL {
        string id PK
        string studioModelId
        object memory
        array nodes
    }
    SOURCE_FILE {
        string name PK
        number size
        string sha256
        string folder
        object source
    }
```

## Entities: setup record

**Aggregate root:** the setup record owns everything in `setup.json`. All parts change together in one file replacement.

**Conventions**, as in `progress.cjs`: camelCase fields; ISO 8601 UTC times ending in `At` or named `at`; lower-case values with underscores; IDs from `randomUUID()`. "Words" are the director's own wording. A part that does not apply is absent.

### `setup_record`

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `createdAt`, `updatedAt` | string | required | |
| `startedAt` | string | optional | Set by the first `check`. Its presence means setup was started |
| `completedAt` | string | optional | Set when both models are first confirmed. It stays when a confirmation is later removed, which separates "a confirmed part changed" (AC-17) from "setup is unfinished" (AC-01b) |
| `launchChoice` | choice | optional | The director chose to just launch the studio |
| `refusals` | array of refusal | default `[]` | |
| `engine` | engine | optional | |
| `models` | object with keys `image` and `video` | required, exactly these two | |
| `files` | array of checked file | default `[]`, unique `name` | |
| `offers` | array of offer | default `[]`, at most one per `kind` | |
| `consents` | array of consent | default `[]` | Kept after use, as evidence |
| `download` | download | optional | At most one |
| `testProject` | test project | optional | Removed after the project is deleted |

A missing file means a first launch. `check` clears `launchChoice` and `refusals`, because the director has asked for setup again.

### `choice` and `refusal`

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `at`, `words` | string | required, not empty | |
| `kind` | string | refusal only: `continue` or `recheck` | |
| `model` | string | required for `recheck` | `image` or `video` |
| `removedAt` | string | required for `recheck` | Equals `removal.at` of that model, so a later change is offered again |

An unanswered question is never stored.

### `engine`

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `folder` | string | optional, absolute path | Saved when the engine answers and is confirmed as running here |
| `installed` | object `{value, at, words}` | optional; `value` is `true` or `false` | The director's answer while the folder is unknown. Removed once `folder` is saved |

The engine address is not stored. Whether a run is local must be read again each time (AC-12).

### `model_state`

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `confirmation` | confirmation | optional | Present only while the model may be called ready |
| `removal` | object `{at, reason, detail}` | optional, never together with `confirmation` | `reason`: `file_missing`, `file_changed`, `engine_missing`, `engine_moved`, `test_failed`, `test_stopped`. `detail` names the file or folder |
| `test` | test | optional | Latest attempt only |

### `confirmation`

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `at` | string | required | |
| `studioModelId` | string | required | For example `z_image` or `ltx_video_2_3` |
| `testId` | string | required | The test that proved it |
| `provenBy` | string | `tool` or `director` | `director` when the studio could not extract a frame and the director said that the video plays |
| `result` | object `{path, sha256}` | required | The video test needs the image as its first and last frame. The file may be gone later; the confirmation stays |

A confirmation is removed in the **same write** that records any of these:

- one of the model's files is missing or differs from its `files` entry in path, size, or date;
- the engine folder is gone, the director says the engine is not installed, or the engine now runs from another folder (affects both models);
- a new test of the model failed or was stopped. A failed or stopped image test ends the video confirmation too, with the same reason and `image` as the detail.

A silent engine and a test with an unknown result remove nothing.

### `test`

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `id` | string | required, `test-<uuid>` | |
| `consentId` | string | required, must exist | |
| `state` | string | required | See below |
| `startedAt` | string | required | Written before the studio is called |
| `shotId`, `studioJobId` | string | set when known | |
| `engineJobId` | string | required for `running` | ComfyUI's `prompt_id`. The studio returns it only in the answer to the submission, so it is saved at once. Cancelling and reading the result depend on it |
| `takeId` | string | video only | |
| `waitFrom` | string | required for `running` | Start of the current 30-minute period. "Keep waiting" moves it to now |
| `cause` | string | optional, only for `failed` | Absent means that the cause is not known, and the agent says so |
| `endedAt` | string | required in a final state | |

| `state` | Meaning | Next |
|---|---|---|
| `starting` | Consent used, no answer from the studio yet | `running`, `failed`, `unknown` |
| `running` | The engine has the job | `awaiting_director`, `succeeded`, `failed`, `stopped` |
| `awaiting_director` | The video was made, but the studio could not extract a frame | `succeeded`, `failed` |
| `succeeded`, `failed`, `stopped`, `unknown` | Final | A new test with new consent |

- At most one test in the record is in a state that is not final.
- `starting` left behind by a command that ended becomes `unknown`. It is never submitted again.
- "Waiting limit reached" is not stored. It is computed from `waitFrom`.

### `checked_file`

One entry for each starter file whose size matched and whose checksum question is settled.

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `name` | string | required, unique; must exist in the source list | |
| `path` | string | required, absolute | |
| `size` | whole number | required | |
| `modifiedAt` | string | required | Read after the file gets its real name |
| `expectedSha256` | string or null | required | Value from the source list at the time. `null`: none is published |
| `checksum` | string | `match`, `mismatch`, `not_published` | A mismatch is stored too, so a file of many gigabytes is not read again at every check |
| `at` | string | required | |

- **Verified** means `match` or `not_published`. For `not_published` the report says that only the size was checked.
- The entry holds only while path, size, and date equal the disk, and `expectedSha256` equals the source list. Otherwise the file is compared again before a test.
- A file that is present without an entry is reported as "present, checksum not compared yet". It is not reported as installed.
- A `mismatch` file is never changed, whoever put it there.

### `offer`

Every command is a separate process, so the tool must store what it last offered to be able to refuse a consent to something else.

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `id` | string | required, `offer-<uuid>` | The `consent` command names it |
| `kind` | string | `download`, `test`, `deletion` | A new offer replaces the one of the same kind |
| `items` | array | at least 1 | Same shape as the consent items |
| `at` | string | required | |

### `consent` and `consent_item`

A consent is an accepted offer: `id` (`consent-<uuid>`), `kind`, `items`, `words` (required, not empty), and `at`. Accepting removes the offer.

| `kind` | Item fields | Allowed when | Used up |
|---|---|---|---|
| `download` | `name`, `size`, `source`, `destination`, `usedAt` | Every unfinished item still equals the source list and the current destination. One difference voids the whole consent | Per item, when the file is verified |
| `test` | `model`, `studioModelId`, `usedAt` | The item is unused, the model ID is the same, and the consent is newer than the latest attempt of the same model | Per item, before the submission, even if the test then fails |
| `deletion` | `projectId`, `createdAt`, `name`, `contents`, `usedAt` | Identity and contents equal what the director was told | Before the deletion |

- `source` is the full address with its fixed revision; `destination` is the absolute path of the final file.
- `usedAt` is absent until used and is never cleared. A complete file that later disappears needs new consent.
- If one consent names both tests, its video item is allowed only when the image test **of the same consent** succeeded. After a failed image, the video needs new consent.
- `contents` is an array of `{type, id, sha256}` for each scene, shot, asset, take, and file in the project. `sha256` covers a file's bytes, or the saved fields as JSON with sorted keys and without dates.

### `download` and `partial_file`

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `id` | string | required, `download-<uuid>` | New for each start. The process must present it, so a second process cannot take over |
| `consentId` | string | required, must exist | |
| `process` | object `{pid, startedAt}` | absent until the process reports itself | `startedAt` is the start time given by the operating system; with `pid` it recognises a process that died |
| `startedAt` | string | required | |
| `endedAt` | string | optional | |
| `files` | array of partial file | unique `name` | Unfinished files are carried over to the next download |
| `files[].name`, `partialPath` | string | required | Only a file listed here may be deleted or replaced by setup |
| `files[].source`, `size` | string, number | required | If either differs from the current item, the partial file starts again from zero |
| `files[].state` | string | `waiting`, `downloading`, `verifying`, `interrupted`, `damaged` | |
| `files[].receivedBytes` | whole number | 0 to `size` | For progress only. Resuming uses the real size on disk |
| `files[].reason` | string | for `interrupted` and `damaged` | `connection_lost`, `stopped`, `process_died`, `no_space`, `size_mismatch`, `checksum_mismatch`, `name_taken`, `source_refused`, `host_not_allowed` |

- A verified file leaves `files`, enters the root `files`, and uses up its consent item in one write.
- If the process dies between renaming the file and that write, the file is treated like one the director put in place: its size and checksum are compared, and nothing is downloaded again.
- A `damaged` file starts again from zero; an `interrupted` one continues.
- Progress is written at most every 5 seconds, plus on every change of state.

### `test_project`

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `name` | string | required | Says that this is a setup test |
| `requestedAt` | string | required | Written before the studio is asked to create the project |
| `id`, `createdAt` | string | set together after creation | `createdAt` is the studio's text unchanged; it has no time zone. Both must match, because the studio builds the ID from the name and can reuse it |

If creation was interrupted, `id` is absent. The next command looks for a project with this `name` that was created after `requestedAt` and is empty, and completes the entry. Without this, the guide would present the leftover project as a film (AC-19). If it finds none, it creates the project.

## Entities: approved source list

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `hosts` | array of string | at least 1 | Hosts allowed for a source and every redirect |
| `models[].id` | string | `image` or `video`, unique | |
| `models[].studioModelId`, `workflow` | string | required | `z_image` with `z_image.json`; `ltx_video_2_3` with `ltx_video_2_3_flf2v.json` |
| `models[].memory` | object `{bytes, note}` | required; `bytes` may be `null` | `null`: no need is established, so the verdict is "not proven" |
| `models[].nodes` | array of `{type, purpose, instructions}` | required, may be empty | Only for nodes that come from an add-on. The full list of node types is read from the workflow |
| `files[].name` | string | required, unique in the list, ends in `.safetensors` | The name in the workflow. The source may use another name |
| `files[].purpose` | string | required | Plain words for the director |
| `files[].size` | whole number | required, above 0 | Exact bytes |
| `files[].sha256` | string or null | required | `null` means "checked, none is published". An absent field means that the entry is incomplete |
| `files[].license` | object `{name, url}` | required | |
| `files[].access` | string | `open`, `account`, `terms` | Anything but `open` blocks the download (AC-08) |
| `files[].folder` | string | required | Model folder, such as `checkpoints`. The engine reports the real path |
| `files[].source` | object `{url, revision}` | required, HTTPS, host in `hosts` | Fixed to one published revision |
| `files[].checkedAt` | string | required | When a person last compared the entry with its source |

`files` belongs to its model. A model with an incomplete entry stays unavailable. The names expected today, taken from the two workflows and the README:

| Model | File | Folder |
|---|---|---|
| `image` | `z_image_turbo_bf16.safetensors` | `unet` |
| `image` | `qwen_3_4b.safetensors` | `clip` |
| `image` | `ae.safetensors` | `vae` |
| `video` | `ltx-2.3-22b-distilled-fp8.safetensors` | `checkpoints` |
| `video` | `gemma_3_12B_it_fp4_mixed.safetensors` | `text_encoders` |

Their sizes, checksums, licenses, and sources are in `.agents/skills/aimovie-start/references/sources.json`, the only place that holds them.

## Derived values

Computed on every read and never stored.

| Value | Rule |
|---|---|
| Ask the first-launch question | No `startedAt` and no `launchChoice` |
| Setup is complete | Both models have a `confirmation` |
| Offer to check a changed part | `completedAt` is set, and an unconfirmed model has a `removal` without a matching `recheck` refusal |
| Offer to continue | `startedAt` is set, `completedAt` is not, and there is no `continue` refusal |
| Verdict, nodes, memory, free space | Read again by `check` and `download`; an old value could be wrong |
| Download is running | `process` exists on this computer with the same start time and `endedAt` is absent |
| Image can serve the video test | The file at the image confirmation's `result.path` still has the same `sha256` |

`launchChoice` silences both offers. A later request for setup removes it.

## Write protection

- Only `setup.cjs` and `download.cjs` write the record. `progress.cjs` only reads `testProject`.
- Each write takes the lock `AIMovieProgress/.setup.lock`, reads the record again, changes it, checks it, and replaces the file. The film journals keep their own lock.
- A writer waits for the lock for up to 5 seconds. The background process writes often, so refusing at once, as `progress.cjs` does, would fail ordinary commands.
- Long work, such as downloading, comparing a checksum, or calling the studio, happens outside the lock.
- A damaged record is refused as a whole and never repaired or replaced silently. The studio still opens. `progress.cjs` then warns that it cannot recognise the test project, and still lists the films.
- The record never holds keys, tokens, account names, prompts, or film content. Text from the engine in `cause` is shortened and stripped of addresses with parameters.

## Indexes

There are no stored indexes. A command reads the whole file, which holds two models, five files, and a short list of consents. References are checked on every write.

| Lookup | Fields | Query it serves |
|---|---|---|
| Usable consent | `consents[].kind`, `items` | Before a download, test, or deletion (AC-07, AC-11, AC-20) |
| Offer being accepted | `offers[].id` | `consent` |
| Files of a model | source list, then `files[].name` | Readiness and removal of a confirmation (AC-11, AC-17) |
| Test project identity | `testProject.id`, `createdAt` | Guide skill and `progress.cjs` (AC-19) |

## Compatibility

- **Forward:** the record is new, so nothing is converted. Later parts are added as optional fields, and unknown fields are kept when saving.
- **Backward:** the current `progress.cjs` ignores `setup.json` and `.setup.lock` (checked on 2026-12-28). Removing the feature leaves one unused file.
- **Losing the record:** deleting `setup.json` costs the confirmations and consents, never the model files. The next check finds the files, compares them, and asks for new tests. An existing test project would then look like a film.

## Test fixtures

Builder functions in `tests/skills` create records and source lists. Names are invented, sample files are a few kilobytes, and sources use a local server and `example.test`.

| Fixture | Used for |
|---|---|
| No record, just-launch choice, started, declined, completed | AC-01, AC-01b, AC-02 |
| Completed record with a missing file, a changed file, a missing engine folder, and a silent engine | AC-06, AC-17 |
| Consents that match, are used up, or differ in one of file, size, source, destination | AC-07, AC-15 |
| Consent for both tests after a failed image | AC-11, AC-14b |
| Source list with an incomplete entry, an account-only file, and no checksum | AC-08, AC-10 |
| Partial files: interrupted, damaged, renamed but not recorded, and with a process that died | AC-10, AC-15 |
| File that setup did not download and that does not match | AC-10b |
| Tests in each state, including `starting` left behind | AC-13 |
| Test project: recorded, creation interrupted, and another project with the same name | AC-19, AC-20 |

## Open points

| Point | Default in this model | Decide in |
|---|---|---|
| `sad.md` does not cover a test image that was deleted before the video test | Images stay confirmed. The tool offers a new image test before the video | `api` |
| `sad.md` §5 does not list stored offers, although `consent` needs them | Stored in `offers` | review of this document |
| How the director can set a damaged record aside | The tool names the file and refuses; it has no command for it | `api` |
| How long `starting` may last before it counts as left behind | Longer than the time limit of the submission request | `api` |
| Whether the start time of a process can be read on Windows | If it cannot, the process counts as dead only when its `pid` does not exist | `implement` |
