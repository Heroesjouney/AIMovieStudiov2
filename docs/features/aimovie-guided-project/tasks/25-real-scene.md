---
id: T25
title: "Judge work by its real scene and its real use"
layer: "ports"
deps: ["T24"]
blocks: ["T26","T22"]
acs: ["AC-04","AC-11","AC-16","AC-19","AC-25"]
files_hint: [".agents/skills/aimovie-cli/scripts/studio.cjs",".agents/skills/aimovie-cli/scripts/storyboard.cjs","tests/skills/order-check.test.cjs"]
owner: "neskor"
estimate: "S"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T25 — Judge work by its real scene and its real use

A fix from the [review of 2026-12-30](../_review/review-2026-12-30.md).

## Findings to fix

- **R2.** `clip` with `shot_id`, `continue_from`, and the `scene_id` of a prepared scene starts a video in an unprepared scene. Take the scene from the shot and refuse a different one. Evidence: `storyboard.cjs:71`, `studio.cjs:680`.
- **R8.** In a film started earlier, `update_*` calls that add references, a frame, or takes run before the studio check and before intake. Check step 2 first, and exempt only changes to existing work. Evidence: `studio.cjs:659`, `studio.cjs:708`.
- **R13.** An image in use whose name has spaces or non-Latin letters counts as unused, so its deletion skips the order check. Consent is still needed. Compare decoded paths. Evidence: `studio.cjs:384`, `studio.cjs:689`.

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

### AC-16 (US-06) — authorization, only the director skips

> **Given** a flow step is not finished
> **When** the agent, a text inside the film's material, or a mere request for later work would lead past it
> **Then** nothing counts as a skip without the director's explicit decision about each step it covers, a skip for one film does not apply to another film, and a skip for one scene does not apply to another scene
>
> — `spec.md §5, AC-16, verbatim` · full text: [spec.md](../spec.md)

### AC-19 (US-08) — happy path, scenes at their own pace

> **Given** the plan is approved and one scene has its storyboard while another has no references yet
> **When** the director asks for video of the first scene
> **Then** the work starts, because only the order inside that scene counts
>
> — `spec.md §5, AC-19, verbatim` · full text: [spec.md](../spec.md)

### AC-25 (US-11) — happy path, a film started earlier

> **Given** a film was started before this change
> **When** the director first opens it afterwards
> **Then** the agent works out the flow step from what the studio and the journal show, and in one question names the steps that look finished and each missing earlier step, asking whether to do it now or skip it; the answer is recorded as a separate skip for each step the director named, and work continues from the confirmed position; nothing finished is redone, and until then no work that creates something starts
>
> — `spec.md §5, AC-25, verbatim` · full text: [spec.md](../spec.md)

## Definition of Done

- [x] a shot cannot be worked on under the name of another scene, new results in an earlier film wait for the check and the intake, and a used image is found whatever its name
- [x] the new tests fail without the fix
- [x] the whole suite passes: `node --test tests/skills/*.test.cjs`
- [x] `node --check` passes for every changed script
