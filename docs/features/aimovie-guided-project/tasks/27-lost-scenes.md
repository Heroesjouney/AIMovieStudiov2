---
id: T27
title: "Report a deleted scene in a film without planned scenes"
layer: "domain"
deps: ["T12"]
blocks: ["T33","T22"]
acs: ["AC-07","AC-22"]
files_hint: [".agents/skills/aimovie-guide/scripts/flow.cjs","tests/skills/films.test.cjs","docs/features/aimovie-guided-project/data-model.md"]
owner: "neskor"
estimate: "S"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T27 — Report a deleted scene in a film without planned scenes

A fix from the [review of 2026-12-30](../_review/review-2026-12-30.md).

## Findings to fix

- **R3.** When the plan has no `scenes` (skipped, or approved in the previous version), a scene deleted in the studio is not reported as lost, and the film moves on to export. Add the scenes known to the journal, and the rule to `data-model.md`. Evidence: `flow.cjs:168-170`, `flow.cjs:361`.

## Acceptance criteria

### AC-07 (US-03) — cross-context, the studio has changed

> **Given** something that finished a flow step, such as a scene or a frame, has since been removed in the studio
> **When** the film is opened again
> **Then** that step no longer counts as finished, the agent says what is missing, and the flow returns to that step for the affected scene only
>
> — `spec.md §5, AC-07, verbatim` · full text: [spec.md](../spec.md)

### AC-22 (US-09) — cross-context, the project is deleted in the studio

> **Given** the director deleted the film's project in the studio
> **When** the agent next looks at the film
> **Then** the film folder with its journal and working files is still there, the agent says that the scenes and media are gone, and removes nothing from the film folder without consent; the film returns to the project step, and the agent offers to create a new project linked to the same journal and film folder, with the plan kept and the lost results shown as missing
>
> — `spec.md §5, AC-22, verbatim` · full text: [spec.md](../spec.md)

## Definition of Done

- [x] a scene deleted in the studio is named as lost and reopens step 6, also with a skipped plan or a plan of the previous version
- [x] the new tests fail without the fix
- [x] the whole suite passes: `node --test tests/skills/*.test.cjs`
- [x] `node --check` passes for every changed script
