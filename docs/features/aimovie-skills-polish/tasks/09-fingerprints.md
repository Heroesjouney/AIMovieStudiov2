---
id: T9
title: "Compute fingerprints and mark steps that need a recheck"
layer: "domain"
deps: ["T5"]
blocks: ["T11"]
acs: ["AC-05", "AC-09", "AC-30"]
files_hint: [".agents/skills/aimovie-guide/scripts/journal.cjs", "tests/skills/fingerprint.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T9 — Compute fingerprints and mark steps that need a recheck

## Place in the sequence

- **Blocked by:** T5 — Save, check, approve, and reject a plan · **Blocks:** T11 — Record every change in the journal and update its step · **Wave:** 3, after T5.
- **Lane:** shares `journal.cjs` with T3, T5, T6, T7, T8, T11, T14, T15 — serialized with them.

## Why (user story)

> **As a** director
> **I want** a new session to know where we stopped
> **So that** I do not have to retell the project
>
> — `spec.md §4, US-02, verbatim` · full text: [spec.md](../spec.md)

This task notices what changed outside the journal and marks exactly the affected steps.

## Inlined context

> **Chosen:** Result fingerprints. They notice a file replaced under the same path, ignore unrelated edits, and give the same answer every time.
> A fingerprint has two parts. The result part covers what the step produced. The input part covers what it was made from: the shot description, linked references, and the establishing frame. A change in either part marks the step.
>
> — `adr/0003-detect-changes-with-fingerprints.md §Decision outcome, ADR-0003, abridged` · full text: [adr/0003-detect-changes-with-fingerprints.md](../adr/0003-detect-changes-with-fingerprints.md)

> Names look like `shot.description` or `file:/assets/night_forest/shots/s1/frame.png`. A separate hash for each name lets the review say what changed without copying the text. Field values are hashed as JSON with sorted keys. A missing file is stored as `null`, never as an error.
>
> — `data-model.md §Entities, fingerprint, abridged` · full text: [data-model.md](../data-model.md)

> - A changed fingerprint marks the done step and every done step that depends on it, directly or through others. Unfinished steps keep their status. The gateway applies the same rule to its own safe changes, such as a new establishing frame.
>
> — `sad.md §6, Rules behind the flows, abridged` · full text: [sad.md](../sad.md)

> | `check` | Confirmed when | Result part | Input part |
> |---|---|---|---|
> | `scene_saved` | the scene exists | scene name, description, time of day, mood, lighting | none |
> | `shot_saved` | the shot exists | shot name, description, type | none |
> | `asset_image_saved` | the asset has a primary image that can be read | image file | asset description |
> | `references_linked` | the named references are linked to the scene or shot | linked asset IDs, retention, image files | none |
> | `establishing_frame_set` | the scene has the named establishing frame | frame file | none |
> | `frame_saved` | the shot has a frame that can be read | frame file | shot description, linked references, establishing frame |
> | `take_approved` | the take exists, its file can be read, and the director approved it | take ID and file | shot description, frame, linked references, establishing frame, and for a continuation the earlier shot's selected take |
> | `sound_saved` | the sound file exists and is not empty | sound file | none |
> | `clips_in_edit` | the named clips are in the edit | those clips: source, trim, start, speed, transitions | none |
> | `export_matches` | shape, resolution, and length match, and every loss is accepted (AC-23) | exported file | the whole edit and approved takes in it |
> | `director_confirmed` | the director confirmed it | linked files, if any | none |
>
> — `data-model.md §Entities, Done checks, abridged` · full text: [data-model.md](../data-model.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `at` | string | required | When it was confirmed |
| `result` | object, name → SHA-256 | required, may be empty | One entry for each field or file in "Result part" |
| `inputs` | object, name → SHA-256 | required, may be empty | One entry for each field or file in "Input part" |

— `data-model.md §Entities, fingerprint, abridged` · full text: [data-model.md](../data-model.md)

## API contract

Internal — no API surface.

## Acceptance criteria

### AC-05 (US-02) — cross-context

> **Given** the studio project no longer matches the journal, for example because a frame was replaced in the browser
> **When** a session begins work on the film
> **Then** the agent reports the difference, and the affected done steps and every done step that depends on them, directly or through other steps, are shown as needing a recheck, while unfinished steps keep their status
>
> — `spec.md §5, AC-05, verbatim` · full text: [spec.md](../spec.md)

### AC-09 (US-03) — happy path

> **Given** the studio is running
> **When** the director asks for a safe action, such as a new scene, a reworded shot description, a different linked reference, another selected take, or a clip added to the end or an empty place of the edit
> **Then** the agent does it without asking for a plan or consent first, tells the director what was added or what changed from what to what, and keeps the previous value in the journal so that the change can be undone; if the change affects what a done step was made from, that step and the done steps that depend on it need a recheck as in AC-05
>
> — `spec.md §5, AC-09, verbatim` · full text: [spec.md](../spec.md)

### AC-30 (US-07) — happy path, look of the shot

> **Given** the director asks for a style add-on, a different base model, or a new establishing frame
> **When** the agent applies it
> **Then** the chosen add-on or model is confirmed in the result's saved recipe, and everything generated in the scene afterwards uses the new establishing frame; existing frames and takes made with the old one stay unchanged, but their steps are shown as needing a recheck so that the director decides which to keep; setting a new establishing frame is a safe action when the old one stays in the studio and can be restored, and needs consent as in AC-11 when the old one would be lost
>
> — `spec.md §5, AC-30, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [ ] `journal.cjs`: build a fingerprint for each check from a snapshot passed in by the caller: plain objects and file checksums, so that the module needs no network
- [ ] `journal.cjs`: compare two fingerprints and return the changed names
- [ ] `journal.cjs`: mark the changed done steps and every done step that depends on them, directly or through others
- [ ] Write `tests/skills/fingerprint.test.cjs`

## Edge cases

| Case | Behaviour |
|---|---|
| A file is replaced under the same path | Its checksum differs, so the step is marked |
| Only an unrelated field or the update time changes | Nothing is marked |
| A file is missing | Stored as `null` and reported as a change, not as an error |
| A dependent step is unfinished | It keeps its status |
| A done step lies behind an unfinished one | It is still marked if it depends on the change through that step |

## Definition of Done

- [ ] `node --test tests/skills/fingerprint.test.cjs` passes, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [ ] every check in the table has a test for its result part and, where it has one, its input part
- [ ] the same snapshot always gives the same fingerprint, whatever the key order
- [ ] `node --check` passes for every changed script (the repository has no linter for them)
- [ ] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
