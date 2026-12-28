# Data model audit — aimovie-skills-polish

Date: 2026-12-28. Mode: brownfield, size S, route quick.

## Migrations

None, staged or live. The store is a JSON file per film, and ADR-0002 extends it in place without migration. The repository has no SQL files or migration tool, so there is no promote-time number to assign. The schema change is made in `journal.cjs` and `progress.cjs` during `implement`.

There are no seeds and no breaking changes that need separate phases.

## Convention sources

`docs/architecture-map.md` does not exist. Conventions come from `sad.md` §4, §5, §6 and §8, ADR-0001, 0002, 0003 and 0005, and the current `progress.cjs`.

## Drift: current code against the model

The new parts are missing from the code, as expected before `implement`. These existing behaviours also differ from the model.

| Finding | Evidence | Needed in `implement` |
|---|---|---|
| `save` can erase recorded approvals | Checked: a `shots` change with `approvedTakes: []` replaced the saved list | Refuse `approvedTakes` in `save` |
| `save` can set a stage directly | Checked: accepted for a journal that had a `plan` | Refuse `stages` and `next` when a plan exists |
| A second film with a reused `projectId` is refused | Checked: "Project already exists", although `createdAt` differed | Compare both fields, and use the dated key |
| `projectId` cannot change | Read in `update()` | Add the link command as the only exception |
| `save` skips a repeat of the last entry | Read in `update()` | Do not apply this to gateway records |
| Lock handling and the order of renaming | Already listed in ADR-0002 | As ADR-0002 says |

Checked means run against today's `progress.cjs` with a temporary journal folder. The same run showed that it keeps unknown top-level parts when saving.

## Decisions made in this stage

These go beyond the text of `sad.md` and should be confirmed in review.

1. A take that awaits approval gives its step the status `needs_recheck`.
2. A consent for lost work stores the checksum of what is lost. If the file changes afterwards, consent is asked for again.
3. `next` is computed when a plan exists, so `save` refuses it as well as `stages`.
4. A reservation always lists its objects, even when it belongs to a step, so both kinds of conflict are found.
5. A stage without steps counts as `skipped`.
6. The list of done checks and what each one fingerprints. `sad.md` gives only two examples.
7. A draft keeps only definitions for steps that are already approved, so progress made while it waits is not lost.

## Open points

No `TBD` marks. The model lists four open points with defaults: how a session is named, how work is matched to a step, accepted losses without an export step, and studio projects without a saved creation date.

## Self-check

| Check | Result |
|---|---|
| Naming matches the repository | Pass: camelCase fields and lower-case statuses, as in `progress.cjs` |
| Reversible migrations | Not applicable: no migrations. The previous script still opens and saves extended journals |
| Index on every foreign key | Not applicable: no database. References are checked on every save |
| Convention adherence | Pass: differences from current behaviour are listed above |
| ER diagram | Pass: rendered with mermaid-cli |
