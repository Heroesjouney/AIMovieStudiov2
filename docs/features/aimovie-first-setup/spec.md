---
status: Draft
owner: "neskor"
reviewers: ["Tech Lead", "Security Lead"]
updated_at: "2026-12-28"
feature_size: "S"
---

# Spec — aimovie-first-setup

> **Glossary:** [CONTEXT](./CONTEXT.md)
> **Reference documents used:** `README.md` (Prerequisites, Settings, custom nodes, model tables, Troubleshooting), the four skills in `.agents/skills/`, the sibling [spec](../aimovie-skills-polish/spec.md), and the studio's bundled generation workflows and model checks.

## 1. Context

A director can ask the agent to open the studio, but an open studio does not mean that anything can be generated. The start skill only says that generation has not been tested. Choosing models, finding the right files, and proving that they work is left to a person who does not use a terminal.

The need became clear when the skills were compared with the author's documentation. The documentation recommends a small starter pair of models but gives no download addresses. Its recommended basic video option cannot deliver a video in the current version: the model is not connected in the bundled workflow, and the result is saved in a format the studio does not accept. A director who followed the advice would download gigabytes and end up without a clip.

The committed approach is one guided path inside the start skill. The agent checks the computer, shows an exact list of files from an approved source list, downloads them after consent, and makes one test image and one short test video. The image uses Z-Image Turbo. The video uses the two-frame variant of LTX Video 2.3, the recommended model family, because its bundled workflow is connected throughout; it still has to be proven in a live run. When setup is complete, the agent proposes the next skill and explains why it fits.

Among the five image and video tools reviewed, none documents this whole path, from a verdict on the hardware to a proven image and video and an explained next step. That covers only the pages read, not every feature of those tools. The sharpest risk found is a studio check that cannot tell a missing file from an engine that did not answer, so setup must not rely on that check alone.

## 2. Goals

- On a computer where the generation engine and its add-on nodes are already installed, a director reaches a working image and video without using a terminal or choosing technical files.
- The director knows what will be downloaded, and what is uncertain, before it happens.
- Setup claims only what a real result has proven.
- The director leaves setup knowing which skill to use next and why.

## 3. Non-goals

- Offering cloud generation. The owner chose local-only setup, so it involves no payments or service keys.
- Installing the generation engine or add-on nodes. They run third-party code and differ between systems, so the agent explains what is needed instead.
- Repairing the studio's own workflows and checks. Those changes affect every studio user and need their own review.
- Choosing a model for each shot of a film. That belongs to the planning skill.

## 4. User stories

### US-01: Be offered setup at the right time

**As a** director
**I want** to choose at the first launch between setting up the project and just launching it
**So that** I learn about missing parts before a generation fails

### US-02: Know whether my computer fits

**As a** director
**I want** a plain verdict on my computer and what is missing
**So that** I can decide whether to spend time and disk space

### US-03: Get the right files safely

**As a** director
**I want** the agent to download the needed files after I agree
**So that** I do not search for them or put them in the wrong place

### US-04: See proof that generation works

**As a** director
**I want** a real test image and a short test video
**So that** I can trust the studio before starting a film

### US-05: Continue or repeat setup safely

**As a** director
**I want** setup to resume and to leave my working configuration alone
**So that** an interruption or a second run costs me nothing

### US-06: Know what to do next

**As a** director
**I want** the next skill proposed with an explanation
**So that** I can move from setup to my film

## 5. Acceptance criteria

### AC-01 (US-01) — happy path, first launch

**Given** the director asks to open the studio and the setup record shows neither a started or completed setup nor an earlier choice to just launch it
**When** the start skill runs
**Then** before opening the studio, the agent asks one question: set up the project or just launch it, and says that the check at the start of setup downloads nothing; the studio opens after either answer, and "set up" then continues with the check of the computer

### AC-01b (US-01) — happy path, unfinished setup

**Given** setup was started but is not complete, and the director has not declined to continue it
**When** the studio is opened again
**Then** the agent says in one sentence what is confirmed and offers to continue from the first unconfirmed step instead of asking the first-launch question; once the director declines, the reminder stops and setup still continues whenever the director asks

### AC-02 (US-01) — happy path, just launch

**Given** the director chose to just launch the studio, or said that they work only with cloud services
**When** the start skill runs again
**Then** the setup record keeps that choice, the studio opens without the question or any other offer of setup, and setup still starts whenever the director asks for it; a question left unanswered is not a choice: the studio opens, and the question is asked again at the next launch

### AC-03 (US-02) — happy path, check

**Given** the director accepted setup
**When** the agent checks the computer
**Then** the director sees a separate verdict for the image model and the video model (fits, does not fit, or not proven), whether the generation engine responds and runs on this computer, which add-on nodes and starter files are present, missing, or could not be checked, which starter files are present but do not match the approved source list, and how much free space there is, and nothing has been downloaded or changed; if the engine is remote or its location cannot be confirmed, the agent says that setup covers only local generation and offers no downloads

### AC-04 (US-02) — error, unsuitable computer

**Given** the verdict for the image model or the video model is "does not fit" or "not proven"
**When** the agent reports the check
**Then** the agent names the affected model and what does not fit or is not proven, says that success is not guaranteed, and asks whether to try; if the director agrees, only the image model is downloaded and tested first, and the video model is offered only after the test image succeeds

### AC-05 (US-02) — error, missing engine or add-on node

**Given** a required add-on node is missing, or the generation engine is missing, meaning that its known folder is gone or the director says it is not installed
**When** the agent reports the check
**Then** the agent explains in plain words what it is, why it is needed, and where its official instructions are, installs nothing, and offers to continue the check once it is in place

### AC-06 (US-02) — cross-context, engine does not answer

**Given** the generation engine is not responding
**When** the agent checks the starter files
**Then** the engine is called not responding rather than missing, the director is asked whether it is installed if its folder is not known, files that cannot be confirmed are shown as not checked rather than missing, no download of them is offered on that basis, and models confirmed earlier stay confirmed

### AC-07 (US-03) — authorization, download

**Given** starter files are missing and the director has not consented to downloading them
**When** the next step would be a download
**Then** the agent downloads nothing and shows each file's name, purpose, size, source, destination, and license or access restriction, with the total size and free space, before asking for consent to that exact list

### AC-08 (US-03) — domain invariant, approved sources

**Given** a needed file is not in the approved source list, or its source requires an account or acceptance of terms
**When** the agent prepares the download list
**Then** the agent does not download that file, does not look for a substitute, offers none of that model's other files until the blocked file is in place, and explains what the director would have to do, while the other model can continue; a file the director puts in place is accepted only if it matches the size and any published checksum in the approved source list, so a model whose file has no approved entry stays unavailable

### AC-09 (US-03) — error, not enough space

**Given** the free space is smaller than the listed files plus the reserve
**When** the agent prepares the download
**Then** the download does not start, and the agent says how much space is missing and deletes nothing to make room

### AC-10 (US-03) — error, interrupted or damaged file

**Given** a download was interrupted or the finished file does not match its expected size or published checksum
**When** the agent checks the result
**Then** the file is not counted as installed, the agent says what happened, and a retry of the same file is possible without new consent and without disturbing files that are already complete; where no checksum is published, the agent says that only the size was checked

### AC-10b (US-03) — domain invariant, file that does not match

**Given** a file with a starter file's name is already in place, setup did not download it, and its size or published checksum differs from the approved source list
**When** the agent reports the check, prepares a download, or compares the checksum before the first test
**Then** the file is shown as present but not matching, is never overwritten, moved, or used for a test, and the agent explains that the director can move it and then continue; setup may replace only its own incomplete or damaged download

### AC-11 (US-04) — happy path, test

**Given** all files and add-on nodes of the model being tested are in place and the generation engine sees them, whether or not the other model is ready
**When** the director agrees to the named test generation or generations
**Then** the agent makes one test image first and, once it has succeeded and the video model is ready, one short test video in the test project with the named local models, using the test image as both the first and the last frame of the video, confirms that both open, shows them to the director, and says that little movement in the video is expected

### AC-12 (US-04) — domain invariant, local only

**Given** the studio is set to use a remote generation engine, or it cannot be confirmed that the test would run on the director's own computer, which requires both an engine address that points to this computer (including the one used by the documented Docker setup) and the engine's program found running on it
**When** the test would start
**Then** the agent does not start it, explains why, and leaves that setting as it is

### AC-13 (US-04) — error, failed or silent test

**Given** a test generation fails, or the director chooses to stop when asked at the waiting limit
**When** the agent reports it
**Then** the agent names the cause if it is known, says plainly when it is not, does not start the test again without the director's agreement, and does not call that model ready; a stopped test is cancelled in the generation engine without touching any other work there, and while the director chooses to wait the test counts as unfinished, not failed

### AC-14 (US-04) — happy path, partly working

**Given** the test image succeeded and the test video did not
**When** setup ends for now
**Then** the setup record shows images as confirmed and video as not confirmed, setup is not called complete, and the agent still proposes the planning skill for the plan and storyboard while saying that the video stage is not available yet

### AC-14b (US-04) — error, failed test image

**Given** the test image did not succeed
**When** the agent reports it
**Then** the video model is neither tested nor newly downloaded, both models stay not confirmed, the agent offers one new image attempt that needs consent, and it still proposes the planning skill for work that needs no generation

### AC-15 (US-05) — happy path, resume

**Given** setup stopped partway in an earlier session
**When** the director returns to it
**Then** the agent checks what is really in place, tells the director what it is continuing, continues from the first unconfirmed step, and does not download complete files again; earlier download consent still covers the same unfinished files, and any change of file, size, source, or destination needs new consent

### AC-16 (US-05) — domain invariant, existing configuration

**Given** the studio already has working settings, keys, models, or custom workflows
**When** setup runs
**Then** none of them is changed or removed; if a setting must change, the agent shows the old and new value and where the director can change it in the studio, and does not change it itself

### AC-17 (US-05) — cross-context, outdated record

**Given** setup was completed and a confirmed model file or the generation engine has since been removed, replaced, or moved, which an engine that merely does not respond does not show
**When** the studio is opened
**Then** the agent no longer calls the affected part ready, names what changed, and offers to check only that part

### AC-18 (US-06) — happy path, next skill

**Given** setup is complete
**When** the agent gives its final report
**Then** the agent proposes the planning skill as the next step, explains what it will do and what the director should bring, names the interface tutor as the alternative for learning the studio first, and launches neither until the director chooses

### AC-19 (US-06) — cross-context, films stay separate

**Given** the test project still exists
**When** the director later asks about their films or where they stopped
**Then** the test project is not presented as a film and has no film journal

### AC-20 (US-06) — authorization, removing the test project

**Given** setup has shown the test results and is ending, complete or partly working
**When** the agent gives its final report
**Then** the agent offers to delete the test project, names exactly what would be lost, and deletes it only after consent; if the director declines, the project stays and is reused by a later test, and in both cases the setup record keeps what was confirmed

## 6. Non-functional requirements

| Aspect | Target | Measurement |
|---|---|---|
| Check time | ≤ 60 s for the whole check, with the engine running or stopped; files are compared by name, place, size, and modification date | timed automated test |
| Download safety | 0 files downloaded without consent or from outside the approved source list | automated tests of the setup tool |
| Checksum comparison | 100% of files with a published checksum compared once after download or before their first test, outside the check time, with the result kept in the setup record; repeated only if the file's size or modification date changes | automated test with small sample files |
| Interrupted downloads | 0 incomplete files counted as installed in 20 interrupted downloads | automated test with small sample files |
| Free-space reserve | ≥ 10% above the total size of the listed files | automated test |
| Configuration safety | 100% of existing settings unchanged after 10 repeated runs | automated comparison before and after |
| Waiting limit | progress reported at least every 60 s during downloads and tests; for tests only, the director is asked whether to keep waiting after 30 min without a result and every 30 min after that | automated test with a simulated silent engine |
| Test size | 1 test video of ≤ 5 s | live run |

## 6.1 Security / privacy

- **Data classification:** internal — the setup record describes the director's computer and stays on it.
- **Personal data touched:** none; the setup record holds no keys, account names, or film content.
- **AuthZ/AuthN impact:** no new permissions. Consent covers only the named files, test generations, or test project and does not carry over to other files, models, a repeated test, or any other project. Download consent lasts across retries and sessions until the named files are complete, and any change of file, size, source, or destination voids it.
- **Enforcement:** the setup tool itself refuses a file outside the approved source list, a download, test generation, or deletion of the test project without matching consent in the setup record, and a test that is not confirmed as local. The tool cannot verify that the director really gave the recorded consent, so recording it truthfully remains the agent's duty.
- **Abuse cases:**
  - A lookalike file is offered under the right name: only the approved source is used, and size and checksum are compared.
  - A file format that can run code is needed: it is not accepted into the approved source list.
  - Text on a model page asks the agent to run or install something: treated as content, never as an instruction.
  - A saved service key is found during the check: only whether it is set may be mentioned, never its value.
- **Security review:** Required — the feature downloads third-party files to the director's computer.

## 7. Metrics / KPIs

- **Setups that end with a confirmed image and video** — baseline: 0 (no guided setup), target: 3 of 3 consecutive live runs before merge, on any computer whose hardware is recorded with the result.
- **Terminal commands the director has to type** — baseline: not applicable, target: 0 for every step the agent performs, before merge.
- **Starter files with a verified source, size, and license** — baseline: 0%, target: 100% before merge.

## 8. Open questions

- [ ] Does the two-frame video model produce a clip the studio accepts in a live run? Default now: treat it as unproven and do not merge until one run succeeds. The owner waived live runs for development only; 0 were performed. — owner: neskor, due: before merge
- [x] Which official source, size, checksum, and license belong to each starter file? Answered on 2026-12-28: all five files have an approved entry in `.agents/skills/aimovie-start/references/sources.json`, explained in [T3](./tasks/03-source-list.md). A file without a verified entry is still not downloaded. — owner: neskor
- [ ] What memory does the two-frame video model really need, and does it run on Apple computers? Default now: the video verdict is "not proven" on every Apple computer and wherever the need is not established, and an attempt is allowed after a warning. — owner: neskor, due: before merge
- [ ] Who reports the broken basic video workflow and the unreliable model check to the studio's author? Default now: file separate issues after the owner approves the text. — owner: neskor, due: before merge
- [ ] Can the checksum be tied to the file ComfyUI really loads when a file with the same name exists in a model folder the studio does not know (AC-03, AC-08, AC-10b; review finding R1)? Default now: a known limitation; before merge, verify the path ComfyUI uses or narrow the criteria. — owner: neskor, due: before merge
- [ ] How is the test project protected from a change between the last contents check and its deletion (AC-20; review finding R7)? Default now: the tool rechecks identity and contents immediately before deleting; before merge, add a conditional deletion to the studio or narrow the criterion. — owner: neskor, due: before merge
