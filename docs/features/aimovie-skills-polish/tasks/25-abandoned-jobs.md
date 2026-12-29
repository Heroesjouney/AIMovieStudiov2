---
id: T25
title: "Find saved results of abandoned and partly finished jobs"
layer: "app"
deps: ["T15","T21"]
blocks: ["T32"]
acs: ["AC-13","AC-15"]
files_hint: [".agents/skills/aimovie-cli/scripts/studio.cjs",".agents/skills/aimovie-guide/scripts/journal.cjs","docs/features/aimovie-skills-polish/contracts/cli.md",".agents/skills/aimovie-guide/references/generation.md","tests/skills/review.test.cjs","tests/skills/jobs.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T25 — Find saved results of abandoned and partly finished jobs

A fix from the [review of 2026-12-29](../_review/review-2026-12-29.md).

## Findings to fix

- **R4** (finding): Abandoned-job review fetches saved frames and an audio listing but does not inspect those results before reporting a lost job as missing. Match saved files against the recorded job or surface ambiguous candidates before releasing it. Evidence: `.agents/skills/aimovie-cli/scripts/studio.cjs:921`, `.agents/skills/aimovie-cli/scripts/studio.cjs:1210`, `.agents/skills/aimovie-cli/scripts/studio.cjs:1248`.
- **R12** (finding): High. Take times are UTC without a zone but are parsed as local time. In Europe/Kyiv a saved take whose job was lost is reported as `not_found`, so the director could release it and pay again. Read zone-less studio times as UTC and test several time zones. Reproduced. Evidence: `.agents/skills/aimovie-cli/scripts/studio.cjs:1217`, `backend/api/routes_shots.py:1485`.
- **R23** (finding): Medium. Reviewing an abandoned angles job checks only its first part and can report `failed` when another part was saved. Check every part. Reproduced. Evidence: `.agents/skills/aimovie-cli/scripts/studio.cjs:1242`.
- **R24** (finding): Medium. A partly finished long take is reported with nothing saved, although the studio kept a take. Contract `generation.failed`. Read the take for `partial_failure` too. Reproduced. Evidence: `.agents/skills/aimovie-cli/scripts/studio.cjs:1077`, `.agents/skills/aimovie-cli/scripts/studio.cjs:1124`.
- **R25** (finding): Medium. An abandoned long take without a saved result always reads as `still_running`, and the instructions say not to release it. Add a finding or release rule for this case. Reproduced. Evidence: `.agents/skills/aimovie-cli/scripts/studio.cjs:1235`, `.agents/skills/aimovie-guide/references/generation.md`.

## Acceptance criteria

### AC-13 (US-04) — cross-context, lost work

> **Given** the studio was restarted and no longer recognises an earlier paid generation
> **When** the agent looks for its result
> **Then** the step is shown as having an unknown result, and the agent does not start it again until the existing results are checked and the director agrees
>
> — `spec.md §5, AC-13, verbatim` · full text: [spec.md](../spec.md)

### AC-15 (US-04) — error, abandoned reservation

> **Given** a session ended while a step was reserved, and the director confirms that it is no longer working
> **When** a later session reaches that step
> **Then** the agent looks at the saved results first, asks for consent before any check that could spend money beyond what the director already agreed to (AC-12), and releases the reservation only after telling the director what it found and getting their confirmation
>
> — `spec.md §5, AC-15, verbatim` · full text: [spec.md](../spec.md)

## Definition of Done

- [x] saved frames, sounds, angles, and takes are found in every time zone, and a long take has a documented way out
- [x] the new tests fail before the fix and pass after it
- [x] the whole suite passes: `node --test "tests/skills/*.test.cjs"`
- [x] `node --check` passes for every changed script
- [x] no file under `backend/` or `frontend/` changed
