---
status: Draft
owner: "neskor"
reviewers: ["Tech Lead", "Security Lead"]
updated_at: "2026-12-28"
feature_size: "S"
target_surfaces: [cli]
---

# Software Architecture Document — aimovie-skills-polish

## 1. Introduction and goals

**Intent.** Four skills let a director make a film in the local studio by talking to an agent. This feature gives them a journal the director can trust: a saved plan made of steps, progress recorded whichever skill does the work, a correct next step in a new session, and no lost or overwritten work without consent. The studio itself does not change.

**Top-3 quality goals (full scenarios in §10):**

1. Resume accuracy: a new session finds the correct next step.
2. Data safety: interrupted or simultaneous saves never lose or damage a record.
3. Protection of money and work: without consent, nothing paid starts and nothing is deleted or replaced.

**Stakeholders.**

| Role | Interest | Sign-off owner? |
|---|---|---|
| Director | Makes the film, approves the plan and takes, gives consent | No |
| Agent | Follows the skills and runs their tools for the director | No |
| Tech Lead | SAD approval | Yes |
| Security Lead | Reviews the consent and spending guards | Yes |

**Decision overrides.**

- Decision override: a paid long take is refused, even with consent. Rationale: the studio restarts a failed part by itself during a check and does not report it, so a retry could be paid for without the new consent that AC-10 requires. This replaces the paid part of spec AC-12: a paid long take is never checked, under existing or new consent. See ADR-0005.
- Decision override: one agreed paid submission may be sent up to three times by the studio's cloud drivers when the connection fails. Rationale: the studio cannot be changed here, and the skills cannot see or stop these repeats. This is an exception to spec AC-10, which requires new consent for a retry. The director is told before consenting. Every retry the skills start still needs new consent. All other paid work follows the spec.

## 2. Constraints

**Technical.**
- Skill tools are CommonJS scripts for Node 24, using only Node built-ins plus the `typescript` and `three` packages already installed in the studio frontend. The repository has no root `package.json`, and this feature adds none.
- The studio is FastAPI (Python 3.10+; its Docker image uses 3.11) on port 8001 and Next.js 14.2.21 on port 3000. Local generation runs in ComfyUI, by default on port 8188.
- The studio stores each project as JSON files and media under `backend/assets`. The skills reach them only through the studio's HTTP interface.
- The journal is one JSON file per film in `AIMovieProgress/`, which git ignores.

**Organisational.**
- Size S. The work must be finished before the skills pull request is merged. No other deadline or budget is set in the spec.
- One owner (neskor).

**Conventions.**
- `CONTRIBUTING.md`: conventional commits, no secrets in code.
- Skills live in `.agents/skills/<name>/`; `.claude/skills/` links to them. The four skills are installed together.
- Tools print JSON on stdout, errors on stderr, and set a non-zero exit code on failure.
- The repository has no automated tests yet, so this feature sets the first test convention (§8).

**Regulatory / external.**
- No personal data is added and no new access boundary appears (spec §6.1). Text inside a screenplay or file is content, never consent. Saved keys are never shown.

## 3. Context and scope

The director talks to an agent. The agent uses the skills to plan the film, operate the studio, and record progress. The studio holds the real scenes, shots, and media; the journal holds the plan, consent, and history.

<!-- brownfield: scanned 2026-12-28 at 3142cbf, paid paths rechecked at bf2f021; no docs/architecture-map.md exists -->

**External systems (in / out):**

| Actor or system | Type | Interaction |
|---|---|---|
| Director | Person | Describes the film, approves plans and takes, gives consent |
| Agent | System (external) | Reads the skill instructions and runs the skill tools |
| AI Movie Studio | System (external to this feature) | Holds projects and media, runs generation and export |
| ComfyUI | System (external) | Runs models for the studio. Free only when it runs on this computer |
| Cloud model services | System (external) | Run paid models for the studio, only after consent (ADR-0005) |

**Trust boundary.** Studio data, file names, and screenplay text are untrusted input. The tools can check that consent is recorded, but not that the director really gave it (spec §6.1).

**C4 Context (L1):**

```mermaid
C4Context
    title aimovie-skills-polish - System Context

    Person(director, "Director", "Makes a film by talking to an agent")
    System_Ext(agent, "Agent", "Chat assistant that follows the skills")
    System(skills, "AI Movie skills", "Plan the film, operate the studio, record progress")
    System_Ext(studio, "AI Movie Studio", "Holds scenes, shots, media and the edit")
    System_Ext(comfy, "ComfyUI", "Runs local generation models")
    System_Ext(cloud, "Cloud model services", "Run paid generation models")

    Rel(director, agent, "Asks, approves, consents", "chat")
    Rel(agent, skills, "Reads instructions, runs tools", "command line")
    Rel(skills, studio, "Reads and changes the film", "HTTP on loopback")
    Rel(studio, comfy, "Submits local generation", "HTTP")
    Rel(studio, cloud, "Submits paid generation after consent", "HTTPS")
```

## 4. Solution strategy

**Target surface: `cli`.** The feature delivers command-line tools and the instructions that drive them. It adds no service or screen.

**Top strategic choices:**

1. **One guarded gateway to the studio (ADR-0001).** `studio.cjs` is already the documented path to the studio. It now checks each operation before sending it and records the result in the journal afterwards. Safe actions run at once. This protects existing work (goal 3) and records progress whichever skill does the work.
2. **One journal file per film, extended in place (ADR-0002).** Plan, draft, consent, reservations, and history change in one atomic replacement of the file. Older journals open without migration. This supports goals 1 and 2.
3. **Compare the film with stored fingerprints (ADR-0003).** A script, not the agent's judgement, finds outside changes, marks affected steps, and chooses the next step. This supports goal 1.
4. **Consent for paid generation (ADR-0005).** Generation is free only when the model is on an explicit local list, the studio does not report it as a cloud model, and ComfyUI runs on this computer. Everything else is paid and needs consent for the named model, shots, and number of generations. Paid long takes are refused. This supports goal 3.

## 5. Building block view

The tools stay small scripts with two shared modules. Commands parse input and print results; the modules hold the rules. The rules have no network access, so they can be tested without the studio.

```
.agents/skills/
├── aimovie-guide/
│   ├── scripts/progress.cjs   journal commands (existing list, read, save, plus plan commands)
│   ├── scripts/journal.cjs    NEW: journal rules, locking, next step, consent, reservations
│   └── references/            plan, progress, and recovery rules
├── aimovie-cli/
│   ├── scripts/studio.cjs     gateway: guard, call, record, review, confirm, export
│   ├── scripts/policy.cjs     NEW: class of every operation, and which models are free
│   ├── scripts/start.cjs      starts the backend
│   └── references/            operations, limits, and workarounds
├── aimovie-start/SKILL.md     starts and checks the whole studio
└── aimovie-tutor/SKILL.md     explains the interface
tests/skills/                  NEW: automated tests with a fake studio
```

**C4 Container (L2):**

```mermaid
C4Container
    title aimovie-skills-polish - Containers

    Person(director, "Director")
    System_Ext(agent, "Agent", "Follows the skills")

    Container_Boundary(skills, "AI Movie skills (cli)") {
        Container(docs, "Skill instructions", "Markdown", "Four skills and their references")
        Container(gateway, "Studio gateway", "Node 24, studio.cjs", "Guards, runs and records studio operations")
        Container(policy, "Operation policy", "Node 24, policy.cjs", "Classifies operations and free or paid models")
        Container(progress, "Journal commands", "Node 24, progress.cjs", "Plan, approval, consent and history")
        Container(journal, "Journal module", "Node 24, journal.cjs", "Validates, locks and saves journals")
    }

    ContainerDb(files, "Film journals", "JSON files", "One file per film")
    System_Ext(studio, "AI Movie Studio", "Scenes, shots, media, edit")

    Rel(director, agent, "Asks, approves, consents", "chat")
    Rel(agent, docs, "Reads", "files")
    Rel(agent, gateway, "Runs film operations", "command line")
    Rel(agent, progress, "Runs plan operations", "command line")
    Rel(gateway, policy, "Asks for the class of an operation", "function call")
    Rel(gateway, journal, "Checks consent, reserves, records", "function call")
    Rel(progress, journal, "Reads and changes the plan", "function call")
    Rel(journal, files, "Replaces atomically under a lock", "file system")
    Rel(gateway, studio, "Reads and changes the film", "HTTP on loopback")
```

**Operation classes (`policy.cjs`).**

| Class | Examples | Behaviour |
|---|---|---|
| Read | lists, overview, drivers | Runs at once, not recorded as a change |
| Safe | new scene, reworded description, linked reference, another selected take, a clip added to the end or an empty place of the edit, a new establishing frame while the old one stays in the studio | Runs at once; the previous value goes into the history |
| Loses work | delete, replace a frame or uploaded media, remove or rearrange clips, move clips to make room for another | Needs recorded consent for the named objects and a reservation |
| Free generation | image, video, sound, or long take on a free model | Needs a reservation; also consent if it replaces existing media |
| Paid generation | image, video, or sound on any other model | Needs a reservation and consent with generations left for this model and object. If it also replaces media, the consent names that loss too |
| Paid long take | long take on any other model | Refused, with an offer of separate clips |
| Job check | status of an image, video, sound, or long-take job | Runs only for the session that holds the job's reservation, or before an abandoned reservation is released (§6 flow 3), because a check can save a take or start the next part; the result is recorded. A long take on a paid model is never checked: only its saved results are read |
| Unknown | an operation missing from the table | Refused until it is classified |

The class can depend on the data. Generating a frame for a shot that already has one replaces it. An edit is compared before and after, so adding a clip is safe while moving one needs consent. The gateway always sends the model by name, because the studio picks a cloud video model when none is given.

**Journal additions (all optional).**

| Part | Holds |
|---|---|
| `plan` | Approved steps with identity, stage, action, dependencies, done-criterion, status, links, fingerprint, any standing obstacle, and the approval record. An export step also holds the losses the director accepted |
| `draftPlan` | A first plan or a proposed change awaiting approval |
| `consents` | Action, named objects, what is lost, the director's words, and time. For paid work also the model, the number of generations agreed, and the number used |
| `reservations` | Step or object, session, start time, and job record |
| Shot `approvedTakes` | Every take the director accepted, each with its time, kept apart from the selected take |
| `otherFilms` | Journals the director said belong to a different film, so the question is not asked again |

A done-criterion has a plain sentence and one check from a fixed list, such as "frame saved" or "take approved". Where no automatic check fits, the check is the director's recorded confirmation.

**Coverage of the acceptance criteria.**

| Criteria | Where |
|---|---|
| AC-01, AC-02, AC-03, AC-16, AC-17 | Journal module: draft, approve, validation |
| AC-15 | Journal commands `release`, after a review (§6 flow 3) |
| AC-18, AC-32 | Gateway recording, with the journal module matching plan or draft steps (§6 rules) |
| AC-19 | Journal module: rules for closing steps, stages, and films (§6 rules) |
| AC-04, AC-05, AC-06 | Gateway `review` with the journal module's next step |
| AC-07, AC-08 | Journal module: older journals, identity checks, linking to another project (§6 rules) |
| AC-09, AC-11, AC-14 | Gateway guard and record |
| AC-10, AC-12, AC-13 | Gateway guard with counted consent, and unknown results (ADR-0005). Paid long takes are overridden in §1 |
| AC-20, AC-21, AC-22, AC-30, AC-31 | Gateway checks around generation and project creation, plus the CLI references |
| AC-23, AC-24, AC-25 | Gateway `export` |
| AC-26, AC-27 | `aimovie-start` with `start.cjs` |
| AC-28, AC-29 | `aimovie-tutor`; key values are redacted by the gateway |

## 6. Runtime view

**Critical flow 1: do a planned step**

```mermaid
sequenceDiagram
    actor Director
    participant Agent
    participant Gateway as Studio gateway
    participant Journal as Journal module
    participant Studio as AI Movie Studio
    Director->>Agent: asks for a new frame
    Agent->>Gateway: generate a frame for the step
    Gateway->>Studio: read the shot, models and ComfyUI settings
    Studio-->>Gateway: current state
    alt paid long take
        Gateway-->>Agent: refused, offers separate clips
        Agent-->>Director: explains the limit and the choice
    else paid work without matching consent
        Gateway-->>Agent: refused, names model, shots and number of generations
        Agent-->>Director: says it costs money and may be sent again after a connection failure, asks for consent
    else work would be lost and no consent is recorded
        Gateway-->>Agent: refused, names what would be lost
        Agent-->>Director: asks for consent
    else another session reserved the step
        Gateway-->>Agent: refused, in progress since a given time
        Agent-->>Director: asks whether that session still works
    else allowed
        Gateway->>Journal: reserve the step and use one agreed generation or loss
        Gateway->>Studio: start generation
        alt job accepted
            Studio-->>Gateway: job identity
            Gateway->>Journal: save the job record
            Gateway->>Studio: check until finished, then read the result
            Gateway->>Journal: save links, check the done-criterion, end the reservation
            Gateway-->>Agent: result and step status
            Agent-->>Director: shows the frame
        else known failure
            Studio-->>Gateway: failed
            Gateway->>Journal: record the failure, end the reservation
            Gateway-->>Agent: failed, a paid retry needs new consent
        else outcome not known
            Gateway->>Journal: mark the step as unknown result
            Gateway-->>Agent: do not repeat, check saved results
        end
    end
```

**Critical flow 2: continue in a new session**

```mermaid
sequenceDiagram
    actor Director
    participant Agent
    participant Gateway as Studio gateway
    participant Journal as Journal module
    participant Studio as AI Movie Studio
    Director->>Agent: where did we stop
    Agent->>Gateway: review the film
    Gateway->>Journal: read the journal
    Gateway->>Studio: read the linked objects and files
    alt studio unavailable
        Gateway-->>Agent: last known state with its date, not confirmed now
    else project identity does not match
        Gateway-->>Agent: mismatch, no changes made
        Agent-->>Director: asks which film is meant
    else studio answers
        Gateway->>Journal: compare fingerprints, mark changed and dependent steps
        Journal-->>Gateway: next step, blocked steps, steps in progress
        Gateway-->>Agent: confirmed state, differences, next step
    end
    Agent-->>Director: names the film, obstacles and the next step
```

**Critical flow 3: release an abandoned reservation**

```mermaid
sequenceDiagram
    actor Director
    participant Agent
    participant Gateway as Studio gateway
    participant Commands as Journal commands
    participant Journal as Journal module
    participant Studio as AI Movie Studio
    Agent->>Gateway: start a step that is reserved
    Gateway-->>Agent: refused, in progress since a given time
    Agent-->>Director: asks whether the other session still works
    alt still working
        Director-->>Agent: yes
        Agent-->>Director: leaves the step alone
    else no longer working
        Director-->>Agent: no
        Agent->>Gateway: review the saved results of the step
        Gateway->>Studio: read saved objects
        Studio-->>Gateway: what exists
        opt nothing saved, a job record exists and it is not a long take
            Gateway->>Studio: check that job once
            Studio-->>Gateway: result, still running, or job not found
            Gateway->>Journal: record the finding
        end
        Gateway-->>Agent: findings
        Agent-->>Director: tells what was found, asks to release
        Director-->>Agent: confirms
        Agent->>Commands: release with the finding and the confirmation
        Commands->>Journal: end the reservation, set the step status
    end
```

**Rules behind the flows.**

- The reservation and used consent are saved before the studio is called. If the tool stops in between, the step stays reserved and is never repeated silently.
- Each status check of a long take can start its next part or restart a failed one. The gateway therefore decides again whether the work is free before every such check. A review of a film never checks jobs; it reads only saved objects.
- The studio saves a finished clip only when its job is checked. Before an abandoned reservation is released, the gateway therefore checks the recorded job once, so a paid result is not missed and bought again. Checking a job that is not a long take starts no new work. Long takes are left out of this check.
- After a restart the studio reports a lost job as failed with "job not found". The gateway treats this as an unknown result, not a known failure.
- Consent for paid work covers a named list and a number of generations. Each submission uses one, even if it fails. A retry, another model, or more work needs new consent.
- A reservation ends when its session records the result or a known failure, even if a take still awaits approval. After an unknown result or an abandoned session, it ends only through flow 3.
- The journal refuses a plan with a missing done-criterion, a missing dependency, a circular dependency, or a step placed before one it depends on. This also applies to a new order of steps.
- The next step is the earliest one in plan order that is to do, needs recheck, or has an unknown result, and whose dependencies are all done or skipped. A step is blocked only while a recorded obstacle stands, and returns to to do when the agent records that it is gone.
- A changed fingerprint marks the done step and every done step that depends on it, directly or through others. Unfinished steps keep their status. The gateway applies the same rule to its own safe changes, such as a new establishing frame.
- For an older journal, the draft plan marks as done only work confirmed in the studio. Takes without a recorded approval need a recheck and are listed together, so one answer can approve several.
- If the director confirms that a mismatched journal belongs to this film, it is linked to the current project. It keeps its folder, plan, and history, and its done steps need a recheck. If the director says it is another film, that journal stays unchanged and the answer goes into the current film's journal, which is created if needed. If both films have the same project ID, the new journal's key also uses the creation date.
- A step becomes done only when its done-criterion is checked in the studio. A step that produces a take also needs the director's recorded approval of that take. A step is skipped only with the director's agreement and a reason.
- When a film has a plan, stage states follow from its steps. The older `save` command can no longer set a stage directly for such a film, and no command closes a stage or film while a step is neither done nor skipped.
- If a film has no journal, the first change creates one without a plan, and the work goes into its history.
- If a film has only a draft plan, the work goes into the history and the matching draft step is marked done once confirmed. The draft still awaits approval.
- With an approved plan, work that no step covers goes into the history, and the agent proposes matching steps. The plan and next step do not change without approval.
- The studio rewrites a shot's last frame after every new take, even an unselected one. Before a continuation, the gateway selects the already selected take again, which makes the studio extract the frame from it.
- Before export, the gateway compares the edit with what the studio's export supports, checks every clip, and names any loss. Only takes need a recorded approval; other media only has to be available. Afterwards it checks the file's shape, resolution, and length. The export step is done only when the director accepted every named loss. A loss found later keeps it open.

In the flows below, the client is the agent acting for the director, the service is the skill tools, the data store is the film's journal, and the external system is the studio.

### Save and approve a plan

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant S as Service
    participant D as Data store

    Note over C,S: Precondition: the director described a film idea, or an approved plan needs a change
    C->>S: propose the steps
    S->>D: read the journal
    D-->>S: current plan and draft, if any
    S->>S: check done-criteria, dependencies and order
    alt a step is faulty
        S-->>C: refused, names the faulty steps and the reason
        Note over S,D: the previous plan stays unchanged
    else all steps are valid
        S->>D: save the draft beside any approved plan
        Note over S,D: persists draft plan
        S-->>C: draft awaiting approval
        alt the director approves, now or in a later session
            C->>S: approve the draft
            S->>D: make the draft the approved plan
            Note over S,D: persists plan steps, approval record and history entry
            S-->>C: approved plan and the first step to do
        else no approval yet
            Note over C,D: the draft is kept and a later session shows it as awaiting approval
        end
    end
    Note over C,D: Postcondition: steps change only with approval, and each kept step has the same identity, status and links
```

### Take over an older or mismatched journal

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant S as Service
    participant D as Data store
    participant X as External system

    Note over C,S: Precondition: the director returns to a film that already has a journal
    C->>S: review the film
    S->>D: find the journal by project identity and creation date
    D-->>S: journal, or several possible journals
    S->>X: read the project and its saved results
    X-->>S: current state
    alt the journal matches but has no plan
        S-->>C: existing record, confirmed work and takes without a recorded approval
        C->>S: save a draft plan built from the confirmed work
        S->>D: add the draft and leave the older history intact
        Note over S,D: persists draft plan, with unapproved takes as needs recheck
        S-->>C: draft and one list of takes to approve
        opt the director approves all or some takes
            C->>S: record the approvals
            S->>D: mark the approved takes and their draft steps
            Note over S,D: persists approved takes and step status
        end
    else the identity does not match or several journals fit
        S-->>C: mismatch explained, nothing changed
        Note over C: asks the director which film the journal is for
        alt it is for this film
            C->>S: link the journal to the current project
            S->>D: keep the plan and history, mark done steps as needs recheck
            Note over S,D: persists project link, step status and history entry
        else it is for another film
            C->>S: record that the journal is for another film
            S->>D: save the answer in the current film's journal, created if needed
            Note over S,D: persists other-film answer, the other journal stays unchanged
        end
        S-->>C: answer saved, the question is not asked again
    end
    Note over C,D: Postcondition: records of different films are never mixed
```

### Make a safe change

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant S as Service
    participant D as Data store
    participant X as External system

    Note over C,S: Precondition: the studio is running and the action is classed as safe
    C->>S: make the change the director asked for
    S->>X: read the current value
    X-->>S: current value
    alt a new film would get the identity of an existing one
        S-->>C: refused, explains the conflict and offers a Latin-letter name
        Note over S,X: the first film and its journal stay untouched
    else the change is possible
        S->>X: apply the change
        S->>X: read the object back
        X-->>S: new value
        S->>D: record the change, creating the journal if there is none
        Note over S,D: persists history entry with the previous and new values
        alt an approved plan covers the work
            S->>D: update the matching step and its scene or shot link
            Note over S,D: persists step status and links, without a duplicate for a planned shot
        else only a draft plan covers the work
            S->>D: mark the matching draft step as done once confirmed
            Note over S,D: persists draft step status, the draft still awaits approval
        else no step covers the work
            Note over S,D: the plan and its next step stay unchanged
            opt the film has an approved plan
                S-->>C: work outside the plan, propose matching steps
            end
        end
        opt a done step was made from the changed value
            S->>D: mark that step and the done steps that depend on it
            Note over S,D: persists step status as needs recheck
        end
        S-->>C: what was added, or what changed from what to what
    end
    Note over C,D: Postcondition: the change is recorded and can be undone
```

### Check a job and accept its result

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant S as Service
    participant D as Data store
    participant X as External system

    Note over C,S: Precondition: a generation was started and its step is reserved
    C->>S: ask for the state of the job
    S->>D: read the reservation and job record
    D-->>S: holder, model and job identity
    Note over S,D: the reservation is the idempotency key, so the same work is never submitted twice
    alt long take on a paid model, or another session holds the reservation
        S->>X: read saved results only
        X-->>S: what exists
        S-->>C: last known state, the job itself was not checked
    else free long take or any other job of this session
        S->>X: check the job
        Note over S,X: no automatic retry, a paid retry needs new consent
        alt still running
            X-->>S: in progress
            S-->>C: in progress since a given time
        else the studio no longer knows the job
            X-->>S: job not found
            S->>D: mark the step as unknown result and keep the reservation
            Note over S,D: persists step status, this is the dead-letter state
            S-->>C: do not repeat, check saved results and ask the director
        else failed, or finished without a file
            X-->>S: failure or empty result
            S->>D: record the failure and end the reservation
            Note over S,D: persists history entry and reservation end, the step is not done
            S-->>C: explains the problem, for sound offers to use a ready file
        else finished with a file
            X-->>S: saved result
            S->>D: save links, check the done-criterion, end the reservation
            Note over S,D: persists links, history entry and reservation end
            S-->>C: result to show the director
            opt the result is a take and the director approves it
                C->>S: record the approval
                S->>D: save the approved take
                Note over S,D: persists approved take
            end
            alt criterion confirmed, and a take is also approved
                S->>D: mark the step as done
                Note over S,D: persists step status and fingerprint
            else not confirmed or not approved
                S-->>C: the step is not done, so its stage and film cannot be closed
            end
        end
    end
    Note over C,D: Postcondition: checking never starts paid work, and only confirmed work is done
```

### Choose inputs for a generation

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant S as Service
    participant D as Data store
    participant X as External system

    Note over C,S: Precondition: the director asked for a frame, a continuation, or another look of the shot
    C->>S: read the scene, shot, references and models
    S->>X: read the current inputs
    X-->>S: references, establishing frame, selected take and model limits
    S-->>C: inputs and limits
    alt a storyboard frame, and a model accepts all its references
        C->>S: generate with that model by name
    else a storyboard frame, and no model accepts all its references
        Note over C: explains the limit and offers a choice before anything starts
        C->>S: generate with the inputs the director chose
    else a continuation of an earlier shot
        C->>S: continue from the earlier shot
        S->>X: select its already selected take again
        X-->>S: last frame taken from the selected take
    else a style add-on or another base model
        C->>S: generate with the named add-on or model
    else a new establishing frame
        C->>S: set the new establishing frame
        alt the old frame would be lost
            S-->>C: refused, names the loss and asks for consent
        else the old frame stays in the studio
            S->>X: set the new frame for later work in the scene
            S->>D: record both frames, mark done steps made with the old one
            Note over S,D: persists history entry and step status as needs recheck
            S-->>C: existing frames and takes are unchanged, the director decides which to keep
        end
    end
    opt a generation was requested
        Note over C,X: consent, reservation and start follow critical flow 1
        S->>X: read the saved recipe of the result
        X-->>S: model, add-ons and references used
        S->>D: record the recipe with the result
        Note over S,D: persists history entry with the recipe
        S-->>C: confirms that the chosen inputs were used, or names the difference
    end
    Note over C,D: Postcondition: the result comes from inputs the director knows about
```

### Export the film

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant S as Service
    participant D as Data store
    participant X as External system

    Note over C,S: Precondition: the edit contains takes, other media or sound
    C->>S: check the edit before export
    S->>X: read the edit and every clip
    S->>D: read approved takes and losses already accepted
    S-->>C: unavailable clips, unapproved takes and losses the export would cause
    alt the director wants to continue in an editor
        Note over C: says before the export that sound is not included and media must be relinked
        C->>S: prepare the editor handoff
        S->>X: export the edit for an editor
        X-->>S: handoff file
        S->>D: record the handoff
        Note over S,D: persists history entry
        S-->>C: list of files to pass on
    else a clip is missing or a take is not approved
        Note over C: stops and names the affected shots
        opt the director still wants the export
            C->>S: export as a draft
            S->>X: export the edit
            X-->>S: draft film
            S->>D: record the draft
            Note over S,D: persists history entry, the export step stays open
            S-->>C: draft film
        end
    else every clip is ready
        opt the export would lose something
            Note over C: names each loss, offers to adjust the edit or hand it to an editor
            C->>S: record the losses the director accepts
            S->>D: save the accepted losses
            Note over S,D: persists accepted losses on the export step
        end
        C->>S: export the film
        S->>X: export the edit
        X-->>S: finished file
        S->>S: compare shape, resolution and length with the edit
        alt the file matches and every loss was accepted
            S->>D: mark the export step as done
            Note over S,D: persists step status, link and fingerprint
            S-->>C: finished film
        else the file differs or a new loss is found
            S->>D: record the finding
            Note over S,D: persists history entry, the export step stays open
            S-->>C: names the difference
        end
    end
    Note over C,D: Postcondition: export is done only when nothing is lost without the director's agreement
```

### Open the studio

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant S as Service
    participant X as External system

    Note over C,S: Precondition: the director asked to open the studio
    C->>S: open the studio
    S->>X: check whether the studio already responds
    alt the studio already responds
        X-->>S: ready
    else a required part is missing
        S-->>C: refused, says in plain words what is missing
        Note over S,X: nothing is started
    else another program occupies its place
        S-->>C: refused, says that the place is taken
        Note over S,X: nothing is started and the other program keeps running
    else the studio can be started
        S->>X: start the studio
        S->>X: check until it responds
        alt it responds
            X-->>S: ready
        else it does not respond in time
            S-->>C: says that the start failed and why, if known
        end
    end
    opt the studio is ready
        S->>X: check whether local generation is ready
        X-->>S: generation state
        S-->>C: link to the studio, and separately whether local generation is ready
    end
    Note over C,X: Postcondition: the studio is confirmed to respond, or the director knows what is wrong
```

### Explain the interface or connect a service

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant S as Service
    participant X as External system

    Note over C,S: Precondition: the director asks how to do something in the studio
    C->>S: read the instructions for the interface
    S-->>C: steps with the exact names shown in the interface
    alt a general question
        Note over C: explains in the director's language what to do and what should be visible after each action
    else a cloud service needs a key
        C->>S: check whether the key is set
        S->>X: read the settings
        X-->>S: settings
        S-->>C: set or not set, any key value is hidden
        Note over C: points to the settings screen and never asks for the key in the conversation
    else the director asks to see a saved key
        Note over C: declines and says only whether the key is set
    end
    Note over C,X: Postcondition: nothing in the film changed and no key appeared in the conversation
```

**Flagged for design.**

- The §5 container diagram does not show `start.cjs`, which starts the studio in "Open the studio". The file tree in §5 does list it.
- The spec does not say what happens when the studio is started but does not respond in time. "Open the studio" shows it as a failed start. The waiting time is not set yet.

## 7. Deployment view

<!-- N/A: no deployment unit changes -->

The tools run on the director's computer from the repository and exit after each command. There is no new service, port, or monitoring. macOS is the development platform; Windows is not tested (§11).

## 8. Crosscutting concepts

| Concept | Convention | Where defined |
|---|---|---|
| Consent | One record per named list and action. Each loss or generation in it is used once | here, ADR-0001, ADR-0005 |
| Reservations | Belong to a step, or to an object when no step exists; end with a recorded result or known failure, never by time | here |
| Refusals | JSON with a reason, the affected objects, and what is needed; non-zero exit code | here |
| Recording | Every change adds one history entry with the previous and new values | here |
| Journal writes | Lock, check revision, write a temporary file, replace the journal | ADR-0002 |
| Identity | Steps get a random permanent ID; films match by project ID and creation date | here |
| Secrets | Keys and tokens never enter the journal, output, or logs | existing `studio.cjs` redaction |
| Language | Replies in the director's language; tool output and skill files in English | existing skills |
| Studio limits | Each known defect has one entry with its workaround in the CLI references | here |
| Tests | Node's built-in test runner in `tests/skills`, with a fake studio built from the saved API schema | here |

## 9. Architecture decisions

| # | Title | Status | Section |
|---|---|---|---|
| 0001 | Guard and record every studio change in studio.cjs | Accepted | §4 |
| 0002 | Extend the existing JSON journal in place | Accepted | §4 |
| 0003 | Detect outside changes with result fingerprints | Accepted | §4 |
| 0004 | Refuse models that are not local | Superseded by 0005 | §4 |
| 0005 | Require consent for paid generation and refuse paid long takes | Accepted | §4 |

ADR files live under `docs/features/aimovie-skills-polish/adr/NNNN-<title>.md`.

## 10. Quality requirements

**QG-1. Resume accuracy**
- **When:** a director returns to a film in a new session, including after changes made outside the journal.
- **Then:** 100% of the test journals give the expected next step.
- **How verify:** automated journal tests over a set of saved journals and fake studio states, including replaced files, blocked steps, and unknown results.

**QG-2. Data safety**
- **When:** saves are interrupted or happen at the same time.
- **Then:** 0 lost or damaged records in 100 interrupted or simultaneous saves, and 100% of journals from the previous version open without losing history.
- **How verify:** a test starts parallel processes and stops some during a save, then checks every acknowledged record; a second test opens saved samples of the previous version.

**QG-3. Protection of money and work**
- **When:** a tool is asked for paid work, or to delete or replace something, without matching consent.
- **Then:** 0 attempts to start paid work without recorded consent, and the consent question shown in 100% of the paid scenarios. No deletion or replacement reaches the studio.
- **How verify:** the fake studio counts received requests for every guarded operation, including a retry, another model, and more generations than agreed. A live run without cloud service keys counts attempted starts and consent questions.

**QG-4. Journal response**
- **When:** journals are listed or saved with 20 films and 500 generations each.
- **Then:** the command finishes in ≤ 1 s.
- **How verify:** a timed automated test with generated journals of that size.

**QG-5. Instruction accuracy**
- **When:** the documented commands are run.
- **Then:** 100% of documented commands run or are refused as described.
- **How verify:** a live run, plus a test that compares operation names in the references with the studio's schema and the policy table.

## 11. Risks and technical debt

| Risk / debt | Severity | Mitigation | Owner |
|---|---|---|---|
| A direct request to the studio bypasses the guard | Medium | The skills name `studio.cjs` as the only path; `review` finds the change later | neskor |
| The agent records consent the director did not give | Medium | The record keeps the director's words; the skills require asking first | neskor |
| The studio adds an operation or model that the policy does not know | Low | An unknown operation is refused with a clear message. An unknown model counts as paid and needs consent. A test compares the policy with the schema | neskor |
| The studio labels a model local although it may not be. `krea2` has one custom node and no local model files | Medium | The local list is explicit and leaves `krea2` out, so it counts as paid | neskor |
| The studio's cloud drivers can send one submission up to three times when the connection fails, so one agreed generation could be charged more than once | Medium | The consent question says so; the defect is reported to the studio's author | neskor |
| A paid long take started in the browser cannot be finished through the skills | Low | The agent explains why and reads only saved results; the director can finish it in the browser | neskor |
| The studio's own project files are not written atomically | Medium | The gateway reads an object back after changing it; the defect is reported to the studio's author | neskor |
| An open browser tab can overwrite a change made by the tools | Medium | The existing check before saving the edit stays; the director is told to refresh the page | neskor |
| Fingerprinting large videos makes `review` slower | Low | Only files linked to done steps are read | neskor |
| Who fixes the studio defects behind the workarounds | Open question | Resolve before merge of the skills pull request; default is separate issues for the studio's author | neskor |
| Is a local video model available for the live run | Open question | Resolve before `sdd:implement`; default is ready media, with take generation marked unverified | neskor |
| Who confirms studio start and the display-free previs render on Windows | Open question | Resolve after merge of the skills pull request; the pull request states that Windows was not tested | neskor |

**Accepted debt:**
- Custom ComfyUI workflows count as paid, because a workflow can contain cloud nodes.
- Paid long takes stay refused until the studio stops restarting failed parts by itself.
- A lock file is used instead of a database, so a lock left by an unidentifiable process still needs a manual check.

## 12. Glossary

Domain terms are defined in [CONTEXT](./CONTEXT.md) and are not repeated here. This document adds:

| Term | Meaning |
|---|---|
| Gateway | `studio.cjs`, the only path the skills use to change the film |
| Fingerprint | Saved key fields and file checksums that show whether a confirmed result, or what it was made from, has changed |
| Free model | A model on the explicit local list in `policy.cjs` that the studio does not report as cloud, run by ComfyUI on this computer. Work on any other model is a paid action |
| Operation class | How the gateway treats an operation, as listed in the §5 table |
| Review | The command that compares the journal with the studio and names the next step |
