---
status: Draft
owner: "neskor"
reviewers: ["Tech Lead", "Security Lead"]
updated_at: "2026-12-28"
feature_size: "S"
---

# Data model — aimovie-skills-polish

The store is one JSON file per film, `AIMovieProgress/<key>/<project-name>.json` ([ADR-0002](./adr/0002-extend-json-journal-in-place.md)). There is no database, so this feature has **no SQL migrations**. Every new part is optional, and a journal without them is simply an older journal. Entities below are objects inside that file; types are JSON types.

## ER diagram

```mermaid
erDiagram
    JOURNAL ||--o| PLAN : "approved plan"
    JOURNAL ||--o| DRAFT_PLAN : "awaiting approval"
    PLAN ||--|{ STEP : contains
    DRAFT_PLAN ||--|{ STEP : proposes
    STEP }o--o{ STEP : "depends on"
    JOURNAL ||--o{ CONSENT : records
    CONSENT ||--|{ CONSENT_ITEM : names
    JOURNAL ||--o{ RESERVATION : holds
    STEP |o--o| RESERVATION : "reserved by"
    CONSENT |o--o{ RESERVATION : permits
    JOURNAL ||--o{ SHOT_ROW : tracks
    SHOT_ROW ||--o{ APPROVED_TAKE : has
    JOURNAL ||--o{ OTHER_FILM : excludes
    JOURNAL ||--o{ HISTORY_ENTRY : logs

    JOURNAL {
        string key PK
        string projectId
        string createdAt
        number revision
    }
    PLAN {
        object approval
    }
    DRAFT_PLAN {
        string proposedAt
        string note
    }
    STEP {
        string id PK
        string stage
        string action
        array dependsOn FK
        object criterion
        string status
        object links
        object fingerprint
    }
    CONSENT {
        string id PK
        string kind
        string operation
        string modelId
        string words
        string at
    }
    CONSENT_ITEM {
        object object
        array loses
        number agreed
        number used
    }
    RESERVATION {
        string id PK
        string stepId FK
        string consentId FK
        string session
        string startedAt
        object job
    }
    SHOT_ROW {
        string id PK
        string stage
        string status
    }
    APPROVED_TAKE {
        string takeId PK
        string at
        string words
    }
    OTHER_FILM {
        string key PK
        string at
        string words
    }
    HISTORY_ENTRY {
        string at
        string source
        string note
        object changes
    }
```

## Entities

**Aggregate root:** the journal owns everything else. All parts change together in one file replacement, protected by the lock and `revision`.

**Conventions kept from `progress.cjs`:** camelCase fields; ISO 8601 UTC times ending in `At` or named `at`; lower-case status values with underscores; random IDs from `randomUUID()`. Text called "words" is the director's own wording.

**Object reference.** Several entities name a studio object as `{type, id}`. `type` is one of `project`, `scene`, `shot`, `take`, `asset`, `media`, `clip`, `edit`. For `media`, `id` is the `/assets/...` path without a host or query. For `project` and `edit`, `id` is the project ID.

### `journal` (existing, extended)

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `key` | string | existing | Folder name, `draft-<uuid>` or `project-<sha256>`. It never changes, even after linking to another project |
| `projectId`, `createdAt` | string | existing; both null or absent for a draft | Together they identify the studio project. Only the link command may change them |
| `name`, `goal`, `blockers`, `scenes`, `generations`, `revision`, `updatedAt`, `verifiedAt` | — | existing, unchanged | `verifiedAt` is the date shown when the studio is unavailable (AC-06). `blockers` holds only film-wide problems; a step's obstacle is on the step |
| `next`, `stages`, `stage` | — | existing; **computed when `plan` exists** | See "Derived values" |
| `plan` | object | optional | Approved plan |
| `draftPlan` | object | optional | At most one. A new proposal replaces it, and the replaced draft goes into the history |
| `consents` | array | optional, default `[]` | Kept after use, as evidence |
| `reservations` | array | optional, default `[]` | Only live ones. An ended reservation is removed and described in the history |
| `identityLink` | object | optional | `projectId`, `at`, `words`: the director linked this journal to the studio project. It identifies the film while the studio gives no stable creation date |
| `otherFilms` | array | optional, default `[]` | Journals the director said belong to another film |

**Identity rules.**

- Films match only when both `projectId` and `createdAt` match. The ID comes from the film's name, so it can be reused after a project is deleted.
- Lookups read `projectId` from the files. They do not derive the folder key, because a linked journal keeps its old key.
- A new journal's key is the hash of `projectId`, as today. If another film already uses that key, the hash covers `projectId`, a newline, and `createdAt`.
- If a journal has a `projectId` but no `createdAt`, the match is uncertain. The director is asked once, and linking stores the date.

### `plan`

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `steps` | array of step | at least 1; array order is plan order | |
| `approval` | object `{at, words}` | required | Latest approval. Earlier ones stay in the history |

### `draftPlan`

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `steps` | array of step | at least 1; same validation as `plan` | The complete proposed order, not a difference |
| `proposedAt` | string | required | |
| `note` | string | required | Why it is proposed, in plain words |

When an approved plan exists, a draft step that keeps an existing `id` holds only the definition: `id`, `stage`, `action`, `dependsOn`, and `criterion`. On approval, everything else is taken from the approved step, so progress made in the meantime is not lost. If the definition's `criterion` changed and the step was done, it becomes `needs_recheck`. Approval is refused while a step it removes has a reservation.

### `step`

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `id` | string | required, `step-<uuid>`, unique in the plan | Permanent |
| `stage` | string | required, `'1'` to `'5'` | Same values as `stages` |
| `action` | string | required, not empty | |
| `dependsOn` | array of step ID | required, may be empty | Each must exist, differ from this step, and stand earlier in the plan. The order rule also excludes circles, but the refusal names a circle as such (AC-03) |
| `criterion` | object `{text, check}` | required | `check` is a value from "Done checks" |
| `status` | string | required | `todo`, `in_progress`, `blocked`, `needs_recheck`, `unknown_result`, `done`, `skipped` |
| `links` | object | optional | `sceneId`, `shotId`, `assetId`, `takeId`, `path`, `sourceShotId`; each optional. `sourceShotId` is the shot that a video continues, and the gateway sets it |
| `obstacle` | object `{text, at}` | present only when `blocked` | Removing it returns the step to `todo` |
| `skip` | object `{reason, at, words}` | present only when `skipped` | Proof of the director's agreement |
| `confirmation` | object `{at, words}` | required for `done` when `check` is `director_confirmed` | |
| `fingerprint` | object `{at, result, inputs}` | required when `done`; kept in `needs_recheck` if there was one | See "Fingerprint" |
| `acceptedLosses` | array of `{kind, detail, at, words}` | only for `export_matches` | `kind`: `gap`, `overlap`, `speed`, `transition`, `sound_start`, `picture_shape`, `other` |
| `notes` | string | optional | Can change without approval |

**Status rules.**

- `in_progress` and `unknown_result` need a reservation when the work was a generation, deletion, or replacement. Releasing it moves the step to the status that fits the finding.
- A finished take that awaits approval no longer has a reservation. Its step is `needs_recheck`, the status AC-07 gives to takes without a recorded approval, so a later session offers it for approval instead of generating again.
- A step with `take_approved` can be `done` only if `links.takeId` is in the shot's `approvedTakes`.
- `needs_recheck` keeps any old fingerprint, so the report can name what changed. The next confirmation replaces it.

**Done checks.**

| `check` | Confirmed when | Result part | Input part |
|---|---|---|---|
| `scene_saved` | the scene exists | scene name, description, time of day, mood, lighting | none |
| `shot_saved` | the shot exists | shot name, description, type | none |
| `asset_image_saved` | the asset has a primary image that can be read | image file | asset description |
| `references_linked` | the named references are linked to the scene or shot | linked asset IDs, retention, image files | none |
| `establishing_frame_set` | the scene has the named establishing frame | frame file | none |
| `frame_saved` | the shot has a frame that can be read | frame file | shot description, linked references, establishing frame |
| `take_approved` | the take exists, its file can be read, and the director approved it | take ID and file | shot description, frame, linked references, establishing frame, and for a continuation the earlier shot's selected take |
| `sound_saved` | the sound file exists and is not empty | sound file | none |
| `clips_in_edit` | the named clips are in the edit | those clips: source, trim, start, speed, transitions | none |
| `export_matches` | shape, resolution, and length match, and every loss is accepted (AC-23) | exported file | the whole edit and approved takes in it |
| `director_confirmed` | the director confirmed it | linked files, if any | none |

### `fingerprint`

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `at` | string | required | When it was confirmed |
| `result` | object, name → SHA-256 | required, may be empty | One entry for each field or file in "Result part" |
| `inputs` | object, name → SHA-256 | required, may be empty | One entry for each field or file in "Input part" |
| `awaitsDescription` | `true` | optional | Only for `asset_image_saved`, when the studio is about to describe a new image itself |

Names look like `shot.description` or `file:/assets/night_forest/shots/s1/frame.png`. A separate hash for each name lets the review say what changed without copying the text. Field values are hashed as JSON with sorted keys. A missing file is stored as `null`, never as an error.

The studio describes a new library image in the background. While `awaitsDescription` is set, the first other description saved within 5 minutes of the confirmation replaces the stored hash and the step stays done. Any later description, and any description the director changes through the tool, reopens the step.

### `consent` and `consent_item`

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `id` | string | required, `consent-<uuid>` | |
| `kind` | string | `paid` or `loss` | A paid action that also loses work is `paid` with `loses` filled in |
| `operation` | string | required | Studio operation, for example `generate_shot_frame` |
| `modelId` | string | required for `paid` | Another model never matches |
| `items` | array | at least 1 | The named list |
| `items[].object` | object reference | required | What the action works on |
| `items[].loses` | array of `{type, id, sha256}` | required for `loss`, otherwise may be empty | `sha256` is `null` when there is no file or saved value to hash |
| `items[].agreed` | whole number | at least 1; always 1 for `loss` | Generations agreed |
| `items[].used` | whole number | 0 to `agreed` | Raised before the studio is called; not lowered after a failure. The only exception is prepared work that was never sent: its reservation is cancelled and `used` goes back |
| `words` | string | required, not empty | |
| `at` | string | required | |

An action is allowed when one item has the same operation and object, `used` is below `agreed`, the model matches for `paid`, and `loses` covers everything that would be lost **now**. If the file has changed since the director agreed, its checksum differs and the tool asks again.

### `reservation`

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `id` | string | required, `reservation-<uuid>` | |
| `stepId` | string or null | must exist in `plan` or `draftPlan` when set | |
| `objects` | array of object reference | may be empty only for work that creates a new object | Recorded even when `stepId` is set |
| `session` | string | required, not empty | Name of the session that holds it |
| `operation` | string | required | |
| `modelId` | string | optional | |
| `consentId` | string | must exist in `consents` when set | Consent that this work used |
| `startedAt` | string | required | Told to the director in a conflict |
| `job` | object | optional | Set once the studio accepts the job: the resume record of `studio.cjs`, without secrets or signed links |

Two reservations conflict when they share a `stepId` **or** any object. This covers one session working by step and another working directly on the same shot. A reservation has no expiry field, because it never ends by time (AC-14).

### `shots[]` row (existing, extended)

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `id`, `stage`, `status`, `sceneId`, `selectedTakeId`, … | — | existing, unchanged | With a plan, these describe the shot; the steps decide progress |
| `approvedTakes` | array of `{takeId, at, words}` | optional; `takeId` unique in the shot | Separate from `selectedTakeId`, which the studio may choose itself |

### `otherFilms[]` row

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `key` | string | required, unique | Key of the journal that is **not** this film |
| `at`, `words` | string | required | The director's answer |

### `history[]` entry (existing, extended)

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `at`, `source`, `note`, `changes` | — | existing, unchanged | Gateway entries use `source: 'studio'` |
| `operation` | string | optional | Studio operation or journal command |
| `stepId` | string | optional | Absent for work outside the plan (AC-32) |
| `object` | object reference | optional | |
| `before`, `after` | any JSON value | optional, written as a pair | Only the changed fields or clips, so that a change can be undone (AC-09) |
| `recipe` | object | optional | Model, add-ons, and references that the studio saved with the result (AC-30) |
| `acceptedLosses` | array | optional | For an export when the film has no export step |

Entries are only added, never edited or removed.

## Derived values

With an approved plan, the journal module computes these on every save. `save` refuses to set them directly.

| Value | Rule |
|---|---|
| Next step | Earliest step in plan order that is `todo`, `needs_recheck`, or `unknown_result`, and whose dependencies are all `done` or `skipped` |
| `next` | `action` of the next step, or an empty string |
| `stages[n]` = `skipped` | The stage has no steps, or all are `skipped` |
| `stages[n]` = `done` | All steps are `done` or `skipped`, and at least one is `done` |
| `stages[n]` = `blocked` | Every unfinished step is `blocked` |
| `stages[n]` = `active` | None of the above, and at least one step is not `todo` |
| `stages[n]` = `pending` | All steps are `todo` |
| `stage` | First stage that is not `done` or `skipped`, as today |

## Write protection

| Field | Who may change it |
|---|---|
| `plan`, `draftPlan`, `consents`, `reservations`, `otherFilms` | Only their own commands and the gateway. `save` already refuses unknown top-level fields |
| `shots[].approvedTakes` | Only the approval command. `save` **must start refusing it**: today it accepts any field in a shot row and can erase recorded approvals |
| `stages`, `next` when a plan exists | Nobody; they are computed |
| `projectId`, `createdAt` once set | Only the link command |

`save` skips an entry that repeats the last one. Gateway records must not use that shortcut, because the same action can really happen twice.

## Indexes

There are no stored indexes. A command reads the whole file, and lookups use the arrays in memory. At the target size (20 films with 500 generations each) this fits the 1-second limit in QG-4, which a timed test must confirm. References inside the file are checked on every save instead of by a database.

| Lookup | Fields | Query it serves |
|---|---|---|
| Film of a project | `projectId`, `createdAt` in every journal | Finding the journal (AC-08) |
| Step by ID | `steps[].id` | Dependencies, updates, and approval of a draft |
| Dependents of a step | `steps[].dependsOn` | Marking steps for a recheck (AC-05) |
| Live reservation | `reservations[].stepId`, `reservations[].objects` | Conflict check (AC-14) |
| Usable consent | `consents[].operation`, `modelId`, `items[].object` | Guard before the studio is called (AC-10, AC-11) |
| Approved take | `shots[].id`, `approvedTakes[].takeId` | Closing a take step and checking an export (AC-19, AC-24) |

## Compatibility

- **Forward:** a journal from the previous version passes validation unchanged. New parts appear only when they are first used, and nothing is rewritten on reading.
- **Backward:** the previous `progress.cjs` opens and saves a journal with the new parts without losing the top-level ones (checked on 2026-12-28). It can still set stages directly and erase `approvedTakes`, so older and newer tools must not be mixed on one film.
- **Validation:** each new part is checked only when present. A journal with a damaged part is refused as a whole and is never repaired silently.

## Test fixtures

Builder functions in `tests/skills` create journals; no real films or personal data are used. Names are invented, such as `Night Forest`.

| Fixture | Used for |
|---|---|
| Journal of the previous version: a draft, a project with history, and one without `createdAt` | Compatibility, AC-07, AC-08 |
| Plan with every step status | Next step and derived stages (QG-1) |
| Faulty plans: no criterion, missing dependency, self-dependency, longer circle, wrong order | AC-03, AC-17 |
| Journal with partly used, fully used, and outdated consents | AC-10, AC-11 |
| Two sessions, by step and by object | AC-14, AC-15 |
| Two films with one `projectId` and different `createdAt` | AC-08 |
| 20 journals with 500 generations each | QG-4 |

## Open points

| Point | Default in this model | Decide in |
|---|---|---|
| `sad.md` does not say how a session gets its name. Each command is a separate process, so a process ID cannot be used | `session` is any non-empty text supplied by the caller | `api` |
| `sad.md` does not say how work is matched to a step | The caller may name the step; otherwise a unique match by operation and links. Several matches are refused with a list | `api` |
| Accepted losses when a film has no export step | Kept in the history entry | `tasks` |
| The studio returns the current time as `created_at` for a project folder without a saved date, so its identity changes on every read | Treated as an uncertain match: two reads with different dates mean there is no date | `tasks` |
