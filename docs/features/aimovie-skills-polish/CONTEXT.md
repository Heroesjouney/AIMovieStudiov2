---
status: Living
updated_at: "2026-12-28"
---

# Domain Context — aimovie-skills-polish

## Glossary

- agent — the chat assistant that follows the skills and acts on the director's behalf. NOT the studio: the agent operates it.
- approved take — a take the director has explicitly accepted, with that acceptance recorded in the journal. NOT a selected take, which the studio may have selected on its own.
- blocked step — a plan step whose work hit a recorded obstacle that still stands. NOT a step that only waits for its dependencies, which is still to do.
- consent — the director's explicit agreement to a named paid, deleting, or overwriting action. NOT approval of a plan, which does not by itself permit such actions.
- director — the person making the film, who does not write code or use a terminal. NOT a studio developer.
- done-criterion — the observable fact in the studio that proves a step is finished. NOT the agent's claim that it ran an action.
- journal — the saved record of one film project's plan, progress, and history that outlives a chat session. NOT the studio project, which holds the actual scenes, shots, and media.
- paid action — any work not certain to run on the director's own computer, including cloud services, a remote generation server, and work of unknown cost. NOT only what the studio itself labels as cloud.
- plan — the ordered set of steps, agreed with the director, that leads a film from idea to export. NOT a draft plan, which the director has not yet approved.
- reservation — the journal's mark that one session has started a step, or work on a scene, shot, or media that no step covers, which stops other sessions from starting it until that session records the result or a known failure, or the director confirms its release. NOT consent, which permits the action itself.
- safe action — a free action that adds something or changes a text, link, or take selection whose previous value is kept, so it can be undone without losing the director's work. NOT a free action that deletes an object, replaces media, or removes, moves, or rearranges clips in the edit, which needs consent.
- stage — one of the five phases of a film: concept and scenes; recipe (references and other source material); storyboard; video; audio, editing, and export. NOT a step, which is one unit of the plan inside a stage.
- step — one unit of the plan with a permanent identity, stage, action, dependencies, done-criterion, status, and link to a scene or shot once one exists. NOT a stage, which groups many steps.
- step status — exactly one of: to do, in progress, blocked, needs recheck, unknown result, done, skipped. NOT a stage's state, which follows from its steps.
- take — one generated video version of a shot. NOT the selected take, which is the version currently active in the studio.

## Invariants

- A step can never be done until its done-criterion has been checked against the studio.
- A paid, deleting, or overwriting action can never start without consent.
- The plan's steps can never be added, removed, or reordered, and a step's stage, action, dependencies, or done-criterion can never change, without the director's approval.
