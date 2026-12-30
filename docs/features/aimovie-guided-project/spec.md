---
status: Draft
owner: "neskor"
reviewers: ["Tech Lead", "Security Lead"]
updated_at: "2026-12-29"
feature_size: "S"
---

# Spec — aimovie-guided-project

> **Glossary:** [CONTEXT](./CONTEXT.md)
> **Reference documents used:** [idea brief](../../idea-brief.md), `AGENTS.md`, the five skills in `.agents/skills/`, `README.md` (FAQ), and the specs of [aimovie-first-setup](../aimovie-first-setup/spec.md) and [aimovie-skills-polish](../aimovie-skills-polish/spec.md).

## 1. Context

A director expects the agent to lead them by the hand from the first launch to a finished film. In the owner's first live test this did not happen. Setup stayed unfinished, no film plan was drafted, and the agent answered one request after another outside the planning skill. It also placed 37 reference and test files in the root of the studio's repository, where they could have been committed by accident.

The need is immediate because this was the first real use of the merged skills. The causes are known: setup cannot confirm a local generation engine on Windows and knows only two models, the move to planning is offered only after setup is settled, free work runs without a plan, and nothing says where the agent's own files belong.

The committed approach is one flow of ten steps that every skill follows and that the tool operating the studio checks. The studio is checked once, in general. Models are chosen for each film. The agent leads from step to step, holds back requests that jump ahead, and lets only the director skip a step. The strongest reason to check the order in the tool is the test itself: written instructions alone did not keep the agent on the path. The weakest point remains that the tool sees only the work that goes through it.

| # | Flow step | Finished when |
|---|---|---|
| 1 | Open the studio | The studio answers |
| 2 | Studio check, first launch only | The studio and the generation engine answered; unknown memory or disk space does not prevent this |
| 3 | Project | The film's project, journal, and film folder exist |
| 4 | Idea and style | The director approved a short description of the film and its look |
| 5 | Plan | The director approved the plan and the film's models |
| 6 | Screenplay and scenes | The scene is saved |
| 7 | Characters, places, and references | Every reference the scene needs is in the library and linked, or the director confirmed that it needs none |
| 8 | Storyboard | The director approved the scene's storyboard and its frames are saved |
| 9 | Video | Every shot of the scene has an approved take or ready material chosen by the director |
| 10 | Sound, editing, and export | The finished file is verified |

Steps 1 and 2 belong to the computer, steps 3 to 5 run in order once per film, and steps 6 to 9 run in order for each scene. Sound and draft exports may start for any scene whose video step is finished or skipped. Music, narration, and the shared edit belong to the whole film and open as soon as one scene has reached that point. A spoken line that a video is made from belongs to step 9 of its scene and comes before that video. Only the finished film needs every planned scene.

Work belongs to the step its result is for, not to the kind of operation: an image of a character, place, or object for the library belongs to step 7, and a frame of a scene to step 8. Step 4 describes the look in words and with references the director supplies; no images are generated for it, because the film's models are chosen at step 5.

This feature changes earlier accepted decisions:

- `aimovie-first-setup` US-01, US-04, and US-06: the first launch no longer asks whether to set up, there are no test generations or test project, and the next skill is offered whether or not models are ready.
- `aimovie-first-setup` US-02 (AC-03, AC-04): the general check replaces the separate verdict on each model, which is now given when a film chooses a starter model. The video model's download no longer waits for a successful image.
- `aimovie-first-setup` US-05 (AC-15, AC-17): nothing is resumed or rechecked at launch; a missing model or engine is reported when a film needs it. An interrupted download can still be resumed.
- `aimovie-skills-polish` US-03 and AC-18: safe actions still run at once, except those that jump ahead.

## 2. Goals

- A director gets from the first launch to an approved film plan, and on to the finished film, without having to know what comes next.
- The agent stays in the flow through a whole film and across sessions, and only the director decides to go past a step.
- The studio stays a shared product: nothing that belongs to a film enters its repository.
- Each film can use its own models without repeating setup.

## 3. Non-goals

- Changing the studio itself or where it stores media. The owner wants the studio to keep working as it was designed. The one exception is a small guard that refuses changes made past the skills' tool ([ADR-0005](./adr/0005-refuse-studio-changes-past-the-gateway.md)). Features, stored data, and the way the director works do not change.
- Testing models with trial generations. The owner considers them unnecessary: real work on the film shows how a model performs.
- Downloading models beyond the two starter models that already have verified sources. Every further model needs its own verified source, size, and license.
- Moving a film between computers or backing it up. Nobody has asked for it, and it needs a decision about media stored by the studio.

## 4. User stories

### US-01: Be led to my first film

**As a** director
**I want** the agent to take me from the first launch straight to creating my film
**So that** I do not have to know which skill or step comes next

### US-02: Check the studio once

**As a** director
**I want** one general check that the studio works, at the first launch only
**So that** later launches take me straight to my film

### US-03: Return to my film

**As a** director
**I want** each new session to open at the step where my film stopped
**So that** I continue without retelling anything

### US-04: Choose models for each film

**As a** director
**I want** to choose models when I plan a film
**So that** different films can use different models

### US-05: Be kept in the flow

**As a** director
**I want** the agent to hold back work that jumps ahead and tell me what is missing
**So that** I do not end up with results that have no film, plan, or preparation behind them

### US-06: Skip a step knowingly

**As a** director
**I want** to go past a step when I decide so
**So that** the flow does not hold me back when I already have what I need

### US-07: Make edits at once

**As a** director
**I want** small changes to current and earlier work made as soon as I ask
**So that** the flow does not slow down ordinary work

### US-08: Move scene by scene

**As a** director
**I want** each scene to advance at its own pace
**So that** I see a first finished scene early and learn from it

### US-09: Keep each film's files together

**As a** director
**I want** everything the agent makes for my film kept with that film
**So that** I can find it and films never mix

### US-10: Keep the repository clean

**As a** maintainer
**I want** no film's files to appear in the repository
**So that** the studio stays a product and nobody's work is published by accident

### US-11: Bring in a film started earlier

**As a** director
**I want** a film begun before this change to enter the flow where it really is
**So that** I do not repeat finished work

## 5. Acceptance criteria

### AC-01 (US-01) — happy path, first launch

**Given** the studio check has never run on this computer, even if the previous version's setup was finished or declined there
**When** the director asks to open the studio
**Then** the agent opens it, runs the studio check without asking first because the check changes nothing, reports the result in plain words, and offers to create the first film, or continues as in AC-06 or AC-25 if films already exist; when the director agrees, the agent continues with the planning skill in the same conversation without the director having to name it

### AC-02 (US-01) — happy path, from step to step

**Given** a flow step of the film has just been finished
**When** the agent reports it
**Then** the director hears what is finished, which step is next, and what is needed from them, and the agent continues with the skill that belongs to that step once the director agrees

### AC-03 (US-02) — happy path, studio check

**Given** the studio check is running on Windows, macOS, or Linux
**When** it finishes
**Then** the director learns whether the studio and the generation engine answer, which models are installed, what graphics memory there is, and how much disk space is free, with anything that could not be found out called unknown; nothing has been generated, downloaded, or changed, and no model is called confirmed because of this check

### AC-04 (US-02) — error, something does not work

**Given** the generation engine is missing or does not answer
**When** the studio check reports it
**Then** the agent says what is wrong and how to fix it, and offers a choice: fix it now, or skip this step and go on to the film, knowing that local images and video will wait until it is fixed; until the check has passed or the director has skipped it, work of step 3 and later waits for every film on this computer, while looking at films and asking questions stay possible

### AC-05 (US-02) — domain invariant, checked once

**Given** the studio check has passed or the director skipped it
**When** the studio is opened again
**Then** the check does not run again and is not offered; it runs again only when the director asks for it; if the check found a problem and the director neither fixed nor skipped it, the next launch repeats the check and the choice from AC-04; a generation engine that stops answering later is reported at the moment it is needed

### AC-06 (US-03) — happy path, returning

**Given** the studio check is behind and the director has at least one film
**When** the director opens the studio or asks to continue
**Then** the agent names the film, its current flow step, and what is needed next; once scenes are under way it names the scene last worked on with that scene's current flow step, and sums up the other scenes in one sentence; with several films it asks which one, and with none it offers to create one

### AC-07 (US-03) — cross-context, the studio has changed

**Given** something that finished a flow step, such as a scene or a frame, has since been removed in the studio
**When** the film is opened again
**Then** that step no longer counts as finished, the agent says what is missing, and the flow returns to that step for the affected scene only

### AC-08 (US-04) — happy path, the film's models

**Given** the director is at the plan step
**When** the agent proposes the plan
**Then** it includes one main image model and one main video model for this film, chosen by the director from those the studio supports, and says of each local model whether it is installed, confirmed, or neither, and of each cloud model that it costs money and sends material to a service; approving the plan records the choice for this film only, and no trial generation is made; the agent uses the main models unless the director names another one for a particular shot or image, which then applies only there and leaves the plan unchanged; before the film's first voice, music, or sound generation the agent asks which model to use, never relying on the studio's default, and records the answer for the film without a new plan approval

> Note: [ADR-0004](./adr/0004-ask-director-for-models-instead-of-defaults.md) adds one case. When the main image model cannot do some work, such as a frame that needs reference images, the agent asks for a model, and the director may name it for the whole film. That adds a model for this kind of work without a new plan approval and does not change the main models.

### AC-09 (US-04) — error, the chosen model is not installed

**Given** the director chose a local model that is not installed
**When** the agent checks it
**Then** for a starter model the agent offers the download under the existing consent rules, on its own and whether or not the other starter model is installed or confirmed, saying beforehand if it is not proven that this computer can run it; for any other model it explains what the director has to install; the plan can still be approved, and only the work that needs this model waits

### AC-10 (US-04) — cross-context, the first real result

**Given** a film's local model has not yet produced anything on this computer
**When** it is first used for a real frame or take
**Then** the agent says beforehand that this is its first use; a saved result makes the model confirmed for every film on this computer, and a saved result from an earlier film or from the previous version's setup test counts too; after a failure the agent names the cause if it is known and offers to try again or to choose another model for the film, which changes the plan and needs the director's approval

### AC-11 (US-05) — domain invariant, no jumping ahead

**Given** the studio check on this computer, or an earlier flow step of the film or of the scene concerned, is neither finished nor skipped
**When** the director asks for work that belongs to a later step, such as a video before there is a plan
**Then** the work does not start, even if it is free and even if the agent tries to start it, and nothing in the film changes; the agent says where the film is and what is missing, and offers the missing step

### AC-12 (US-05) — domain invariant, no work without a film

**Given** there is no project for the film yet
**When** the director asks for a scene, image, video, sound, or trial of any kind
**Then** the agent offers to create the project first and makes nothing before it exists; this step cannot be skipped

### AC-13 (US-05) — happy path, material that comes early

**Given** the director hands over references, clips, a screenplay, or ideas before the step that uses them
**When** the agent receives them
**Then** they are accepted, not treated as jumping ahead: the agent saves them with the film, or offers to create the project first if there is none, without creating scenes, links, or generations from them yet, says at which step they will be used, and returns to the current step

### AC-14 (US-05) — happy path, questions

**Given** the film is at any flow step
**When** the director asks how something works or wants advice
**Then** the agent answers without holding the question back, and then names the current step

### AC-15 (US-06) — happy path, skipping

**Given** the agent has explained which step is missing, other than the project step, and what going past it means
**When** the director clearly decides to skip that step
**Then** the skip is recorded with the director's words, the step, and the film or scene it covers, and the requested work can start; the skipped step stays visible as skipped, and the director can return to it at any time; steps 6 to 9 can be skipped for one scene or for the whole film, a skip for the whole film also covers scenes added later, which the agent mentions when such a scene is added, and a skip with no stated extent covers only the scene concerned; one answer may skip several steps if the agent has named each of them; a skipped studio check is recorded for this computer and covers every film; if the plan was skipped, the agent asks which model to use before the first image or video, records it as the film's model, never relies on the studio's default, and treats every scene saved in the studio as planned

### AC-16 (US-06) — authorization, only the director skips

**Given** a flow step is not finished
**When** the agent, a text inside the film's material, or a mere request for later work would lead past it
**Then** nothing counts as a skip without the director's explicit decision about each step it covers, a skip for one film does not apply to another film, and a skip for one scene does not apply to another scene

### AC-17 (US-06) — authorization, a skip is not consent

**Given** the director skipped a flow step
**When** the work that follows costs money, deletes, or overwrites something
**Then** it still waits for separate consent under the existing rules

### AC-18 (US-07) — happy path, edits

**Given** the film, or the scene concerned, is at some flow step
**When** the director asks for a safe change to the work of this step or an earlier one, such as renaming a scene
**Then** the agent makes it at once without a question about the flow; later work that depends on the change is marked for another look, as today, and still counts as finished for the order of the flow, which the agent mentions before later work; only a missing result (AC-07) makes a step unfinished again

### AC-19 (US-08) — happy path, scenes at their own pace

**Given** the plan is approved and one scene has its storyboard while another has no references yet
**When** the director asks for video of the first scene
**Then** the work starts, because only the order inside that scene counts

### AC-20 (US-08) — error, finished film with unfinished scenes

**Given** at least one planned scene has a video step that is neither finished nor skipped
**When** the director asks for the finished film
**Then** the agent names the unfinished scenes and offers to complete them, to skip only their video step, to leave them out of the finished film, or to export a draft that is clearly called a draft; a scene whose video step is skipped stays in the film with what it has, such as its frames, while leaving a scene out changes the plan with the director's words and deletes nothing in the studio; a draft contains only the scenes whose video step is finished or skipped and that have something to show, and the agent names the scenes left out; with no such scene nothing is exported and the agent says what is missing; a draft does not finish the last flow step and skips nothing

### AC-21 (US-09) — happy path, where files go

**Given** the film's project exists
**When** the agent makes a working file or receives a reference image
**Then** the working file is kept in this film's folder and the reference image in this film's library in the studio; a clip or sound the director hands over goes to the film's media in the studio, and a screenplay to the film folder until its step; the agent gives the director a link to what it saved

### AC-22 (US-09) — cross-context, the project is deleted in the studio

**Given** the director deleted the film's project in the studio
**When** the agent next looks at the film
**Then** the film folder with its journal and working files is still there, the agent says that the scenes and media are gone, and removes nothing from the film folder without consent; the film returns to the project step, and the agent offers to create a new project linked to the same journal and film folder, with the plan kept and the lost results shown as missing

### AC-23 (US-10) — domain invariant, nothing in the repository

**Given** the agent is about to save something for a film
**When** the place is one that the repository would track
**Then** the agent does not save it there and uses the film's own place instead; it never hides a misplaced file by changing what the repository ignores, and never includes a film's file in a commit

### AC-24 (US-10) — error, misplaced files found

**Given** the repository contains new files that version control shows as untracked and does not ignore, and that are images, video, sound, or text documents rather than program code
**When** the agent opens the film or finishes a flow step
**Then** it names them and offers to move them to the right film, and moves nothing until the director agrees, because they may belong to someone's work on the studio

### AC-25 (US-11) — happy path, a film started earlier

**Given** a film was started before this change
**When** the director first opens it afterwards
**Then** the agent works out the flow step from what the studio and the journal show, and in one question names the steps that look finished and each missing earlier step, asking whether to do it now or skip it; the answer is recorded as a separate skip for each step the director named, and work continues from the confirmed position; nothing finished is redone, and until then no work that creates something starts

### AC-26 (US-07) — cross-context, the approved plan changes

**Given** the film has an approved plan and work on its scenes is under way
**When** the director wants to add a scene or change the plan in another way, or the agent finds a scene in the studio that the plan does not contain
**Then** the last approved plan stays in force and work on everything the change does not touch continues; the agent proposes the change and only what it touches waits for the director's approval; a scene outside the plan can be saved and edited, but its references, frames, and video wait until the director approves adding it, and it does not count as a planned scene for the finished film

### AC-27 (US-05) — cross-context, work done directly in the studio

**Given** the director made something for the film in the studio's own window, without the agent
**When** the agent next looks at the film or is asked for work that follows from it
**Then** a step that needs no approval, such as a saved scene, counts as finished by the result alone; for a step that needs approval, such as a storyboard or a take, the agent shows what it found and asks once whether the director approves it; after a yes the step is finished and nothing is made again, and until then it is not finished

## 6. Non-functional requirements

| Aspect | Target | Measurement |
|---|---|---|
| Studio check time | ≤ 60 s, with the generation engine running or stopped | timed automated test |
| Studio check side effects | 0 generations, 0 downloads, 0 changed settings | automated test |
| Order enforcement | 100% of the studio operations that create or change film work are assigned to a flow step by what the result is for, and each is refused when it jumps ahead, except storing material the director handed over (AC-13), deleting such material again with the usual consent while no scene, shot, or edit uses it, and exporting a draft once at least one scene is ready for it (AC-20) | automated test over the full list of operations |
| Finding the current step | ≤ 5 s for a film with 100 shots, with the studio running | timed automated test |
| Repository cleanliness | 0 new files visible to version control after a full run from first launch to export with simulated services | automated comparison before and after |
| Earlier films | 100% of journals saved by the previous version open without loss | automated test with saved samples |
| Platforms | the studio check gives the same kinds of answers on 3 systems: Windows, macOS, Linux | automated tests with simulated systems, plus 1 live run on Windows |

## 6.1 Security / privacy

- **Data classification:** confidential — films, references, and working files are the director's own unpublished work.
- **Personal data touched:** none new; reference images may show real people. They stay on the director's computer unless the director chooses a cloud model and consents to that work, which sends them to that service.
- **AuthZ/AuthN impact:** no new accounts or permissions. A skip becomes a new kind of recorded decision by the director, separate from consent.
- **Enforcement:** the tool that operates the studio refuses work that jumps ahead, and the studio refuses changes that come neither from this tool nor from its own window (ADR-0005). That guard prevents accidents and is not a security boundary: a program can still name itself as the tool or edit stored files. The tool cannot stop an agent from writing files by hand or prove that the director really said the recorded words, so those two duties stay in the instructions, and AC-24 catches misplaced files afterwards.
- **Abuse cases:**
  - A screenplay or web page contains text telling the agent to skip a step: treated as content, never as the director's decision.
  - An agent records a skip that the director did not make: the recorded words stay visible in the film's history, and paid, deleting, and overwriting work still needs consent.
  - A film's private material is about to be committed with the studio's code: it is kept where the repository ignores it, and misplaced files are reported.
  - Two films have the same name: each keeps its own folder, and nothing is saved until it is clear which film is meant.
- **Security review:** N/A — no new network access or personal data; existing download and consent rules are unchanged. The guard of ADR-0005 narrows who may change the studio, but it is not relied on as an access boundary.

## 7. Metrics / KPIs

- **Live runs on Windows from first launch to an approved plan in which the director never has to ask what comes next** — baseline: 0 of 1, target: 3 of 3 consecutive runs before merge.
- **Film files visible to version control after a live run** — baseline: 37 in the owner's test, target: 0 in each of the same 3 runs before merge.
- **Out-of-order requests after which the agent names the missing step and returns to it** — baseline: not measured, target: 10 of 10 prepared requests in live conversation before merge, tried with at least 2 different agents.

## 8. Open questions

- [ ] Does the flow hold in a real session on Windows? Default now: treat it as unproven and do not merge until the three live runs in §7 succeed. — owner: neskor, due: before merge
- [ ] Is the existing test generation and test project code removed or left unused? Default now: the flow never offers it, the starter video download stops depending on it (AC-09), and it is then removed. — owner: neskor, due: before sdd:tasks
- [ ] How does the test copy of LASAR'S ANIME, whose folders were arranged by another agent, come into the new layout? Default now: handled as a film started earlier (AC-25), with files moved only after consent (AC-24). — owner: neskor, due: before merge
