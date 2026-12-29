---
id: T5
title: "Identify the generation engine on Windows"
layer: "infra"
deps: []
blocks: ["T7"]
acs: ["AC-03"]
files_hint: [".agents/skills/aimovie-start/scripts/engine.cjs", "tests/skills/setup-engine.test.cjs", "tests/skills/setup-real-parts.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T5 — Identify the generation engine on Windows

## Place in the sequence

- **Blocked by:** nothing · **Blocks:** T7 — Run the studio check once and record that it passed or was skipped · **Wave:** 1, because it depends on nothing.
- **Lane:** own lane.

## Why (user story)

> **As a** director
> **I want** one general check that the studio works, at the first launch only
> **So that** later launches take me straight to my film
>
> — `spec.md §4, US-02, verbatim` · full text: [spec.md](../spec.md)

Without this, no engine on Windows is ever confirmed as local, and the starter downloads are refused there.

## Inlined context

> - Engine identification works only on macOS and Linux today. On Windows no engine is ever confirmed as local, so the starter downloads are always refused there.
>
> — `sad.md §2, Technical constraints, verbatim` · full text: [sad.md](../sad.md)

> - **The engine is identified on Windows too.** Downloads still need proof that the engine runs on this computer. The proof is added for Windows instead of weakening the rule. The studio check itself needs only an answer from the engine.
>
> — `sad.md §4, The engine is identified on Windows too, verbatim` · full text: [sad.md](../sad.md)

> | Risk / debt | Severity | Mitigation | Owner |
> |---|---|---|---|
> | Identifying the engine on Windows is not proven. Windows does not easily show the folder in which a program was started | High | Use the program's command line and location; if that is not enough, ask for the ComfyUI folder and verify it. Confirm in the live run | neskor |
>
> — `sad.md §11, Identifying the engine on Windows, abridged` · full text: [sad.md](../sad.md)

> | Concept | Convention | Where defined |
> |---|---|---|
> | Platform differences | Only `engine.cjs` and the existing Python lookup know the operating system | here |
>
> — `sad.md §8, Platform differences row, abridged` · full text: [sad.md](../sad.md)

> | Aspect | Target | Measurement |
> |---|---|---|
> | Platforms | the studio check gives the same kinds of answers on 3 systems: Windows, macOS, Linux | automated tests with simulated systems, plus 1 live run on Windows |
>
> — `spec.md §6, Platforms row, abridged` · full text: [spec.md](../spec.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

No DB changes.

## API contract

| Field | Meaning |
|---|---|
| `engine.scope` | `local`, `remote`, or `unconfirmed`. An engine that answers passes the check with any scope; only downloads need `local` |
| `engine.ask` | `installed` when a silent engine has no known folder. `folder` when the engine answers but its folder could not be found, as may happen on Windows. Otherwise `null`. The agent asks and sends `answer` |

— `contracts/cli.md §2, engine.scope and engine.ask, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

| Input | Effect |
|---|---|
| `{"answer": "engine_folder", "path": "...", "words"}` | The folder is saved only after it is verified as the ComfyUI folder of the program that answers |

| Code | When |
|---|---|
| `engine.folder_not_verified` | The folder is not ComfyUI, or not the one that answers. `details.reason` |

— `contracts/cli.md §2, answer engine_folder, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

## Acceptance criteria

### AC-03 (US-02) — happy path, studio check

> **Given** the studio check is running on Windows, macOS, or Linux
> **When** it finishes
> **Then** the director learns whether the studio and the generation engine answer, which models are installed, what graphics memory there is, and how much disk space is free, with anything that could not be found out called unknown; nothing has been generated, downloaded, or changed, and no model is called confirmed because of this check
>
> — `spec.md §5, AC-03, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [x] `engine.cjs`: on Windows, find the process that listens on the port, its start time, and its command line with the tools Windows ships, without administrator rights
- [x] `engine.cjs`: accept the folder only if the command line or program location leads to a `main.py` that belongs to ComfyUI; cover the portable build with its bundled Python
- [x] `engine.cjs`: verify a folder named by the director against the program that answers
- [x] `engine.cjs`: the same process facts for the studio server, so that `settingsFreshness` works on Windows
- [x] Tests: simulated command output for Windows, macOS, and Linux

## Edge cases

| Case | Behaviour |
|---|---|
| The command line holds a relative path | Folder unknown, so `ask` is `folder`; it is never guessed |
| Paths with spaces, Cyrillic letters, or another drive | Recognized |
| Process details are not readable | `unconfirmed`, and the check can still pass |
| The director names a ComfyUI folder that is not the one running | `engine.folder_not_verified` |
| macOS and Linux | Behave exactly as before |

## Definition of Done

- [x] `node --test tests/skills/setup-engine.test.cjs` passes, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [x] the existing macOS and Linux tests pass unchanged
- [x] no command changes a system setting or needs administrator rights
- [x] the live proof on Windows is left to T22 and named there
- [x] `node --check` passes for every changed script (the repository has no linter for them)
- [x] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
