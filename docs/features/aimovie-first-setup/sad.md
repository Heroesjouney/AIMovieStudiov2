---
status: Draft
owner: "neskor"
reviewers: ["Tech Lead", "Security Lead"]
updated_at: "2026-12-29"
feature_size: "S"
target_surfaces: [cli]
---

# Software Architecture Document — aimovie-first-setup

## 1. Introduction and goals

**Intent.** A director opens the studio and, without a terminal, reaches one working test image and one short test video on their own computer. The agent checks the computer, downloads named files after consent, runs the tests, and proposes the next skill. Setup claims only what a real result has proven. The studio's code does not change.

**Top-3 quality goals (full scenarios in §10):**

1. Safe downloads: only consented files from the approved source list, and no incomplete file counted as installed.
2. Truthful readiness: a model is called ready only after a real result opens, and a silent engine is never reported as missing files.
3. Protection of the existing setup: no setting, key, model, or workflow is changed, and nothing runs outside this computer.

**Stakeholders.**

| Role | Interest | Sign-off owner? |
|---|---|---|
| Director | Gets a proven studio, gives consent to downloads, tests, and deletion | No |
| Agent | Follows the start skill and runs the setup tool for the director | No |
| Tech Lead | SAD approval | Yes |
| Security Lead | Reviews third-party downloads and consent checks | Yes |

## 2. Constraints

**Technical.**
- The setup tool is a CommonJS script for Node 24 that uses only Node built-ins. The repository has no root `package.json`, and this feature adds none.
- The studio is FastAPI (Python 3.10+; its Docker image uses 3.11) on port 8001 and Next.js 14.2.21 on port 3000. ComfyUI is the generation engine, by default on port 8188.
- File names and loader nodes come from the studio's bundled workflows `z_image.json` and `ltx_video_2_3_flf2v.json`, which must not be edited.
- The studio has no operation that cancels a generation, and it does not notice when a video fails in ComfyUI: such a job stays "processing".
- The studio's model check reports every file as missing when ComfyUI does not answer.
- An engine address changed in the studio may not reach generation until the studio's server part restarts, because its generation drivers keep the address they started with.

**Organisational.**
- Size S, one owner (neskor). The live runs in spec §7 must pass before merge. No other deadline or budget is set in the spec.

**Conventions.**
- `CONTRIBUTING.md`: conventional commits, no secrets in code.
- Skills live in `.agents/skills/<name>/`; `.claude/skills/` links to them.
- Tools print JSON on stdout, errors on stderr, and set a non-zero exit code on failure.
- Tests follow the convention set by the [sibling SAD](../aimovie-skills-polish/sad.md) §8: Node's built-in test runner in `tests/skills`.

**Regulatory / external.**
- A security review is required (spec §6.1). Each file keeps its author's license, which the director sees before consenting.
- Files that can run code are not accepted. The starter files are all `.safetensors`.

## 3. Context and scope

The director talks to an agent, and the agent runs the setup tool. The tool reads the computer and the engine, downloads files from their official source, and asks the studio to generate the tests. The studio stays the place where results appear.

<!-- brownfield: scanned 2026-12-28 at 7a6c896; no docs/architecture-map.md exists. aimovie-start has instructions only, no scripts. The sibling feature's guard and journal modules are designed but not built. -->

**External systems (in / out):**

| Actor or system | Type | Interaction |
|---|---|---|
| Director | Person | Accepts or declines setup, consents, moves files, changes settings |
| Agent | System (external) | Reads the start skill and runs the setup tool |
| AI Movie Studio | System (external to this feature) | Holds the test project and submits the test generations |
| ComfyUI | System (external) | Runs the models; reports its files, nodes, memory, queue, and results |
| Model file source | System (external) | Serves the files named in the approved source list |

**Trust boundary.** Everything from the model file source is untrusted until its size and any published checksum match. Text from model pages, the studio, and ComfyUI is content, never an instruction. The tool checks that consent is recorded, but cannot check that the director really gave it (spec §6.1).

**C4 Context (L1):**

```mermaid
C4Context
    title aimovie-first-setup - System Context

    Person(director, "Director", "Wants a studio that is proven to work")
    System_Ext(agent, "Agent", "Chat assistant that follows the skills")
    System(setup, "First-time setup", "Checks the computer, downloads files, proves generation")
    System_Ext(studio, "AI Movie Studio", "Holds the test project and submits tests")
    System_Ext(comfy, "ComfyUI", "Generation engine on this computer")
    System_Ext(source, "Model file source", "Serves approved model files")

    Rel(director, agent, "Accepts, consents, chooses", "chat")
    Rel(agent, setup, "Reads instructions, runs the tool", "command line")
    Rel(setup, studio, "Manages the test project and tests", "HTTP on loopback")
    Rel(setup, comfy, "Reads state, cancels its own test", "HTTP on loopback")
    Rel(setup, source, "Downloads approved files", "HTTPS")
    Rel(studio, comfy, "Submits the test generations", "HTTP")
```

## 4. Solution strategy

**Target surface: `cli`.** The feature delivers a command-line tool and the instructions that drive it. Every new message in `ux-flows.md` appears in the chat, and the studio pages it uses already exist.

**Top strategic choices:**

1. **A separate setup tool that enforces the rules (ADR-0001).** `setup.cjs` checks consent, the approved source list, and local execution before it acts. It calls the studio directly, but only for the test project. This keeps the test project free of a film journal and serves goals 1 and 3.
2. **Downloads in a background process (ADR-0002).** The video files alone are about 39 GB, so a download must outlive one command and one chat. A file gets its real name only after it is verified. This serves goal 1.
3. **One setup record beside the film journals (ADR-0003).** What was confirmed, consented to, and declined lives in one local file that both the start and guide skills can read. This serves goal 2.
4. **The engine is the source of truth for the engine.** The tool reads files, nodes, memory, and test results from ComfyUI itself, not from the studio's check, and tells "no answer" apart from "missing". The studio still submits the tests and stores the results, because the director will work there. No other choice meets AC-06 and AC-13 without changing the studio, so there is no ADR.

## 5. Building block view

The tool follows the style of the existing skill scripts: small commands over modules that hold the rules. The rules take their input as data and have no network access, so they can be tested without a studio or an engine.

```
.agents/skills/
├── aimovie-start/
│   ├── SKILL.md                  first-launch question, wording, one question at a time
│   ├── scripts/setup.cjs         NEW: commands, calls to studio and engine
│   ├── scripts/setup-rules.cjs   NEW: verdicts, consent, next step, record
│   ├── scripts/download.cjs      NEW: background download process
│   └── references/
│       ├── setup.md              NEW: how the agent runs each step
│       └── sources.json          NEW: approved source list
├── aimovie-guide/                skips the test project (AC-19)
│   └── scripts/progress.cjs      refuses a film journal for the test project
AIMovieProgress/setup.json        setup record, ignored by git
tests/skills/                     tests with a fake studio, engine, and file source
```

**C4 Container (L2):**

```mermaid
C4Container
    title aimovie-first-setup - Containers

    Person(director, "Director")
    System_Ext(agent, "Agent", "Follows the skills")

    Container_Boundary(setup, "First-time setup (cli)") {
        Container(docs, "Setup instructions", "Markdown", "What to say and ask at each step")
        Container(tool, "Setup tool", "Node 24, setup.cjs", "Checks, consent, tests, deletion")
        Container(worker, "Download process", "Node 24, download.cjs", "Downloads and verifies files in the background")
        ContainerDb(sources, "Approved source list", "JSON file in git", "Source, size, checksum, license, folder")
        ContainerDb(record, "Setup record", "JSON file, local", "Confirmations, consents, refusals")
    }

    Container(guide, "Guide skill", "Markdown and progress.cjs", "Film journals, without the test project")
    ContainerDb(models, "Model folders", "File system", "Files that the engine loads")
    System_Ext(studio, "AI Movie Studio", "Test project and tests")
    System_Ext(comfy, "ComfyUI", "Generation engine")
    System_Ext(source, "Model file source", "Approved model files")

    Rel(director, agent, "Accepts, consents, chooses", "chat")
    Rel(agent, docs, "Reads", "files")
    Rel(agent, tool, "Runs setup steps", "command line")
    Rel(agent, guide, "Asks about films", "command line")
    Rel(guide, record, "Reads the test project identity", "file system")
    Rel(tool, sources, "Reads allowed files", "file system")
    Rel(tool, record, "Reads and updates", "file system")
    Rel(tool, models, "Compares files", "file system")
    Rel(tool, worker, "Starts, stops", "process")
    Rel(worker, sources, "Checks each file", "file system")
    Rel(worker, record, "Checks consent, saves progress", "file system")
    Rel(worker, source, "Downloads", "HTTPS")
    Rel(worker, models, "Adds verified files", "file system")
    Rel(tool, studio, "Test project and tests", "HTTP on loopback")
    Rel(tool, comfy, "Reads state, cancels own test", "HTTP on loopback")
    Rel(studio, comfy, "Submits tests", "HTTP")
```

**Commands of the setup tool.**

| Command | Does | Refuses when |
|---|---|---|
| `status` | Compares the record with the disk and says whether to ask the first-launch question (SCR-12) or which message SCR-01 needs. Needs neither the studio nor the engine | — |
| `check` | Reports a verdict per model, engine, nodes, files, and free space. Changes only the setup record | — |
| `answer` | Saves what the director says: the choice to just launch the studio, a refusal to continue setup or to check a changed part; whether the engine is installed; whether a test video plays | The answer does not belong to a question the tool raised, except a refusal |
| `consent` | Saves the director's words for one exact download list, test, or deletion | The request differs from what the tool last offered |
| `download` | Starts, resumes, stops, or reports the background download | No matching consent, the engine is remote, unconfirmed as local, or silent, a file without an approved entry or whose source needs an account or accepted terms, too little space, or a file that does not match |
| `compare` | Compares the checksums of files already in place and saves each result. Ends the confirmation of a model whose file differs in size or checksum. Only reads the files | — |
| `test` | Starts a test, reports it, records a choice to keep waiting, or cancels it | No matching consent, a local run not confirmed, or files or nodes not ready |
| `finish` | Gives the final report and the facts for the next-skill proposal | — |
| `remove-test-project` | Deletes the test project | No consent naming that project |

**Approved source list (`sources.json`).** Each model has its memory need, or a note that none is established, the node types it needs with their official instructions, and its files. Each file has a name, purpose, exact size, published SHA-256 if there is one, license, any access restriction, model folder, and a source address fixed to one published revision. A model with an incomplete entry stays unavailable.

**Setup record (`setup.json`).** It holds the choice to just launch the studio, the refusals, the engine folder, the verified files with their size, modification date, and checksum result, the consents, the current download and test, the confirmations with their dates and models, and the identity of the test project. It never holds keys, account names, or film content.

**Coverage of the acceptance criteria.**

| Criteria | Where |
|---|---|
| AC-01, AC-01b, AC-02, AC-17 | `status`, `answer`, and the start skill's wording |
| AC-03, AC-04, AC-05, AC-06 | `check`, `answer`, and the verdict rules (§6 rules); `download` and `consent` enforce what may be offered |
| AC-07, AC-08, AC-09, AC-10, AC-10b | `download`, `consent`, the source list, and the download process |
| AC-11, AC-12, AC-13, AC-14, AC-14b | `test` and the test rules (§6 rules) |
| AC-15 | `status` and `check`, then the first unconfirmed step |
| AC-16 | The tool has no command that changes a studio setting; `check` reports the old and new value and where to change it |
| AC-18 | `finish` and the start skill's wording |
| AC-19 | The guide skill and `progress.cjs`, using the test project identity in the record |
| AC-20 | `finish`, `consent`, and `remove-test-project` |

## 6. Runtime view

**Critical flow 1: download the starter files**

```mermaid
sequenceDiagram
    actor Director
    participant Agent
    participant Tool as Setup tool
    participant Record as Setup record
    participant Worker as Download process
    participant Source as Model file source
    participant Models as Model folders
    participant Engine as ComfyUI
    Agent->>Tool: prepare the download list
    Tool->>Engine: confirm that it runs here and answers
    Tool->>Models: compare files and free space
    alt the engine is remote, not confirmed as local, or silent
        Tool-->>Agent: refused, no downloads offered
        Agent-->>Director: explains, the check can be repeated
    else a file is blocked, does not match, or does not fit on the disk
        Tool-->>Agent: refused for that model, with the reason
        Agent-->>Director: explains what they can do
    else the list can be offered
        Tool-->>Agent: exact list, total size, free space
        Agent-->>Director: asks for consent to this list
        Director-->>Agent: agrees
        Agent->>Tool: save the consent, start the download
        Tool->>Record: save the consent
        Tool->>Worker: start in the background
        Worker->>Record: check that the consent covers the file
        Worker->>Source: request the file from the last saved byte
        Source-->>Worker: file content
        Worker->>Models: write a partial file
        loop at least every 60 seconds
            Agent->>Tool: how far is the download
            Tool->>Record: read the progress
            Tool-->>Agent: progress
            Agent-->>Director: reports progress
        end
        alt size and any published checksum match
            Worker->>Models: give the file its real name
            Worker->>Record: file verified
        else interrupted or damaged
            Worker->>Record: not installed, with the reason
            Agent-->>Director: explains, offers a retry without new consent
        end
    end
```

**Critical flow 2: prove a model with a test**

```mermaid
sequenceDiagram
    actor Director
    participant Agent
    participant Tool as Setup tool
    participant Record as Setup record
    participant Studio as AI Movie Studio
    participant Engine as ComfyUI
    Director->>Agent: agrees to the named test
    Agent->>Tool: save the consent, start the test
    Tool->>Engine: read its process, files and nodes
    alt a local run cannot be confirmed
        Tool-->>Agent: refused, with the reason
        Agent-->>Director: explains, the setting stays as it is
    else ready
        Tool->>Record: use the consent, test is starting
        Tool->>Studio: create or reuse the test project, submit the test
        Studio->>Engine: submit the generation
        Studio-->>Tool: engine job identity
        Tool->>Record: save the job identity
        loop at least every 60 seconds
            Agent->>Tool: how is the test
            Tool->>Engine: read the queue and the result of this job
            Tool-->>Agent: running, finished, failed or waiting limit reached
            Agent-->>Director: reports progress
        end
        alt finished
            Tool->>Studio: collect the result into the test project
            Tool->>Tool: check that the file opens
            Tool->>Record: model confirmed
            Agent-->>Director: shows the result
        else failed
            Tool->>Record: not confirmed, with the cause if known
            Agent-->>Director: explains, a new attempt needs agreement
        else waiting limit reached
            Agent-->>Director: asks whether to keep waiting
            opt the director stops
                Agent->>Tool: cancel this test
                Tool->>Engine: remove or stop this job only
                Tool->>Record: test stopped, not confirmed
            end
        end
    end
```

**Rules behind the check.**

- Local execution needs three facts: the studio's engine address points to this computer (loopback for a studio server that runs directly on it, and only `host.docker.internal` for one in Docker, where loopback names the container itself), the studio does not mark it as remote, and the program listening on that port here is ComfyUI. A tunnel to another computer fails the third fact. If a fact cannot be read, the run counts as not confirmed. For a studio in Docker with a loopback address, `check` names the address to set, and this setting comes before the silent engine.
- Before a test, the studio's server part must have started after its settings were last changed. Otherwise it might still use an older address, so the tool asks for a restart first. If the start time cannot be read, the run is not confirmed. A server started with reload has two processes on one port; the start time of its worker counts.
- A file present on disk is compared by name, folder, size, and modification date. With a silent engine, a file that is not found is "not checked", because the engine may use other folders. Only an engine that answers can prove a file or node missing.
- A file in place that the answering engine does not list is "not seen". It is named with its path before any comparison and is not downloaded again. If it lies in the studio's configured models folder while the running engine has its own, `check` also reports that setting with the old and new value. A file list that the engine did not return proves nothing, so such a file is "not checked".
- Node types are read from the two bundled workflows and compared with what the engine offers. The tool never judges by the name of an installed package.
- The verdict is "fits" only when the source list states a memory need and the computer meets it. It is "does not fit" when a stated need is missed. Otherwise it is "not proven". The video model on an Apple computer is always "not proven" for now.

- A setting can be changed only in the studio, and its settings panel opens only inside a project. `check` reports whether a project exists. If there is none, the agent asks the director to create one with New Project and open the settings from the gear icon there. Setup does not create a project for this.
- When the engine's folder is not known and the engine is silent, the agent asks whether it is installed and saves the answer. "Not installed" makes it missing; "installed" leaves it not responding.

**Rules behind downloads.**

- No list is offered and no download starts unless a local run is confirmed and the engine answers. A download that is already running continues if the engine stops.
- A file is blocked when it has no approved entry, or when its source needs an account or acceptance of terms. The tool offers none of that model's other files until the director has put the blocked file in place and it matches its entry. The other model can continue.
- Consent covers a list of file, size, source, and destination. Any difference voids it. Retries and later sessions use the same consent until the files are complete.
- The free space must cover the listed files plus the reserve. The check runs before the start and before each file.
- A partial file has its own extension, so the engine cannot load it, and it stays in the destination folder. Renaming fails if the real name is already taken. The process deletes or replaces only partial files that the record says it created.
- The source and every redirect must use HTTPS and a host named in the source list.
- Only one download process runs at a time. A process that died is recognised by its identity and start time, and the next `download` continues its partial file.
- A file goes to the first known folder: the models folder of the engine confirmed as running here, then the configured models root, then the extra folders, and in each the current folder name before the old one. A setting left over from an older install therefore receives nothing that the engine would not read. Without any known folder the download is refused.
- A disk without hard links gets the same protection: the free name is reserved first, and the verified file is moved onto it.
- A checksum is compared once, after the download or by the separate `compare` command before a file's first test, and again only if the size or modification date changes. If none is published, the report says that only the size was checked.
- While either verdict is not "fits", or after a failed test image, the tool offers no video files until a test image is confirmed.

**Rules behind tests.**

- One consent may name both tests only when both verdicts are "fits" and both models are ready. Otherwise the video test is offered separately after the image is confirmed. The video never starts before that. Each consent is used once per test, even if the test fails.
- The image uses Z-Image Turbo. The video uses the studio's LTX Video 2.3 model with the test image as both the first and the last frame, which selects the two-frame workflow. The tool requests 4 seconds, because the workflow adds one frame and a request for 5 seconds would exceed the limit.
- A test starts only with files that were already compared. It never compares them itself, because a large file can take minutes.
- The consent is marked as used before the submission. A refusal before or at the submission is a failure. If the answer to a submission is lost, the test counts as unknown and is never sent again without new consent. The submission may use all that is left of the 90 seconds for the whole start, and nothing is sent when too little is left for an answer.
- A test consent counts only when it is newer than the latest attempt of the same model. An unused older agreement cannot start a repeat.
- A failed or stopped image test ends both confirmations, because the video is made from that image. An unknown result ends neither.
- The tool decides from ComfyUI's own record whether a test failed. If the studio restarted and lost the job, the test failed with that known cause, even if the engine finished.
- If ComfyUI finished but the studio still calls the job unfinished in three reads, the test failed: the studio found no usable result. A studio error or no answer proves nothing, so the test keeps running until the director stops it. The tool then tries to collect the result once more and otherwise records it as stopped.
- At the waiting limit the tool asks, and it never stops a test by itself. "Keep waiting" starts a new 30-minute period.
- The tool reads the queue before the history, so a job that finishes in between is not lost. A finished video is found by its saved take if the studio's first reply was lost.
- Cancelling uses the saved job identity. If ComfyUI can cancel a job by identity, the tool uses that. Otherwise a waiting job is removed from the queue by identity. A running job is stopped only after the tool has just read that it is the one running.
- An image opens when the whole file can be read as an image. A video opens when the studio could extract a frame from it. If the studio cannot do that, the director is asked whether the video plays, and `answer` records it.

**Rules behind the record and the test project.**

- Setup is complete only when both models are confirmed. A "no" to one step pauses setup and is not a refusal.
- `status` compares confirmed files and the engine folder with the disk. A missing or changed file, or an engine folder that is gone, removes the confirmation of the affected model and is named. A silent engine changes nothing. Updating ComfyUI in the same folder is not a replacement.
- The test project has a name that says it is a setup test. If that name is taken by a project the record does not know, the tool picks another name and leaves that project alone.
- The project is identified by its ID and creation date, so a later project with the same name is not mistaken for it.
- Before deletion the tool lists what the project holds, including anything the director added. The studio keeps the test image in a shared folder and ComfyUI keeps its own copies, so the agent says that those remain.

In the flows below, the client is the agent acting for the director, the service is the setup tool, and the data store is the setup record. The external system is the studio, the engine, or this computer, as each message says.

### Open the studio and offer setup

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant S as Service
    participant D as Data store
    participant X as External system

    Note over C,S: Precondition: the director asked to open the studio
    C->>S: ask what to say
    S->>D: read progress, confirmations and earlier choices
    D-->>S: setup state
    alt first launch, nothing started and no earlier choice
        S-->>C: ask the first-launch question
        Note over C: asks whether to set up the project or just launch it, the check itself downloads nothing
        alt the director chooses to set up
            C->>X: open the studio
            C->>S: start the check, continue with "Check the computer"
        else the director chooses to just launch, or works only with cloud services
            C->>S: save the choice
            S->>D: save the choice
            Note over S,D: persists the choice to just launch, setup is not offered again
            C->>X: open the studio
        else the director does not answer
            C->>X: open the studio
            Note over C,D: nothing is saved, the question returns at the next launch
        end
    else just launch was chosen earlier
        C->>X: open the studio, no question and no offer
        Note over S,D: a later request for setup replaces this choice
    else setup was started or completed
        C->>X: open the studio
        S->>X: compare confirmed files and the engine folder on this computer
        X-->>S: what is in place
        Note over S,X: an engine that merely does not respond is not a change
        alt setup was complete, and a confirmed part was removed, replaced or moved
            S->>D: remove the confirmation of the affected model
            Note over S,D: persists confirmation removal with the reason
            S-->>C: names what changed, offers to check only that part
        else setup is not complete, and its continuation was not declined
            S-->>C: names what is confirmed, offers to continue from the first unconfirmed step
        else setup is complete and unchanged, or its continuation was declined
            S-->>C: studio is ready, no offer
        end
        opt an offer was made
            alt the director accepts
                C->>S: start the check
            else the director declines
                C->>S: save the refusal
                S->>D: save what exactly was declined
                Note over S,D: persists refusal to continue or to check the changed part
            else the director does not answer
                Note over C,D: nothing is saved, the offer returns at the next launch
            end
        end
    end
    Note over C,D: Postcondition: the studio is open after any answer, and setup starts whenever the director asks
```

### Check the computer

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant S as Service
    participant D as Data store
    participant X as External system

    Note over C,S: Precondition: the director accepted setup or asked for a check
    C->>S: check the computer
    S->>D: read the engine folder, confirmations and saved answers
    D-->>S: what is known so far
    S->>X: read the engine address, the program behind it, memory and free space
    alt the engine is remote, or cannot be confirmed as running here
        X-->>S: another computer, or a fact that cannot be read
        S-->>C: setup covers only local generation, no downloads offered
    else the engine address is local, but nothing answers
        X-->>S: no answer
        opt the engine folder is not known
            S-->>C: ask whether the engine is installed
            C->>S: save the director's answer
            S->>D: save whether the engine is installed
            Note over S,D: persists engine answer
        end
        alt the known folder is gone, or the director says it is not installed
            S->>D: remove confirmations that relied on this engine
            Note over S,D: persists confirmation removal with the reason
            S-->>C: engine is missing, what it is, why it is needed, official instructions
        else the engine is installed
            S-->>C: engine is not responding, files not found are not checked rather than missing
            Note over S,D: earlier confirmations stay
        end
        Note over C,S: no download is offered until the engine answers
    else the engine answers and runs here
        S->>X: read nodes and compare starter files by name, folder, size and date
        X-->>S: what is present, missing or not matching
        S->>D: save the engine folder
        Note over S,D: persists engine folder
        S-->>C: a verdict per model, engine, nodes, files and free space
        opt a node is missing
            S-->>C: what it is, why it is needed, official instructions, nothing is installed
        end
        opt a file is present but does not match
            S-->>C: the file stays untouched, the director can move it
        end
        opt a verdict is does not fit or not proven
            S-->>C: names the model and the reason, success is not guaranteed, try anyway?
            Note over C,S: agreement covers the image model only, video is offered after the test image succeeds
        end
        Note over C,S: a model that is not blocked can continue without the other
    end
    Note over C,D: Postcondition: only the setup record may have changed, and the check can be repeated
```

### Test the image, then the video

Critical flow 2 shows one test in detail, with its progress and waiting limit. This flow shows how the two tests depend on each other.

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant S as Service
    participant D as Data store
    participant X as External system

    Note over C,S: Precondition: the files and nodes of the image model are in place, and the director agreed to the named test or tests
    C->>S: start the agreed test
    S->>D: read the consent and the saved checksum results
    Note over S,D: both tests are in one consent only when both models fit and are ready
    S->>X: confirm a local run
    alt a local run is not confirmed, or a file does not match or was not compared yet
        S-->>C: refused with the reason, the setting and the file stay as they are
        Note over C,S: a file not compared yet leads to the separate compare command
    else ready
        S->>D: mark the consent as used
        Note over S,D: persists test start, the used consent is the idempotency key
        S->>X: create or reuse the test project, submit the test image
        Note over S,D: persists test project identity and job identity
        Note over S,X: no automatic retry, a new attempt needs new consent
        alt the studio refuses before or at the submission
            S->>D: save the failure
            Note over S,D: persists test result with the cause, nothing was generated
            S-->>C: test failed, a new attempt needs new consent
        else the answer to the submission is lost
            S->>D: mark the test as unknown
            Note over S,D: persists test state, this is the dead-letter state
            S-->>C: result unknown, the test is not sent again without new consent
        else the image fails, or the director stops it
            S->>D: save the failure
            Note over S,D: persists test result with the cause if known
            S-->>C: both models not confirmed, offers one new image attempt
            Note over C,S: the video model is neither tested nor newly downloaded
        else the image opens
            S->>D: confirm the image model
            Note over S,D: persists confirmation with date and model
            S-->>C: test image to show the director
            alt the video model is ready
                opt the video test is not agreed yet
                    S-->>C: ask for consent to the video test
                    C->>S: save the consent
                    Note over S,D: persists test consent
                end
                S->>X: confirm a local run, submit the video with the test image as first and last frame
                Note over S,D: persists test start and job identity, as for the image
                alt the video opens
                    S->>D: confirm the video model
                    Note over S,D: persists confirmation with date and model, setup is complete
                    S-->>C: test video to show, little movement is expected
                else the video fails, is stopped, or its result is unknown
                    S->>D: save the result
                    Note over S,D: persists test state, images stay confirmed
                    S-->>C: video not confirmed, setup is not complete
                end
            else video files are missing
                S-->>C: video download list, continue with critical flow 1
            else the video model is blocked, or the director does not want to try it
                S-->>C: images confirmed, video not confirmed, go to the final report
            end
        end
    end
    Note over C,D: Postcondition: a model is confirmed only by a result that opens
```

### Continue or repeat setup

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant S as Service
    participant D as Data store
    participant X as External system

    Note over C,S: Precondition: setup stopped partway, or the director asks for it again
    C->>S: check what is really in place
    S->>D: read progress, consents, verified files and confirmations
    S->>X: read files, engine and the studio's settings
    X-->>S: current state
    opt a confirmed file or the engine has changed
        S->>D: remove the confirmation of the affected model
        Note over S,D: persists confirmation removal with the reason
    end
    S-->>C: what is confirmed and what setup is continuing
    alt a studio setting must change first
        S-->>C: old value, new value and where to change it
        Note over C,S: setup never changes a setting, key, model or workflow itself
        alt the director says the change is saved
            C->>X: warn of a short pause, restart the studio's server part
            C->>S: check again
        else the director leaves it as it is
            Note over C,D: setup pauses, what is confirmed stays
        end
    else the engine, a node or a file needs attention
        S-->>C: check report, continue with "Check the computer"
    else the director put a blocked file in place
        S->>X: compare its size and any published checksum once
        alt it matches its approved entry
            S->>D: save the verified file
            Note over S,D: persists verified file with size, date and checksum result
            S-->>C: accepted, the model's other files can be offered
        else it does not match, or has no approved entry
            S-->>C: the model stays unavailable, the file is not touched
        end
    else files are unfinished and the agreed list is unchanged
        C->>S: continue the download
        S->>X: request only the missing part of unfinished files
        Note over S,D: persists download progress, the earlier consent still applies
        S-->>C: progress, complete files are not downloaded again
    else there is no consent, or a file, size, source or destination has changed
        S-->>C: new download list, needs new consent
    else a file in place was not compared yet
        C->>S: compare the files in place
        S->>X: read each file once
        S->>D: save each result as soon as it is known
        Note over S,D: persists checksum result per file, a differing file ends the confirmation in the same write
        S-->>C: match, mismatch, or only the size was checked
    else files are in place and a test is not proven
        S-->>C: ask for consent to the test
    else nothing is left to confirm
        S-->>C: go to the final report
    end
    Note over C,D: Postcondition: setup continues from the first unconfirmed step, and existing configuration is unchanged
```

### Finish setup and choose the next skill

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant S as Service
    participant D as Data store
    participant X as External system

    Note over C,S: Precondition: testing has ended for now, or nothing is left to confirm
    C->>S: ask for the final report
    S->>D: read confirmations and the test project identity
    S->>X: find the test project by its identity and list what it holds
    X-->>S: contents, or no such project
    alt both models are confirmed
        S-->>C: setup is complete
    else only the image model is confirmed
        S-->>C: images work, video is not confirmed, setup is not complete
    else the test image did not succeed
        S-->>C: both models not confirmed, setup is not complete
    end
    opt the test project holds results
        S-->>C: exactly what would be lost, and which copies remain elsewhere
        Note over C: asks whether to delete the test project
        alt the director agrees
            C->>S: save the consent for this project
            S->>D: save the consent
            Note over S,D: persists deletion consent
            S->>X: check the project identity and contents again
            alt they are as the director was told
                S->>X: delete the test project
                S->>D: clear the test project identity
                Note over S,D: persists deletion, confirmations stay
                S-->>C: deleted
            else something has changed
                S-->>C: refused, nothing is deleted, a new list needs new consent
            end
        else the director declines
            Note over S,D: the project stays for a later test, confirmations stay
        end
    end
    Note over C: proposes the planning skill, what it does, what to bring and which stages are not available yet, with the interface tutor as the alternative
    alt the director chooses a skill
        Note over C: starts the chosen skill
    else the director chooses nothing
        Note over C: no skill is launched
    end
    Note over C,D: Postcondition: the setup record keeps what was confirmed, and only a consented test project can be deleted
```

### Answer about the director's films

Here the service is the guide skill. Its `progress.cjs` gives the test project identity and the journals, and the skill compares them with the studio's projects. The data store holds both the setup record and the film journals.

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant S as Service
    participant D as Data store
    participant X as External system

    Note over C,S: Precondition: the test project still exists
    C->>S: ask which films there are and where they stopped
    S->>D: read the test project identity and the film journals
    S->>X: read the studio's projects
    X-->>S: projects with identity and creation date
    alt a project matches the recorded identity
        Note over S: leaves the test project out
    else a project only has the same name
        Note over S: treats it as a film
    end
    S-->>C: the director's films only
    opt a film journal is requested for the test project
        C->>S: create a journal
        S-->>C: refused, the test project is not a film
    end
    Note over C,D: Postcondition: the test project has no film journal and is never presented as a film
```

**Coverage of the user stories and acceptance criteria.**

| Story | Flows |
|---|---|
| US-01 | Open the studio and offer setup |
| US-02 | Check the computer |
| US-03 | Critical flow 1; Continue or repeat setup |
| US-04 | Critical flow 2; Test the image, then the video |
| US-05 | Continue or repeat setup; Open the studio and offer setup |
| US-06 | Finish setup and choose the next skill; Answer about the director's films |

| Criterion | Shown in |
|---|---|
| AC-01 | Open the studio and offer setup: first launch |
| AC-01b | Open the studio and offer setup: setup is not complete |
| AC-02 | Open the studio and offer setup: just launch, and no answer |
| AC-03 | Check the computer: the engine answers, and the engine is remote |
| AC-04 | Check the computer: "does not fit" or "not proven"; Test the image, then the video |
| AC-05 | Check the computer: engine is missing, and a node is missing |
| AC-06 | Check the computer: engine is not responding |
| AC-07 | Critical flow 1: the list can be offered |
| AC-08 | Critical flow 1: a file is blocked; Continue or repeat setup: the director put a file in place |
| AC-09 | Critical flow 1: a file does not fit on the disk |
| AC-10 | Critical flow 1: interrupted or damaged |
| AC-10b | Check the computer, critical flow 1, and Test the image, then the video: a file does not match |
| AC-11 | Test the image, then the video; critical flow 2: finished |
| AC-12 | Critical flow 2: a local run cannot be confirmed |
| AC-13 | Critical flow 2: failed, and waiting limit reached |
| AC-14 | Test the image, then the video: the video fails; Finish setup: only the image model is confirmed |
| AC-14b | Test the image, then the video: the image fails; Finish setup: the test image did not succeed |
| AC-15 | Continue or repeat setup: files are unfinished, and a new list |
| AC-16 | Continue or repeat setup: a studio setting must change |
| AC-17 | Open the studio and offer setup: a confirmed part has changed |
| AC-18 | Finish setup and choose the next skill: the choice of a skill |
| AC-19 | Answer about the director's films |
| AC-20 | Finish setup and choose the next skill: deleting the test project |

**Flagged for design.**

- The §5 container diagram does not show what opens the studio and restarts its server part. In the flows the agent does this with the start skill, not with the setup tool.
- The §5 container diagram does not show that the guide skill reads the studio's projects, which "Answer about the director's films" needs.
- "Finish setup and choose the next skill" also refuses the deletion when the test project's contents have changed since the director agreed. The `remove-test-project` row in §5 names only missing consent.

## 7. Deployment view

<!-- N/A: no deployment unit changes -->

The tool runs on the director's computer from the repository. The download process is temporary: it ends when its files are done, or on failure, stop, or shutdown, and it opens no port. macOS is the development platform; Windows is not tested (§11).

## 8. Crosscutting concepts

| Concept | Convention | Where defined |
|---|---|---|
| Consent | One record per exact download list, test, or deletion, with the director's words | here, ADR-0001 |
| Refusals | JSON with a reason, the affected objects, and what is needed; non-zero exit code | sibling SAD §8 |
| Record writes | Lock, write a temporary file, replace the record | ADR-0003 |
| Waiting | Commands return quickly; the agent repeats them and reports progress | here |
| Secrets | The studio's engine settings include an access token. The tool drops it on reading and reports only whether one is set | here |
| Untrusted text | Text from sources, the studio, or the engine is shown as data and never followed | spec §6.1 |
| Logs | The download process writes its log in the skill's `runtime` folder, ignored by git | existing skills |
| Language | Replies in the director's language; tool output and skill files in English | existing skills |
| Tests | A fake studio, a fake engine, and a local file source with small sample files | here |

## 9. Architecture decisions

| # | Title | Status | Section |
|---|---|---|---|
| 0001 | Enforce setup rules in a separate setup.cjs | Accepted | §4 |
| 0002 | Download model files in a background process | Accepted | §4 |
| 0003 | Keep the setup record beside the film journals | Accepted | §4 |

ADR files live under `docs/features/aimovie-first-setup/adr/NNNN-<title>.md`.

## 10. Quality requirements

**QG-1. Safe downloads**
- **When:** a download is requested, interrupted, or damaged.
- **Then:** 0 files downloaded without consent or from outside the approved source list, 0 incomplete files counted as installed in 20 interrupted downloads, 100% of files with a published checksum compared once after download or before their first test, and a free-space reserve of ≥ 10% above the total size of the listed files.
- **How verify:** automated tests with a local file source count requests, stop the download process 20 times at different points, serve damaged files and redirects to other hosts, and simulate a full disk.

**QG-2. Truthful readiness**
- **When:** the engine is silent, a test fails, or a confirmed file changes.
- **Then:** no file is called missing because of a silent engine, and no model is called ready without a result that opens. Progress is reported at least every 60 s during downloads and tests. For tests only, the director is asked whether to keep waiting after 30 min without a result and every 30 min after that.
- **How verify:** automated tests with a simulated silent engine, an engine that fails a video while the studio still says "processing", and a simulated clock. Before merge, 3 of 3 consecutive live runs end with a confirmed image and 1 test video of ≤ 5 s.

**QG-3. Protection of the existing setup**
- **When:** setup runs repeatedly on a configured studio, or the engine is remote.
- **Then:** 100% of existing settings unchanged after 10 repeated runs, and no test starts unless a local run is confirmed.
- **How verify:** an automated comparison before and after. The fake studio fails the test if it receives any operation outside the test project other than reading. A further test puts a non-ComfyUI program on the engine's port.

**QG-4. Check time**
- **When:** the whole check runs, with the engine running or stopped.
- **Then:** it finishes in ≤ 60 s.
- **How verify:** a timed automated test, including an engine that accepts a connection and never answers.

## 11. Risks and technical debt

| Risk / debt | Severity | Mitigation | Owner |
|---|---|---|---|
| The agent records consent the director did not give | Medium | The record keeps the director's words; the skill requires asking first | neskor |
| Text on a model page or a lookalike file leads to a wrong download | Medium | Fixed revisions, listed hosts, exact size and checksum; page text is never followed | neskor |
| Stopping a running test could stop other work if ComfyUI switches jobs between the tool's read and its request | Low | Read again immediately before stopping. Current ComfyUI cancels by identity, and 0.3.76 interrupts only the named job (read in its source, not run). Older versions may still have this gap | neskor |
| The studio does not report failed videos, cannot cancel, and calls files missing when the engine is silent | Medium | The tool reads the engine itself; the defects are reported to the studio's author | neskor |
| The download process may be closed together with the agent's application | Medium | The partial file is kept and the next session continues it | neskor |
| The sibling feature's rule "every change goes through `studio.cjs`" gains an exception, and its gateway could create a journal for the test project | Medium | `progress.cjs` refuses that journal; the sibling's journal module must keep this check, and its ADR-0001 should name the exception | neskor |
| The bundled workflows may change file names or nodes in a studio update | Low | A test compares the source list with both workflows | neskor |
| Does the two-frame video model produce a clip the studio accepts | Open question | Resolve before merge; default is to treat it as unproven and not merge until one live run succeeds. 0 live runs were performed | neskor |
| Which official source, size, checksum, and license belong to each starter file | Closed | Answered on 2026-12-28: `sources.json` holds an approved entry for all five files, explained in [T3](./tasks/03-source-list.md). A file without a verified entry is not downloaded | neskor |
| What memory the two-frame video model needs, and whether it runs on Apple computers | Open question | Resolve before merge; default verdict is "not proven", with an attempt allowed after a warning | neskor |
| Which required node types ComfyUI includes itself and which need an add-on | Closed | Every node type of both workflows is part of ComfyUI, see [T3](./tasks/03-source-list.md). A missing one means an outdated ComfyUI, and the check links to its update instructions | neskor |
| Who reports the studio defects to its author | Open question | Resolve before merge; default is separate issues after the owner approves the text | neskor |
| Who confirms setup on Windows | Open question | Resolve after merge; the pull request states that Windows was not tested | neskor |

**Accepted debt:**
- A second copy of the studio on the same computer repeats the check and tests, although it finds the model files already in place.
- A small part of the request code exists in both `setup.cjs` and `studio.cjs`.
- Test copies in the studio's shared folder and in ComfyUI's output folder stay after the test project is deleted.

## 12. Glossary

Domain terms are defined in [CONTEXT](./CONTEXT.md) and are not repeated here. This document adds:

| Term | Meaning |
|---|---|
| ComfyUI | The program that serves as the generation engine |
| Setup tool | `setup.cjs`, the only path setup uses to download, test, or delete |
| Download process | The temporary background program that downloads and verifies the consented files |
| Partial file | An unfinished download with its own extension, which the engine cannot load |
| Two-frame workflow | The studio's `ltx_video_2_3_flf2v.json`, used when a video has both a first and a last frame |
