---
status: Draft
owner: "neskor"
updated_at: "2026-12-29"
depth: "medium"
---

# Idea brief — aimovie-guided-project

## 1. Raw idea

> Ось я протестив. В ідеалі я очікував що агент мене проведе за руку. Зробить сетуп і запропонує почати створюбвати проект і відповідно запустить відповідний скіл. Також він почав у репозиторій додавати різні папки. Логіка має бути така що папки у гіт не потрапляють. Проект це окрема папка із усіма своїми файлами планом і так далі яка не йде в гіт ігнор. Як це правильно зробити і покращити нашу студію?

Added by the owner the same day:

> Основна вимога. Має бути сформований чіткий флоу по якому агент проведе юзера і завжди його дотримається використовуючі відповідні скіли. Від флоу відходити не повинен

## 2. Problem

- In a live test on Windows the agent did not lead the owner through the work: setup stayed unfinished, no plan was drafted, and the agent carried on with one request after another outside the planning skill (owner-reported, from the pasted session).
- The agent put 37 reference and test files in the root of the studio's repository, where they could have been committed by accident (owner-reported, from the pasted session).
- Four gaps in the current skills allow this (source-verified, see §6): setup cannot confirm a local engine on Windows; it knows only two models; the move to planning is offered only after setup is settled; and nothing says where an agent's own working files belong.
- Desired outcome: the agent takes a person from the first launch to a finished film through a clear, fixed flow, using the right skill at each step, and nothing belonging to a person's project can enter the studio's repository.

## 3. Users

- The person making a film in the studio, called the director in the skills, who does not write code or use a terminal. The owner acted as one in the test (owner-reported).
- The owner as the studio's maintainer, who needs the product's repository free of anyone's projects (owner-reported).

## 4. Why now

The owner's first live test of the merged skills failed in this way (owner-reported). No deadline established.

## 5. Out of scope

- Changing the studio's engine, core logic, or where the studio stores its media. Owner's constraint: the studio must keep working as it was designed.
- Downloading MiniMax H3 through the studio's skills. A model that is already installed is recognized once it has produced a real result (owner decision, 2026-12-29).
- A separate top-level folder for projects. Rejected because it adds a third location beside the studio's storage and the film journals (owner chose the journal folder, 2026-12-29).

Constraints to preserve:

- One set of instructions for every agent, not only Claude Code (`AGENTS.md`).
- Consent rules for paid, deleting, and overwriting actions stay as they are (`docs/features/aimovie-skills-polish/spec.md`, AC-10 and AC-11).
- The next skill starts only after the director chooses it (`docs/features/aimovie-first-setup/spec.md`, AC-18).

## 6. Risks

- Weakest assumption: a check in the script that operates the studio is enough to keep an agent on the path. The script sees only what goes through it. It cannot stop an agent from creating files by hand or from never calling it, and it cannot prove that the director really agreed to a skip. Class: assumption, to be tested in a live run.
- Too many refusals could make the studio tiring to use. Only jumping ahead is held back, so edits to the current and earlier steps stay immediate.
- Narrowing the earlier "safe actions run at once" rule changes accepted behaviour, its tests, and its documents. The change is reversible: no saved film data has to be converted for the rule itself.
- Journals saved before this change have no recorded position in the flow. How they enter it is not established.

| Claim | Class | Source | Finding / limit |
|---|---|---|---|
| Setup cannot confirm a local engine on Windows | source-verified | `.agents/skills/aimovie-start/scripts/engine.cjs:51`, `setup-rules.cjs:532` (e550aee) | The process lookup returns nothing outside macOS and Linux, so the engine stays "unconfirmed" and the next step is "stop". Read in code; not run on Windows. The pasted session reports the same limit |
| Setup can confirm only Z-Image and LTX 2.3 | source-verified | `.agents/skills/aimovie-start/references/sources.json` | One image model and one video model are listed. MiniMax H3 is absent, although the studio has workflows for it |
| The move to planning is withheld while a setup question is open | source-verified | `.agents/skills/aimovie-start/SKILL.md`, "Finish for the user" | The instruction says to skip the offer in that case |
| Free local work runs without a plan | source-verified | `.agents/skills/aimovie-guide/SKILL.md:29`; `guard` in `.agents/skills/aimovie-cli/scripts/studio.cjs` | The guard refuses work that is paid or loses material without consent, but does not check the film's stage |
| User projects already stay out of Git in the studio's design | source-verified | `README.md` FAQ; `backend/.gitignore`; `.gitignore` | `backend/assets/` and `AIMovieProgress/` are both ignored (checked with `git check-ignore`) |
| No rule says where an agent's working files belong | source-verified | `AGENTS.md` and the five skills at e550aee | The rule written during the owner's test is not in this copy of the repository |
| Working files can sit beside the journal | source-verified | `journal` in `.agents/skills/aimovie-guide/scripts/journal.cjs` | Only in a subfolder: a second `.json` file directly beside the journal makes it unreadable. Read in code, not run |
| MiniMax H3 worked in both modes on the owner's computer | owner-reported | Pasted session | RTX 5070 Ti, 12 GB; short clips at reduced size |

The stress test was done inline by the interviewer. There was no independent critique or outside research, because the owner stopped the research helper.

## 7. Recommendation

Give the studio one fixed flow that every skill follows and that the script operating the studio checks.

| # | Step | Skill | Finished when |
|---|---|---|---|
| 1 | Open the studio | `aimovie-start` | The studio answers |
| 2 | Check the studio, first launch only | `aimovie-start` | The general check that the studio works has passed, or the director chose to skip |
| 3 | Create or choose the project | `aimovie-guide` | The project exists in the studio and has its own folder and journal |
| 4 | Idea and style | `aimovie-guide` | The director approved a short description of the film and its look |
| 5 | Film plan, including the film's models | `aimovie-guide` | The director approved the plan and the models chosen for this film |
| 6 | Screenplay and scenes | `aimovie-guide` | The scenes are saved |
| 7 | Characters, places, references | `aimovie-cli` | Images are in the studio's library and linked to the scenes |
| 8 | Storyboard | `aimovie-director`, then `aimovie-cli` | The frames are saved |
| 9 | Video | `aimovie-cli` | The director approved the takes |
| 10 | Sound, editing, export | `aimovie-cli` | The finished file is verified |

`aimovie-tutor` is available at any time because it only explains.

Owner decisions (2026-12-29):

- Setup belongs to the studio, not to a film. It checks in general that the studio works, once, at the first launch. Later launches open the studio and go straight to the project.
- Models are chosen per film, and different films can use different models. This replaces the earlier choice of models during setup.
- Steps 3 to 5 run in order, once per film. After that each scene moves at its own pace and keeps the order inside the scene.
- When a request jumps ahead, the agent says where the film is and what is missing, and offers that step. Only the director can skip a step, explicitly, and the skip is recorded. The agent never leaves the flow on its own.
- The order is held by instructions and by a check in the script, not by instructions alone.
- Only jumping ahead is held back. Safe edits to the current and earlier steps still run at once. This narrows US-03 of `aimovie-skills-polish`.
- An installed local model that produced a real result counts as confirmed, whichever model it is. Setup works on Windows.
- The studio keeps media and references in `backend/assets/`. The agent's working files (style description, analysis, prompts, comparisons) go into the film's folder in `AIMovieProgress/`. Nothing of a project is written elsewhere in the repository.
- Size S, quick route.

Intended result: repeating the owner's Windows test, the agent goes from the first launch to an approved film plan without the owner having to ask what comes next, and `git status` shows no new files.

Main tradeoff: more work in the scripts and tests, and less freedom to experiment before planning, in exchange for a path the agent keeps to. Rejected: instructions alone, because the owner's test showed that an agent can drift from them; and a flow without skips, because it would hold back someone who arrives with finished material.

Outcome: ready-for-specify

Next action: finish the draft in `docs/features/aimovie-guided-project/spec.md`.

## 8. Open questions

- What exactly does the general check include? Consequence: how long the first launch takes and what "the studio works" promises | nonblocking | decide in the specification; proposal: the studio and ComfyUI answer and the installed models are listed, while a model is tested only when a film first chooses it | neskor
- What happens to the existing download and test of Z-Image and LTX 2.3 in setup? Consequence: changes accepted behaviour of `aimovie-first-setup` | nonblocking | decide in the specification; proposal: keep them, but offer them when a film chooses a model that is missing or untested | neskor
- Does the flow hold in a real session on Windows? Consequence: whether the feature is finished | nonblocking for the specification, blocking for merge | repeat the owner's test from the first launch to an approved plan | neskor
- Where does a film started before this change enter the flow? Consequence: existing projects could be held back wrongly | nonblocking | decide in the specification; proposal: work out the position from what the studio and journal already confirm | neskor
- Does LASAR'S ANIME move into the new layout? Consequence: the test copy uses a slightly different folder, made by the other agent | nonblocking | inspect that copy on the Windows computer after the feature is ready | neskor
- Does expert directing advice improve a result? Carried over from the replaced `aimovie-director` brief (`64ef6ca`), where it was blocking for that skill | nonblocking here | compare one short scene planned with and without the skill, judged blind | neskor
