---
id: T16
title: "Check the edit before export and hand it to an editor"
layer: "app"
deps: ["T6", "T11"]
blocks: ["T17"]
acs: ["AC-23", "AC-24", "AC-25"]
files_hint: [".agents/skills/aimovie-cli/scripts/studio.cjs", "tests/skills/export-check.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T16 — Check the edit before export and hand it to an editor

## Place in the sequence

- **Blocked by:** T6 — Update steps, record take approvals, and protect computed fields; T11 — Record every change in the journal and update its step · **Blocks:** T17 — Export the film or a draft and check the file · **Wave:** 6, after T6, T11.
- **Lane:** shares `studio.cjs` with T10, T11, T12, T13, T14, T15, T17 — serialized with them.

## Why (user story)

> **As a** director
> **I want** the exported film checked against the edit
> **So that** nothing I approved is missing from the result
>
> — `spec.md §4, US-08, verbatim` · full text: [spec.md](../spec.md)

This task tells the director what an export would lose before anything is rendered.

## Inlined context

> - Before export, the gateway compares the edit with what the studio's export supports, checks every clip, and names any loss. Only takes need a recorded approval; other media only has to be available. Afterwards it checks the file's shape, resolution, and length. The export step is done only when the director accepted every named loss. A loss found later keeps it open.
>
> — `sad.md §6, Rules behind the flows, abridged` · full text: [sad.md](../sad.md)

> The server's FFmpeg places video clips one after another in startTime order and mixes audio tracks from the beginning.
> The standard render ignores transitions, speed, volume, audio delays, overlaps, and some other playback parameters.
>
> — `.agents/skills/aimovie-cli/references/editor.md §Export, abridged` · full text: [editor.md](../../../../.agents/skills/aimovie-cli/references/editor.md)

> - `losses` is a list of `{kind, detail}` in the form that `accept-losses` takes. `edit` holds the expected shape, resolution, and length.
> - `editorHandoff` repeats `soundIncluded` and `relinkNeeded`, so that the director hears both before the export.
> - `media` lists the files to pass on.
>
> — `contracts/cli.md §3, export, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `acceptedLosses` | array of `{kind, detail, at, words}` | only for `export_matches` | `kind`: `gap`, `overlap`, `speed`, `transition`, `sound_start`, `picture_shape`, `other` |

— `data-model.md §Entities, step, abridged` · full text: [data-model.md](../data-model.md)

## API contract

| Form | Input | Result |
|---|---|---|
| `export check --project P` | optional `preset` | `{"ready", "unavailable", "unapproved", "losses", "accepted", "edit", "editorHandoff"}` |
| `export edl --project P --out FILE`, `export xml ...` | — | `{"file", "media", "soundIncluded": false, "relinkNeeded": true}` |

— `contracts/cli.md §3, export, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

- Calls to `render_timeline`, `export_edl`, and `export_xml` outside `export` → `operation.use_export`.

## Acceptance criteria

### AC-23 (US-08) — happy path

> **Given** the edit contains approved takes and sound
> **When** the director asks for the finished film
> **Then** before exporting, the agent confirms that every clip is available and names anything in the edit that the studio's export would lose, such as gaps, overlaps, speed changes, transitions, the start position of sound, or the picture shape, and offers to adjust the edit or hand it to an editor; export is marked done only when the result has the edit's aspect ratio, is at the edit's resolution or one the director chose, its length is within 0.5 seconds of the edit's length, and the director has accepted every named loss, with the accepted losses recorded in the journal; a loss that was not named beforehand keeps the export step open
>
> — `spec.md §5, AC-23, verbatim` · full text: [spec.md](../spec.md)

### AC-24 (US-08) — error

> **Given** a clip in the edit is missing, or is a take that the director has not approved; uploaded video, stills, previs renders, and sound need no approval and only have to be available
> **When** the director asks for export
> **Then** the agent stops before exporting and names the affected shots; if the director still wants the export, the result is called a draft and the export step stays open
>
> — `spec.md §5, AC-24, verbatim` · full text: [spec.md](../spec.md)

### AC-25 (US-08) — happy path, handoff to an editor

> **Given** the director wants to continue in editing software
> **When** the agent prepares the handoff
> **Then** the director is told before the export that sound is not included and media must be relinked, and receives the list of files to pass on
>
> — `spec.md §5, AC-25, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [ ] `studio.cjs`: add `export check`: whether every clip can be read, takes without approval, losses, and the expected shape, resolution, and length
- [ ] `studio.cjs`: find gaps, overlaps, speed, transitions, a late start of sound, and a source with another picture shape; report volume and fades as `other`
- [ ] `studio.cjs`: add `export edl` and `export xml`, with the list of media files and one history entry
- [ ] Write `tests/skills/export-check.test.cjs`

## Edge cases

| Case | Behaviour |
|---|---|
| A clip has no `trimOutSeconds` | The studio renders 5 seconds; the difference is named as a loss |
| Uploaded video, a still, a previs render, or sound | Only has to be available; no approval is needed |
| The same take is used twice | It is checked once and both clips are named |
| The edit is empty | `ready: false`; nothing is exported |
| A loss is already accepted, but its detail changed | It is listed again as not accepted |

## Definition of Done

- [ ] `node --test tests/skills/export-check.test.cjs` passes, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [ ] `export check` sends only read requests
- [ ] each loss kind has a test
- [ ] the handoff result names `soundIncluded: false` and `relinkNeeded: true`, and `export check` says so before the export
- [ ] `node --check` passes for every changed script (the repository has no linter for them)
- [ ] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
