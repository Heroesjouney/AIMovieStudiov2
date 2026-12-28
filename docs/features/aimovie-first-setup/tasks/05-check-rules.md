---
id: T5
title: "Judge files, nodes, memory, and the next step from given facts"
layer: "domain"
deps: ["T2", "T3"]
blocks: ["T7", "T8"]
acs: ["AC-03", "AC-04", "AC-06", "AC-10b"]
files_hint: [".agents/skills/aimovie-start/scripts/setup-rules.cjs", "tests/skills/setup-check-rules.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T5 — Judge files, nodes, memory, and the next step from given facts

## Place in the sequence

- **Blocked by:** T2 — Store the setup record with a lock, validation, and safe replacement, T3 — Create the approved source list and check it against the studio workflows · **Blocks:** T7 — Report on the computer with the check command, T8 — Decide what may be offered, agreed to, and downloaded · **Wave:** 2, because it needs the results of T2, T3.
- **Lane:** shares `setup-rules.cjs` with T2, T3, T4, T8, T12, T13, T14 — serialized with them.

## Why (user story)

> **As a** director
> **I want** a plain verdict on my computer and what is missing
> **So that** I can decide whether to spend time and disk space
>
> — `spec.md §4, US-02, verbatim` · full text: [spec.md](../spec.md)

This task holds the judgement behind the check report.

## Inlined context

> - A file present on disk is compared by name, folder, size, and modification date. With a silent engine, a file that is not found is "not checked", because the engine may use other folders. Only an engine that answers can prove a file or node missing.
> - The verdict is "fits" only when the source list states a memory need and the computer meets it. It is "does not fit" when a stated need is missed. Otherwise it is "not proven". The video model on an Apple computer is always "not proven" for now.
>
> — `sad.md §6, Rules behind the check, abridged` · full text: [sad.md](../sad.md)

> - **Verified** means `match` or `not_published`. For `not_published` the report says that only the size was checked.
> - The entry holds only while path, size, and date equal the disk, and `expectedSha256` equals the source list. Otherwise the file is compared again before a test.
> - A file that is present without an entry is reported as "present, checksum not compared yet". It is not reported as installed.
> - A `mismatch` file is never changed, whoever put it there.
>
> — `data-model.md §Entities, checked_file, abridged` · full text: [data-model.md](../data-model.md)

> The tool follows the style of the existing skill scripts: small commands over modules that hold the rules. The rules take their input as data and have no network access, so they can be tested without a studio or an engine.
>
> — `sad.md §5, module boundaries, abridged` · full text: [sad.md](../sad.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

Read-only: the record's `files`, `models`, and `download`, and the source list. No DB changes.

## API contract

| File state | Meaning |
|---|---|
| `installed` | Verified. `checksum` says `match`, or `not_published` when only the size was checked |
| `not_compared` | In place with the right size, but the checksum was not compared yet. Run `compare` |
| `mismatch` | In place but different from the approved source list. It stays untouched, and the director can move it |
| `partial` | Setup's own unfinished or damaged download |
| `missing` | An engine that answers does not have it |
| `not_checked` | Not found while the engine is silent. It is not called missing |

— `contracts/cli.md §4, file states, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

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

— `contracts/cli.md §4, nextStep, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

- `reason` of a verdict: `null`, `memory_too_small`, `need_not_established`, `memory_unknown`, or `apple_computer` (video only).

## Acceptance criteria

### AC-03 (US-02) — happy path, check

> **Given** the director accepted setup
> **When** the agent checks the computer
> **Then** the director sees a separate verdict for the image model and the video model (fits, does not fit, or not proven), whether the generation engine responds and runs on this computer, which add-on nodes and starter files are present, missing, or could not be checked, which starter files are present but do not match the approved source list, and how much free space there is, and nothing has been downloaded or changed; if the engine is remote or its location cannot be confirmed, the agent says that setup covers only local generation and offers no downloads
>
> — `spec.md §5, AC-03, verbatim` · full text: [spec.md](../spec.md)

### AC-04 (US-02) — error, unsuitable computer

> **Given** the verdict for the image model or the video model is "does not fit" or "not proven"
> **When** the agent reports the check
> **Then** the agent names the affected model and what does not fit or is not proven, says that success is not guaranteed, and asks whether to try; if the director agrees, only the image model is downloaded and tested first, and the video model is offered only after the test image succeeds
>
> — `spec.md §5, AC-04, verbatim` · full text: [spec.md](../spec.md)

### AC-06 (US-02) — cross-context, engine does not answer

> **Given** the generation engine is not responding
> **When** the agent checks the starter files
> **Then** the engine is called not responding rather than missing, the director is asked whether it is installed if its folder is not known, files that cannot be confirmed are shown as not checked rather than missing, no download of them is offered on that basis, and models confirmed earlier stay confirmed
>
> — `spec.md §5, AC-06, verbatim` · full text: [spec.md](../spec.md)

### AC-10b (US-03) — domain invariant, file that does not match

> **Given** a file with a starter file's name is already in place, setup did not download it, and its size or published checksum differs from the approved source list
> **When** the agent reports the check, prepares a download, or compares the checksum before the first test
> **Then** the file is shown as present but not matching, is never overwritten, moved, or used for a test, and the agent explains that the director can move it and then continue; setup may replace only its own incomplete or damaged download
>
> — `spec.md §5, AC-10b, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [ ] `setup-rules.cjs`: file state from disk facts, the source list, the record, and what the engine says
- [ ] Verdict and reason from memory and platform
- [ ] Node states; `not_checked` while the engine is silent
- [ ] `nextStep` and `continueWith`, in the order of the table above
- [ ] `setup-check-rules.test.cjs`: a table of cases for each function

## Edge cases

| Case | Behaviour |
|---|---|
| The engine is silent and a file is not found | `not_checked`, never `missing` |
| A file has the right size but no comparison | `not_compared`, not `installed` |
| A need is stated but memory cannot be read | `not_proven` with `memory_unknown` |
| One model is blocked and the other is not | `attention`, and `continueWith` names the other |

## Definition of Done

- [ ] `node --test tests/skills/setup-check-rules.test.cjs` passes, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [ ] the functions import no network or file module
- [ ] every value of the two tables above appears in a test
- [ ] the video model on an Apple computer is always `not_proven`
- [ ] `node --check` passes for every changed script (the repository has no linter for them)
- [ ] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
