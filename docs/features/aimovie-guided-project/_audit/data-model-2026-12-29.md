# Data model audit — aimovie-guided-project

Date: 2026-12-29. Mode: brownfield, size S, route quick.

## Migrations

None, staged or live. The store is JSON files, the repository has no SQL files or migration tool, and every new part is optional. There is no promote-time number to assign, no seed, and no breaking change to split into phases. The shape changes in `journal.cjs` and `setup-rules.cjs` during `implement`.

## Convention sources

`docs/architecture-map.md` does not exist. Conventions come from `sad.md` §4, §5, §6 and §8, ADR-0001 to 0004, the current `journal.cjs`, `progress.cjs`, `studio.cjs` and `setup-rules.cjs`, and the data models of the two sibling features.

## Drift: current code against the model

The new parts are missing from the code, as expected before `implement`. These existing behaviours also have to change.

| Finding | Evidence | Needed in `implement` |
|---|---|---|
| `save` can erase the new decisions in scene and shot rows | Checked: `storyboard`, `noReferences`, `declinedTakes`, and `readyMaterial` were overwritten | Refuse them, as `approvedTakes` is refused today |
| Approving a plan drops everything except `steps` and `approval` | Checked: `models` and `scenes` were lost | Carry the new plan parts over |
| The gateway fills in a default model | Read in `modelFor()` and `defaultModels` | Remove the defaults (ADR-0004) |
| Setup removes a confirmation when a file or the engine changes | Read in `setup.cjs`, `confirmationChanges()` | Stop; installed files are a separate fact |
| A record with only a passed check still asks the first-launch question | Checked: `statusFromRecord` returned `first_launch` | Decide from `studioCheck` |
| Export results are recorded without their scenes | Read in `recordExport()` | Write `finishedExport` with `sceneIds` |

These parts already work and need no change (checked): `flow` and the new parts of the setup record survive a save by today's code; `save` refuses `flow`; JSON files in `files/` do not disturb the journal; a flat journal moves into its folder; linking a new project keeps the key, `flow`, and `files/`.

Checked means run against today's code with a temporary folder.

## Decisions made in this stage

These go beyond the text of `sad.md` and should be confirmed in review.

1. The plan lists its scenes and references. `sad.md` relies on "planned scenes" and "every reference that the plan names", but today's plan has only steps, and scenes do not exist in the studio while a plan is made.
2. A plan from the previous version has no scene list, so every studio scene counts as planned until the next plan approval. Until then AC-26 cannot recognise a scene outside such a plan.
3. Main models live in the plan. After a skipped or older plan they live in `flow.models`, until a plan with models is approved.
4. Leaving a scene out is stored in `flow`, not in the plan, because it must also work when the plan was skipped.
5. A confirmed model stays confirmed for good. This replaces the first-setup rule that removed confirmations, and follows the glossary.
6. A repeated failed check does not remove `passedAt`.
7. A refused storyboard is tied to its version and shown again after a change. An approval is not.
8. A finished export that was later moved or deleted on disk still finishes step 10. Adding a planned scene reopens it.
9. A film finished before this feature can have its export confirmed by the director during intake.
10. `flowStep` is a number, so it cannot be confused with the existing `stage` strings.

## Open points

No `TBD` marks. The model lists three open points with defaults: matching saved scenes to the plan, passing on that a first use was announced, and older results that do not say where the engine ran.

## Self-check

| Check | Result |
|---|---|
| Naming matches the repository | Pass: camelCase fields, lower-case values with underscores, prefixed IDs |
| Reversible migrations | Not applicable: no migrations. Today's code opens and saves the extended files, with the losses listed above |
| Index on every foreign key | Not applicable: no database |
| Convention adherence | Pass, with two differences: `flowStep` is a number while `stage` is a string, and scene references are not checked on save |
| ER diagram | Pass: rendered with mermaid-cli 12.2.0 |
