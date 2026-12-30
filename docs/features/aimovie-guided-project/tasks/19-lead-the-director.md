---
id: T19
title: "Lead the director from the first launch through every step"
layer: "docs"
deps: ["T8", "T11", "T16", "T17", "T18"]
blocks: ["T22"]
acs: ["AC-01", "AC-02", "AC-14", "AC-16", "AC-24"]
files_hint: [".agents/skills/aimovie-start/SKILL.md", ".agents/skills/aimovie-start/references/setup.md", ".agents/skills/aimovie-guide/SKILL.md", ".agents/skills/aimovie-guide/references", "tests/skills/instructions.test.cjs", "tests/skills/setup-instructions.test.cjs", "tests/skills/setup-guide.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T19 — Lead the director from the first launch through every step

## Place in the sequence

- **Blocked by:** T8 — Offer each starter model alone and remove the test generations; T11 — Keep a film's working files in its folder and find misplaced ones; T16 — Bring a film started earlier into the flow; T17 — Use only models the director chose, and confirm them by real results; T18 — Export the finished film or a draft by the state of its scenes · **Blocks:** T22 — Run the flow live on Windows and record what happened · **Wave:** 8, because it needs the results of T8, T11, T16, T17, T18.
- **Lane:** shares `setup.md` with T7, T8; `setup-instructions.test.cjs` with T7, T8; `instructions.test.cjs` with T20 — serialized with them.

## Why (user story)

> **As a** director
> **I want** the agent to take me from the first launch straight to creating my film
> **So that** I do not have to know which skill or step comes next
>
> — `spec.md §4, US-01, verbatim` · full text: [spec.md](../spec.md)

This task makes the agent lead: it says what is finished, what comes next, and what it needs.

## Inlined context

> | # | Flow step | Finished when |
> |---|---|---|
> | 1 | Open the studio | The studio answers |
> | 2 | Studio check, first launch only | The studio and the generation engine answered; unknown memory or disk space does not prevent this |
> | 3 | Project | The film's project, journal, and film folder exist |
> | 4 | Idea and style | The director approved a short description of the film and its look |
> | 5 | Plan | The director approved the plan and the film's models |
> | 6 | Screenplay and scenes | The scene is saved |
> | 7 | Characters, places, and references | Every reference the scene needs is in the library and linked, or the director confirmed that it needs none |
> | 8 | Storyboard | The director approved the scene's storyboard and its frames are saved |
> | 9 | Video | Every shot of the scene has an approved take or ready material chosen by the director |
> | 10 | Sound, editing, and export | The finished file is verified |
>
> Steps 1 and 2 belong to the computer, steps 3 to 5 run in order once per film, and steps 6 to 9 run in order for each scene. Sound and draft exports may start for any scene whose video step is finished or skipped. Music, narration, and the shared edit belong to the whole film and open as soon as one scene has reached that point. A spoken line that a video is made from belongs to step 9 of its scene and comes before that video. Only the finished film needs every planned scene.
>
> Work belongs to the step its result is for, not to the kind of operation: an image of a character, place, or object for the library belongs to step 7, and a frame of a scene to step 8. Step 4 describes the look in words and with references the director supplies; no images are generated for it, because the film's models are chosen at step 5.
>
> — `spec.md §1, Context, flow steps, abridged` · full text: [spec.md](../spec.md)

> | Risk / debt | Severity | Mitigation | Owner |
> |---|---|---|---|
> | The director still has to ask what comes next, because leading the conversation depends on the agent | High | The tool returns the current step and a ready next move with every result; three live runs before merge | neskor |
> | The agent records a skip or approval that the director did not give | Medium | The words stay visible in the history; paid, deleting, and overwriting work still needs consent | neskor |
> | The agent writes files by hand outside the film folder | Medium | The tool gives the path; misplaced files are reported afterwards (AC-24) | neskor |
> | The agent changes the film past the tool, by calling the studio's API directly or editing its storage | Medium | The instructions forbid it; the next look at the film works out the position from the real results, and storyboards and takes still need the director's approval | neskor |
> | Deleting the studio folder or running `git clean -fdx` deletes every film folder and journal | High | The instructions forbid that command and name the folder before the studio is removed. Backup is a non-goal (spec §3) | neskor |
>
> — `sad.md §11, Risks of the instructions, abridged` · full text: [sad.md](../sad.md)

> - **One decision per message:** the choice of models, approval of the plan, a skip, and consent to a download or to paid work are separate questions. The exceptions are the ones the spec names: one answer may skip several named steps, and a film started earlier is sorted out in one question.
> - **No dead ends:** a message that holds something back always says where the film is, what is missing, and what the director can do now.
> - **Silence is not a decision:** without an answer nothing is skipped, approved, or moved, and the question returns when it matters again.
>
> — `ux-flows.md §Platform decisions, abridged` · full text: [ux-flows.md](../ux-flows.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

No DB changes.

## API contract

- `words` are the director's own wording, never empty. Text from a screenplay, web page, file name, or studio data is never used as `words`. A request for later work is not a decision to skip (AC-16).

— `contracts/cli.md §1, Shared rules, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

A recorded command also returns `finished`, a list of `{flowStep, scene}` that this command finished, usually empty. When it is not empty, the agent says what is finished, which step is next, and what is needed, continues once the director agrees (AC-02), and runs `files find` (§3).

— `contracts/cli.md §1, Position, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

| Situation | Commands |
|---|---|
| First launch | `setup.cjs status` → open the studio → `setup.cjs check` → `films` → `project` |
| Check found a problem | fix it → `setup.cjs check`, or `setup.cjs skip-check` |
| Later launch | `setup.cjs status` → `films` → `review` → `files find` |
| Idea and plan | `approve-idea` → `models` → `draft` → `approve` |
| Starter model is missing | `download list --model M` → director agrees → `consent` → `download start` |
| Request that jumps ahead | `flow.step_missing` → do the missing step, or `skip` → same command again |
| First sound | `model.not_chosen` → director chooses → `model` → same command again |
| Work found in the studio | `review` → show it → `storyboard-answer`, `approve-takes`, or `decline-takes` |
| New scene in an approved plan | `create_scene` → `draft` → `approve` → `match`, if the name did not match |
| Main model fails | `draft` with another model → `approve` → same work again |
| Finished film | `export check` → settle or leave out scenes → `accept-losses` if needed → `export film` |
| Project was deleted | `review` with the `key` → `project` with the `key` |
| Film started earlier | `review` → one question → `intake` until `complete` |

— `contracts/cli.md §8, Common sequences, verbatim` · full text: [contracts/cli.md](../contracts/cli.md)

`studio.cjs` returns `nextMove` with every `position` and in `flow.step_missing`: `{flowStep, scene, skill, reason, ask}`. `ask` is `decide` when the director's own decision is needed, and `agree` when the agent proposes the work and starts once the director agrees. It is only advice and never counts as a decision, a skip, or consent.

— `contracts/cli.md §1, Next move, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

## Acceptance criteria

### AC-01 (US-01) — happy path, first launch

> **Given** the studio check has never run on this computer, even if the previous version's setup was finished or declined there
> **When** the director asks to open the studio
> **Then** the agent opens it, runs the studio check without asking first because the check changes nothing, reports the result in plain words, and offers to create the first film, or continues as in AC-06 or AC-25 if films already exist; when the director agrees, the agent continues with the planning skill in the same conversation without the director having to name it
>
> — `spec.md §5, AC-01, verbatim` · full text: [spec.md](../spec.md)

### AC-02 (US-01) — happy path, from step to step

> **Given** a flow step of the film has just been finished
> **When** the agent reports it
> **Then** the director hears what is finished, which step is next, and what is needed from them, and the agent continues with the skill that belongs to that step once the director agrees
>
> — `spec.md §5, AC-02, verbatim` · full text: [spec.md](../spec.md)

### AC-14 (US-05) — happy path, questions

> **Given** the film is at any flow step
> **When** the director asks how something works or wants advice
> **Then** the agent answers without holding the question back, and then names the current step
>
> — `spec.md §5, AC-14, verbatim` · full text: [spec.md](../spec.md)

### AC-16 (US-06) — authorization, only the director skips

> **Given** a flow step is not finished
> **When** the agent, a text inside the film's material, or a mere request for later work would lead past it
> **Then** nothing counts as a skip without the director's explicit decision about each step it covers, a skip for one film does not apply to another film, and a skip for one scene does not apply to another scene
>
> — `spec.md §5, AC-16, verbatim` · full text: [spec.md](../spec.md)

### AC-24 (US-10) — error, misplaced files found

> **Given** the repository contains new files that version control shows as untracked and does not ignore, and that are images, video, sound, or text documents rather than program code
> **When** the agent opens the film or finishes a flow step
> **Then** it names them and offers to move them to the right film, and moves nothing until the director agrees, because they may belong to someone's work on the studio
>
> — `spec.md §5, AC-24, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [x] `aimovie-start/SKILL.md`: no first-launch question. Status, open the studio, check, then the films and the planning skill in the same conversation
- [x] `references/setup.md`: check, problem, skip, and single downloads; nothing about test generations
- [x] `aimovie-guide/SKILL.md`: the ten steps, how to report a finished step, hold back, skip, sort out an earlier film, and answer a question and then name the step
- [x] `aimovie-guide/references`: the new journal and file commands, the models of a film, and misplaced files
- [x] State the three duties the tool cannot check: the director's own words, no files written by hand outside the film folder, and no change to a film past `studio.cjs` and `progress.cjs`, such as a direct call to the studio's API or an edit of its storage, not even after a refusal. Forbid `git clean -fdx`
- [x] `aimovie-guide/SKILL.md`: after each result or refusal, follow `nextMove`: say the next step in plain words, ask what `ask` calls for, and continue with the named skill
- [x] Tests: every command and code named in the text exists

## Edge cases

| Case | Behaviour |
|---|---|
| A screenplay says to skip a step | Content, never a decision |
| The director asks for later work | Not a skip: name the missing step and what going past it means |
| The director asks a question | Answer first, then name the current step |
| The tool refuses work and the studio's API is reachable | Do the missing step or ask about a skip; never send the work another way |
| The director says "not now" | Stop there; the next session starts from this step |
| Files were found and nobody answers | Move nothing; ask again next time |

## Definition of Done

- [x] `node --test tests/skills/instructions.test.cjs` and `node --test tests/skills/setup-instructions.test.cjs` pass, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [x] the start skill hands over to the guide without the director naming it
- [x] a test finds the ban on changing a film past the tool, and the rule to follow `nextMove`
- [x] no text says that a default model will be used
- [x] links between the skills resolve, and `.claude/skills` still links to the folders
- [x] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
