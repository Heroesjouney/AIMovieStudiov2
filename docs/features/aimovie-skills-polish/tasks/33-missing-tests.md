---
id: T33
title: "Test the studio start, the tutor instructions, and hidden keys"
layer: "tests"
deps: ["T4"]
blocks: []
acs: ["AC-26","AC-28","AC-29"]
files_hint: ["tests/skills/start.test.cjs","tests/skills/instructions.test.cjs","tests/skills/recording.test.cjs"]
owner: "neskor"
estimate: "S"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T33 — Test the studio start, the tutor instructions, and hidden keys

A fix from the [review of 2026-12-29](../_review/review-2026-12-29.md).

## Findings to fix

- The trace found no test of the outcome for AC-26 (checked only in the live run), AC-28 (instruction only), and AC-29 (redaction works but is untested). The AC-28 test can check that the instruction is present, not the quality of an explanation.

## Acceptance criteria

### AC-26 (US-09) — happy path

> **Given** the studio is installed but not running
> **When** the director asks to open it
> **Then** the agent starts it, confirms that it responds, gives a link, and says separately whether local generation is ready
>
> — `spec.md §5, AC-26, verbatim` · full text: [spec.md](../spec.md)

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

## Definition of Done

- [x] each of the three criteria has a test that fails when the behaviour is removed
- [x] the new tests fail when the checked behaviour is removed
- [x] the whole suite passes: `node --test "tests/skills/*.test.cjs"`
- [x] `node --check` passes for every changed script
- [x] no file under `backend/` or `frontend/` changed
