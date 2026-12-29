---
id: T32
title: "Refuse unknown fields and align commands with the contract"
layer: "app"
deps: ["T18","T22","T23","T24","T25","T26","T27","T28","T29","T30","T31"]
blocks: []
acs: ["AC-08"]
files_hint: [".agents/skills/aimovie-cli/scripts/studio.cjs",".agents/skills/aimovie-cli/scripts/storyboard.cjs",".agents/skills/aimovie-guide/scripts/journal.cjs","docs/features/aimovie-skills-polish/contracts/cli.md",".agents/skills/aimovie-cli/SKILL.md","tests/skills/instructions.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T32 — Refuse unknown fields and align commands with the contract

A fix from the [review of 2026-12-29](../_review/review-2026-12-29.md).

## Findings to fix

- **R27** (finding): Medium. Unknown input fields are ignored: `continueFrom` instead of `continue_from` submits an ordinary video. Contract §1. Validate field names per command. Reproduced. Evidence: `.agents/skills/aimovie-cli/scripts/storyboard.cjs:31`, `.agents/skills/aimovie-guide/scripts/journal.cjs:337`.
- **R28** (finding): Low. Contract drift: a failed `call generate_shot_video` writes no error object; `generate_tts` reserves the whole project and cannot be resumed; `link-project` leaves done draft steps as done; `help` omits newer commands and advertises a refused one; `journal.not_recorded` is missing from the contract. Reproduced except the last and the help text. Evidence: `.agents/skills/aimovie-cli/scripts/studio.cjs:18`, `.agents/skills/aimovie-cli/scripts/studio.cjs:828`, `.agents/skills/aimovie-cli/scripts/studio.cjs:840`, `.agents/skills/aimovie-guide/scripts/journal.cjs:956`, `.agents/skills/aimovie-cli/scripts/studio.cjs:672`.

## Acceptance criteria

### AC-08 (US-02) — domain invariant

> **Given** two films share a name or a studio identity, or a journal belongs to a different copy of the studio
> **When** the agent looks for the film's journal
> **Then** the agent does not mix their records, explains the mismatch, and asks the director which film is meant; if the director confirms that the journal is for this film, it is linked to the current project with its plan and history kept and its done steps shown as needing a recheck, otherwise it stays unchanged, and the answer is recorded so that the same question is not asked again
>
> — `spec.md §5, AC-08, verbatim` · full text: [spec.md](../spec.md)

## Definition of Done

- [x] a misspelled field is refused by name, and help, errors, and the contract agree
- [x] the new tests fail before the fix and pass after it
- [x] the whole suite passes: `node --test "tests/skills/*.test.cjs"`
- [x] `node --check` passes for every changed script
- [x] no file under `backend/` or `frontend/` changed
