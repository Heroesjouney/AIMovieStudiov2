---
id: T8
title: "Offer each starter model alone and remove the test generations"
layer: "app"
deps: ["T7"]
blocks: ["T19", "T21"]
acs: ["AC-09"]
files_hint: [".agents/skills/aimovie-start/scripts/setup.cjs", ".agents/skills/aimovie-start/scripts/setup-rules.cjs", ".agents/skills/aimovie-start/references/setup.md", "tests/skills/setup-consent-rules.test.cjs", "tests/skills/setup-download.test.cjs", "tests/skills/setup-path.test.cjs", "tests/skills/setup-finish.test.cjs", "tests/skills/setup-test-start.test.cjs", "tests/skills/setup-test-status.test.cjs", "tests/skills/setup-instructions.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T8 — Offer each starter model alone and remove the test generations

## Place in the sequence

- **Blocked by:** T7 — Run the studio check once and record that it passed or was skipped · **Blocks:** T19 — Lead the director from the first launch through every step; T21 — Prove the order, the clean repository, and the speed on whole films · **Wave:** 4, because it needs the results of T7.
- **Lane:** shares `setup-rules.cjs` with T2, T7; `setup.cjs` with T7; `setup.md` with T7, T19; `setup-instructions.test.cjs` with T7, T19 — serialized with them.

## Why (user story)

> **As a** director
> **I want** to choose models when I plan a film
> **So that** different films can use different models
>
> — `spec.md §4, US-04, verbatim` · full text: [spec.md](../spec.md)

This task lets the director download just the model the film needs and removes trial generations, which the spec rules out.

## Inlined context

> - A starter model is offered for download on its own, with a warning if it is not proven that this computer can run it. The image model no longer has to work before the video model may be downloaded. The rules about consent, source, size, checksum, and free space stay.
>
> — `sad.md §6, Rules behind models, verbatim` · full text: [sad.md](../sad.md)

> - The code for test generations and the test project is removed. This closes the second open question in spec §8. An existing test project stays off the film list, and the director can delete it in the studio.
> - Fields of the old setup record stay readable although nothing writes them any more.
>
> — `sad.md §11, Accepted debt, verbatim` · full text: [sad.md](../sad.md)

> - Testing models with trial generations. The owner considers them unnecessary: real work on the film shows how a model performs.
>
> — `spec.md §3, Non-goals, verbatim` · full text: [spec.md](../spec.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

JSON files only, no SQL migration.

`startedAt`, `completedAt`, `launchChoice`, `refusals`, `testProject`, `models.*.test`, and offers and consents of the kinds `test` and `deletion`. They stay valid and are kept when saving. `models` with the keys `image` and `video` stays required, so older tools can still read the file. `testProject` is still read, to keep that project off the film list.

— `data-model.md §Parts no longer written, verbatim` · full text: [data-model.md](../data-model.md)

## API contract

| Command | Purpose | Writes the record | Criteria |
|---|---|---|---|
| `download list --model M` | Offer the files of one starter model | Yes | AC-09 |
| `consent`, `download start`, `download status`, `download stop`, `compare` | As in the setup contract §5 | As there | AC-09 |

**Removed:** `test offer`, `test start`, `test status`, `test wait`, `test cancel`, `finish`, `remove-test-project`, the option `--model` of `check`, and the answers `just_launch`, `decline_continue`, `decline_recheck`, and `video_plays`. They give `input.invalid`.

— `contracts/cli.md §2, commands, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

`M` is `image` or `video` and is now required, so that each starter model is offered alone. The output of the setup contract gains one field:

```json
{"fit": {"verdict": "not_proven", "reason": "need_not_established", "memory": {"needed": null, "available": 16000000000}}}
```

- `verdict` and `reason` have the values of the setup contract §4. When the verdict is not `fits`, the agent says before asking for consent that this computer is not proven to run the model.
- The video model no longer waits for the image model: the `withheld` reason `image_first` and the code `model.image_first` are gone.
- The rules for consent, source, size, checksum, and free space do not change.

— `contracts/cli.md §2, download list, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

- **Removed from `setup.cjs`:** the commands and answers named in §2, and the codes `test.failed`, `test.in_progress`, `test.not_running`, `test.unknown_result`, `project.changed`, `model.image_first`, `file.not_compared`, and `engine.restart_needed`. `status` and `check` have a new output.
- **Kept for older data:** `progress.cjs test-project` and `project.is_setup_test`, so that an existing test project never appears as a film.

— `contracts/cli.md §10, Compatibility, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

## Acceptance criteria

### AC-09 (US-04) — error, the chosen model is not installed

> **Given** the director chose a local model that is not installed
> **When** the agent checks it
> **Then** for a starter model the agent offers the download under the existing consent rules, on its own and whether or not the other starter model is installed or confirmed, saying beforehand if it is not proven that this computer can run it; for any other model it explains what the director has to install; the plan can still be approved, and only the work that needs this model waits
>
> — `spec.md §5, AC-09, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [x] `setup.cjs`: `download list` requires `--model` and returns `fit`
- [x] `setup-rules.cjs`: remove the `image_first` rule
- [x] `setup.cjs`, `setup-rules.cjs`: remove the commands `test …`, `finish`, and `remove-test-project` with the code only they use; keep reading and saving the old fields
- [x] Delete the test files that only cover removed commands, and move any case that still matters
- [x] `references/setup.md`: remove the commands, answers, and codes that are gone

## Edge cases

| Case | Behaviour |
|---|---|
| Only the video model is asked for, and the image model is missing | The video model is offered |
| Memory need is not established | `fit.verdict` is `not_proven`, and the offer is still made |
| `download list` without `--model` | `input.invalid` |
| An old record has a running or finished test | It opens and is saved without loss |
| An old test project exists in the studio | Never deleted, and still kept off the film list |

## Definition of Done

- [x] `node --test tests/skills/setup-consent-rules.test.cjs` and `node --test tests/skills/setup-path.test.cjs` pass, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [x] rules for consent, source, size, checksum, and free space keep their tests
- [x] a record with old test data is unchanged after a save
- [x] the diff is mostly deletion; no removed function is still referenced
- [x] `node --check` passes for every changed script (the repository has no linter for them)
- [x] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
