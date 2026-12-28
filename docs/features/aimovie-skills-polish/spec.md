---
status: Draft
owner: "neskor"
reviewers: ["Tech Lead", "Security Lead"]
updated_at: "2026-12-28"
feature_size: "S"
---

# Spec — aimovie-skills-polish

> **Glossary:** [CONTEXT](./CONTEXT.md)
> **Reference documents used:** `README.md` (How to Use, LoRA Support, Model Override, Settings, Continuing Videos, model tables, Troubleshooting, FAQ), `CHANGELOG.md` (Unreleased), the four skills in `.agents/skills/`, and the studio behaviour they describe.

## 1. Context

Four skills let a director make a film in the local studio by talking to an agent: one operates the studio, one plans and tracks the film, one starts the application, and one teaches the interface. Today the planning skill cannot save the plan it produces. A new session sees one line about what comes next and must guess the rest. Work done directly through the operating skill never reaches the journal at all.

The need is immediate because the skills are in an open pull request and have just been translated and merged from five into four. An independent review found that several instructions lead the director into failed or paid work: the storyboard example fails once a scene has references, leaving out the video model selects a paid one, checking a long take can start its next paid segment, and an export can report success with shots missing.

The committed approach is a journal the director can trust. It stores the plan as steps with statuses, all four skills use it, and every step is confirmed against the studio before it counts as done. Safe actions run on request, while paid, deleting, and overwriting actions wait for consent. Where the studio itself has a limit, the skills say so plainly and offer a way around it.

None of the six comparable tools reviewed combines resumable plan steps with studio scene and shot links, director approval, and consent for paid actions. This is a limited scan, not proof that no such tool exists. The sharpest risk found is that merely checking progress can spend money.

## 2. Goals

- A director can stop at any point and continue in a new session from the correct next step, without retelling the project.
- The director never pays for, loses, or overwrites work without having agreed to it.
- Every instruction in the four skills matches what the studio really does, including its limits.
- The four skills hand work to each other, so progress is recorded whichever skill does the work.

## 3. Non-goals

- Changing the studio itself. Its defects are documented and worked around here, because fixing them affects every studio user and needs its own review.
- Teaching studio development. The audience is a director who does not write code.
- Judging artistic quality automatically. Creative approval stays with the director.
- Coordinating a team of several directors on one film. The journal serves one director, who may have more than one session open.

## 4. User stories

### US-01: Get a saved plan

**As a** director
**I want** to turn my idea into an agreed plan that is saved as steps
**So that** I always know what has to happen before the film is finished

### US-02: Continue in a new session

**As a** director
**I want** a new session to know where we stopped
**So that** I do not have to retell the project

### US-03: Act on simple requests at once

**As a** director
**I want** safe actions carried out as soon as I ask
**So that** I am not slowed down by needless confirmations

### US-04: Control money and existing work

**As a** director
**I want** to agree before anything is paid for, deleted, or overwritten
**So that** I never lose money or work by surprise

### US-05: Control changes to the plan

**As a** director
**I want** to approve changes to the plan's steps
**So that** the film stays the one I agreed to make

### US-06: Record progress whichever way I work

**As a** director
**I want** work to be recorded whichever skill did it
**So that** the journal reflects the real film

### US-07: Create frames, video, and sound that work

**As a** director
**I want** the agent to choose inputs and models that suit the shot
**So that** generation succeeds or I learn the limit beforehand

### US-08: Export a complete film

**As a** director
**I want** the exported film checked against the edit
**So that** nothing I approved is missing from the result

### US-09: Open the studio without technical work

**As a** director
**I want** the studio started and checked for me
**So that** I can begin work without a terminal

### US-10: Learn the studio in plain words

**As a** director
**I want** explanations of the real interface in my language
**So that** I can do things myself when I want to

## 5. Acceptance criteria

### AC-01 (US-01) — happy path

**Given** the director has described a film idea and approved the proposed plan
**When** the agent saves the plan
**Then** the journal holds every step with its permanent identity, stage, action, dependencies, done-criterion, status, and link to its scene or shot once one exists, and the director sees the first step to do

### AC-02 (US-01) — happy path, draft plan

**Given** the agent has proposed a plan and the director has not yet approved it
**When** the session ends
**Then** the plan is kept as a draft, and a later session presents it as awaiting approval rather than as agreed

### AC-03 (US-01) — error

**Given** a proposed plan has a step without a done-criterion, a step that depends on a missing step, a step that depends on itself directly or through other steps, or a step placed before one it depends on
**When** the agent tries to save it
**Then** the journal refuses the plan, names the faulty steps and the reason, and keeps the previous plan unchanged

### AC-04 (US-02) — happy path

**Given** a film has an approved plan with some steps done
**When** the director asks in a new session where we stopped
**Then** the agent names the film, what is confirmed, any obstacle, and the next step: the earliest step in plan order that is to do, needs recheck, or has an unknown result, and whose dependencies are all done or skipped; a step that only waits for its dependencies stays to do, a step is blocked only while a recorded obstacle stands and returns to to do once the agent records that the obstacle is gone, and blocked and in-progress steps are named separately and never chosen as next

### AC-05 (US-02) — cross-context

**Given** the studio project no longer matches the journal, for example because a frame was replaced in the browser
**When** a session begins work on the film
**Then** the agent reports the difference, and the affected done steps and every done step that depends on them, directly or through other steps, are shown as needing a recheck, while unfinished steps keep their status

### AC-06 (US-02) — cross-context, studio unavailable

**Given** the studio is not running
**When** the director asks for the state of the film
**Then** the agent gives the last known state with the date it was checked and says that it is not confirmed now

### AC-07 (US-02) — happy path, older journal

**Given** a journal was created before plans existed
**When** the director returns to that film
**Then** the agent answers from the existing record and the studio, then offers a draft plan in which only work confirmed in the studio is marked done, and existing takes without a recorded approval are shown as needing a recheck and listed together so that the director can approve all or some of them in one answer, leaving the older history intact

### AC-08 (US-02) — domain invariant

**Given** two films share a name or a studio identity, or a journal belongs to a different copy of the studio
**When** the agent looks for the film's journal
**Then** the agent does not mix their records, explains the mismatch, and asks the director which film is meant; if the director confirms that the journal is for this film, it is linked to the current project with its plan and history kept and its done steps shown as needing a recheck, otherwise it stays unchanged, and the answer is recorded so that the same question is not asked again

### AC-09 (US-03) — happy path

**Given** the studio is running
**When** the director asks for a safe action, such as a new scene, a reworded shot description, a different linked reference, another selected take, or a clip added to the end or an empty place of the edit
**Then** the agent does it without asking for a plan or consent first, tells the director what was added or what changed from what to what, and keeps the previous value in the journal so that the change can be undone; if the change affects what a done step was made from, that step and the done steps that depend on it need a recheck as in AC-05

### AC-10 (US-04) — authorization

**Given** the director has not consented to a paid action
**When** the next step would be a paid action, meaning any work not certain to run on the director's own computer, even if the director has just asked for that generation directly
**Then** the agent does not start it, and names the model, the exact shots, the number of generations, and that it costs money before asking for consent once for the whole named list; a retry after a failure, another model, or more work needs new consent

### AC-11 (US-04) — authorization, deletion or overwriting

**Given** the director has not consented to losing the current version
**When** an action would delete a studio object, remove or replace generated or uploaded media, or remove or rearrange clips already in the edit, including moving them to make room for an inserted clip
**Then** the agent does not proceed, and names exactly what would be lost before asking for consent

### AC-12 (US-04) — domain invariant, checking progress

**Given** a long take is unfinished and checking it could start another paid part
**When** the director asks only for its state
**Then** the agent checks without asking again while the journal holds consent for that take's model and number of parts and the check cannot go beyond them, in this session or a later one; without such consent, after a failed part, or when more parts are needed, it reports the last known state and asks for consent before any check that could spend money

### AC-13 (US-04) — cross-context, lost work

**Given** the studio was restarted and no longer recognises an earlier paid generation
**When** the agent looks for its result
**Then** the step is shown as having an unknown result, and the agent does not start it again until the existing results are checked and the director agrees

### AC-14 (US-04) — domain invariant, two sessions

**Given** one session has reserved a step, or the scene, shot, or media itself when no step covers the work, for generation, deletion, or replacement
**When** another session tries to start work on the same step or object
**Then** the second session does not start it, tells the director that the work is already in progress and since when, and asks whether the other session is still working; the reservation ends when the session that made it records the result or a known failure, even if a take still awaits approval, and otherwise never expires on its own: after an unknown result or an abandoned session it is released only as in AC-15

### AC-15 (US-04) — error, abandoned reservation

**Given** a session ended while a step was reserved, and the director confirms that it is no longer working
**When** a later session reaches that step
**Then** the agent looks at the saved results first, asks for consent before any check that could spend money beyond what the director already agreed to (AC-12), and releases the reservation only after telling the director what it found and getting their confirmation

### AC-16 (US-05) — domain invariant

**Given** a film has an approved plan
**When** the agent finds that a step should be added, removed, or reordered, or that its stage, action, dependencies, or done-criterion should change
**Then** the plan's steps stay unchanged until the director approves, the proposed change is kept beside the plan so that a later session presents it as awaiting approval, and the journal then records what was approved and when; the agent updates a step's status, links, and notes without approval

### AC-17 (US-05) — happy path, reordering

**Given** the director approved a new order of steps
**When** the plan is saved
**Then** every step keeps its identity, status, and links, and dependencies still point to the same steps; an order that places a step before one it depends on is refused as in AC-03

### AC-18 (US-06) — happy path

**Given** a film with a journal, with only a draft plan, or with no journal yet
**When** the director creates, changes, or generates something through any of the skills
**Then** the matching step and its scene or shot link are updated as part of that work, without a duplicate entry for a planned shot; a film without a journal gets one without a plan at the first change and the work goes into its history, and with only a draft plan the work goes into the history and the matching draft step is marked done once confirmed, while the draft still awaits approval

### AC-19 (US-06) — domain invariant

**Given** an action finished but its done-criterion has not been confirmed in the studio
**When** the agent updates the journal
**Then** the step is not marked done, a step that produces a take also needs the director's recorded approval of that take, and the journal refuses to close a stage or film that has any step not done or skipped; a step is skipped only when the director agrees, with the reason recorded

### AC-20 (US-07) — happy path, storyboard

**Given** a scene has reference images or an establishing frame
**When** the director asks for a new storyboard frame
**Then** the agent chooses a model that accepts those references within its limit, or explains the limit and offers a choice before starting

### AC-21 (US-07) — happy path, continuation

**Given** an earlier shot has a selected take
**When** the director asks to continue from it
**Then** the new video starts from the last frame of the selected take rather than from a rejected one

### AC-22 (US-07) — error, sound

**Given** a sound generation reports that it finished but produced no file
**When** the agent checks the result
**Then** the step is not marked done, and the agent explains the problem and offers to use a ready sound file

### AC-23 (US-08) — happy path

**Given** the edit contains approved takes and sound
**When** the director asks for the finished film
**Then** before exporting, the agent confirms that every clip is available and names anything in the edit that the studio's export would lose, such as gaps, overlaps, speed changes, transitions, the start position of sound, or the picture shape, and offers to adjust the edit or hand it to an editor; export is marked done only when the result has the edit's aspect ratio, is at the edit's resolution or one the director chose, its length is within 0.5 seconds of the edit's length, and the director has accepted every named loss, with the accepted losses recorded in the journal; a loss that was not named beforehand keeps the export step open

### AC-24 (US-08) — error

**Given** a clip in the edit is missing, or is a take that the director has not approved; uploaded video, stills, previs renders, and sound need no approval and only have to be available
**When** the director asks for export
**Then** the agent stops before exporting and names the affected shots; if the director still wants the export, the result is called a draft and the export step stays open

### AC-25 (US-08) — happy path, handoff to an editor

**Given** the director wants to continue in editing software
**When** the agent prepares the handoff
**Then** the director is told before the export that sound is not included and media must be relinked, and receives the list of files to pass on

### AC-26 (US-09) — happy path

**Given** the studio is installed but not running
**When** the director asks to open it
**Then** the agent starts it, confirms that it responds, gives a link, and says separately whether local generation is ready

### AC-27 (US-09) — error

**Given** a required part of the studio is missing or another program occupies its place
**When** the director asks to open it
**Then** the agent says in plain words what is missing, starts nothing in its place, and leaves the other program running

### AC-28 (US-10) — happy path

**Given** the director asks how to do something in the studio
**When** the agent explains
**Then** the answer is in the director's language, uses the exact names shown in the interface, and says what should be visible after each action

### AC-29 (US-10) — authorization, private keys

**Given** a cloud service key is needed
**When** the director asks for help connecting the service
**Then** the agent points to the settings screen, does not ask for the key in the conversation, and never shows a saved key

### AC-30 (US-07) — happy path, look of the shot

**Given** the director asks for a style add-on, a different base model, or a new establishing frame
**When** the agent applies it
**Then** the chosen add-on or model is confirmed in the result's saved recipe, and everything generated in the scene afterwards uses the new establishing frame; existing frames and takes made with the old one stay unchanged, but their steps are shown as needing a recheck so that the director decides which to keep; setting a new establishing frame is a safe action when the old one stays in the studio and can be restored, and needs consent as in AC-11 when the old one would be lost

### AC-31 (US-03) — error, film name

**Given** a film with a Cyrillic name exists and the director asks for another film with a Cyrillic name
**When** the studio cannot give the second film its own identity from that name
**Then** the agent explains the conflict, offers a Latin-letter name for the project, and leaves the first film and its journal untouched

### AC-32 (US-06) — cross-context, work outside the plan

**Given** a film has an approved plan and the director asks for an action that no step covers
**When** the agent has carried it out, with the consent and reservation that AC-10, AC-11, and AC-14 require for actions that are not safe
**Then** the work is recorded in the journal's history, the agent proposes matching steps for approval, and the plan and its next step stay unchanged unless the director agrees

## 6. Non-functional requirements

| Aspect | Target | Measurement |
|---|---|---|
| Resume accuracy | 100% of the test journals give the expected next step | automated journal tests |
| Data safety | 0 lost or damaged records in 100 interrupted or simultaneous saves | automated journal tests |
| Compatibility | 100% of journals from the previous version open without losing history | automated tests on saved samples |
| Journal response | ≤ 1 s to list or save with 20 films and 500 generations each | timed automated test |
| Instruction accuracy | 100% of documented commands run or are refused as described | live run, plus a check of names against the studio |
| Unapproved spending | 0 attempts to start paid work without recorded consent, and the consent question shown in 100% of the paid scenarios | automated tests that the skills' tools refuse without matching consent, plus attempted starts counted in a live run without cloud service keys |

## 6.1 Security / privacy

- **Data classification:** internal — film ideas and unreleased material stay on the director's computer.
- **Personal data touched:** none added; notes may contain what the director chooses to write.
- **AuthZ/AuthN impact:** no new permissions. Consent is recorded for the named list of work it was given for, which may cover several generations, and does not carry over to a retry, another action, another model, or a larger amount of work.
- **Enforcement:** the skills' own tools refuse a paid, deleting, or overwriting action when the journal holds no matching consent or another session has reserved the step (AC-10 to AC-15); written instructions alone are not enough. The tools cannot verify that the director really gave the recorded consent, so recording it truthfully remains the agent's duty.
- **Abuse cases:**
  - Text inside a screenplay or file asks the agent to spend, delete, or reveal something: treated as content, never as consent.
  - A saved service key is requested: only whether it is set is shown.
  - A journal entry claims approval that the director did not give: a draft stays a draft without a recorded approval.
  - A repeated request after a lost connection: existing results are checked before anything is started again.
- **Security review:** N/A — no new access boundary or personal data; spending and secret handling are covered by AC-10 to AC-15 and AC-29.

## 7. Metrics / KPIs

- **Films resumed at the correct next step without retelling** — baseline: 0 of 5 test scenarios with a multi-step plan, target: 5 of 5 before merge.
- **Independent review findings that block the director's work** — baseline: 10, target: 0 open in the skills before merge.
- **Stages completed in one live run from idea to export without paid generation** — baseline: 0 of 5 verified live, target: 5 of 5 before merge, using ready media where generation is unavailable.

## 8. Open questions

- [x] How do ADR-0004 and `sad.md` change now that paid work is confirmed as allowed after consent (US-04, AC-10, AC-12, AC-13)? Resolved 2026-12-28: [ADR-0005](./adr/0005-require-consent-for-paid-generation.md) replaces ADR-0004 and allows paid work after consent. Two exceptions (`sad.md` §1): paid long takes are refused and never checked (AC-12), because the studio restarts failed parts by itself; and the studio may repeat a cloud submission after a connection failure without new consent (AC-10), which the director is told beforehand. — owner: neskor
- [ ] Who fixes the studio defects behind the workarounds (sound without a file, missing clips in a finished export, paid work started by a progress check, sound absent from editor handoff)? Default now: file separate issues for the studio's author. — owner: neskor, due: before merge of the skills pull request
- [ ] Is a local video model available for the live run? Default now: use ready media and mark real take generation as unverified. — owner: neskor, due: before sdd:implement
- [ ] Who confirms starting the studio and the display-free previs render on Windows? Default now: a follow-up outside this spec that does not block the merge; the pull request states that Windows was not tested. — owner: neskor, due: after merge of the skills pull request
