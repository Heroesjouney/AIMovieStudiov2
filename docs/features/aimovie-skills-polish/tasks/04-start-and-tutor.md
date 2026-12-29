---
id: T4
title: "Report start problems by code and align the start and tutor skills"
layer: "ports"
deps: []
blocks: ["T20"]
acs: ["AC-26", "AC-27", "AC-28", "AC-29"]
files_hint: [".agents/skills/aimovie-cli/scripts/start.cjs", ".agents/skills/aimovie-cli/scripts/python.cjs", ".agents/skills/aimovie-start/SKILL.md", ".agents/skills/aimovie-tutor/SKILL.md", "tests/skills/start.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T4 — Report start problems by code and align the start and tutor skills

## Place in the sequence

- **Blocked by:** nothing · **Blocks:** T20 — Run one film from idea to export in the real studio · **Wave:** 1, because it needs no other task.
- **Lane:** own lane.
- **Before starting:** `aimovie-tutor/SKILL.md` had uncommitted changes when this task was written. Commit or settle them first.

## Why (user story)

> **As a** director
> **I want** the studio started and checked for me
> **So that** I can begin work without a terminal
>
> — `spec.md §4, US-09, verbatim` · full text: [spec.md](../spec.md)

> **As a** director
> **I want** explanations of the real interface in my language
> **So that** I can do things myself when I want to
>
> — `spec.md §4, US-10, verbatim` · full text: [spec.md](../spec.md)

This task makes a failed start explainable in plain words, and checks that the tutor teaches the real interface (US-10) without asking for keys.

## Inlined context

> No input. Output is unchanged: `{"reused", "health", "pid", "log"}`. It starts only the backend. The `aimovie-start` skill starts the rest and reports local generation separately (AC-26). The refusals below cover AC-27.
>
> — `contracts/cli.md §4, Start, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

> - The spec does not say what happens when the studio is started but does not respond in time. "Open the studio" shows it as a failed start. The waiting time is not set yet.
>
> — `sad.md §6, «Open the studio», flags, abridged` · full text: [sad.md](../sad.md)

> | Concept | Convention | Where defined |
> |---|---|---|
> | Secrets | Keys and tokens never enter the journal, output, or logs | existing `studio.cjs` redaction |
> | Language | Replies in the director's language; tool output and skill files in English | existing skills |
>
> — `sad.md §8, Secrets and language, abridged` · full text: [sad.md](../sad.md)

> - Every instruction in the four skills matches what the studio really does, including its limits.
>
> — `spec.md §2, Goals, abridged` · full text: [spec.md](../spec.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

No DB changes.

## API contract

- `start.cjs`: no input; output stays `{"reused", "health", "pid", "log"}`.

| Code | Exit | When |
|---|---|---|
| `studio.unexpected_service` | 2 | Another program answers or holds port 8001. It is left running |
| `studio.part_missing` | 2 | The studio files or a suitable Python are missing. `details.part`. Nothing is started |
| `studio.start_failed` | 1 | The backend stopped, or did not respond in 60 seconds. `details.log` |

— `contracts/cli.md §4, Refusals, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

## Acceptance criteria

### AC-26 (US-09) — happy path

> **Given** the studio is installed but not running
> **When** the director asks to open it
> **Then** the agent starts it, confirms that it responds, gives a link, and says separately whether local generation is ready
>
> — `spec.md §5, AC-26, verbatim` · full text: [spec.md](../spec.md)

### AC-27 (US-09) — error

> **Given** a required part of the studio is missing or another program occupies its place
> **When** the director asks to open it
> **Then** the agent says in plain words what is missing, starts nothing in its place, and leaves the other program running
>
> — `spec.md §5, AC-27, verbatim` · full text: [spec.md](../spec.md)

### AC-28 (US-10) — happy path

> **Given** the director asks how to do something in the studio
> **When** the agent explains
> **Then** the answer is in the director's language, uses the exact names shown in the interface, and says what should be visible after each action
>
> — `spec.md §5, AC-28, verbatim` · full text: [spec.md](../spec.md)

### AC-29 (US-10) — authorization, private keys

> **Given** a cloud service key is needed
> **When** the director asks for help connecting the service
> **Then** the agent points to the settings screen, does not ask for the key in the conversation, and never shows a saved key
>
> — `spec.md §5, AC-29, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [ ] `start.cjs`: return the three codes as one JSON line on stderr, with the exit codes above
- [ ] `python.cjs`: let the caller tell a missing Python from other errors, so that `details.part` can name it
- [ ] `aimovie-start/SKILL.md`: map each code to plain words; report the studio and local generation separately; never stop another program
- [ ] `aimovie-tutor/SKILL.md`: give exact interface names, what should be visible after each action, and Settings for keys; check every name it uses against `frontend/src/components`
- [ ] Write `tests/skills/start.test.cjs` with a foreign server on the port, a missing installation, and a missing Python

## Edge cases

| Case | Behaviour |
|---|---|
| Another program answers on port 8001 | `studio.unexpected_service`; that program keeps running |
| The port is taken but nothing answers | `studio.unexpected_service`; nothing is started |
| The backend stops during start | `studio.start_failed` with the log path |
| The director pastes or asks for a key | The tutor points to Settings, does not repeat the key, and says only whether it is set |

## Definition of Done

- [ ] `node --test tests/skills/start.test.cjs` passes, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [ ] tests cover each code and show that no backend process was started after a refusal
- [ ] every button and tab name in the tutor skill exists in the frontend source
- [ ] both skills say that replies are in the director's language
- [ ] `node --check` passes for every changed script (the repository has no linter for them)
- [ ] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
