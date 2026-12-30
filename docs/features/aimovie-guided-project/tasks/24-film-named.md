---
id: T24
title: "Refuse film work that names no project"
layer: "ports"
deps: ["T14","T21"]
blocks: ["T25","T22"]
acs: ["AC-04","AC-11","AC-12"]
files_hint: [".agents/skills/aimovie-cli/scripts/studio.cjs","tests/skills/order-all-operations.test.cjs","docs/features/aimovie-guided-project/contracts/cli.md"]
owner: "neskor"
estimate: "S"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T24 — Refuse film work that names no project

A fix from the [review of 2026-12-30](../_review/review-2026-12-30.md).

## Findings to fix

- **R1.** Without `project_id` the guard returns before the order check, and the studio saves the work in a stray project `default`. Affects `create_scene`, `create_shot`, `create_asset`, `upload_image`, `upload_video`, `import_screenplay`, `upload_screenplay`, `render_previs_to_mp4`. Refuse them and point to the project step. Evidence: `studio.cjs:844`, `backend/core/schemas/scene.py:72`.
- **R20.** The test over all operations always names a project, so it cannot see R1, and accepts any failure as a refusal. Omit the ID and assert the code and step. Evidence: `order-all-operations.test.cjs:75-108`.

## Acceptance criteria

### AC-04 (US-02) — error, something does not work

> **Given** the generation engine is missing or does not answer
> **When** the studio check reports it
> **Then** the agent says what is wrong and how to fix it, and offers a choice: fix it now, or skip this step and go on to the film, knowing that local images and video will wait until it is fixed; until the check has passed or the director has skipped it, work of step 3 and later waits for every film on this computer, while looking at films and asking questions stay possible
>
> — `spec.md §5, AC-04, verbatim` · full text: [spec.md](../spec.md)

### AC-11 (US-05) — domain invariant, no jumping ahead

> **Given** the studio check on this computer, or an earlier flow step of the film or of the scene concerned, is neither finished nor skipped
> **When** the director asks for work that belongs to a later step, such as a video before there is a plan
> **Then** the work does not start, even if it is free and even if the agent tries to start it, and nothing in the film changes; the agent says where the film is and what is missing, and offers the missing step
>
> — `spec.md §5, AC-11, verbatim` · full text: [spec.md](../spec.md)

### AC-12 (US-05) — domain invariant, no work without a film

> **Given** there is no project for the film yet
> **When** the director asks for a scene, image, video, sound, or trial of any kind
> **Then** the agent offers to create the project first and makes nothing before it exists; this step cannot be skipped
>
> — `spec.md §5, AC-12, verbatim` · full text: [spec.md](../spec.md)

## Definition of Done

- [x] every operation that changes film work is refused with the missing project step when no project is named, and the studio receives nothing
- [x] the new tests fail without the fix
- [x] the whole suite passes: `node --test tests/skills/*.test.cjs`
- [x] `node --check` passes for every changed script
