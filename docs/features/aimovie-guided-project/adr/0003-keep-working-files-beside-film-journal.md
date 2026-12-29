---
status: Accepted
owner: "neskor"
reviewers: ["Tech Lead", "Security Lead"]
updated_at: "2026-12-29"
feature_size: "S"
ticket: "none"
---

# 0003 — Keep working files beside the film journal

- **Status:** Accepted
- **Date:** 2026-12-29
- **Deciders:** neskor

## Context

In the first live test the agent left 37 files in the root of the repository, because nothing said where a film's files belong. Journals already live in `AIMovieProgress/<film key>/`, which git ignores. The place has to be chosen before the first real film, because moving it later means moving people's files.

## Decision drivers

- Spec AC-21 to AC-23: a film's files stay together and never enter the repository.
- Spec §6 NFR: 0 new files visible to version control, and 100% of earlier journals open without loss.
- Spec AC-22: the folder survives the deletion of the studio project.

## Considered options

1. **A `files` folder beside the journal** — `AIMovieProgress/<film key>/files/`.
2. **Folders named after the film** — `AIMovieProgress/Night-Forest/`, still inside the studio folder.
3. **A folder outside the studio** — `Documents/AI Movies/Night-Forest/`.

## Decision outcome

**Chosen:** Option 1. Nothing has to move, git already ignores the place, and the key never changes when a film is renamed or linked to a new project.

## Consequences

**Positive**
- Earlier journals open where they are.
- Two films with the same name cannot mix, because each has its own key.
- Agents do not need permission to write outside the project folder.

**Negative**
- The folder name is technical, so the agent has to give a link each time.
- Deleting the studio folder, or `git clean -fdx`, deletes the films with it, as it does with journals today.

**Neutral**
- Working files need their own subfolder, because the journal must stay the only JSON file at its level.
- The place follows `AIMOVIE_PROGRESS_DIR` when that moves the journals. The tool then checks with git that the new place is not tracked.

## Links

- Spec: [spec.md](../spec.md) US-09, US-10, AC-21, AC-22, AC-23
- SAD: [sad.md](../sad.md) §4
- Related ADR: builds on [skills-polish 0002](../../aimovie-skills-polish/adr/0002-extend-json-journal-in-place.md)
