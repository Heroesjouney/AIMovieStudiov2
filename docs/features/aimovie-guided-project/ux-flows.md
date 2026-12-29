---
status: draft
feature_size: "S"
updated_at: "2026-12-29"
---

# UX flows — aimovie-guided-project

> **Glossary:** [CONTEXT](./CONTEXT.md) · **Source:** [spec](./spec.md) §4 and §5

## Platform decisions

- **Posture:** conversation-first. The agent leads in the chat; the studio is open in a browser on the same computer. `docs/design-system.md` does not exist, so this was chosen for the feature, as it was for [aimovie-first-setup](../aimovie-first-setup/ux-flows.md).
- **What counts as a screen:** a chat message that the director reads and answers has an `SCR` id, just like a page. Rows marked "studio" are pages the studio already has; this feature adds none.
- **One decision per message:** the choice of models, approval of the plan, a skip, and consent to a download or to paid work are separate questions. The exceptions are the ones the spec names: one answer may skip several named steps, and a film started earlier is sorted out in one question.
- **No dead ends:** a message that holds something back always says where the film is, what is missing, and what the director can do now.
- **Silence is not a decision:** without an answer nothing is skipped, approved, or moved, and the question returns when it matters again.
- **Out of scope:** none. All 11 user stories reach a person through the chat, including the maintainer's US-10.

**Decided here, not in the spec** (confirmed with the owner):

- A repeated check that the director asked for reports a problem but does not close the flow again (US-02).
- A scene with every step skipped has nothing to show; the agent names it before the finished film is exported (US-08).
- Misplaced files that the person decided to leave are not named again; new ones are, and an unanswered question returns (US-10).

**Input for `design`** (facts that affect the architecture, not decisions):

- A skipped or passed studio check belongs to the computer, while every other skip belongs to a film or a scene. They need two places to live.
- Order is checked per scene from step 6 and per film before that, so the tool has to know which scene a piece of work is for.
- The tool that operates the studio refuses work that jumps ahead. Saving files by hand and the director's exact words stay with the instructions, so SCR-10 depends on the tool and SCR-14 and SCR-20 partly on the agent.
- Whether the chat can show an image or play a video depends on the chat application, so SCR-14 links to SCR-22.

## Screen inventory

| ID | Screen | Purpose | Entry | Exit |
|---|---|---|---|---|
| SCR-01 | Studio check result (chat) | Says whether the studio and the generation engine answer, which models are installed, and how much graphics memory and disk space there is; what could not be found out is called unknown | First launch, a repeated check after a fix, or the director asks for the check | SCR-02, SCR-03, or an opened film (SCR-04, SCR-15, SCR-19, SCR-21) |
| SCR-02 | Check problem (chat) | Says what is wrong with the generation engine and how to fix it, and offers to fix it now or skip the check | SCR-01, or a request for work while the check is still open | SCR-01, SCR-03, an opened film (SCR-04, SCR-15, SCR-19, SCR-21), or a pause |
| SCR-03 | Which film (chat) | Offers to create the first film, or asks which of several films to open | SCR-01, SCR-02, opening the studio, or a request or file whose film does not exist or is not clear | SCR-06, SCR-14, or an opened film (SCR-04, SCR-15, SCR-19, SCR-21) |
| SCR-04 | Film status (chat) | Names the film, its current flow step, what is missing, and what is needed next | A film is opened, SCR-16 when a result is now missing, SCR-19, or SCR-21 | SCR-06 |
| SCR-05 | Step finished (chat) | Says what is finished, which step is next, and what is needed from the director | SCR-06, or an approved plan in SCR-07 | SCR-06, SCR-08 when work needs a model, SCR-12 for paid work, or a pause |
| SCR-06 | Work on the current step (chat, existing skills) | The conversation in which the step itself is done, including the approvals it needs | SCR-03, SCR-04, SCR-05, or any message that leads back to the current step | SCR-05, SCR-07 at the plan step, SCR-08, SCR-10, SCR-14, SCR-15, SCR-18, or SCR-04 for a film started earlier |
| SCR-07 | Plan proposal (chat) | Shows the plan, or a change to it, with the film's models, and asks for approval | SCR-06 at the plan step, SCR-08 when a model is replaced, SCR-17 when scenes are left out, or a change to the plan | SCR-05, SCR-06, SCR-08, SCR-12, SCR-17, or a new proposal |
| SCR-08 | Model message (chat) | Says that a model is not installed, is used for the first time, or failed, or asks which model to use | SCR-07, SCR-11 after a skipped plan, or work that needs a model or the engine | SCR-01, SCR-05, SCR-06, SCR-07, SCR-09, SCR-12 |
| SCR-09 | Download list and progress (chat, existing) | Shows exactly what would be downloaded, asks for consent, and reports the result | SCR-08 | SCR-05 after the plan is approved, or SCR-07 |
| SCR-10 | Held-back request (chat) | Says where the film or scene is, which earlier steps are missing, and what going past them means; offers the missing step | A request that jumps ahead | SCR-03, SCR-06, SCR-11, or the film as it was |
| SCR-11 | Skip recorded (chat) | Repeats which steps were skipped, for which scene, film, or computer, and that the director can return to them | SCR-10, SCR-17 | SCR-06, SCR-08, SCR-10 when another step is missing, SCR-12, SCR-17 |
| SCR-12 | Consent (chat, existing) | Asks for agreement to a named paid, deleting, or overwriting action | Work or a change that needs it | SCR-06, SCR-16, or nothing happens |
| SCR-13 | Answer (chat) | Answers a question or gives advice, then names the current step | The director asks something | SCR-06 |
| SCR-14 | Saved for the film (chat) | Says what was saved, with a link, and at which step it will be used | The director hands over material, or the agent makes a working file | SCR-06, SCR-22 |
| SCR-15 | Found work (chat) | Shows a storyboard, frames, or takes made without the agent and asks once whether the director approves them | A film is opened, or work follows from them | SCR-04, SCR-06, SCR-10 |
| SCR-16 | Change made (chat) | Says what was changed and which later work is marked for another look | The director asks for a change | SCR-04 when a result is now missing, SCR-06 |
| SCR-17 | Finished film not ready (chat) | Names the unfinished scenes and offers to complete them, skip their video step, leave them out, or export a draft | The director asks for the finished film too early | SCR-06, SCR-07, SCR-11, SCR-18 |
| SCR-18 | Export result (chat) | Gives the verified file: the finished film, or a draft that is called a draft and lists the scenes left out | SCR-06, SCR-17 | SCR-06, or the end of the flow |
| SCR-19 | Project gone (chat) | Says that the scenes and media are gone from the studio, that the film folder is still there, and offers a new project linked to it | A film is opened after its project was deleted | SCR-04, SCR-12, or a pause |
| SCR-20 | Misplaced files (chat) | Names film files found in the repository, offers to move them to the right film, and reports the result | A film is opened, or a flow step is finished | Back to the message it interrupted |
| SCR-21 | Film started earlier (chat) | Names the steps that look finished and each missing earlier step, and asks whether to do it now or skip it | An earlier film is opened for the first time after this change | SCR-04, SCR-06 |
| SCR-22 | Film in the studio (studio, existing pages) | Lets the director see the film's scenes, library, and media | A link in SCR-14 | Back to the chat, SCR-06 |

## Flows

### Flow: US-01 — Be led to my first film

```mermaid
flowchart TD
    open(["Director asks to open the studio"]) --> settled{"Has this check already passed or been skipped on this computer?"}
    settled -->|"no, even if the previous version's setup was finished or declined"| check["SCR-01 Check runs without a question, result in plain words"]
    settled -->|"yes"| films{"Are there films?"}
    check -->|"something does not work"| problem["SCR-02 What is wrong: see flow US-02"]
    check -->|"works"| films
    problem -->|"fixed or skipped"| films
    films -->|"one or more"| back["SCR-04 Film status: see flow US-03"]
    films -->|"none"| offer["SCR-03 Shall we create the first film?"]
    offer -->|"not now"| free(["Nothing is created, the offer returns at the next opening"])
    offer -->|"agrees"| project["SCR-06 Project step, the planning skill takes over in the same conversation"]
    project --> done["SCR-05 What is finished, what is next, what is needed from the director"]
    done -->|"agrees"| next["SCR-06 Next step, with the skill that belongs to it"]
    done -->|"not now"| pause(["The film waits here, the next session starts from this step"])
    done -->|"asks for something else"| other["Director's request: see flow US-05"]
    next --> last{"Was it the last step?"}
    last -->|"no"| done
    last -->|"yes"| finish(["The finished film is verified"])
```

The director asks to open the studio. If the new check has never passed or been skipped on this computer, the agent runs it at once, without asking, because it changes nothing; a setup finished or declined in the previous version does not count. A problem leads to flow US-02. After the check, a director who already has films goes to flow US-03. A director without films is offered the first one. Agreeing moves straight into planning in the same conversation, and the director never has to name a skill. A "no" creates nothing, and the offer returns at the next opening.

After every finished step the agent says what is done, what comes next, and what it needs, and continues once the director agrees. "Not now" leaves the film at that step for the next session. Asking for something else leads to flow US-05. This repeats until the finished film is verified.

### Flow: US-02 — Check the studio once

```mermaid
flowchart TD
    launch(["The studio is opened"]) --> settled{"Has the check passed or been skipped on this computer?"}
    settled -->|"yes"| nocheck["The check does not run and is not offered"]
    settled -->|"no"| run["SCR-01 Check in progress: nothing is generated, downloaded, or changed"]
    run --> engine{"Does the generation engine answer?"}
    engine -->|"yes"| passed["SCR-01 Studio, engine, installed models, graphics memory, free space; unknowns are called unknown, no model is called confirmed"]
    engine -->|"missing or silent"| problem["SCR-02 What is wrong, how to fix it, and a choice"]
    passed --> film(["On to the film: see flow US-01 or US-03"])
    problem -->|"fix it now, director says it is done"| run
    problem -->|"skip"| skipped["The skip is kept for this computer and covers every film; local images and video wait for the engine"]
    skipped --> film
    problem -->|"neither"| waits["Step 3 and later wait for every film; looking at films and asking questions stay possible"]
    waits -->|"next launch repeats the check and the choice"| launch
    nocheck --> film
    film -->|"director asks for the check later"| again["SCR-01 Repeated check: result, and how to fix a problem; the flow stays open"]
    again --> film
    film -->|"engine is silent when local work needs it"| need["SCR-08 Engine does not answer, only this work waits"]
    need -->|"works again"| film
```

The check runs only while it has neither passed nor been skipped on this computer. It generates, downloads, and changes nothing. If the engine answers, the director hears the result, with anything that could not be found out called unknown, and moves on to the film. Unknown memory or disk space does not hold them back, and no model is called confirmed.

If the engine is missing or silent, the agent says what is wrong and how to fix it, and offers two ways on. "Fix it now" ends in a repeated check. "Skip" is remembered for this computer and every film on it, and local images and video wait until the engine works. If the director does neither, creating and advancing films waits, while looking and asking stay possible, and the next launch repeats the check and the choice.

Afterwards the check runs only on request. A problem found by such a repeated check is reported with its fix, but it does not close the flow again, because the check has already passed or been skipped. An engine that stops later is reported when local work needs it, and only that work waits.

### Flow: US-03 — Return to my film

```mermaid
flowchart TD
    open(["Director opens the studio or asks to continue"]) --> settled{"Is the studio check behind?"}
    settled -->|"no"| check["SCR-01 or SCR-02: see flow US-02"]
    settled -->|"yes"| count{"How many films are there?"}
    check -->|"passed or skipped"| count
    count -->|"none"| create["SCR-03 Offer to create a film: see flow US-01"]
    count -->|"several"| which["SCR-03 Which film?"]
    count -->|"one"| look{"What do the studio and the journal show?"}
    which -->|"director chooses"| look
    look -->|"started before this change"| early["SCR-21 Film started earlier: see flow US-11"]
    look -->|"the project was deleted"| gone["SCR-19 Project gone: see flow US-09"]
    look -->|"something was made without the agent"| found["SCR-15 Found work: see flow US-05"]
    look -->|"a finished result was removed"| missing["SCR-04 What is missing, only the affected scene returns to that step"]
    look -->|"as it was left"| stage{"Are scenes under way?"}
    stage -->|"no"| film["SCR-04 Film, current step, what is needed next"]
    stage -->|"yes"| scene["SCR-04 Scene last worked on and its step, the other scenes in one sentence"]
    missing -->|"agrees"| work["SCR-06 Work on that step"]
    film -->|"agrees"| work
    scene -->|"agrees"| work
    scene -->|"chooses another scene"| work
```

Once the studio check is behind, the agent looks at the films: with none it offers to create one, with several it asks which one, and with one it goes straight to it. It compares the journal with the studio. Normally it names the film, the current step, and what is needed next. Once scenes are under way it names the scene last worked on with its step and sums up the others in one sentence; the director may choose another scene.

If something that finished a step has been removed, that step no longer counts as finished. The agent says what is missing, and only the affected scene goes back. Three findings have flows of their own: a film started before this change (US-11), a deleted project (US-09), and work made without the agent (US-05).

### Flow: US-04 — Choose models for each film

```mermaid
flowchart TD
    plan(["The film is at the plan step"]) --> choose["SCR-07 One main image model and one main video model, from those the studio supports"]
    choose --> kind{"What was chosen?"}
    kind -->|"cloud"| cloud["SCR-07 It costs money and sends material to a service"]
    kind -->|"local, installed"| local["SCR-07 Installed or confirmed"]
    kind -->|"starter model, not installed"| starter["SCR-08 Offer to download this model alone, with a warning if this computer is not proven to run it"]
    kind -->|"other model, not installed"| other["SCR-08 What the director has to install"]
    starter -->|"agrees"| download["SCR-09 Exact download list, consent, progress"]
    starter -->|"later"| approve
    download --> approve
    other --> approve
    cloud --> approve
    local --> approve{"Does the director approve the plan?"}
    approve -->|"wants changes"| choose
    approve -->|"yes"| saved["SCR-05 Models recorded for this film only, no trial generation"]
    saved --> work(["Real work needs a model"])
    work --> which{"Which model?"}
    which -->|"none named"| ready{"Can it work now?"}
    which -->|"director names another for one shot or image"| ready
    which -->|"first voice, music, or sound"| ask["SCR-08 Which model? The answer is recorded without a new plan approval"]
    ask --> ready
    ready -->|"not installed, or the engine is silent"| wait["SCR-08 What is missing, only this work waits"]
    wait -->|"director has fixed it"| ready
    ready -->|"local, no result on this computer yet"| first["SCR-08 This is the model's first use here"]
    ready -->|"cloud"| paid["SCR-12 Consent to this paid work"]
    ready -->|"confirmed"| run["SCR-06 Work runs"]
    first --> run
    paid -->|"agrees"| run
    paid -->|"declines"| stop(["Nothing is sent or paid"])
    run -->|"result saved"| confirmed["SCR-06 Result shown; a local model is now confirmed for every film"]
    run -->|"fails"| failed["SCR-08 The cause, if it is known: try again or choose another model?"]
    failed -->|"try again"| ready
    failed -->|"another model for the film"| change["SCR-07 Plan change with the new model"]
    change -->|"approved"| ready
```

At the plan step the director chooses one main image model and one main video model. The proposal says whether each local model is installed, confirmed, or neither, and that a cloud model costs money and sends material to a service. A starter model that is missing can be downloaded by itself, under the existing consent rules and with a warning if this computer is not proven to run it. For any other missing model the agent explains what to install. Neither case stops the plan from being approved; only the work that needs the model waits. Approval records the models for this film only, and nothing is generated as a trial.

During the work the agent uses the main models. A model named for one shot or image applies only there. Before the first voice, music, or sound the agent asks which model to use and records the answer. The first real use of an unproven local model is announced; a saved result confirms it for every film, and results from earlier films or the old setup test count too. Paid work asks for consent each time, and a "no" sends nothing. After a failure the director tries again or chooses another model, which changes the plan and needs approval.

### Flow: US-05 — Be kept in the flow

```mermaid
flowchart TD
    message(["The director writes something"]) --> what{"What is it?"}
    what -->|"a question or a wish for advice"| answer["SCR-13 Answer, then the current step"]
    what -->|"material that comes early"| hasfilm{"Does the film's project exist?"}
    what -->|"a change to the current or earlier work"| edit["SCR-16 Change made: see flow US-07"]
    what -->|"work that creates something"| settled{"Has the studio check passed or been skipped?"}
    hasfilm -->|"yes"| kept["SCR-14 Saved with the film, the step that will use it"]
    hasfilm -->|"no"| settled
    settled -->|"no"| check["SCR-02 Fix it or skip the check: see flow US-02"]
    settled -->|"yes"| project{"Does the film's project exist?"}
    project -->|"no"| create["SCR-03 First create the project; nothing is made before that and this step cannot be skipped"]
    create -->|"agrees"| made["SCR-06 Project step"]
    create -->|"declines"| nothing(["Nothing is made or saved"])
    made -->|"there was early material"| kept
    made -->|"there was a request"| order
    project -->|"yes"| order{"Are the earlier steps of the film or this scene finished or skipped?"}
    order -->|"yes"| run["SCR-06 Work starts, with consent where it is needed"]
    order -->|"the result exists, but was made in the studio and needs approval"| found["SCR-15 Shown once: does the director approve it?"]
    found -->|"yes, nothing is made again"| order
    found -->|"no"| held
    order -->|"no"| held["SCR-10 Where the film is, what is missing, an offer to do the missing step"]
    held -->|"do the missing step"| missing["SCR-06 The missing step"]
    held -->|"skip it"| skip["SCR-11 Skip recorded: see flow US-06"]
    held -->|"neither"| same(["Nothing in the film changes"])
    answer --> current["SCR-06 Back to the current step"]
    kept --> current
```

Everything the director writes falls into one of four kinds. A question is answered at once, and then the agent names the current step. Material that comes early is accepted: it is saved with the film, the agent says which step will use it, and nothing is created from it yet. A change to current or earlier work goes to flow US-07.

Work that creates something passes three checks in order. If the studio check is still open, flow US-02 comes first. If there is no project, the agent offers to create one; this step cannot be skipped, and early material without a film leads here too. If an earlier step of the film or the scene is neither finished nor skipped, the work does not start, even if it is free. The agent says where the film is, what is missing, and offers the missing step. The director does that step, skips it (flow US-06), or leaves everything as it is.

If the earlier result exists but was made directly in the studio, a step that needs no approval counts as finished. For a storyboard, frames, or a take the agent shows what it found and asks once. After a yes the step is finished and nothing is made again.

### Flow: US-06 — Skip a step knowingly

```mermaid
flowchart TD
    held["SCR-10 Each missing step is named, with what going past it means"] --> who{"What leads past the step?"}
    who -->|"the agent itself, a text in the film's material, or the request repeated"| noskip["SCR-10 Not a skip, the steps still wait for the director's decision"]
    noskip --> held
    who -->|"the director's clear decision"| kind{"Which step?"}
    kind -->|"project"| never["SCR-03 Cannot be skipped, offer to create the project"]
    kind -->|"studio check"| computer["For this computer and every film"]
    kind -->|"idea or plan"| film["For this film only"]
    kind -->|"steps 6 to 9"| extent{"For what?"}
    extent -->|"not said, or this scene"| scene["For the scene concerned only"]
    extent -->|"the whole film"| whole["For every scene, also those added later; the agent mentions it when one is added"]
    computer --> recorded["SCR-11 Recorded with the director's words, the steps, and what they cover"]
    film --> recorded
    scene --> recorded
    whole --> recorded
    recorded --> all{"Are all missing steps finished or skipped?"}
    all -->|"no"| held
    all -->|"yes"| plan{"Was the plan skipped, and is this the first image or video?"}
    plan -->|"yes"| model["SCR-08 Which model? Recorded as the film's model"]
    plan -->|"no"| cost{"Does the work cost money, delete, or overwrite?"}
    model --> cost
    cost -->|"yes"| consent["SCR-12 Separate consent"]
    cost -->|"no"| work["SCR-06 The requested work starts"]
    consent -->|"agrees"| work
    consent -->|"declines"| stays(["The work does not start, the skip stays recorded"])
    recorded -.->|"director returns to the skipped step at any time"| later["SCR-06 The skipped step"]
```

The agent names each missing step and says what going past it means. Only the director's clear decision counts. A decision by the agent, a text inside the film's material, or the same request repeated is not a skip, and the steps keep waiting. One answer may skip several steps if each was named; a step that was not covered brings the question back.

The project step can never be skipped. A skipped studio check covers this computer and every film on it. A skipped idea or plan covers this film. Steps 6 to 9 are skipped for the scene concerned, unless the director says it is for the whole film; then later scenes are covered too, and the agent mentions it when one is added. The skip is recorded with the director's words, stays visible, and the director can return to the step at any time.

If the plan was skipped, the agent asks for the model before the first image or video, and every scene saved in the studio counts as planned. A skip is not consent: work that costs money, deletes, or overwrites still asks separately, and a "no" stops the work but keeps the skip.

### Flow: US-07 — Make edits at once

```mermaid
flowchart TD
    ask(["Director asks for a change"]) --> where{"What does it touch?"}
    where -->|"work of a later step"| later["SCR-10 Held back: see flow US-05"]
    where -->|"current or earlier work"| safe{"Does it cost money, delete, or overwrite?"}
    where -->|"the approved plan, such as a new scene"| proposal["SCR-07 Proposed change; the approved plan stays in force"]
    outside(["Agent finds a scene that the plan does not contain"]) --> proposal
    safe -->|"no"| changed["SCR-16 Changed at once, without a question about the flow"]
    safe -->|"yes"| consent["SCR-12 Separate consent"]
    consent -->|"agrees"| changed
    consent -->|"declines"| same(["Nothing changes"])
    changed --> effect{"What about later work?"}
    effect -->|"nothing depends on it"| work["SCR-06 Back to the current step"]
    effect -->|"something depends on it"| marked["SCR-16 Marked for another look, still counts as finished"]
    effect -->|"a finished result is now missing"| missing["SCR-04 The step is open again: see flow US-03"]
    marked -->|"before later work the agent mentions it"| work
    proposal --> waits["Only what the change touches waits; a new scene can be saved and edited, but gets no references, frames, or video"]
    waits --> decide{"Does the director approve the change?"}
    decide -->|"yes"| updated["SCR-05 The plan is updated, work on the new part opens"]
    decide -->|"no, or not yet"| old["SCR-06 Work goes on by the approved plan, a scene outside it does not count for the finished film"]
```

A safe change to current or earlier work, such as renaming a scene, is made at once with no question about the flow. A change that costs money, deletes, or overwrites asks for consent as it does today. Later work that depends on the change is marked for another look but still counts as finished, and the agent mentions it before going further. Only a missing result opens a step again.

A change to the approved plan is different. The agent proposes it, the approved plan stays in force, and only what the change touches waits. The same happens when the agent finds a scene that the plan does not contain: the scene can be saved and edited, but its references, frames, and video wait. After approval the plan is updated. Without it, work goes on by the approved plan, and that scene does not count for the finished film.

### Flow: US-08 — Move scene by scene

```mermaid
flowchart TD
    ask(["Director asks for work after the plan"]) --> what{"What is it for?"}
    what -->|"one scene"| order{"Are the earlier steps of this scene finished or skipped?"}
    order -->|"yes, whatever the other scenes are at"| work["SCR-06 Work on this scene"]
    order -->|"no"| held["SCR-10 What this scene is missing: see flow US-05"]
    work --> video{"Is the scene's video step finished or skipped?"}
    video -->|"not yet"| next["SCR-05 Next step of this scene"]
    video -->|"yes"| opened["SCR-05 Sound for this scene, music, narration, the shared edit, and drafts are open"]
    what -->|"a draft"| show{"Is there a scene that is ready and has something to show?"}
    what -->|"the finished film"| all{"Is every planned scene's video step finished or skipped?"}
    all -->|"yes"| empty{"Does every one of them have something to show?"}
    empty -->|"yes"| final["SCR-06 Sound, editing, and export"]
    empty -->|"no, everything was skipped for a scene"| hollow["SCR-17 The empty scenes: add something or leave them out?"]
    hollow -->|"add something"| work
    hollow -->|"leave them out"| out
    final --> finished["SCR-18 The finished film is verified"]
    all -->|"no"| choice["SCR-17 The unfinished scenes and four ways on"]
    choice -->|"complete them"| work
    choice -->|"skip only their video step"| skip["SCR-11 Skip recorded, the scenes stay in with what they have"]
    choice -->|"leave them out"| out["SCR-07 Plan changed with the director's words, nothing is deleted in the studio"]
    choice -->|"export a draft"| show
    skip --> all
    out --> all
    show -->|"yes"| draft["SCR-18 Draft, called a draft, with the scenes left out"]
    show -->|"no"| none["SCR-17 Nothing is exported, what is missing"]
    draft -->|"the last step stays open, nothing is skipped"| goon["SCR-06 Work on the film goes on"]
    none --> goon
```

After the plan, only the order inside a scene matters: one scene may get its video while another has no references yet. If a scene's own earlier step is missing, flow US-05 applies. As soon as one scene's video step is finished or skipped, its sound opens, and so do the music, the narration, the shared edit, and drafts.

The finished film needs every planned scene. If some are not ready, the agent names them and offers four ways on: complete them, skip only their video step, leave them out, or export a draft. A scene with a skipped video step stays in the film with what it has, such as its frames. Leaving a scene out changes the plan with the director's words and deletes nothing. A draft contains only ready scenes that have something to show, lists the ones left out, and does not finish the last step. If there is no such scene, nothing is exported and the agent says what is missing.

If every step of a scene was skipped, the scene has nothing to show in the finished film. The agent names it before the export and asks whether to add something or leave it out.

### Flow: US-09 — Keep each film's files together

```mermaid
flowchart TD
    made(["The film's project exists, and a file appears"]) --> which{"Is it clear which film it belongs to?"}
    which -->|"no, for example two films share a name"| ask["SCR-03 Which film? Nothing is saved until it is clear"]
    ask --> kind
    which -->|"yes"| kind{"What is it?"}
    kind -->|"working file made by the agent"| folder["Film folder"]
    kind -->|"screenplay from the director"| script["Film folder, until the screenplay step"]
    kind -->|"reference image"| library["The film's library in the studio"]
    kind -->|"clip or sound from the director"| media["The film's media in the studio"]
    folder --> saved["SCR-14 What was saved, with a link"]
    script --> saved
    library --> saved
    media --> saved
    saved -->|"opens a link to the studio"| studio["SCR-22 The film in the studio"]
    saved --> work["SCR-06 Back to the current step"]
    studio --> work
    deleted(["The project was deleted in the studio, the film is opened again"]) --> gone["SCR-19 Scenes and media are gone, the film folder with the journal and working files is still there"]
    gone -->|"create a new project"| linked["SCR-04 New project linked to the same journal and folder: the plan is kept, lost results are shown as missing"]
    linked --> work
    gone -->|"not now"| stays(["The film stays at the project step, nothing is removed"])
    gone -->|"asks to remove the film folder too"| consent["SCR-12 Consent to delete exactly this folder"]
    consent -->|"agrees"| removed(["The folder is removed"])
    consent -->|"declines"| stays
```

Every file goes to the film it belongs to. If it is not clear which film is meant, for example when two share a name, the agent asks and saves nothing until then. Working files and a screenplay handed over early go to the film folder. A reference image goes to the film's library in the studio, and a clip or sound to its media. Each time the director gets a link to what was saved, and may open the film in the studio.

If the project was deleted in the studio, the agent says that the scenes and media are gone but the film folder, with the journal and working files, is still there. It offers a new project linked to the same journal and folder: the plan is kept, and the lost results are shown as missing. "Not now" leaves the film at the project step. The folder is removed only if the director asks for it and consents to exactly that.

### Flow: US-10 — Keep the repository clean

```mermaid
flowchart TD
    save(["The agent is about to save something for a film"]) --> tracked{"Would the repository track that place?"}
    tracked -->|"no"| saved["SCR-14 Saved with the film: see flow US-09"]
    tracked -->|"yes"| instead["The film's own place is used; what the repository ignores is not changed and nothing is committed"]
    instead --> saved
    look(["A film is opened, or a flow step is finished"]) --> found{"Are there new images, video, sound, or text documents in the repository that are neither tracked nor ignored?"}
    found -->|"no"| on(["The conversation goes on"])
    found -->|"only files the person already said to leave"| on
    found -->|"yes"| named["SCR-20 The files, which film they seem to belong to, an offer to move them"]
    named -->|"move them, all or some"| moved["SCR-20 What was moved, with links"]
    named -->|"another film"| named
    named -->|"leave them, they belong to the studio"| left["SCR-20 Nothing is moved, these files are not named again"]
    named -->|"does not answer"| later(["Nothing is moved, the question returns next time"])
    moved --> on
    left --> on
```

The maintainer meets this flow in the same chat as the director, and may be the same person. Before saving, the agent checks whether the repository would track the place. If so, it uses the film's own place instead. It never changes what the repository ignores to hide a file, and never commits a film's file.

When a film is opened or a step is finished, the agent looks for new images, video, sound, or text documents that are neither tracked nor ignored. Program code is not named. It lists what it found, says which film the files seem to belong to, and offers to move them. The person can move all or some, name another film, or leave them, because they may be someone's work on the studio. Nothing moves without agreement. Files the person decided to leave are not named again; new files are. Without an answer the question returns next time.

### Flow: US-11 — Bring in a film started earlier

```mermaid
flowchart TD
    open(["Director opens a film started before this change"]) --> look["The agent compares the studio with the journal"]
    look --> position["SCR-21 Steps that look finished, and each missing earlier step: do it now or skip it?"]
    position -->|"corrects what looks finished"| position
    position -->|"answers for every missing step"| record["A separate skip is recorded for each step the director chose to skip"]
    position -->|"answers only for some"| rest["SCR-21 The remaining steps are asked again"]
    rest -->|"answers for the rest"| record
    position -->|"does not answer, or asks something else"| waits["Nothing that creates something starts, questions and looking stay possible"]
    waits -->|"next request that creates something, or next opening"| position
    record --> any{"Is there a step to do now?"}
    any -->|"yes"| missing["SCR-06 The first of these steps"]
    any -->|"no"| status["SCR-04 The confirmed position and what is needed next"]
    missing --> status
    status --> work["SCR-06 Work continues, nothing finished is made again"]
```

When a film started before this change is opened for the first time, the agent works out where it is from the studio and the journal. In one message it names the steps that look finished and each missing earlier step, and asks whether to do it now or skip it. The director can correct the list. If the answer covers only some of the steps, the agent asks about the rest. Each skip is recorded separately.

Steps the director wants to do come first, and then work continues from the confirmed position; nothing finished is made again. Until the question is settled, nothing that creates something starts, but questions and looking at the film stay possible, and the question returns at the next request or opening. Files of such a film that lie in the repository go through flow US-10.

## AC coverage

| AC | Shown by | Notes |
|---|---|---|
| AC-01 | US-01 → SCR-01 without a question, SCR-03 offer, SCR-06 planning | Films that already exist lead to US-03 and US-11 |
| AC-02 | US-01 → SCR-05 loop | The agent continues only after the director agrees |
| AC-03 | US-02 → "yes" branch of the engine question | The 60-second limit is an NFR, not a branch |
| AC-04 | US-02 → SCR-02 and its three ways on | Work of step 3 and later waits in the "neither" branch |
| AC-05 | US-02 → "passed or skipped" question, repeated check, engine silent later | A problem found by a repeated check does not close the flow |
| AC-06 | US-03 → film count, SCR-03, SCR-04 | |
| AC-07 | US-03 → "a finished result was removed" branch | Only the affected scene goes back |
| AC-08 | US-04 → SCR-07 choice and approval, "which model" question | No trial generation |
| AC-09 | US-04 → "not installed" branches and "only this work waits" | The plan can still be approved |
| AC-10 | US-04 → first use, confirmed, and failure branches | |
| AC-11 | US-05 → "are the earlier steps finished or skipped" question, SCR-10 | Applies to free work too |
| AC-12 | US-05 → "does the project exist" question, SCR-03 | Cannot be skipped, also shown in US-06 |
| AC-13 | US-05 → "material that comes early" branch, SCR-14 | |
| AC-14 | US-05 → "a question" branch, SCR-13 | |
| AC-15 | US-06 → extent branches, SCR-11, model question after a skipped plan | |
| AC-16 | US-06 → "not a skip" branch and extent branches | |
| AC-17 | US-06 → SCR-12 separate consent | Also in US-07 |
| AC-18 | US-07 → SCR-16 and "marked for another look" branch | |
| AC-19 | US-08 → "one scene" branch | Only the order inside the scene counts |
| AC-20 | US-08 → SCR-17 choices, SCR-18 draft, "nothing is exported" branch | |
| AC-21 | US-09 → "what is it" branches, SCR-14 | |
| AC-22 | US-09 → SCR-19 branch | |
| AC-23 | US-10 → "would the repository track that place" question | |
| AC-24 | US-10 → SCR-20 branches | |
| AC-25 | US-11 → SCR-21 and all its branches | |
| AC-26 | US-07 → SCR-07 proposed change, scene outside the plan | |
| AC-27 | US-05 → SCR-15 branch | Found when a film is opened in US-03 |
