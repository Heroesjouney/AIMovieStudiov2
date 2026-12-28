---
id: T14
title: "Give the final report and delete the test project after consent"
layer: "app"
deps: ["T13"]
blocks: ["T16", "T17"]
acs: ["AC-14", "AC-14b", "AC-18", "AC-20"]
files_hint: [".agents/skills/aimovie-start/scripts/setup.cjs", ".agents/skills/aimovie-start/scripts/setup-rules.cjs", "tests/skills/setup-finish.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T14 — Give the final report and delete the test project after consent

## Place in the sequence

- **Blocked by:** T13 — Follow a test, confirm the model, and cancel only that test · **Blocks:** T16 — Write the setup instructions and the first-launch question, T17 — Test the whole path for safety and repetition · **Wave:** 8, because it needs the results of T13.
- **Lane:** shares `setup.cjs` with T4, T6, T7, T10, T11, T12, T13; shares `setup-rules.cjs` with T2, T3, T4, T5, T8, T12, T13 — serialized with them.

## Why (user story)

> **As a** director
> **I want** the next skill proposed with an explanation
> **So that** I can move from setup to my film
>
> — `spec.md §4, US-06, verbatim` · full text: [spec.md](../spec.md)

This task ends setup with an honest result, a clean studio, and the facts for the next step.

## Inlined context

> - The project is identified by its ID and creation date, so a later project with the same name is not mistaken for it.
> - Before deletion the tool lists what the project holds, including anything the director added. The studio keeps the test image in a shared folder and ComfyUI keeps its own copies, so the agent says that those remain.
>
> — `sad.md §6, Rules behind the record, abridged` · full text: [sad.md](../sad.md)

> - **AuthZ/AuthN impact:** no new permissions. Consent covers only the named files, test generations, or test project and does not carry over to other files, models, a repeated test, or any other project. Download consent lasts across retries and sessions until the named files are complete, and any change of file, size, source, or destination voids it.
>
> — `spec.md §6.1, Security, abridged` · full text: [spec.md](../spec.md)

> - `contents` is an array of `{type, id, sha256}` for each scene, shot, asset, take, and file in the project. `sha256` covers a file's bytes, or the saved fields as JSON with sorted keys and without dates.
>
> — `data-model.md §Entities, consent, abridged` · full text: [data-model.md](../data-model.md)

> - `deletion` is `null` when there is no test project or it is empty. If the studio does not answer, `deletion` is `null` and `deletionReason` is `studio_unavailable`; the rest of the report is still given.
> - `contents` lists everything in the project, including anything the director added.
> - `unavailable` holds `video`, or `image` and `video`. The agent then says which stages are not available yet and still proposes planning.
>
> — `contracts/cli.md §7, finish, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

- `finish` stores an offer of kind `deletion`.
- `remove-test-project` sets `usedAt` before the deletion, then removes `testProject`. Confirmations stay.

— `data-model.md §Entities, consent and test_project, abridged` · full text: [data-model.md](../data-model.md)

## API contract

- `finish` → `complete`, `models`, `deletion`, `nextSkill`; error `test.in_progress`.
- `remove-test-project` → `{"deleted": true, "remains": []}`, or `{"deleted": false, "alreadyGone": true}`.

| Code | When |
|---|---|
| `consent.required` | No unused consent names this project |
| `project.changed` | The contents differ from what the director was told. Nothing is deleted. Run `finish` for a new offer |
| `test.in_progress` | A test still uses the project |

— `contracts/cli.md §7, remove-test-project, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

## Acceptance criteria

### AC-14 (US-04) — happy path, partly working

> **Given** the test image succeeded and the test video did not
> **When** setup ends for now
> **Then** the setup record shows images as confirmed and video as not confirmed, setup is not called complete, and the agent still proposes the planning skill for the plan and storyboard while saying that the video stage is not available yet
>
> — `spec.md §5, AC-14, verbatim` · full text: [spec.md](../spec.md)

### AC-14b (US-04) — error, failed test image

> **Given** the test image did not succeed
> **When** the agent reports it
> **Then** the video model is neither tested nor newly downloaded, both models stay not confirmed, the agent offers one new image attempt that needs consent, and it still proposes the planning skill for work that needs no generation
>
> — `spec.md §5, AC-14b, verbatim` · full text: [spec.md](../spec.md)

### AC-18 (US-06) — happy path, next skill

> **Given** setup is complete
> **When** the agent gives its final report
> **Then** the agent proposes the planning skill as the next step, explains what it will do and what the director should bring, names the interface tutor as the alternative for learning the studio first, and launches neither until the director chooses
>
> — `spec.md §5, AC-18, verbatim` · full text: [spec.md](../spec.md)

### AC-20 (US-06) — authorization, removing the test project

> **Given** setup has shown the test results and is ending, complete or partly working
> **When** the agent gives its final report
> **Then** the agent offers to delete the test project, names exactly what would be lost, and deletes it only after consent; if the director declines, the project stays and is reused by a later test, and in both cases the setup record keeps what was confirmed
>
> — `spec.md §5, AC-20, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [ ] `setup-rules.cjs`: the contents list with its checksums, and the comparison with a consent
- [ ] `finish`: report, deletion offer, what remains elsewhere, and unavailable stages
- [ ] `remove-test-project`: check ID, creation date, and contents again, then delete
- [ ] `setup-finish.test.cjs`: complete, image only, nothing confirmed, and each refusal

## Edge cases

| Case | Behaviour |
|---|---|
| The director added something after agreeing | `project.changed`; nothing is deleted |
| Another project now has the same ID | The creation date differs; nothing is deleted |
| The project is already gone | `alreadyGone`; its identity is cleared |
| The studio does not answer | The report is given with `deletionReason: "studio_unavailable"` |

## Definition of Done

- [ ] `node --test tests/skills/setup-finish.test.cjs` passes, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [ ] no deletion request is sent in any refused case
- [ ] the names in `contents` include what the director added
- [ ] where copies remain is confirmed in the studio code, as the sync report asks
- [ ] `node --check` passes for every changed script (the repository has no linter for them)
- [ ] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
