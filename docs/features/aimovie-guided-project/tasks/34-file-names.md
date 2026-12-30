---
id: T34
title: "Tie a file to its shot whatever its name"
layer: "ports"
deps: ["T26"]
blocks: ["T36","T22"]
acs: ["AC-11","AC-20"]
files_hint: [".agents/skills/aimovie-cli/scripts/studio.cjs","tests/skills/export-scenes.test.cjs","tests/skills/order-check.test.cjs"]
owner: "neskor"
estimate: "S"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T34 — Tie a file to its shot whatever its name

A fix from the [second review of 2026-12-30](../_review/review-2026-12-30-2.md).

## Findings to fix

- **R26.** Ready material, a frame, or a take whose file name has spaces or non-Latin letters is not tied to its scene in the edit, because an encoded path is compared with a raw one. A clip of an unready scene is accepted into the edit and the draft, and a ready film is refused with `export.scenes_not_ready`. Compare both paths in one form, and test a Cyrillic name with a space. Found by two reviewers. Evidence: `studio.cjs:651-657`, `backend/api/routes_assets.py:186-203`.
- **R35.** Ready material recorded for a shot counts as unused, so its deletion skips the order check. Consent is still needed. Include the journal's ready material. Evidence: `studio.cjs:684-695`.

## Acceptance criteria

### AC-11 (US-05) — domain invariant, no jumping ahead

> **Given** the studio check on this computer, or an earlier flow step of the film or of the scene concerned, is neither finished nor skipped
> **When** the director asks for work that belongs to a later step, such as a video before there is a plan
> **Then** the work does not start, even if it is free and even if the agent tries to start it, and nothing in the film changes; the agent says where the film is and what is missing, and offers the missing step
>
> — `spec.md §5, AC-11, verbatim` · full text: [spec.md](../spec.md)

### AC-20 (US-08) — error, finished film with unfinished scenes

> **Given** at least one planned scene has a video step that is neither finished nor skipped
> **When** the director asks for the finished film
> **Then** the agent names the unfinished scenes and offers to complete them, to skip only their video step, to leave them out of the finished film, or to export a draft that is clearly called a draft; a scene whose video step is skipped stays in the film with what it has, such as its frames, while leaving a scene out changes the plan with the director's words and deletes nothing in the studio; a draft contains only the scenes whose video step is finished or skipped and that have something to show, and the agent names the scenes left out; with no such scene nothing is exported and the agent says what is missing; a draft does not finish the last flow step and skips nothing
>
> — `spec.md §5, AC-20, verbatim` · full text: [spec.md](../spec.md)

## Definition of Done

- [x] a file with a Cyrillic name and a space is tied to its shot in the edit and the export, and ready material counts as used
- [x] the new tests fail without the fix
- [x] the whole suite passes: `node --test tests/skills/*.test.cjs`
- [x] `node --check` passes for every changed script
