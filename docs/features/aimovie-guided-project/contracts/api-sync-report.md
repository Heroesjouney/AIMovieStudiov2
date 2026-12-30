---
status: Draft
owner: "neskor"
reviewers: ["Tech Lead", "Security Lead"]
updated_at: "2026-12-30"
feature_size: "S"
---

# Contract sync report — aimovie-guided-project

Contract: [cli.md](./cli.md). The form comes from `target_surfaces: [cli]` in `sad.md`. Sources: `data-model.md`, `sad.md` §5 and §6, `spec.md` §4 and §5, `ux-flows.md`, ADR-0001 to 0004, the contracts of [aimovie-skills-polish](../../aimovie-skills-polish/contracts/cli.md) and [aimovie-first-setup](../../aimovie-first-setup/contracts/cli.md), and the current scripts and studio code. The contract covers only changes to those two. There is no `events.md`, because the feature publishes no events.

## Section A — field origins

Fields with the same origin share a row. **high**: a field of the data model. **medium**: computed, or response-only. **low**: taken only from a sequence message.

| Field | Origin | Confidence |
|---|---|---|
| all decisions: `words` | data-model.md → `words` of each entity | high |
| all journal writes: `key`, `revision` | data-model.md → journal | high |
| `flowStep`, `planSceneId`, `sceneId`, `extent` | data-model.md → conventions, scene reference, skip | high |
| `position`, `finished`, `needs[].reason`, `missing[]` | data-model.md → Derived values; sad.md §8 Refusals; spec AC-02, AC-11 | medium |
| `canSkip`, `extents` | data-model.md → skip constraints | high |
| `status.passedAt`, `skippedAt`; `check` | data-model.md → `studioCheck`; Derived values | high |
| `check.passed`, `studio`, `engine.state`, `graphicsMemory`, `volumes`, `problems` | spec AC-03, AC-04; sad.md §6 critical flow 2 | medium |
| `check.engine.folder`, `answer.engine_installed` | first-setup data-model.md → engine | high |
| `engine.ask: folder`, `answer.engine_folder` | sad.md §11, Windows risk | low |
| `download list` → `fit` | spec AC-09; first-setup contract §4 | medium |
| `approve-idea.description` | data-model.md → idea | high |
| `draft.models`, `scenes[]`, `references[]` | data-model.md → plan, plan scene, plan reference | high |
| `plan.invalid` new reasons, `plan.incomplete.missing` | data-model.md → plan constraints | high |
| `model.kind`, `modelId` | data-model.md → work model | high |
| `skip.steps[]`, `alreadyRecorded` | data-model.md → skip | high |
| `leave-out.scenes[]`, `leftOut` | data-model.md → left-out scene | high |
| `decline-takes.takes[]`, `ready-material.items[]` | data-model.md → `declinedTakes`, `readyMaterial` | high |
| `files folder` → `folder`, `filesFolder` | data-model.md → film folder | high |
| `files folder` → `contents`, `version`; `remove-folder` | sad.md §6 "Return to a film", note about consent; ux-flows US-09 | low |
| `files save` → `kind`, `place`, `askedPlaceTracked`, `usedAtStep` | sad.md §6 "Save material or a working file"; spec AC-13, AC-23 | medium |
| `files find` → `kind`, `checked`, `film` | spec AC-24; sad.md §6 "Find misplaced files" | medium |
| `files move` → `moved`, `kept[].reason` | sad.md §6, same flow | medium |
| `files leave.files` | data-model.md → `leftFiles` | high |
| `films[]`, `state` | spec AC-06, AC-22, AC-25; data-model.md → journal, `flow` | medium |
| `lastPosition` | data-model.md → last position | high |
| `review.scenes[]`, `lost`, `found`, `outsidePlan`, `unmatched` | spec AC-07, AC-26, AC-27; data-model.md → Derived values | medium |
| `review.skips`, `folder` | data-model.md → skip, film folder | high |
| `project.name`, `description`, `projectId` | studio schema `create_project`; data-model.md → journal | high |
| `project.linked` | sad.md §6 "Create the film's project or link a new one" | medium |
| `intake.answers[]`, `toDo` | data-model.md → intake, idea, storyboard, approved takes, finished export | high |
| `intake.looksFinished`, `complete`, `remaining` | sad.md §6 "Take in a film started earlier" | medium |
| `match.*`, `--plan-scene`, `--plan-reference`, `planScene`, `planReference` | data-model.md → first open point; plan scene, plan reference | high |
| `storyboard-answer.version`, `approved` | data-model.md → storyboard | high |
| `no-references` | data-model.md → `noReferences` | high |
| model object: `modelId`, `name`, `type`, `local`, `maxReferences` | studio driver list | high |
| model object: `kinds`, `installed`, `starter`, `needsConsent`, `sendsMaterial`, `install` | sad.md §6 → Rules behind models; ADR-0004; spec AC-08, AC-09 | medium |
| model object: `confirmed`; `confirmedModel` | data-model.md → `confirmedModels`, Derived values | high |
| `--for`, `--scene` | sad.md §5, "If one operation can serve several steps" | medium |
| `--kind` | data-model.md → work model `kind` | high |
| `--model` | sad.md §6 → "applies to that shot or image"; two operations have no model field | medium |
| `--first-use-told` | data-model.md → second open point | medium |
| `coveredBySkips` | sad.md §6 → Rules behind skips | medium |
| `consent.required` → `cost` | ADR-0004; spec AC-08 | medium |
| `export check.scenes`, `export.scenes_not_ready` | spec AC-20; data-model.md → `finishedExport.sceneIds`, left-out scene | medium |
| `leftOutScenes` | data-model.md → draft history entry | high |

The two **low** rows need a look when their sources are next updated.

## Section B — drift checklist

| # | Point | Result |
|---|---|---|
| 1 | Command ↔ data model (core) | ✓ Every command reads or writes an entity of the journal, the setup record, or the film folder. `files remove-folder` keeps no record of its consent; resolved as finding 2 |
| 2 | Error code ↔ repo definition (core) | ✓ No error registry found: codes are string literals in the scripts. New codes are this contract's proposal; run `--reconcile` once the code defines them |
| 3 | Validation ↔ constraint (core) | ✓ Step ranges, extents, kinds, reference types, and path rules match the model |
| 4 | Contract ↔ sequences (supporting) | ✗ Every §6 branch has a result or a code, but some commands and codes have no branch. See finding 4 |

### Coverage

- Checked by script: all 55 studio operations that create, change, or export work are in the step table exactly once; every code is defined here or in one of the two existing contracts; all JSON examples parse; every criterion AC-01 to AC-27 is referenced; all links resolve.
- Checked against `backend/api`: the studio renders only the whole saved edit; `analyze_character` and `generate_turnaround_sheet` have no model field.
- Not run: nothing was tried against a live studio or engine. The new commands do not exist yet.

| Story | Commands |
|---|---|
| US-01, US-02 | `setup.cjs status`, `check`, `skip-check`; `films`, `project` |
| US-03 | `films`, `review` |
| US-04 | `models`, `draft`, `approve`, `model`, `download list` |
| US-05 | Order check of `studio.cjs`; storing material |
| US-06 | `skip`, `skip-check` |
| US-07 | Order check; `draft`, `match` |
| US-08 | Order check inside a scene; `leave-out`, `bring-back`, `export` |
| US-09, US-10 | `files` commands, `project` with a `key` |
| US-11 | `review`, `intake` |

AC-02, AC-14, and AC-16 depend mainly on the agent's instructions. The tool supplies the position and refuses skips without words.

## Findings

| # | Finding | Resolution (neskor, 2026-12-29) |
|---|---|---|
| 1 | §6 exports "the ready scenes only", but the studio can render only the whole saved edit | Fixed in the contract: the draft is refused and names the clips. The tool never changes the edit by itself. Closed as OQ-1 |
| 2 | §6 and the UX flow remove the film folder after consent, but §5 names no command, and the consent has nowhere to stay | Command `files remove-folder` with a check of the contents. Losing the record of consent is accepted. See OQ-1 |
| 3 | The studio describes each new library image with a fixed model. This contradicts ADR-0004 and, for early material, AC-13 | Images are stored without a description until the director chose this model for the film. This changes the skills-polish contract. See OQ-2 |
| 4 | §6 has no branch for: matching saved work to the plan, "no references needed", ready material, a take or storyboard that was refused and then changed, an unclear purpose, and scenes missing from the edit | Saved as an open question. The rules are in the data model or in this contract. See OQ-1 |

## Decisions made here

These go beyond the sources and should be confirmed in review.

| Topic | Decision |
|---|---|
| Matching to the plan (open point of the data model) | An option names the entry; otherwise one exact name match; `match` corrects it afterwards |
| First use of a model (open point of the data model) | The repeated call carries `--first-use-told`. Nothing is stored |
| Absent `scenes` or `references` in a draft | Taken from the approved plan. The data model says this only for `models` |
| Creating a project | Only through the new command `project`, so that the project, journal, flow part, and folder appear together |
| Storyboard approval before frames | Allowed. The step is finished when the frames exist too |
| Clips in the edit | Belong to the scene of their shot, so a clip of a scene that is not ready is refused |
| Deleting unused stored material | Allowed as early as storing it, with consent. Confirmed as OQ-4 |
| Places outside the repository | Allowed for a working file when the director asks for one |
| Passed check with a remote engine | Any engine that answers passes. Only downloads need a local one |
| `skip-check` in `setup.cjs`, other skips in `progress.cjs` | Follows sad.md §5: the check belongs to the computer |

## Closed questions

All four were closed on 2026-12-30, after the [review](../_review/review-2026-12-30.md).

| # | Question | Answer |
|---|---|---|
| OQ-1 | Branches of findings 1, 2, and 4 in `sad.md` §6 | Added: the refusal of a draft in its flow, the removal of a film folder in the rules behind files, and the others in a table before the flows |
| OQ-2 | The rule about automatic image descriptions | Added to "Rules behind models" in `sad.md` §6 |
| OQ-3 | Two open points of `data-model.md`, and an absent `scenes` or `references` | Closed there with the decisions above |
| OQ-4 | Early deletion of unused stored material | Confirmed by the owner: allowed, with the usual consent. Spec §6 names it as an exception |

The guard of ADR-0005 came after this report was written. It is in §9 of the contract.
