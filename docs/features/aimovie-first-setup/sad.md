---
status: Draft
owner: "neskor"
reviewers: ["Tech Lead", "Security Lead"]
updated_at: "2026-12-28"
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
│   ├── SKILL.md                  offer, wording, one question at a time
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
| `status` | Compares the record with the disk and says which message SCR-01 needs. Needs no engine | — |
| `check` | Reports a verdict per model, engine, nodes, files, and free space. Changes only the setup record | — |
| `answer` | Saves what the director says: a refusal of setup, of its continuation, or of checking a changed part; whether the engine is installed; whether a test video plays | The answer does not belong to a question the tool raised, except a refusal |
| `consent` | Saves the director's words for one exact download list, test, or deletion | The request differs from what the tool last offered |
| `download` | Starts, resumes, stops, or reports the background download | No matching consent, the engine is remote, unconfirmed as local, or silent, a file without an approved entry or whose source needs an account or accepted terms, too little space, or a file that does not match |
| `test` | Starts a test, reports it, records a choice to keep waiting, or cancels it | No matching consent, a local run not confirmed, or files or nodes not ready |
| `finish` | Gives the final report and the facts for the next-skill proposal | — |
| `remove-test-project` | Deletes the test project | No consent naming that project |

**Approved source list (`sources.json`).** Each model has its memory need, or a note that none is established, the node types it needs with their official instructions, and its files. Each file has a name, purpose, exact size, published SHA-256 if there is one, license, any access restriction, model folder, and a source address fixed to one published revision. A model with an incomplete entry stays unavailable.

**Setup record (`setup.json`).** It holds the refusals, the engine folder, the verified files with their size, modification date, and checksum result, the consents, the current download and test, the confirmations with their dates and models, and the identity of the test project. It never holds keys, account names, or film content.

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

- Local execution needs three facts: the studio's engine address points to this computer (loopback, or `host.docker.internal` in the documented Docker setup), the studio does not mark it as remote, and the program listening on that port here is ComfyUI. A tunnel to another computer fails the third fact. If a fact cannot be read, the run counts as not confirmed.
- Before a test, the studio's server part must have started after its settings were last changed. Otherwise it might still use an older address, so the tool asks for a restart first. If the start time cannot be read, the run is not confirmed.
- A file present on disk is compared by name, folder, size, and modification date. With a silent engine, a file that is not found is "not checked", because the engine may use other folders. Only an engine that answers can prove a file or node missing.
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
- A checksum is compared once, after the download or before a file's first test, and again only if the size or modification date changes. If none is published, the report says that only the size was checked.
- While either verdict is not "fits", or after a failed test image, the tool offers no video files until a test image is confirmed.

**Rules behind tests.**

- One consent may name both tests only when both verdicts are "fits" and both models are ready. Otherwise the video test is offered separately after the image is confirmed. The video never starts before that. Each consent is used once per test, even if the test fails.
- The image uses Z-Image Turbo. The video uses the studio's LTX Video 2.3 model with the test image as both the first and the last frame, which selects the two-frame workflow. The tool requests 4 seconds, because the workflow adds one frame and a request for 5 seconds would exceed the limit.
- The consent is marked as used before the submission. If the answer to a submission is lost, the test counts as unknown and is never sent again without new consent.
- The tool decides from ComfyUI's own record whether a test failed. If the studio restarted and lost the job, the test failed with that known cause, even if the engine finished.
- At the waiting limit the tool asks, and it never stops a test by itself. "Keep waiting" starts a new 30-minute period.
- Cancelling uses the saved job identity. A waiting job is removed from the queue by identity. A running job is stopped only after the tool has just read that it is the one running.
- An image opens when the whole file can be read as an image. A video opens when the studio could extract a frame from it. If the studio cannot do that, the director is asked whether the video plays, and `answer` records it.

**Rules behind the record and the test project.**

- Setup is complete only when both models are confirmed. A "no" to one step pauses setup and is not a refusal.
- `status` compares confirmed files and the engine folder with the disk. A missing or changed file, or an engine folder that is gone, removes the confirmation of the affected model and is named. A silent engine changes nothing. Updating ComfyUI in the same folder is not a replacement.
- The test project has a name that says it is a setup test. If that name is taken by a project the record does not know, the tool picks another name and leaves that project alone.
- The project is identified by its ID and creation date, so a later project with the same name is not mistaken for it.
- Before deletion the tool lists what the project holds, including anything the director added. The studio keeps the test image in a shared folder and ComfyUI keeps its own copies, so the agent says that those remain.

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
| Stopping a running test could stop other work if ComfyUI switches jobs between the tool's read and its request | Low | Read again immediately before stopping. Whether ComfyUI can stop a job by identity was not verified; use that if it can | neskor |
| The studio does not report failed videos, cannot cancel, and calls files missing when the engine is silent | Medium | The tool reads the engine itself; the defects are reported to the studio's author | neskor |
| The download process may be closed together with the agent's application | Medium | The partial file is kept and the next session continues it | neskor |
| The sibling feature's rule "every change goes through `studio.cjs`" gains an exception, and its gateway could create a journal for the test project | Medium | `progress.cjs` refuses that journal; the sibling's journal module must keep this check, and its ADR-0001 should name the exception | neskor |
| The bundled workflows may change file names or nodes in a studio update | Low | A test compares the source list with both workflows | neskor |
| Does the two-frame video model produce a clip the studio accepts | Open question | Resolve before `sdd:implement`; default is to treat it as unproven and not merge until one live run succeeds | neskor |
| Which official source, size, checksum, and license belong to each starter file | Open question | Resolve before `sdd:tasks`; default is not to download a file without a verified entry. Seen on 2026-12-28, not yet approved: `Lightricks/LTX-2.3-fp8` (29.53 GB) and `Comfy-Org/ltx-2` (9.45 GB) on Hugging Face, both with a license marked "other". The Z-Image files were not looked up successfully | neskor |
| What memory the two-frame video model needs, and whether it runs on Apple computers | Open question | Resolve before `sdd:implement`; default verdict is "not proven", with an attempt allowed after a warning | neskor |
| Which required node types ComfyUI includes itself and which need an add-on | Open question | Resolve before `sdd:tasks`; default is to name the LTXVideo add-on from the README when a video node type is missing | neskor |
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
