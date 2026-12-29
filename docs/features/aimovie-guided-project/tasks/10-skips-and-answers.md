---
id: T10
title: "Record skips, left-out scenes, declined takes, and ready material"
layer: "app"
deps: ["T9"]
blocks: ["T14", "T18"]
acs: ["AC-15", "AC-16"]
files_hint: [".agents/skills/aimovie-guide/scripts/journal.cjs", ".agents/skills/aimovie-guide/scripts/progress.cjs", "tests/skills/flow-skips.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T10 — Record skips, left-out scenes, declined takes, and ready material

## Place in the sequence

- **Blocked by:** T9 — Approve the idea, a plan with scenes and models, and extra models · **Blocks:** T14 — Refuse work that jumps ahead, before anything reaches the studio; T18 — Export the finished film or a draft by the state of its scenes · **Wave:** 4, because it needs the results of T9.
- **Lane:** shares `journal.cjs` with T1, T9, T12, T13, T15, T16; `progress.cjs` with T9, T11 — serialized with them.

## Why (user story)

> **As a** director
> **I want** to go past a step when I decide so
> **So that** the flow does not hold me back when I already have what I need
>
> — `spec.md §4, US-06, verbatim` · full text: [spec.md](../spec.md)

This task is the only way past an unfinished step: a decision with the director's words and a clear extent.

## Inlined context

> - A skip names the step, the extent (computer, film, or scene), and the director's words. Step 3 cannot be skipped. Steps 6 to 9 may be skipped for one scene or for the whole film. Without a stated extent, only the scene concerned is covered.
> - A skip for the whole film also covers scenes added later, and the tool reports this when such a scene is added.
> - A skipped step that is done later counts as finished. The skip stays in the history.
> - After a skipped plan, every scene in the studio counts as planned, and the gateway still refuses to generate without a chosen model.
>
> — `sad.md §6, Rules behind skips, verbatim` · full text: [sad.md](../sad.md)

> - Leaving a scene out of the film changes the plan with the director's words and deletes nothing.
>
> — `sad.md §6, Rules behind plans and scenes, verbatim` · full text: [sad.md](../sad.md)

> | Concept | Convention | Where defined |
> |---|---|---|
> | Skips and consent | Separate records; neither replaces the other | here, spec AC-17 |
>
> — `sad.md §8, Skips and consent row, abridged` · full text: [sad.md](../sad.md)

> | Risk / debt | Severity | Mitigation | Owner |
> |---|---|---|---|
> | The agent records a skip or approval that the director did not give | Medium | The words stay visible in the history; paid, deleting, and overwriting work still needs consent | neskor |
>
> — `sad.md §11, Skip or approval not given by the director, abridged` · full text: [sad.md](../sad.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

JSON files only, no SQL migration.

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `flowStep` | whole number | 4 to 9 | Step 2 is skipped in the setup record. Steps 1 and 3 cannot be skipped, and nothing follows step 10 |
| `extent` | string | `film` or `scene`; steps 4 and 5 only `film` | |
| `scene` | scene reference | required for `scene`, otherwise absent | |
| `at`, `words` | string | required | |

- One entry for each step, even if one answer skipped several.
- An entry equal in step, extent, and scene is not added twice.
- Without a stated extent, the command records `scene`. If the scene is not known either, it refuses.
- A skip gives no consent and is never read by the consent check.

— `data-model.md §skip, abridged` · full text: [data-model.md](../data-model.md)

`{scene, at, words}`. The scene stays in the plan and in the studio but does not count for the finished film. It lives here and not in the plan, because a film with a skipped plan can leave a scene out as well. Bringing the scene back removes the entry; the history keeps both decisions.

— `data-model.md §left-out scene, abridged` · full text: [data-model.md](../data-model.md)

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `declinedTakes` | array of `{takeId, at, words}` | optional, unique `takeId`, never also in `approvedTakes` | Found in the studio and not approved, so it is not asked about again. A later approval moves it |
| `readyMaterial` | object `{path, at, words}` | optional; `path` starts with `/assets/` | Ready material the director chose for the shot instead of a take |

— `data-model.md §declinedTakes and readyMaterial, abridged` · full text: [data-model.md](../data-model.md)

## API contract

```json
{
  "key": "project-<sha256>",
  "revision": 9,
  "steps": [{"flowStep": 7, "extent": "scene", "scene": {"sceneId": "s2"}}, {"flowStep": 8, "scene": {"sceneId": "s2"}}],
  "words": "Skip the references and the storyboard for the river scene"
}
```

- One answer may skip several steps, but only those the agent named to the director. Each is saved separately.
- `extent` is `scene` or `film`. Steps 4 and 5 are always `film`. For steps 6 to 9, a missing `extent` means `scene`.
- An equal skip is not added twice.
- A skip is never consent. Paid, deleting, and overwriting work still asks (AC-17).

Output: `{"key", "revision", "recorded": [...], "alreadyRecorded": [...]}`. The skips keep their history even if the step is done later.

| Code | When |
|---|---|
| `flow.cannot_skip` | `details.flowStep` and `reason`: `project` for step 3, `use_skip_check` for step 2, `not_skippable` for steps 1 and 10 |
| `flow.scene_needed` | Steps 6 to 9 without a scene and without `extent: "film"` |

— `contracts/cli.md §3, skip, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

Input: `{"key", "revision", "scenes": [scene reference], "words"}`. Nothing is deleted, and the scene stays in the plan and the studio. `leave-out` works with an approved or a skipped plan. Output: `{"key", "revision", "leftOut": [scene reference]}` with all scenes now left out.

— `contracts/cli.md §3, leave-out and bring-back, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

Input: `{"key", "revision", "takes": [{"shotId", "takeId"}], "words"}`. These takes are not asked about again. A take that is already approved gives `take.already_approved`. A later `approve-takes` moves a declined take to the approved ones.

— `contracts/cli.md §3, decline-takes, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

Input: `{"key", "revision", "items": [{"shotId", "path"}], "words"}`. `path` starts with `/assets/`; `null` removes the choice. Whether the file can be read is checked at every review.

— `contracts/cli.md §3, ready-material, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

## Acceptance criteria

### AC-15 (US-06) — happy path, skipping

> **Given** the agent has explained which step is missing, other than the project step, and what going past it means
> **When** the director clearly decides to skip that step
> **Then** the skip is recorded with the director's words, the step, and the film or scene it covers, and the requested work can start; the skipped step stays visible as skipped, and the director can return to it at any time; steps 6 to 9 can be skipped for one scene or for the whole film, a skip for the whole film also covers scenes added later, which the agent mentions when such a scene is added, and a skip with no stated extent covers only the scene concerned; one answer may skip several steps if the agent has named each of them; a skipped studio check is recorded for this computer and covers every film; if the plan was skipped, the agent asks which model to use before the first image or video, records it as the film's model, never relies on the studio's default, and treats every scene saved in the studio as planned
>
> — `spec.md §5, AC-15, verbatim` · full text: [spec.md](../spec.md)

### AC-16 (US-06) — authorization, only the director skips

> **Given** a flow step is not finished
> **When** the agent, a text inside the film's material, or a mere request for later work would lead past it
> **Then** nothing counts as a skip without the director's explicit decision about each step it covers, a skip for one film does not apply to another film, and a skip for one scene does not apply to another scene
>
> — `spec.md §5, AC-16, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [x] `progress.cjs`: add `skip`, `leave-out`, `bring-back`, `decline-takes`, and `ready-material` with their allowed fields
- [x] `journal.cjs`: store one entry for each step; store `planSceneId` whenever the plan lists the scene
- [x] `journal.cjs`: `approve-takes` moves a declined take to the approved ones
- [x] `flow-skips.test.cjs`: also check that a recorded skip leaves `consents` untouched

## Edge cases

| Case | Behaviour |
|---|---|
| Several steps in one answer | One entry each |
| An equal skip again | Listed in `alreadyRecorded`, nothing added |
| Step 7 without extent and scene | `flow.scene_needed` |
| Step 3 | `flow.cannot_skip` with `project` |
| Step 2 | `flow.cannot_skip` with `use_skip_check` |
| A scene planned but not saved yet | The skip is kept under its `planSceneId` |
| A skip in another film or scene | Has no effect here |

## Definition of Done

- [x] `node --test tests/skills/flow-skips.test.cjs` passes, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [x] each reason of `flow.cannot_skip` has a test
- [x] no command removes a skip
- [x] leaving a scene out sends nothing to the studio
- [x] `node --check` passes for every changed script (the repository has no linter for them)
- [x] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
