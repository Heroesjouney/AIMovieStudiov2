# Data model audit — aimovie-first-setup

Date: 2026-12-28. Size S, route quick.

## Migrations

None, staged or live. The store is two JSON files, `AIMovieProgress/setup.json` and `sources.json`. The repository has no SQL files or migration tool, so there is no promote-time number to assign. Both files are new, so there are no breaking changes to split into phases. There are no seeds; `sources.json` is written during `implement` once its entries are verified.

## Convention sources

`docs/architecture-map.md` does not exist. Conventions come from `sad.md` §4, §5, §6 and §8, ADR-0001 to 0003, the current `progress.cjs`, and the sibling [data model](../../aimovie-skills-polish/data-model.md).

## Drift: current code against the model

`setup.cjs`, `setup-rules.cjs`, `download.cjs`, and `sources.json` do not exist yet, as expected before `implement`.

| Finding | Evidence | Needed in `implement` |
|---|---|---|
| `progress.cjs` creates a film journal for the recorded test project | Run with a temporary folder: accepted | Read `testProject` and refuse (AC-19) |
| `progress.cjs` ignores `setup.json` and `.setup.lock` | Same run: not listed, not changed | Nothing |
| The studio returns ComfyUI's job identity only when a job is submitted | Read in `comfy_image.py` and `comfy_video.py`: `metadata.prompt_id`; the video status answer omits it | Save `engineJobId` at once |
| A studio project ID comes from its name and can be reused; its creation date has no time zone | Read in `routes_projects.py` | Compare both fields as text; read the date as UTC when comparing it with `requestedAt` |

## Decisions made in this stage

These go beyond the text of `sad.md` and should be confirmed in review.

1. The last offer of each kind is stored, because each command is a separate process.
2. `completedAt` stays after a confirmation is removed, so a changed part and an unfinished setup lead to different offers.
3. Asking for setup again clears the just-launch choice and earlier refusals.
4. A failed or stopped new test removes an existing confirmation. An unknown result does not.
5. A failed image test ends the video part of the same consent.
6. A checksum mismatch is stored, so a large file is not read again at every check.
7. Setup never replaces a file that already has its real name, even one it downloaded itself. This is stricter than AC-10b.
8. The test project's name is stored before the project is created, so an interrupted creation does not leave a "film" behind.
9. The setup record has its own lock and waits up to 5 seconds for it.
10. The verdict, free space, and engine address are never stored.

## Open points

No `TBD` marks. The model lists five open points with defaults. The sizes, checksums, licenses, and sources of the five starter files stay open in spec §8 and are due before `sdd:tasks`.

## Self-check

| Check | Result |
|---|---|
| Naming matches the repository | Pass: camelCase fields and lower-case values, as in `progress.cjs` |
| Reversible migrations | Not applicable: no migrations |
| Index on every foreign key | Not applicable: no database. References are checked on every write |
| Convention adherence | Pass, with one difference: waiting for the lock instead of refusing at once |
| ER diagram | Pass: rendered with mermaid-cli |
