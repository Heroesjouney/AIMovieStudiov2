---
id: T17
title: "Export the film or a draft and check the file"
layer: "app"
deps: ["T14", "T16"]
blocks: ["T18"]
acs: ["AC-23", "AC-24"]
files_hint: [".agents/skills/aimovie-cli/scripts/studio.cjs", "tests/skills/export-film.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T17 — Export the film or a draft and check the file

## Place in the sequence

- **Blocked by:** T14 — Confirm steps against the studio; T16 — Check the edit before export and hand it to an editor · **Blocks:** T18 — Rewrite the CLI skill and its references for the new commands · **Wave:** 8, after T14, T16.
- **Lane:** shares `studio.cjs` with T10, T11, T12, T13, T14, T15, T16 — serialized with them.

## Why (user story)

> **As a** director
> **I want** the exported film checked against the edit
> **So that** nothing I approved is missing from the result
>
> — `spec.md §4, US-08, verbatim` · full text: [spec.md](../spec.md)

This task closes the export step only when the finished file really matches the edit.

## Inlined context

> - Before export, the gateway compares the edit with what the studio's export supports, checks every clip, and names any loss. Only takes need a recorded approval; other media only has to be available. Afterwards it checks the file's shape, resolution, and length. The export step is done only when the director accepted every named loss. A loss found later keeps it open.
>
> — `sad.md §6, Rules behind the flows, abridged` · full text: [sad.md](../sad.md)

> - `film` and `draft` reserve the edit and need `--session`.
> - `preset` is `source` (default), `720p`, `1080p`, or `4k`.
>
> — `contracts/cli.md §3, export, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

> | `check` | Confirmed when | Result part | Input part |
> |---|---|---|---|
> | `export_matches` | shape, resolution, and length match, and every loss is accepted (AC-23) | exported file | the whole edit and approved takes in it |
>
> — `data-model.md §Entities, Done checks, abridged` · full text: [data-model.md](../data-model.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

Writes the status, link, and fingerprint of the export step through `journal.cjs`. No new fields.

## API contract

| Form | Input | Result |
|---|---|---|
| `export film --project P` | optional `preset` | Finished film. The export step can be done |
| `export draft --project P` | optional `preset` | `draft: true`. The export step stays open |

| Code | Exit | When |
|---|---|---|
| `export.not_ready` | 2 | `film` only. `details.unavailable` and `details.unapproved` name the shots and clips |
| `export.losses_not_accepted` | 2 | `film` only. `details.losses` |
| `export.mismatch` | 1 | The file was made, but shape, resolution, or length (more than 0.5 seconds) differs, or a new loss was found. `details.file`, `details.differences`. The step stays open |
| `generation.failed`, `generation.unknown_result` | 1, 3 | As for other jobs |

— `contracts/cli.md §3, export, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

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

## Checklist

- [ ] `studio.cjs`: run the checks of T16 again just before `export film`, then reserve the edit and render
- [ ] `studio.cjs`: download the file to a temporary folder and read its shape, resolution, and length with `ffprobe`
- [ ] `studio.cjs`: compare with the edit; close the export step, or return `export.mismatch` with the differences
- [ ] `studio.cjs`: add `export draft`, which never closes the step
- [ ] Write `tests/skills/export-film.test.cjs` with small generated files; skip only the file checks, with a message, when FFmpeg is missing

## Edge cases

| Case | Behaviour |
|---|---|
| The studio reports success but skipped a missing clip | The length differs: `export.mismatch`, and the step stays open |
| The length differs by exactly 0.5 seconds | Accepted |
| The preset has another shape than the edit | Named as `picture_shape` before the export |
| An accepted gap makes the film more than 0.5 seconds shorter than the edit | By AC-23 as written the step stays open. See the open question in `_epic.md`; do not loosen the rule here |
| `ffprobe` is missing | The step stays open and the agent says why |
| The film has no export step | The result and accepted losses go into the history |

## Definition of Done

- [ ] `node --test tests/skills/export-film.test.cjs` passes, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [ ] the export step is done only when shape, resolution, and length match and every loss is accepted
- [ ] a draft export leaves the step open in every test
- [ ] `node --check` passes for every changed script (the repository has no linter for them)
- [ ] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
