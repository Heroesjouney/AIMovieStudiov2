---
status: Living
updated_at: "2026-12-29"
---

# Domain Context — aimovie-guided-project

## Glossary

- agent — the chat assistant that follows the skills and acts on the director's behalf. NOT the studio: the agent operates it.
- confirmed model — a local model that has already produced a real result on this computer. NOT an installed model, whose files are in place but which has not produced anything yet.
- consent — the director's explicit agreement to a named download or a named paid, deleting, or overwriting action. NOT a skip, which only lets work start before an earlier flow step is finished.
- current flow step — the first flow step that the film, or after its plan each scene on its own, has neither finished nor skipped. NOT the step of the scene that has moved farthest ahead.
- director — the person making the film, who does not write code or use a terminal. NOT a studio developer.
- film — one project of the director's, with its own studio project, journal, and film folder. NOT the studio, which is the product shared by everyone.
- film folder — the local folder that holds one film's journal and working files. NOT the studio's own storage, which holds the film's scenes, media, and library.
- film's models — the main image model and main video model the director approved with one film's plan, together with the sound models chosen before its first sound and any model chosen for the whole film for work the main image model cannot do. NOT a model named for a single shot or image, and NOT a studio-wide setting: another film may use others.
- flow — the fixed order of ten flow steps from opening the studio to the finished film. NOT the plan, which lists the work of one particular film.
- flow step — one of the ten parts of the flow. NOT a plan step, which is one unit of work inside a film's plan.
- generation engine — the separate program that creates images and video on the director's own computer. NOT the studio, which sends work to it.
- journal — the saved record of one film's plan, progress, skips, and history that outlives a chat session. NOT the studio project, which holds the actual scenes, shots, and media.
- jump ahead — a request for work that belongs to a flow step whose earlier steps are neither finished nor skipped. NOT an edit to the current or an earlier flow step.
- maintainer — the person who develops the studio and looks after its repository. NOT a director, although one person can be both.
- plan — the ordered set of work, agreed with the director, that leads one film from idea to export. NOT the flow, which is the same for every film.
- repository — the version-controlled source of the studio as a product. NOT the place for anyone's film.
- skip — the director's explicit, recorded decision to go past a named flow step that is not finished, kept in the film's journal, or for the whole computer when it concerns the studio check. The project step cannot be skipped. NOT a request for later work, which by itself skips nothing.
- starter model — one of the two local models with verified sources that the agent can download after consent. NOT every model the studio supports.
- studio check — the one-time general check at the first launch that the studio and the generation engine work. NOT a test of a particular model.
- working file — a file kept for one film that is not studio media, such as a style description, an analysis, prompts, a comparison, or a screenplay the director handed over. NOT a reference image, which belongs in the film's library in the studio.

## Invariants

- The agent can never leave the flow by its own decision.
- Work that creates anything for a film can never start before that film's project exists.
- A film's file can never be placed where the repository would track it.
- A model can never be called confirmed until it has produced a real result.
