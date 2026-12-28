---
status: Living
updated_at: "2026-12-28"
---

# Domain Context — aimovie-skills-polish

## Glossary

- agent — the chat assistant that follows the skills and acts on the director's behalf. NOT the studio: the agent operates it.
- blocked step — a plan step whose dependencies are unfinished or whose work hit an obstacle. NOT a failed generation, which is only one possible cause.
- consent — the director's explicit agreement to a named paid, deleting, or overwriting action. NOT approval of a plan, which does not by itself permit such actions.
- director — the person making the film, who does not write code or use a terminal. NOT a studio developer.
- done-criterion — the observable fact in the studio that proves a step is finished. NOT the agent's claim that it ran an action.
- journal — the saved record of one film project's plan, progress, and history that outlives a chat session. NOT the studio project, which holds the actual scenes, shots, and media.
- plan — the ordered set of steps, agreed with the director, that leads a film from idea to export. NOT a draft plan, which the director has not yet approved.
- safe action — a free action that adds something and can be undone without losing the director's work. NOT a free regeneration that replaces an existing frame, which is overwriting.
- step — one unit of the plan with a permanent identity, stage, action, dependencies, done-criterion, status, and link to a scene or shot once one exists. NOT a stage, which groups many steps.
- take — one generated video version of a shot. NOT the selected take, which is the version the director chose.

## Invariants

- A step can never be done until its done-criterion has been checked against the studio.
- A paid, deleting, or overwriting action can never start without consent.
- The plan's steps can never be added, removed, or reordered without the director's approval.
