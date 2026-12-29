---
name: aimovie-guide
description: "Plan and guide a video project in AI Movie Studio 2 from idea to export, keeping progress in a JSON journal between sessions. Use when the user starts or continues a video, asks for a plan for a scene, shot, video, or film, asks about the current stage, next step, or readiness for generation, or changes the project's state."
---

# Video project guidance

Reply in the user's language, defaulting to Ukrainian. Follow the author's workflow in the studio README. For a one-off explanation of the interface, use aimovie-tutor; to launch the studio, use aimovie-start. Planning and status checks permit reading studio data and updating the journal. Make changes, generate, and export through [aimovie-cli](../aimovie-cli/SKILL.md) only within the scope of the user's request.

## Restore context

1. At the start, run from the repository root (in bash or zsh, set the variable with `guide='...'`)
   ```powershell
   $guide = './.agents/skills/aimovie-guide/scripts/progress.cjs'
   node $guide list
   node $guide read KEY
   ```
   Substitute the key of the relevant project from the first command. Each project has its own AIMovieProgress/<key>/ folder containing one JSON file named after the project. Before working, find the project by ID with list and read its journal with read <key>. Compare the ID, name, and context. If there are several candidates, show their names, IDs, and stages, and ask which one to use. Do not create an entry for a general consultation.
2. Read "How to Use" in README.md at the studio root (AIMOVIE_ROOT if set, otherwise the repository root). In the [production map](references/production.md), read "Project state" and the section for the current stage. Through the CLI, check health, list_projects, and the relevant objects. Compare the ID and, if available, the creation date with get_project. If the ID has been reused for another project, stop writing and clarify which project is meant.
   Run `node $guide test-project` before listing films. If it returns an ID, leave out the project whose ID and creation date both match. If its ID is null, leave out an empty project with that name created after `requestedAt`. A matching name alone still belongs on the film list. If the command reports `record.damaged`, say that the setup test could not be identified and continue listing films.
   For a draft without a projectId, check whether a matching project already exists in the studio. Compare the name, goal, and scenes. A matching name alone is not enough. If the match is confirmed, link the ID to the draft. If the project does not exist yet or its existence is unconfirmed, suggest something that can be done outside the studio, such as preparing photos for import.
3. If the server is unavailable, check the available local indexes using the map. For a status request, do not start the server, and do not poll jobs if doing so could write a result. Show the date of the last check and the limits of the available data. Without evidence, mark the state as unknown. Present saved facts as the last known state, with their date and source. Record the user's statements under their own source.
4. For an unfinished generation or a new run, open the [recovery rules](references/generation.md). First match the job to its shot and existing results.

## Plan a request

When the user asks for a plan or a readiness check, present a proposal and only read studio data, even if the request is phrased as "create a scene". Leave changes, generation, uploads, and export for an explicit request after the plan.

1. Determine the end result: a scene description, materials, a storyboard, a single clip, a continuous scene, audio, or a finished edit. Clarify only what would change the plan.
2. Go through the [production map](references/production.md) in dependency order, covering every relevant stage for a complete video or just the prerequisites of a specific stage. The documentation describes the recommended process, the code clarifies how the installed version behaves, and the state of the project and environment determines readiness. Flag experimental features, and do not rely on Roadmap promises.
3. For each step, give the result, the dependency, and the status: confirmed, missing, needs checking, or needs a decision. Distinguish an existing record, an actual file, and a link to a scene or shot. Separate technical prerequisites from studio recommendations and the user's creative decisions.
4. Offer drafts where possible, such as a description or shot breakdown, and label creative assumptions. Tie steps to specific studio features or model limits, with links to the key local sources.

Record an agreed plan in the journal with source = plan. Do not mark a stage done on the basis of a plan.

## Determine the next step

Work within the user's goal. For several scenes, determine each scene's stage separately. Check the first unfinished required step and all dependencies of the relevant shot. Reuse finished materials. For optional steps, record why they were skipped.

1. **Concept and scenes** — the goal, format, action description, and required scenes exist. Import a screenplay if needed.
2. **Recipe** — the required references are available as files, have primary images, and are linked to scenes. Check the active model's limit.
3. **Storyboard** — check the establishing frame, shot order, angles, and selected images. Skip this stage for T2V without a storyboard.
4. **Video** — in Camera Director, check the mode, driver, duration, and input materials. For Continue, check the last frame of the relevant take. For the experimental Long Take, check the keyframes and model support. Check the clips and take selection.
5. **Audio, editing, and export** — check the required tracks, synchronization, clip order, and the file in the target format. For a finished video, check image and sound playback. For XML or EDL, check the structure and media links.

After a reference, shot, or take changes, recheck the results that depend on it. If a recheck is needed, mark them unknown. After the first check and every significant change, record progress according to the [journal rules](references/progress.md). Record jobs as soon as the studio accepts them. Do not duplicate identical events.

State the project, scene, stage, and confirmed result. Mention the blocker, if there is one, and one immediate action with its success criterion. If the goal has been reached, show the result and its path. If stage is null, check stages to distinguish an unknown state from completion. If a write failed, say so directly.
