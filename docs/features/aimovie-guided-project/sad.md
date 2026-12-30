---
status: Draft
owner: "neskor"
reviewers: ["Tech Lead", "Security Lead"]
updated_at: "2026-12-29"
feature_size: "S"
target_surfaces: [cli]
---

# Software Architecture Document — aimovie-guided-project

## 1. Introduction and goals

**Intent.** A director is led from the first launch to a finished film without having to know what comes next. Every skill follows one flow of ten steps, and the tool that operates the studio refuses work that jumps ahead. Only the director can skip a step. Each film keeps its own models and files, and nothing that belongs to a film enters the repository. The studio itself does not change, except that it refuses changes that go past the gateway (ADR-0005).

**Top-3 quality goals (full scenarios in §10):**

1. Order: no work that creates or changes a film starts before its earlier steps are finished or skipped.
2. Clean repository: no film's file becomes visible to version control.
3. Continuity: films started earlier open without loss, and every session quickly finds the right step.

**Stakeholders.**

| Role | Interest | Sign-off owner? |
|---|---|---|
| Director | Makes the film, approves results, decides what to skip, gives consent | No |
| Agent | Follows the skills and runs their tools for the director | No |
| Maintainer | Keeps the studio's repository free of films | No |
| Tech Lead | SAD approval | Yes |
| Security Lead | Reviews that skips never replace consent | Yes |

**Decision overrides.**

- Decision override: a film may record a model for work that its main image model cannot do, such as frames that need reference images. Rationale: the owner wants no model fixed in the tools; the tool looks at what is installed, offers to install something when nothing fits, and asks the director. The answer is recorded for the film without a new plan approval, as for sound models. This extends spec AC-08 and the glossary term "film's models". See ADR-0004.
- Decision override: the studio refuses changes that come neither from the gateway nor from its own window. Rationale: instructions alone do not stop an agent from calling the API directly. This is a narrow exception to spec §3, "Changing the studio itself"; features, stored data, and the director's work in the studio stay as they are. See ADR-0005.

## 2. Constraints

**Technical.**
- Skill tools are CommonJS scripts for Node 24 that use Node built-ins, plus the `typescript` and `three` packages already installed in the studio frontend. The repository has no root `package.json`, and this feature adds none.
- The studio is FastAPI (Python 3.10+; its Docker image uses 3.11) on port 8001 and Next.js 14.2.21 on port 3000. It stores projects as files, without a database. The generation engine is ComfyUI, by default on port 8188.
- The studio must not change (spec §3), except for the guard in ADR-0005. It has no field for a flow step, so the step has to be worked out from scenes, shots, library items, and takes.
- The journal's folder may hold only one `.json` file at its top level, or the journal can no longer be read.
- Engine identification works only on macOS and Linux today. On Windows no engine is ever confirmed as local, so the starter downloads are always refused there.
- The studio's own model check calls every file missing when the engine is silent.
- The starter image model, Z-Image, draws from text only. Frames that must keep a character's look need a model that accepts reference images.

**Organisational.**
- Size S, one owner (neskor). The live runs on Windows in spec §7 must pass before merge. No other deadline or budget is set in the spec.

**Conventions.**
- `CONTRIBUTING.md`: conventional commits, no secrets in code.
- `AGENTS.md`: skills live in `.agents/skills/<name>/`, `.claude/skills/` links to them, and instructions do not depend on one AI tool.
- Tools print JSON on stdout, errors on stderr, and set a non-zero exit code on failure. A refusal before any action uses exit code 2.
- Tests use Node's built-in runner in `tests/skills`, with a fake studio and a fake engine.

**Regulatory / external.**
- No new personal data, accounts, or permissions (spec §6.1). Text inside a film's material is content, never a decision. Existing download and consent rules stay in force.

## 3. Context and scope

The director talks to an agent. The agent uses the skills to check the studio, lead the film through the flow, and operate the studio. The studio holds the scenes, shots, library, and media. The film folder holds the journal and the working files.

<!-- brownfield: scanned 2026-12-29 at 0d25061; no docs/architecture-map.md exists -->

**External systems (in / out):**

| Actor or system | Type | Interaction |
|---|---|---|
| Director | Person | Describes the film, approves, skips steps, gives consent |
| Maintainer | Person | Decides about film files found in the repository |
| Agent | System (external) | Reads the skill instructions and runs the skill tools |
| AI Movie Studio | System (external to this feature) | Holds projects and media, runs generation and export |
| ComfyUI | System (external) | Generation engine; reports its models and graphics memory |
| Cloud model services | System (external) | Run paid models for the studio, only after consent |
| Git | System (external) | Says whether a place is tracked and which files are new |

**Trust boundary.** Studio data, file names, screenplays, and web pages are untrusted input. The tools can check that a skip or consent is recorded, but not that the director really said it (spec §6.1). Work done in the studio's own window does not pass through the tools and is noticed only afterwards.

**C4 Context (L1):**

```mermaid
C4Context
    title aimovie-guided-project - System Context

    Person(director, "Director", "Makes a film by talking to an agent")
    Person(maintainer, "Maintainer", "Looks after the repository")
    System_Ext(agent, "Agent", "Chat assistant that follows the skills")
    System(skills, "AI Movie skills", "Lead a film through ten steps and operate the studio")
    System_Ext(studio, "AI Movie Studio", "Holds scenes, shots, library and media")
    System_Ext(comfy, "ComfyUI", "Runs local generation models")
    System_Ext(cloud, "Cloud model services", "Run paid generation models")
    System_Ext(git, "Git", "Version control of the studio code")

    Rel(director, agent, "Asks, approves, skips, consents", "chat")
    Rel(maintainer, agent, "Decides about misplaced files", "chat")
    Rel(agent, skills, "Reads instructions, runs tools", "command line")
    Rel(skills, studio, "Reads and changes the film", "HTTP on loopback")
    Rel(skills, comfy, "Checks that it answers, reads models", "HTTP")
    Rel(skills, git, "Asks what is tracked or new", "command line")
    Rel(studio, comfy, "Submits local generation", "HTTP")
    Rel(studio, cloud, "Submits paid generation after consent", "HTTPS")
```

## 4. Solution strategy

**Target surface: `cli`.** The feature delivers command-line tools and the instructions that drive them. Every new message in `ux-flows.md` appears in the chat, and the studio pages it links to already exist.

**Top strategic choices:**

1. **The studio gateway enforces the order (ADR-0001).** `studio.cjs` is already the only path to the studio and already checks consent. It now also asks a shared rule module which flow step the work belongs to and whether the earlier steps are settled. The commands that record decisions use the same module. This serves goal 1.
2. **Positions are computed, decisions are stored (ADR-0002).** The journal keeps only what the director decided: approvals, skips, and models. Whether a scene, frame, or take exists is read from the studio at each check. A deleted frame and work done without the agent are therefore noticed at once. This serves goals 1 and 3.
3. **A film's files stay beside its journal (ADR-0003).** The folder that already holds the journal becomes the film folder. Git ignores it, and no journal has to move. This serves goals 2 and 3.
4. **No model is fixed in the tools (ADR-0004).** The tools read which models the studio supports, what each can do, and which are installed. The director chooses, and the gateway never falls back to a default. The list of models known to be free stays, because it protects money.
5. **The studio refuses changes past the gateway (ADR-0005).** The gateway and the interface name themselves in a header, and the backend refuses any other change. A shared hook stops direct calls earlier in Claude Code and Codex. This prevents accidental bypasses and is not a security boundary. This serves goal 1.

Two further choices follow from the spec and did not need an ADR:

- **What belongs to the computer lives in the existing setup record.** The studio check, its skip, the models confirmed here, and the files the person decided to leave in the repository are added to `AIMovieProgress/setup.json`. First-setup ADR-0003 already chose this place, and its old confirmations count for AC-10.
- **The engine is identified on Windows too.** Downloads still need proof that the engine runs on this computer. The proof is added for Windows instead of weakening the rule. The studio check itself needs only an answer from the engine.

## 5. Building block view

The style of the existing tools stays: small commands over modules that hold the rules. The flow rules get facts as data and have no network or file access, so every combination can be tested without a studio.

```
.agents/skills/
├── aimovie-start/
│   ├── SKILL.md                  runs the check once, then hands over to planning
│   ├── scripts/setup.cjs         studio check, its skip, downloads; test generations removed
│   ├── scripts/setup-rules.cjs   record gains the check, its skip, confirmed models, left files
│   ├── scripts/engine.cjs        identifies the engine on Windows as well
│   └── scripts/models.cjs        NEW: supported models, their abilities, installed or not
├── aimovie-guide/
│   ├── SKILL.md                  leads from step to step, holds back, records skips
│   ├── scripts/flow.cjs          NEW: flow rules: which steps are settled, current, missing
│   ├── scripts/files.cjs         NEW: film folder, tracked places, misplaced files
│   ├── scripts/journal.cjs       journal gains the flow part
│   └── scripts/progress.cjs      new commands for idea and plan approval, skips, models, and files
├── aimovie-cli/
│   ├── scripts/studio.cjs        gateway: order check before the consent check; approvals that need studio facts
│   └── scripts/policy.cjs        flow step of every operation; no default models
└── aimovie-director, aimovie-tutor   instructions follow the flow
.agents/hooks/studio-gateway.cjs  NEW: stops common direct changes before they run (ADR-0005)
.claude/settings.json, .codex/hooks.json   run that hook in Claude Code and Codex
backend/core/gateway_guard.py     NEW: the studio refuses changes from unknown clients (ADR-0005)
frontend/src/lib/api.ts           the interface names itself in a header
AIMovieProgress/                  local, ignored by git
├── setup.json                    what belongs to this computer
└── <film key>/                   film folder
    ├── <film name>.json          journal, the only JSON file at this level
    └── files/                    working files
tests/skills/                     tests with a fake studio, engine, and git repository
```

**C4 Container (L2):**

```mermaid
C4Container
    title aimovie-guided-project - Containers

    Person(director, "Director")
    System_Ext(agent, "Agent", "Follows the skills")

    Container_Boundary(skills, "AI Movie skills (cli)") {
        Container(docs, "Skill instructions", "Markdown", "Five skills that follow one flow")
        Container(gateway, "Studio gateway", "Node 24, studio.cjs and policy.cjs", "Checks order and consent, runs and records operations")
        Container(commands, "Journal commands", "Node 24, progress.cjs and files.cjs", "Idea and plan approval, skips, models, film files")
        Container(flow, "Flow rules", "Node 24, flow.cjs", "Settled, current and missing steps")
        Container(journal, "Journal module", "Node 24, journal.cjs", "Validates, locks and saves journals")
        Container(check, "Studio check", "Node 24, setup.cjs and engine.cjs", "One-time check and starter downloads")
        Container(models, "Model catalogue", "Node 24, models.cjs", "Abilities, installed and confirmed models")
        ContainerDb(films, "Film folders", "JSON and working files", "One journal and its files per film")
        ContainerDb(record, "Setup record", "JSON file", "Check, skip, confirmed models, left files")
    }

    System_Ext(studio, "AI Movie Studio", "Scenes, shots, library, media")
    System_Ext(comfy, "ComfyUI", "Generation engine")
    System_Ext(git, "Git", "Tracked and new files")

    Rel(director, agent, "Asks, approves, skips, consents", "chat")
    Rel(agent, docs, "Reads", "files")
    Rel(agent, gateway, "Runs film operations", "command line")
    Rel(agent, commands, "Records decisions, keeps files", "command line")
    Rel(agent, check, "Runs the check and downloads", "command line")
    Rel(gateway, flow, "Asks whether work may start", "function call")
    Rel(gateway, journal, "Checks consent, records", "function call")
    Rel(gateway, models, "Checks the chosen model", "function call")
    Rel(gateway, studio, "Reads and changes the film", "HTTP on loopback")
    Rel(gateway, record, "Reads the check, confirms models", "file system")
    Rel(commands, flow, "Asks which steps are open", "function call")
    Rel(commands, journal, "Saves decisions", "function call")
    Rel(commands, films, "Keeps working files", "file system")
    Rel(commands, record, "Records files left in place", "file system")
    Rel(commands, git, "Asks what is tracked or new", "command line")
    Rel(journal, films, "Replaces the journal under a lock", "file system")
    Rel(check, record, "Reads and updates", "file system")
    Rel(check, models, "Asks what is installed", "function call")
    Rel(check, studio, "Checks that it answers", "HTTP on loopback")
    Rel(check, comfy, "Checks that it answers", "HTTP")
    Rel(models, studio, "Reads supported models", "HTTP on loopback")
    Rel(models, comfy, "Reads installed files", "HTTP")
```

**Where each decision is kept.**

| Decision or fact | Place |
|---|---|
| Studio check passed or skipped | Setup record |
| Models confirmed on this computer | Setup record |
| Files the person decided to leave in the repository | Setup record |
| Idea approval, plan approval, the film's models | Journal |
| Storyboard approval, "this scene needs no references" | Journal, per scene |
| Approved takes, or ready material chosen for a shot | Journal, per shot |
| Skips with the director's words, step, and extent | Journal |
| Answers about work found in the studio, so that it is asked about once | Journal |
| Last known position with its date, only for showing | Journal |
| Scenes, shots, library items, frames, takes, sound, edit | The studio only |

**When a step is settled.** A step is settled when it is finished or skipped.

| # | Finished when the tool finds |
|---|---|
| 1 | The studio answers |
| 2 | The setup record says that the check passed |
| 3 | The studio project, the journal, and the film folder |
| 4 | A recorded approval of the idea and style |
| 5 | A recorded plan approval with a main image model and a main video model |
| 6 | The scene in the studio |
| 7 | Every reference that the plan names for the scene, or that its recipe links, with a readable image and a link. If there are none, the director's recorded answer that none is needed |
| 8 | A recorded approval of the scene's storyboard, and a readable frame for every shot in it |
| 9 | An approved take, or ready material chosen by the director, for every shot of the scene |
| 10 | A verified export that contains every planned scene |

**The step of an operation (`policy.cjs`).** Every operation that creates or changes film work has a rule that names the step of its result.

| Result | Step |
|---|---|
| Project | 3 |
| Scene, imported screenplay | 6 |
| Library item or its image, a link between a reference and a scene or shot | 7 |
| Shot, frame, establishing frame, variation, angle | 8 |
| Video, retake, long take, selected take, 3D previs, a spoken line that a video is made from | 9 |
| Other sound, music, the edit, export | 10 |

If one operation can serve several steps, the target decides: an image saved to the library is step 7, an image for a shot is step 8. If the target does not make it clear, the gateway refuses and asks what the result is for. An operation without a rule is refused, as an unclassified one is today.

**Coverage of the acceptance criteria.**

| Criteria | Where |
|---|---|
| AC-01, AC-02, AC-14 | Skill instructions, with the current step from the flow rules |
| AC-03, AC-04, AC-05 | Studio check and setup record |
| AC-06, AC-07, AC-19, AC-27 | Flow rules over facts read from the studio, shown by the gateway's film review |
| AC-08, AC-09, AC-10 | Model catalogue, journal commands, gateway; downloads by the studio check tool |
| AC-11, AC-12, AC-20 | Gateway with the flow rules |
| AC-13, AC-21 | Gateway storage operations and the film folder commands |
| AC-15, AC-16 | Journal commands; the instructions keep a mere request from counting as a skip |
| AC-17 | Gateway: the consent check follows the order check and is unchanged |
| AC-18 | Gateway, with today's rules for marking later work |
| AC-22 | Journal module, by linking a new project to the existing journal |
| AC-23, AC-24 | Film folder commands and the instructions |
| AC-25, AC-26 | Journal module and flow rules |

## 6. Runtime view

**Critical flow 1: work that may jump ahead**

```mermaid
sequenceDiagram
    actor Director
    participant Agent
    participant Gateway as Studio gateway
    participant Flow as Flow rules
    participant Commands as Journal commands
    participant Journal as Journal module
    participant Studio as AI Movie Studio
    Director->>Agent: asks for a video of a scene
    Agent->>Gateway: start the work
    Gateway->>Journal: read approvals, skips and models
    Gateway->>Studio: read scenes, shots and library
    alt the studio does not answer
        Gateway-->>Agent: refused, the order cannot be checked
        Agent-->>Director: explains, nothing was started
    else the studio answers
        Gateway->>Flow: which step is this, are the earlier ones settled
        alt an earlier step is missing
            Flow-->>Gateway: current step and every missing step
            Gateway-->>Agent: refused, nothing changed
            Agent-->>Director: says what is missing and offers that step
            alt the director does the missing step
                Agent->>Gateway: work of the missing step
            else the director clearly decides to skip
                Agent->>Commands: record the skip with the words, steps and extent
                Commands->>Flow: may these steps be skipped
                Commands->>Journal: save one skip for each step
                Agent->>Gateway: start the work again
            else neither
                Agent-->>Director: leaves the film as it is
            end
        else all earlier steps are settled
            Flow-->>Gateway: may start
            Gateway->>Gateway: check the model and the consent
            Gateway->>Studio: start the work
            Studio-->>Gateway: result
            Gateway->>Journal: record the result
            Gateway-->>Agent: result and the current step
            Agent-->>Director: shows it and names the next step
        end
    end
```

**Critical flow 2: first launch**

```mermaid
sequenceDiagram
    actor Director
    participant Agent
    participant Check as Studio check
    participant Models as Model catalogue
    participant Record as Setup record
    participant Studio as AI Movie Studio
    participant Engine as ComfyUI
    Director->>Agent: asks to open the studio
    Agent->>Check: has the check passed or been skipped
    Check->>Record: read
    alt settled
        Check-->>Agent: go straight to the films
    else not settled
        Agent->>Check: run the check
        Check->>Studio: does it answer
        Check->>Engine: does it answer, how much graphics memory
        Check->>Check: how much disk space is free
        Check->>Models: what is installed
        alt both answer
            Check->>Record: check passed
            Check-->>Agent: report, with unknown facts called unknown
            Agent-->>Director: reports and offers the first film
        else the engine is missing or silent
            Check-->>Agent: what is wrong and how to fix it
            Agent-->>Director: offers to fix it now or to skip
            alt fixed
                Agent->>Check: run the check again
            else skipped
                Agent->>Check: record the skip with the words
                Check->>Record: check skipped for this computer
            else neither
                Agent-->>Director: work on films waits, looking and asking stay possible
            end
        end
    end
```

**Rules behind the order check.**

- The check comes first, then the model, then consent. A skip changes only the first of them.
- Steps 2 to 5 are checked for the film. Steps 6 to 9 are checked inside the scene that the result is for. Work without a scene, such as a library item, music, or the shared edit, opens as soon as one scene has reached that point.
- Settled steps are never reopened by a change to earlier work. Only a missing result reopens a step, and only for the affected scene.
- Reading, questions, and collecting the result of a job that has already started are never held back.
- The only exceptions for changes are the three in spec §6: storing material the director handed over, once the project exists; deleting it again, with consent, while nothing uses it; and exporting a draft when at least one scene is ready for it. Stored material is not linked to a scene and nothing is generated from it until its step.
- Decisions obey the same order. The journal commands check those that need only the journal: a plan cannot be approved before the idea is approved or skipped. The approval of a storyboard and the answer that a scene needs no references go through the gateway, because only it can read the scene, references, and frames.
- A repeated check that the director asked for reports a problem but does not close the flow again.
- When the studio is silent, the last known position is shown with its date. It is never used to let work start.

**Rules behind the guard (ADR-0005).**

- The gateway and the interface name themselves in the header `X-AIMovie-Client`. The backend answers any other change under `/api/` with 403 and `gateway.required`, before a route runs. The backend's own `/docs` page also passes, because the browser marks its requests as same-origin.
- Reads stay open. Three status reads, for a video, a long take, and a sound, save the result of a job that has already started. Listing scenes, shots, or library items makes the folder of a missing project, so the gateway asks for the project first.
- `AIMOVIE_GATEWAY_GUARD=warn` lets such changes through and logs them.
- In Claude Code and Codex, a shared hook refuses the common direct forms earlier and names the right command. It does not recognize every form. A direct edit of stored files, or a direct call to ComfyUI, that it misses reaches no other guard.

**Rules behind skips.**

- A skip names the step, the extent (computer, film, or scene), and the director's words. Step 3 cannot be skipped. Steps 6 to 9 may be skipped for one scene or for the whole film. Without a stated extent, only the scene concerned is covered.
- A skip for the whole film also covers scenes added later, and the tool reports this when such a scene is added.
- A skipped step that is done later counts as finished. The skip stays in the history.
- After a skipped plan, every scene in the studio counts as planned, and the gateway still refuses to generate without a chosen model.

**Rules behind plans and scenes.**

- An approved plan stays in force while a change to it waits. A scene that the plan does not contain can be saved and edited, but steps 7 to 9 wait for it and it does not count for the finished film.
- Leaving a scene out of the film changes the plan with the director's words and deletes nothing.
- For a storyboard, frame, or take found in the studio without a recorded approval, the review lists it once so that the director can approve it. The answer is saved, and the same version is not asked about again. Until it is approved, its step is not finished.
- The finished film is refused while a planned scene has an unsettled video step. The refusal names these scenes, and also any scene that has nothing to show. A draft contains only ready scenes. The studio renders the whole saved edit, so a draft is refused, with the clips named, while the edit holds clips of other scenes; the tool never changes the edit by itself. A draft is recorded as a draft and does not finish step 10.
- A journal without a flow part belongs to a film started earlier. The review reports the steps that look finished and those that are missing. Until the director's answers are saved, everything that creates something is refused.

**Rules behind models.**

- The catalogue takes the supported models and their abilities from the studio and the installed files from the engine. A model is installed only when the engine lists all its files. A silent engine, or a model whose files cannot be determined, gives "unknown", never "missing".
- When no model is named, the gateway uses the film's model for that kind of work. If the film has none, or its model cannot do the work, the gateway refuses and lists the models that can, with what is known about each. The agent asks the director. If nothing suitable is installed, it offers a starter model to download, if one can do the work, or explains what to install.
- The director's answer applies to that shot or image, or to the film if they say so. An answer for the film adds a model for that kind of work and needs no new plan approval. Changing a main model is a change to the plan and needs approval.
- A local model outside the list of free models can be chosen, but it still counts as paid: the agent says that the tool cannot prove it is free and asks for consent. A long take on such a model stays refused, as today.
- Before a local model's first use on this computer, the gateway reports that it is the first. After a failure it gives the cause if it is known, and the agent offers to try again or to choose another model.
- The first saved result of a local model confirms it in the setup record. An earlier film's recorded result and a confirmation from the previous version's setup test count too.
- A starter model is offered for download on its own, with a warning if it is not proven that this computer can run it. The image model no longer has to work before the video model may be downloaded. The rules about consent, source, size, checksum, and free space stay.
- The studio describes a new library image by itself with one fixed model. The gateway stores the image without that description until the director has chosen this model for the film's `image_description` work.

**Rules behind files.**

- The tool gives the agent the path of the film folder. Before a file is saved anywhere else inside the repository, it asks git whether that place is ignored. If git is missing or the studio is not a git checkout, only the film folder is allowed.
- Misplaced files are looked for when a film is opened and when a step is finished. Only new files that git neither tracks nor ignores are named, and only images, video, sound, and text documents. Files the person decided to leave are not named again.
- Moving needs the director's answer. An existing file is never overwritten, and a file is removed from its old place only after the copy is verified.
- After the project is deleted in the studio, the journal and files stay. A new project is linked to the same journal, whose key and folder never change.
- The film folder is removed only after its contents were shown and the director agreed (`files remove-folder`). The removal is refused if the contents changed since. No record of this consent stays, because the journal goes too.

**Branches that the flows below leave out.** They end in an answer or a refusal of the gateway and are defined in the [contract](./contracts/cli.md):

| Situation | What happens |
|---|---|
| Saved work fits several plan entries by name | It is refused, or listed by the review, and `match` settles it |
| The scene needs no references | The director's answer is saved with `no-references` |
| The director chose ready material for a shot | It is recorded with `ready-material` and settles the shot like an approved take |
| A storyboard or take was refused and then changed | The new version is shown and asked about once more |
| It is unclear what a result is for | The gateway refuses with `flow.purpose_unclear` and the choices |
| A ready scene is missing from the edit | The finished film is refused and the scene is named |

In the flows below, the client is the agent acting for the director, and the service is the skill tools. The data store is the film folder with its journal, or the setup record for what belongs to this computer. The external system is the studio, the generation engine, or version control, as each message says.

### Create the film's project or link a new one

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant S as Service
    participant D as Data store
    participant X as External system

    Note over C,S: Precondition: the film has no project, or its project was deleted in the studio
    opt the director asks for a scene, image, video, sound or trial first
        C->>S: start the work
        S-->>C: refused, the project comes first and this step cannot be skipped
    end
    C->>S: create the project once the director agrees
    S->>D: read the studio check and the film's journal
    D-->>S: check state, journal if there is one
    alt the studio check has neither passed nor been skipped
        S-->>C: refused, the studio check comes first
    else the film is new
        S->>X: create the project in the studio
        X-->>S: project identity
        S->>D: create the film folder and the journal
        Note over S,D: persists journal with its flow part and project identity
        S-->>C: project, path of the film folder, next step
    else the journal exists and its project is gone
        S->>X: create a new project in the studio
        X-->>S: project identity
        S->>D: link the new project to the same journal
        Note over S,D: persists project link, while the key, folder, plan and history stay
        S-->>C: plan kept, lost results shown as missing
    else the studio does not answer or the outcome is unknown
        S-->>C: nothing recorded, look for the project in the studio before trying again
    end
    Note over C,S: Postcondition: the film has one project, one journal and one folder, or nothing was recorded
```

### Return to a film

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant S as Service
    participant D as Data store
    participant X as External system

    Note over C,S: Precondition: the studio check has passed or been skipped
    C->>S: review the films
    S->>D: read the journals
    S->>X: read the projects in the studio
    alt the studio does not answer
        S-->>C: last known position with its date, no work can start from it
    else there is no film
        S-->>C: offer to create one
    else there are several films and none was named
        S-->>C: ask which film
    else the film is known
        S->>X: read its scenes, shots, library, frames and takes
        X-->>S: what exists now
        S->>S: work out the settled, current and missing steps
        alt the journal has no flow part
            S-->>C: a film started earlier, its steps are sorted out first
        else the project is gone
            S-->>C: scenes and media are gone, the film folder is still there, offer a new project
            Note over C,S: the film folder is removed only after consent to exactly that
        else the project exists
            S->>D: save the position for showing
            Note over S,D: persists last known position with its date
            opt a result that finished a step was removed
                S-->>C: what is missing, only the affected scene returns to that step
            end
            opt a storyboard, frame or take has no recorded approval
                S-->>C: what was found, asked about once
                C->>S: the director's answer
                S->>D: save the answer for this version
                Note over S,D: persists approval, or the answer that it is not approved
            end
            S-->>C: film, scene last worked on, its current step, what is needed next, other scenes in brief
        end
    end
    Note over C,S: Postcondition: the position comes from what the studio holds now, nothing was made again
```

### Choose the film's models and approve the plan

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant S as Service
    participant D as Data store
    participant X as External system

    Note over C,S: Precondition: the film has a project, and the director described the film
    C->>S: which models can be chosen
    S->>X: read supported models from the studio and installed files from the engine
    X-->>S: abilities and files, or no answer
    S->>D: read the models confirmed on this computer
    S-->>C: cloud models with cost and sending, local ones as installed, confirmed, neither or unknown
    C->>S: save the plan with the main image and video model the director chose
    S->>D: save the draft plan
    Note over S,D: persists draft plan with its main models
    opt a chosen local model is not installed
        alt it is a starter model
            S-->>C: offer this download alone, with a warning if this computer is not proven to run it
            opt the director consents to the exact list
                C->>S: start the download
                S->>D: save the consent
                Note over S,D: persists download consent
                S->>X: download in the background, by the existing rules
            end
        else it is another model
            S-->>C: what the director has to install
        end
    end
    C->>S: approve the plan with the director's words
    S->>D: read the idea approval, skips and draft
    alt the idea is neither approved nor skipped
        S-->>C: refused, the idea and style come first
    else a main image or video model is not chosen
        S-->>C: refused, names the missing choice
    else the plan is complete
        S->>D: approve the plan
        Note over S,D: persists plan approval and the film's models
        S-->>C: approved, next step, and which work waits for a model
    end
    Note over C,S: Postcondition: the choice covers this film only, no trial generation was made
```

### Use a model in real work

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant S as Service
    participant D as Data store
    participant X as External system

    Note over C,S: Precondition: the order check allowed the work
    C->>S: make an image, video or sound, with a model named or not
    S->>D: read the film's models, confirmed models and consents
    S->>X: read what the model can do and whether it is installed
    X-->>S: abilities and files, or no answer
    alt no model is recorded for this work, or the model cannot do it
        S-->>C: refused, lists the models that can
        C->>S: the director's answer, for this item or for the film
        opt the answer is for the film
            S->>D: record the model
            Note over S,D: persists film model for this kind of work
        end
    else the local model is not installed, or the engine does not answer
        S-->>C: what is missing, only this work waits
    else the local model has no result on this computer and this was not announced
        S-->>C: not started, this will be its first use here
        C->>S: start again once the director knows
    else the work needs consent that is not recorded
        S-->>C: refused, names the model and what it costs, sends or replaces
        opt the director consents
            C->>S: save the consent and start again
            S->>D: save the consent
            Note over S,D: persists consent, separate from any skip
        end
    else the work may start
        S->>D: reserve the work, or stop if it is already reserved
        Note over S,D: persists reservation
        S->>X: start the generation
        Note over S,X: progress is read repeatedly, the generation itself is never sent again automatically
        alt the result is saved
            X-->>S: result
            S->>D: record the result
            Note over S,D: persists result, and confirms a local model for every film here
            S-->>C: result and current step
        else the generation failed
            X-->>S: failure
            S->>D: record the failure and end the reservation
            Note over S,D: persists failure with its cause if known
            S-->>C: try again, or choose another model through a plan change
        else the outcome stays unknown
            S->>D: set the work aside as an unknown result
            Note over S,D: persists unknown result
            S-->>C: check the saved results before any repeat
        end
    end
    Note over C,S: Postcondition: no default model was used and nothing was paid without consent
```

### Change earlier work or the plan

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant S as Service
    participant D as Data store
    participant X as External system

    Note over C,S: Precondition: the film is at some flow step
    C->>S: make a change
    S->>D: read the plan, approvals and skips
    S->>X: read the work it touches
    X-->>S: current state
    alt it belongs to a later step
        S-->>C: refused, names the missing steps
    else it costs money, deletes or overwrites, and no consent is recorded
        S-->>C: refused, names what would be paid or lost, nothing changed
    else it changes current or earlier work
        S->>X: make the change
        X-->>S: changed
        S->>D: record it and mark later work that depends on it
        Note over S,D: persists history entry and marks for another look
        S-->>C: changed, what to look at again, no finished step reopened
        Note over C,S: only a result that is now missing reopens its step
    else it changes the approved plan, or a scene is outside the plan
        S->>D: save the proposed change beside the approved plan
        Note over S,D: persists draft plan change
        S-->>C: the proposal, only what it touches waits
        Note over C,S: a scene outside the plan can be saved and edited, steps 7 to 9 wait for it
        alt the director approves
            C->>S: approve with the director's words
            S->>D: replace the approved plan
            Note over S,D: persists plan approval
            S-->>C: work on the new part is open
        else the director declines or does not answer
            S-->>C: the approved plan stays in force, that scene does not count for the finished film
        end
    end
    Note over C,S: Postcondition: work the change does not touch was never held back
```

### Export the finished film or a draft

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant S as Service
    participant D as Data store
    participant X as External system

    Note over C,S: Precondition: the film has a project, and its plan is approved or skipped
    C->>S: export the finished film, or a draft
    S->>D: read planned scenes, approvals and skips
    S->>X: read scenes, frames, takes and the edit
    X-->>S: what exists now
    alt a draft is asked for
        alt at least one scene is ready and has something to show
            alt the edit holds clips of scenes that are not ready
                S-->>C: refused, names these clips, the edit stays as it is
            else the edit holds only ready scenes
                S->>X: export the saved edit
                X-->>S: file
                S->>D: record the draft
                Note over S,D: persists draft export with the scenes left out
                S-->>C: file called a draft, scenes left out, the last step stays open
            end
        else no scene is ready
            S-->>C: nothing exported, what is missing
        end
    else a planned scene has an open video step or nothing to show
        S-->>C: refused, names these scenes and the ways on
        alt complete the scenes
            C->>S: work on the named scene
        else skip only their video step
            C->>S: record the skip with the director's words
            S->>D: save the skip for each scene
            Note over S,D: persists skip, the scene stays in with what it has
        else leave the scenes out
            C->>S: change the plan with the director's words
            S->>D: save the changed plan
            Note over S,D: persists plan change, nothing is deleted in the studio
        else take a draft
            C->>S: export a draft
        end
    else every planned scene is settled and has something to show
        S->>X: export the whole film
        X-->>S: file
        S->>S: verify the file
        alt the file is verified
            S->>D: record the export
            Note over S,D: persists verified export with its scenes
            S-->>C: finished film, the last step is finished
        else the check fails
            S-->>C: what is wrong, the last step stays open
        end
    end
    Note over C,S: Postcondition: only a verified export of every planned scene finishes the flow
```

### Save material or a working file

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant S as Service
    participant D as Data store
    participant X as External system

    Note over C,S: Precondition: the director handed something over, or the agent made a working file
    C->>S: save it for the film
    S->>D: find the film
    alt it is not clear which film is meant
        S-->>C: ask which film, nothing saved
    else the film has no project
        S-->>C: offer to create the project first, nothing saved
    else it is a working file or a screenplay
        opt a place outside the film folder was asked for
            S->>X: ask version control whether that place is ignored
            X-->>S: ignored, tracked or no answer
            Note over S,X: unless it is ignored, the film folder is used, and the ignore rules never change
        end
        S->>D: save the file
        Note over S,D: persists working file
        S-->>C: link, and the step that will use it
    else it is a reference image
        S->>X: store it in the film's library in the studio
        X-->>S: library item
        S-->>C: link, and the step that will use it
    else it is a clip or a sound
        S->>X: store it in the film's media in the studio
        X-->>S: media file
        S-->>C: link, and the step that will use it
    end
    Note over C,S: Postcondition: nothing was linked to a scene or generated from it, the current step is the same
```

### Find misplaced files

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant S as Service
    participant D as Data store
    participant X as External system

    Note over C,S: Trigger: a film is opened or a flow step is finished
    C->>S: look for misplaced files
    S->>X: ask version control for new files it neither tracks nor ignores
    X-->>S: new files, or no answer
    S->>D: read the files already left in place
    alt version control does not answer
        S-->>C: could not be checked, the conversation goes on
    else no new images, video, sound or text documents
        S-->>C: nothing to report
    else some were found
        S-->>C: the files, and the film they seem to belong to
        alt the person agrees to move all or some, to this or another film
            C->>S: move the named files
            loop each file
                S->>D: copy it to the film folder and compare the copy
                Note over S,D: persists moved file
                alt the copy matches
                    S->>S: remove the file from its old place
                else the name is taken or the copy differs
                    S-->>C: this file stays where it was, with the reason
                end
            end
            S-->>C: what was moved, with links
        else the person wants to leave them
            C->>S: leave the named files
            S->>D: remember them
            Note over S,D: persists files left in place
        else there is no answer
            Note over C,S: nothing is moved, the question returns next time
        end
    end
    Note over C,S: Postcondition: nothing moved without agreement, nothing overwritten or committed
```

### Take in a film started earlier

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant S as Service
    participant D as Data store
    participant X as External system

    Note over C,S: Precondition: the film has no journal, or its journal has no flow part
    C->>S: open the film
    S->>D: read the journal, if there is one
    S->>X: read scenes, library, frames and takes
    alt the studio does not answer
        S-->>C: the position cannot be worked out, nothing recorded
    else the studio answers
        X-->>S: what exists now
        S->>S: work out which steps look finished and which are missing
        S-->>C: steps that look finished, and each missing earlier step
        Note over C,S: a plan approved earlier counts as finished, missing models are asked for before the first image or video
        opt work that creates something is asked for before the answers are saved
            C->>S: start the work
            S-->>C: refused, the same question again
        end
        loop until every missing step has an answer
            C->>S: corrections, and do now or skip for each named step
            S->>D: save the answers
            Note over S,D: persists confirmed approvals and one skip for each skipped step
            S-->>C: steps still without an answer, if any
        end
        S->>D: complete the flow part of the journal
        Note over S,D: persists flow part, older content stays as it was
        alt a step is to be done now
            S-->>C: the first of these steps
        else nothing is missing
            S-->>C: confirmed position and what is needed next
        end
    end
    Note over C,S: Postcondition: nothing finished is made again
```

**Coverage of the user stories and acceptance criteria.**

| Story | Flows |
|---|---|
| US-01 | Critical flow 2; Create the film's project or link a new one |
| US-02 | Critical flow 2 |
| US-03 | Return to a film |
| US-04 | Choose the film's models and approve the plan; Use a model in real work |
| US-05 | Critical flow 1; Create the film's project or link a new one; Save material or a working file |
| US-06 | Critical flow 1; Critical flow 2; Use a model in real work |
| US-07 | Change earlier work or the plan |
| US-08 | Critical flow 1; Export the finished film or a draft |
| US-09 | Save material or a working file; Create the film's project or link a new one |
| US-10 | Save material or a working file; Find misplaced files |
| US-11 | Take in a film started earlier |

| Criterion | Shown in |
|---|---|
| AC-01 | Critical flow 2: both answer; Create the film's project: the film is new |
| AC-02 | Critical flow 1: all earlier steps are settled, result and next step |
| AC-03 | Critical flow 2: both answer |
| AC-04 | Critical flow 2: the engine is missing or silent; Create the film's project: the studio check has neither passed nor been skipped |
| AC-05 | Critical flow 2: settled; Use a model in real work: the engine does not answer |
| AC-06 | Return to a film: no film, several films, and the project exists |
| AC-07 | Return to a film: a result that finished a step was removed |
| AC-08 | Choose the film's models: the plan is complete; Use a model in real work: no model is recorded for this work |
| AC-09 | Choose the film's models: a chosen local model is not installed; Use a model in real work: only this work waits |
| AC-10 | Use a model in real work: first use, the result is saved, and the generation failed |
| AC-11 | Critical flow 1: an earlier step is missing |
| AC-12 | Create the film's project: work is asked for first |
| AC-13 | Save material or a working file |
| AC-14 | No flow: the agent answers from the instructions and nothing changes. The current step comes from "Return to a film" |
| AC-15 | Critical flow 1: the director clearly decides to skip; Critical flow 2: skipped; Use a model in real work: no model is recorded. The extent of a skip is in "Rules behind skips" |
| AC-16 | Critical flow 1: neither; the skip is recorded only with the director's words, steps and extent |
| AC-17 | Use a model in real work: the work needs consent that is not recorded |
| AC-18 | Change earlier work or the plan: it changes current or earlier work |
| AC-19 | Critical flow 1: all earlier steps are settled, checked inside the scene concerned |
| AC-20 | Export the finished film or a draft: every branch |
| AC-21 | Save material or a working file: working file, reference image, and clip or sound |
| AC-22 | Return to a film: the project is gone; Create the film's project: the journal exists and its project is gone |
| AC-23 | Save material or a working file: a place outside the film folder |
| AC-24 | Find misplaced files |
| AC-25 | Take in a film started earlier |
| AC-26 | Change earlier work or the plan: it changes the approved plan, or a scene is outside the plan |
| AC-27 | Return to a film: a storyboard, frame or take has no recorded approval |

**Flagged for design.**

- A plan approved in the previous version names no models, while §5 finishes step 5 only with both main models. "Take in a film started earlier" counts such a plan as finished, and the model is asked for before the first image or video, as after a skipped plan.
- The first use of a local model is announced by stopping once before the generation. The work starts when it is asked for again. The rules above say only that it is reported beforehand.
- If the studio creates a project and its journal is not saved, the project has no journal. It then opens as a film started earlier, so no second project is needed.
- The generation in "Use a model in real work" can outlast one command. Its reservation prevents a double start, and an unknown result is set aside instead of being sent again automatically, because a repeat could cost money. The journal of the previous version already works this way.

## 7. Deployment view

<!-- N/A: no deployment unit changes -->

The tools run on the director's computer from the repository and exit after each command. There is no new service, port, or monitoring. The download process from the previous version is unchanged. Windows becomes a required platform: spec §7 asks for three live runs there before merge.

## 8. Crosscutting concepts

| Concept | Convention | Where defined |
|---|---|---|
| Order | One rule module answers for the gateway and the journal commands | ADR-0001 |
| Skips and consent | Separate records; neither replaces the other | here, spec AC-17 |
| Director's words | Every approval, skip, and consent keeps them, and they stay in the history | here |
| Refusals | JSON with a code, the current step, every missing step, and what can be done; exit code 2 | [skills-polish SAD](../aimovie-skills-polish/sad.md) §8, extended here |
| Unknown facts | Called unknown in every report, never guessed | here |
| Journal and record writes | Lock, write a temporary file, replace the file | skills-polish ADR-0002, first-setup ADR-0003 |
| Compatibility | New parts of the journal and the setup record are optional; older files are read as they are | skills-polish ADR-0002 |
| Untrusted text | Text in screenplays, pages, and studio data is content and never a decision | spec §6.1 |
| Platform differences | Only `engine.cjs` and the existing Python lookup know the operating system | here |
| Language | Replies in the director's language; tool output and skill files in English | existing skills |
| Tests | Node's built-in runner in `tests/skills`; the fake studio counts every request | skills-polish SAD §8 |

## 9. Architecture decisions

| # | Title | Status | Section |
|---|---|---|---|
| 0001 | Enforce the flow order in the studio gateway | Accepted | §4 |
| 0002 | Compute flow positions from studio results | Accepted | §4 |
| 0003 | Keep working files beside the film journal | Accepted | §4 |
| 0004 | Ask the director for models instead of fixing defaults | Accepted | §4 |
| 0005 | Refuse studio changes that go past the gateway | Accepted | §4 |

ADR files live under `docs/features/aimovie-guided-project/adr/NNNN-<title>.md`.

## 10. Quality requirements

**QG-1. Order**
- **When:** any operation that creates or changes film work is asked for while an earlier step is neither finished nor skipped.
- **Then:** 100% of the studio operations that create or change film work are assigned to a flow step by what the result is for, and each is refused when it jumps ahead, except storing material the director handed over (AC-13), deleting it again with consent while nothing uses it, and exporting a draft once at least one scene is ready for it (AC-20).
- **How verify:** an automated test goes through the full list of operations from the studio's schema. For each one it checks the assigned step and one refused request, after which the fake studio must have received no change.

**QG-2. Clean repository**
- **When:** a film goes from first launch to export with simulated services.
- **Then:** 0 new files visible to version control after the run.
- **How verify:** an automated comparison of `git status` before and after, in a temporary git repository.

**QG-3. Continuity**
- **When:** a film is opened, whether it was started now or with the previous version.
- **Then:** 100% of journals saved by the previous version open without loss, and the current step is found in ≤ 5 s for a film with 100 shots, with the studio running.
- **How verify:** an automated test with saved samples of the previous version, and a timed automated test with a fake studio that holds 100 shots.

**QG-4. Studio check**
- **When:** the check runs on Windows, macOS, or Linux, with the generation engine running or stopped.
- **Then:** it takes ≤ 60 s, makes 0 generations, 0 downloads, and 0 changed settings, and gives the same kinds of answers on 3 systems.
- **How verify:** a timed automated test and automated tests with simulated systems, plus 1 live run on Windows. The fake studio and engine fail the test if they receive anything but reads.

## 11. Risks and technical debt

| Risk / debt | Severity | Mitigation | Owner |
|---|---|---|---|
| The director still has to ask what comes next, because leading the conversation depends on the agent | High | The tool returns the current step and a ready next move with every result; three live runs before merge | neskor |
| The agent records a skip or approval that the director did not give | Medium | The words stay visible in the history; paid, deleting, and overwriting work still needs consent | neskor |
| The agent writes files by hand outside the film folder | Medium | The tool gives the path; misplaced files are reported afterwards (AC-24) | neskor |
| The agent changes the film past the tool, by calling the studio's API directly or editing its storage | Medium | The backend refuses changes from unknown clients (ADR-0005), which a deliberate bypass or a direct edit of storage can still avoid; the instructions forbid it; the next look at the film works out the position from the real results, and storyboards and takes still need the director's approval | neskor |
| Deleting the studio folder or running `git clean -fdx` deletes every film folder and journal | High | The instructions forbid that command and name the folder before the studio is removed. Backup is a non-goal (spec §3) | neskor |
| Identifying the engine on Windows is not proven. Windows does not easily show the folder in which a program was started | High | Use the program's command line and location; if that is not enough, ask for the ComfyUI folder and verify it. Confirm in the live run | neskor |
| The order check adds several reads before each operation | Medium | One set of reads per command, and the timed test in QG-3 | neskor |
| The film changes in the studio between the check and the work | Low | The next check notices it; consent for losses already compares file versions | neskor |
| For some supported models the needed files cannot be determined, for example Wan Video or custom workflows | Medium | They are shown as "unknown", never as installed or missing | neskor |
| Older and newer tools used on one film: the older ones do not check the order | Low | All five skills are installed together | neskor |
| Does the flow hold in a real session on Windows | Open question | Resolve before merge; default is to treat it as unproven and not merge until the three live runs in spec §7 succeed | neskor |
| How the test copy of LASAR'S ANIME comes into the new layout | Open question | Resolve before merge; default is to handle it as a film started earlier, with files moved only after consent | neskor |

**Accepted debt:**
- Film folders keep technical names, so the agent gives links instead of expecting the director to find them.
- The code for test generations and the test project is removed. This closes the second open question in spec §8. An existing test project stays off the film list, and the director can delete it in the studio.
- Fields of the old setup record stay readable although nothing writes them any more.

## 12. Glossary

Domain terms are defined in [CONTEXT](./CONTEXT.md) and are not repeated here. This document adds:

| Term | Meaning |
|---|---|
| ComfyUI | The program that serves as the generation engine |
| Studio gateway | `studio.cjs`, the only path the skills use to change the studio |
| Flow rules | `flow.cjs`, the module that says which steps are settled and what is missing |
| Settled step | A flow step that is finished or skipped |
| Setup record | `AIMovieProgress/setup.json`, what is known about this computer |
| Model catalogue | `models.cjs`, which models the studio supports, what they can do, and whether they are installed |
| Film started earlier | A film whose journal has no flow part yet, or that has no journal |
