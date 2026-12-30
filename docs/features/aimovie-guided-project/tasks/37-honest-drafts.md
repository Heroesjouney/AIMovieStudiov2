---
id: T37
title: "Export a draft only when it shows a ready scene, and name its real file"
layer: "ports"
deps: ["T36"]
blocks: ["T39","T22"]
acs: ["AC-20"]
files_hint: [".agents/skills/aimovie-cli/scripts/studio.cjs","tests/skills/export-scenes.test.cjs","docs/features/aimovie-guided-project/contracts/cli.md"]
owner: "neskor"
estimate: "S"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T37 — Export a draft only when it shows a ready scene, and name its real file

A fix from the [second review of 2026-12-30](../_review/review-2026-12-30-2.md).

## Findings to fix

- **R30.** A draft starts although no clip in the edit belongs to a ready scene. Refuse with `export.nothing_ready` and name the ready scenes missing from the edit. Evidence: `studio.cjs:2797-2817`.
- **R36.** `export draft --out` into a missing folder returns `done` with a path that was never written. It did so before this feature. Report the failure and the studio path. Evidence: `studio.cjs:2738-2741`, `:2784`.

## Acceptance criteria

### AC-20 (US-08) — error, finished film with unfinished scenes

> **Given** at least one planned scene has a video step that is neither finished nor skipped
> **When** the director asks for the finished film
> **Then** the agent names the unfinished scenes and offers to complete them, to skip only their video step, to leave them out of the finished film, or to export a draft that is clearly called a draft; a scene whose video step is skipped stays in the film with what it has, such as its frames, while leaving a scene out changes the plan with the director's words and deletes nothing in the studio; a draft contains only the scenes whose video step is finished or skipped and that have something to show, and the agent names the scenes left out; with no such scene nothing is exported and the agent says what is missing; a draft does not finish the last flow step and skips nothing
>
> — `spec.md §5, AC-20, verbatim` · full text: [spec.md](../spec.md)

## Definition of Done

- [x] a draft without a clip of a ready scene is refused before the render, and a draft that could not be written is not reported as written
- [x] the new tests fail without the fix
- [x] the whole suite passes: `node --test tests/skills/*.test.cjs`
- [x] `node --check` passes for every changed script
