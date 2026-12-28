---
status: draft
feature_size: "S"
updated_at: "2026-12-28"
---

# UX flows — aimovie-first-setup

> **Glossary:** [CONTEXT](./CONTEXT.md) · **Source:** [spec](./spec.md) §4 and §5

## Platform decisions

- **Posture:** conversation-first. Setup happens in the chat with the agent; the studio is open in a browser on the same computer. `docs/design-system.md` does not exist, so this was chosen for the feature, not taken from a project rule.
- **What counts as a screen:** a chat message that the director reads and answers has an `SCR` id, just like a page. Rows marked "studio" are pages the studio already has; this feature adds none.
- **One question at a time:** each message that needs a decision asks for that decision only. Consent to a download, to a test, and to a deletion are three separate questions.
- **A "no" to one step pauses setup:** it is not a refusal of setup as a whole. The next opening offers to continue, and a "no" to that offer stops the reminder (AC-01b).
- **No dead ends:** every stop names what is confirmed so far and how to continue. The studio stays usable throughout.
- **Out of scope:** none. All six user stories reach the director through the chat.

**Input for `design`** (facts that affect the architecture, not decisions):

- The settings panel opens only inside a project and says that engine settings need a restart of the studio's server part. A director without any project cannot reach it.
- The test project is an ordinary studio project, so the studio's own project list will show it. Its name has to make clear that it is a test.
- Whether the chat can show an image or play a video depends on the chat application, so SCR-07 also links to SCR-09.
- After a "no", the setup record has to distinguish a paused step from the choice to just launch, a refusal of continuation, or a refusal to check a changed part.

## Screen inventory

| ID | Screen | Purpose | Entry | Exit |
|---|---|---|---|---|
| SCR-01 | Studio-ready message (chat) | Says that the studio is open and, when it applies, offers to continue setup or to check a changed part | The studio is opened, directly or after SCR-12 | SCR-02, or ordinary work in the studio |
| SCR-12 | First-launch question (chat) | Asks whether to set up the project or just launch it, before the studio opens | The start skill runs with no setup started and no earlier choice | SCR-01 |
| SCR-02 | Check report (chat) | Shows the verdict per model and the state of the engine, add-on nodes, files, and free space; explains anything that blocks a model | SCR-01, SCR-10, or the director asks for setup or a repeated check | SCR-03, SCR-04, SCR-05, SCR-08, SCR-10, a repeated check, or a pause |
| SCR-03 | Download list (chat) | Shows exactly what would be downloaded and asks for consent, or explains why a file cannot be offered or does not fit on the disk | SCR-02, SCR-05 when a file does not match, or SCR-07 when the video files come later | SCR-04, a new list, or a pause |
| SCR-04 | Download progress and result (chat) | Reports progress, interruptions, and what was verified | SCR-03, or a resumed setup | SCR-05, a retry, or a pause |
| SCR-05 | Test consent (chat) | Names the test generations and the local models and asks to start, or explains why a test cannot start | SCR-02, SCR-04, or SCR-07 before the video test | SCR-06, SCR-03 when a file does not match, or a pause |
| SCR-06 | Test progress (chat) | Reports progress and asks at the waiting limit whether to keep waiting | SCR-05, or a new attempt from SCR-07 | SCR-07 |
| SCR-07 | Test result (chat) | Shows the test image or video, or says why it failed | SCR-06 | SCR-03, SCR-05, SCR-06, SCR-08, or SCR-09 |
| SCR-08 | Final report (chat) | Says what is confirmed, offers to delete the test project, and proposes the next skill | SCR-07, or SCR-02 when nothing is left to confirm | The skill the director chooses, or ordinary work in the studio |
| SCR-09 | Test project (studio, existing page) | Lets the director see the test image and video where future work will appear | SCR-07 | Back to the chat |
| SCR-10 | Settings panel (studio, existing; opens from the gear icon inside a project) | The place where the director changes a setting that setup must not change itself | SCR-02 | SCR-02 |
| SCR-11 | Answer about the director's films (chat, existing) | Lists the director's films and where they stopped, without the test project | The director asks about their films | Ordinary work on a film |

## Flows

### Flow: US-01 — Be offered setup at the right time

```mermaid
flowchart TD
    open(["Director asks to open the studio"]) --> record{"What does the setup record show?"}
    record -->|"nothing started, no earlier choice"| ask["SCR-12 Set up the project, or just launch it?"]
    ask -->|"set up"| setup["SCR-01 Studio ready, setup begins"]
    ask -->|"just launch, or cloud services only"| chosen["The choice is kept in the setup record"]
    ask -->|"does not answer"| silent["Nothing is recorded"]
    setup --> check["SCR-02 Check report: see flow US-02"]
    chosen --> plain["SCR-01 Studio ready, no offer"]
    silent --> plain
    silent -.->|"next launch"| open
    record -->|"just launch was chosen earlier"| plain
    record -->|"complete, nothing changed"| plain
    record -->|"complete, but a part was removed, replaced, or moved"| changed["SCR-01 Studio ready, with the changed part named: see flow US-05"]
    record -->|"started, not complete, continuation declined"| plain
    record -->|"started, not complete, not declined"| resume["SCR-01 Studio ready, with what is confirmed and an offer to continue"]
    resume -->|"agrees to continue"| back["SCR-02 Check report: see flow US-05"]
    resume -->|"declines"| refused["Refusal is kept in the setup record"]
    resume -->|"does not answer, the offer returns at the next launch"| work
    refused --> work(["Director works in the studio"])
    plain --> work
    work -->|"asks for setup at any time"| check
```

When the director asks to open the studio, the agent looks at the setup record. At the first launch it asks one question before opening the studio: set up the project, or just launch it. It adds that the check downloads nothing. The studio opens either way. "Set up" continues with the check. "Just launch" is remembered, and setup is not offered again until the director asks for it. The same applies to a director who works only with cloud services. Silence is not a choice: the studio opens, and the question returns at the next launch.

If setup was started but not finished, the question is not asked. The ready message says what is confirmed and offers to continue; declining is remembered and stops the reminder, and silence is not a refusal. If setup is complete and nothing changed, there is no offer. If a confirmed part has changed since, the message names it, and flow US-05 takes over. The director can ask for setup at any time.

### Flow: US-02 — Know whether my computer fits

```mermaid
flowchart TD
    start(["Director accepts setup"]) --> run["SCR-02 Check in progress, nothing is downloaded or changed"]
    run --> address{"Does the engine address point to this computer?"}
    address -->|"no, or it cannot be confirmed"| remote["SCR-02 Setup covers only local generation, no downloads offered"]
    address -->|"yes"| responds{"Does the engine respond?"}
    responds -->|"yes, but its program is not found here"| remote
    responds -->|"no"| folder{"Is the engine folder known?"}
    folder -->|"known and in place"| silent["SCR-02 Engine is not responding, unconfirmed files are shown as not checked"]
    folder -->|"known, but gone"| missing["SCR-02 Engine is missing: what it is, why it is needed, official instructions"]
    folder -->|"not known"| ask["SCR-02 Question: is the engine installed?"]
    ask -->|"yes"| silent
    ask -->|"no"| missing
    silent -->|"director asks to check again"| run
    missing -->|"director says it is in place"| run
    responds -->|"yes, and its program runs here"| report["SCR-02 Check report: a verdict per model, engine, add-on nodes, files, free space"]
    report --> blocked{"Is a model blocked?"}
    blocked -->|"add-on node missing"| node["SCR-02 Add-on node: what it is, why it is needed, official instructions"]
    blocked -->|"file present but not matching"| mismatch["SCR-02 File does not match and stays untouched, the director can move it"]
    node -->|"director says it is in place"| run
    mismatch -->|"director has moved it"| run
    node -->|"the other model can continue"| verdict{"Do the verdicts say that both models fit?"}
    mismatch -->|"the other model can continue"| verdict
    blocked -->|"no"| verdict
    verdict -->|"yes"| files{"Are all files in place?"}
    verdict -->|"a model does not fit or is not proven"| risk["SCR-02 Affected model and reason, success not guaranteed, try anyway?"]
    risk -->|"agrees"| imageonly["Only the image model goes first, video is offered after the test image succeeds"]
    risk -->|"declines"| pause(["Setup pauses, the setup record keeps what is confirmed"])
    imageonly --> files
    files -->|"no"| list["SCR-03 Download list: see flow US-03"]
    files -->|"yes"| test["SCR-05 Test consent: see flow US-04"]
    remote --> pause
```

The agent checks the computer without downloading or changing anything. If the engine is remote, or cannot be confirmed as running on this computer, the agent explains that setup covers only local generation and offers no downloads. If a local engine does not respond, the agent does not call it missing: files it cannot confirm are "not checked", no download is offered on that basis, and earlier confirmations stay. The engine counts as missing only when its known folder is gone or the director says it is not installed; then the agent explains what it is and where the official instructions are.

Otherwise the director gets the report: a separate verdict for the image and video models, the engine, the add-on nodes, the files, and the free space. A missing add-on node or a file that does not match is explained and left to the director, the check can then be repeated, and the other model can continue meanwhile. If a model does not fit or is not proven, the agent names it and the reason, and asks whether to try. Agreeing commits only to the image model; video is a separate offer after the test image succeeds. Declining pauses setup. After that, the director goes to the download list if files are missing, or straight to the test if everything is in place.

### Flow: US-03 — Get the right files safely

```mermaid
flowchart TD
    start(["Starter files are missing after the check"]) --> prepare["Agent prepares the download list from the approved source list"]
    late(["Test image succeeded, video files are missing"]) --> prepare
    prepare --> state{"Can every file of the model be offered?"}
    state -->|"no approved entry, or an account or terms are required"| blocked["SCR-03 Blocked file: what the director would have to do, no substitute, none of this model's files offered"]
    state -->|"a file with this name is in place but does not match"| mismatch["SCR-03 File stays untouched, the director can move it"]
    state -->|"yes"| space{"Is there room for the files plus the reserve?"}
    blocked -->|"the other model can continue"| space
    mismatch -->|"the other model can continue"| space
    blocked -->|"director puts the file in place"| match{"Does it match the approved entry?"}
    match -->|"yes"| prepare
    match -->|"no, or there is no approved entry"| unavailable["SCR-03 This model stays unavailable, with the reason"]
    mismatch -->|"director has moved it"| prepare
    unavailable --> pause(["Setup pauses, the setup record keeps what is confirmed"])
    space -->|"no"| full["SCR-03 How much space is missing, nothing is deleted"]
    full -->|"director has freed space"| prepare
    full -->|"not now"| pause
    space -->|"yes"| list["SCR-03 Each file: name, purpose, size, source, destination, license; total size and free space"]
    list --> consent{"Does the director agree to this exact list?"}
    consent -->|"no"| pause
    consent -->|"yes"| progress["SCR-04 Download progress, reported at least every 60 seconds"]
    progress --> result{"Is every file complete and correct?"}
    result -->|"interrupted or damaged"| failed["SCR-04 What happened, the file is not counted as installed, complete files are kept"]
    failed -->|"retry, no new consent needed"| progress
    failed -->|"not now"| pause
    result -->|"yes"| done["SCR-04 Files in place, checksum compared or only the size checked"]
    done --> test["SCR-05 Test consent: see flow US-04"]
```

The agent builds the download list only from the approved source list. If a file has no approved entry, or its source needs an account or acceptance of terms, the agent explains what the director would have to do, looks for no substitute, and offers none of that model's other files. The director can put the file in place; it is accepted only if it matches the approved entry, and without an entry the model stays unavailable. A file that is already there under the right name but does not match is left untouched, and the director can move it. In both cases the other model can continue.

If there is not enough room for the files plus the reserve, the agent says how much is missing, deletes nothing, and waits. Otherwise the director sees the full list with sizes, sources, destinations, licenses, the total, and the free space, and agrees to exactly that list. A "no" pauses setup with nothing downloaded. During the download, progress appears at least every 60 seconds. If a download is interrupted or a file is damaged, the agent says so, does not count the file, keeps the complete ones, and can retry without asking for consent again. When everything is in place, the agent says whether the checksum was compared or only the size, and moves on to the test. The same flow serves the video files later, when video was held back until the test image succeeded.

### Flow: US-04 — See proof that generation works

```mermaid
flowchart TD
    start(["Files and add-on nodes of a model are in place"]) --> ready{"Would the test run on this computer, with files that match?"}
    ready -->|"local run cannot be confirmed"| notlocal["SCR-05 Test does not start, the reason, the setting stays as it is"]
    ready -->|"a file does not match"| mismatch["SCR-03 File that does not match: see flow US-03"]
    ready -->|"yes"| consent["SCR-05 Named test or tests, local models, start?"]
    notlocal --> pause(["Setup pauses, the setup record keeps what is confirmed"])
    consent -->|"not now"| pause
    consent -->|"agrees, image not proven yet"| image["SCR-06 Test image in progress, reported at least every 60 seconds"]
    consent -->|"agrees, image already proven"| video["SCR-06 Test video in progress, reported at least every 60 seconds"]
    image -->|"30 minutes without a result"| waitimage["SCR-06 Keep waiting?"]
    waitimage -->|"keep waiting"| image
    waitimage -->|"stop, only this test is cancelled"| imagefail
    image -->|"fails"| imagefail["SCR-07 Test image failed: the cause, or that it is unknown; both models not confirmed"]
    imagefail -->|"director agrees to one new attempt"| image
    imagefail -->|"no new attempt"| report["SCR-08 Final report: see flow US-06"]
    image -->|"succeeds and opens"| imageok["SCR-07 Test image shown, images confirmed"]
    imageok --> next{"What is the state of the video model?"}
    next -->|"ready, and its test is already agreed"| video
    next -->|"ready, but not agreed yet"| consent
    next -->|"files missing"| list["SCR-03 Download list: see flow US-03"]
    next -->|"blocked, or the director does not want to try it"| report
    video -->|"30 minutes without a result"| waitvideo["SCR-06 Keep waiting?"]
    waitvideo -->|"keep waiting"| video
    waitvideo -->|"stop, only this test is cancelled"| videofail
    video -->|"fails"| videofail["SCR-07 Test video failed: the cause, or that it is unknown; images stay confirmed"]
    videofail -->|"director agrees to a new attempt"| video
    videofail -->|"no new attempt"| report
    video -->|"succeeds and opens"| videook["SCR-07 Test video shown, little movement is expected"]
    videook --> report
    imageok -.->|"opens the link"| studio["SCR-09 Test project in the studio"]
    videook -.->|"opens the link"| studio
```

Before a test, the agent makes sure that it would run on the director's own computer and that the files match the approved source list. If a local run cannot be confirmed, the test does not start, the agent explains why, and the setting stays as it is. A file that does not match leads back to flow US-03. Otherwise the agent names the test or tests and the local models, and asks for agreement. "Not now" pauses setup.

The test image always comes first. The agent reports progress at least every 60 seconds, and after 30 minutes without a result, and every 30 minutes after that, asks whether to keep waiting. Waiting means the test is unfinished, not failed; stopping cancels only this test. If the image fails, the agent names the cause or says that it is unknown, both models stay not confirmed, the video model is neither tested nor newly downloaded, and one new attempt is offered, which needs agreement.

When the image succeeds and opens, the director sees it. If the video model is ready and its test was already agreed, the video test starts, using the test image as its first and last frame. If it was not agreed yet, the agent asks. If its files are missing, the agent shows the download list. If it is blocked or the director does not want to try it, setup goes to the final report. The video test follows the same waiting and failure rules, and a failed video leaves images confirmed. A successful video is shown with a note that little movement is expected. From either result the director can open the test project in the studio.

### Flow: US-05 — Continue or repeat setup safely

```mermaid
flowchart TD
    unfinished(["Director agrees to continue unfinished setup"]) --> recheck["SCR-02 What is really in place, and what setup is continuing"]
    repeat(["Director asks for setup again after it was completed"]) --> recheck
    opened(["Studio opened after completed setup"]) --> change{"Was a confirmed file or the engine removed, replaced, or moved?"}
    change -->|"no, or the engine merely does not respond"| plain["SCR-01 Studio ready, confirmed parts stay confirmed"]
    change -->|"yes"| changed["SCR-01 What changed, that part is no longer called ready, check only that part?"]
    changed -->|"agrees"| part["SCR-02 Check of the changed part only"]
    changed -->|"declines"| notready["The part stays not confirmed, the reminder stops"]
    notready --> work(["Director works in the studio"])
    plain --> work
    recheck --> setting{"Must a studio setting change first?"}
    part --> setting
    setting -->|"yes"| show["SCR-02 Old value, new value, and where to change it; the agent does not change it"]
    show -->|"director opens the settings"| settings["SCR-10 Settings panel, inside an open project"]
    settings -->|"director says it is saved"| restart["Agent warns of a short pause and restarts the studio's server part"]
    restart --> recheck
    show -->|"director leaves it as it is"| pause(["Setup pauses, the setup record keeps what is confirmed"])
    setting -->|"no"| step{"What is the first unconfirmed step?"}
    step -->|"engine, add-on node, or file needs attention"| blocked["SCR-02 Check report: see flow US-02"]
    step -->|"files unfinished, the agreed list is unchanged"| download["SCR-04 Download continues without new consent, complete files are kept"]
    step -->|"no consent yet, or a file, size, source, or destination changed"| list["SCR-03 Download list, new consent: see flow US-03"]
    step -->|"files in place, test not proven"| test["SCR-05 Test consent: see flow US-04"]
    step -->|"nothing left to confirm"| report["SCR-08 Final report: see flow US-06"]
```

When the director continues unfinished setup, the agent first checks what is really in place, says what it is continuing, and goes to the first unconfirmed step. If a download was interrupted and the agreed list has not changed, it continues without asking again, and complete files are not downloaded twice. If consent was never given, or a file, size, source, or destination changed, the director sees the new list and agrees anew. If the files are there but not proven, the agent asks to start the test. If the engine, an add-on node, or a file needs attention, flow US-02 explains it. Asking for setup again after it was completed runs the same check, and if nothing is left to confirm it goes straight to the final report.

When the studio opens after completed setup and a confirmed file or the engine was removed, replaced, or moved, the message names what changed, stops calling that part ready, and offers to check only that part. If the director declines, the part stays not confirmed and the reminder stops. An engine that merely does not respond is not a change.

Existing settings, keys, models, and custom workflows are never changed or removed. If a setting must change, the agent shows the old value, the new value, and where to change it in the studio. The settings panel opens only inside a project, so the agent also says which project to open. After the director saves the change, the agent warns that the studio will pause briefly, restarts the studio's server part, and checks again: the panel itself says that engine settings apply only after a restart. If the director leaves the setting alone, setup pauses.

### Flow: US-06 — Know what to do next

```mermaid
flowchart TD
    start(["Testing has ended for now, or a repeated check found nothing left to confirm"]) --> confirmed{"What is confirmed?"}
    confirmed -->|"image and video"| full["SCR-08 Setup is complete"]
    confirmed -->|"image only"| partly["SCR-08 Images confirmed, video not confirmed, setup is not complete"]
    confirmed -->|"nothing, the test image failed"| none["SCR-08 Both models not confirmed, setup is not complete"]
    full --> exists{"Does the test project still hold results?"}
    partly --> exists
    exists -->|"yes"| remove["SCR-08 Delete the test project? Exactly what would be lost"]
    exists -->|"no"| propose
    remove -->|"agrees"| deleted["Test project is deleted, the setup record keeps what was confirmed"]
    remove -->|"declines"| kept["Test project stays for a later test, the setup record keeps what was confirmed"]
    deleted --> propose["SCR-08 Next step: the planning skill, what it does, what to bring, and what is not available yet; the interface tutor as the alternative"]
    kept --> propose
    none --> propose
    propose -->|"chooses planning"| plan(["Planning skill starts"])
    propose -->|"chooses the tutor"| tutor(["Interface tutor starts"])
    propose -->|"chooses nothing"| work(["Director works in the studio, no skill is launched"])
    work -->|"later asks about their films"| films["SCR-11 The director's films only, the test project is not listed as a film"]
```

When testing ends, the final report says exactly what is confirmed. With an image and a video, setup is complete. With only an image, the report says that images work, video is not confirmed, and setup is not complete. If the test image failed, both models stay not confirmed.

If the test project holds results, the agent offers to delete it and names exactly what would be lost. It is deleted only after agreement; otherwise it stays and a later test reuses it. The setup record keeps what was confirmed either way. Then the agent proposes the planning skill, explains what it will do and what the director should bring, and names the interface tutor as the alternative. If video is not confirmed, the agent says that the video stage is not available yet; if nothing is confirmed, planning is proposed for work that needs no generation. No skill starts until the director chooses one, and choosing nothing is fine.

When the director later asks about their films or where they stopped, the test project is not presented as a film.

## AC coverage

| AC | Shown by | Notes |
|---|---|---|
| AC-01 | US-01 → first-launch question in SCR-12 | Asked before the studio opens; says that the check downloads nothing |
| AC-01b | US-01 → offer to continue in SCR-01 | A "no" to this offer stops the reminder |
| AC-02 | US-01 → "just launch", unanswered, and "asks at any time" branches | The choice is remembered; silence is not a choice |
| AC-03 | US-02 → SCR-02 check report; "local only" branch | The 60-second limit is an NFR, not a branch |
| AC-04 | US-02 → "try anyway?" branch | Agreement covers the image model only |
| AC-05 | US-02 → missing engine and missing add-on node branches | Nothing is installed |
| AC-06 | US-02 → "engine is not responding" branch and the "is it installed?" question | Files are not checked, not missing |
| AC-07 | US-03 → SCR-03 list and consent | Consent to the exact list |
| AC-08 | US-03 → blocked file, match check, and "stays unavailable" branches | The other model can continue |
| AC-09 | US-03 → "not enough room" branch | Nothing is deleted |
| AC-10 | US-03 → "interrupted or damaged" branch and SCR-04 completion | Retry without new consent |
| AC-10b | US-02 and US-03 → "does not match" branches; US-04 → match check before a test | The file is never touched |
| AC-11 | US-04 → SCR-05, SCR-06, SCR-07 happy path | Image first, then video |
| AC-12 | US-04 → "local run cannot be confirmed" branch | The setting stays as it is |
| AC-13 | US-04 → "keep waiting?" and failure branches | A new attempt needs agreement |
| AC-14 | US-04 → failed video; US-06 → "image only" branch | Planning is still proposed |
| AC-14b | US-04 → failed image; US-06 → "nothing confirmed" branch | Video is neither tested nor downloaded |
| AC-15 | US-05 → SCR-02 recheck and "first unconfirmed step" branches | A changed list needs new consent |
| AC-16 | US-05 → "must a studio setting change?" branch, SCR-10 | The director makes the change |
| AC-17 | US-05 → "removed, replaced, or moved" branch | An engine that does not respond is not a change |
| AC-18 | US-06 → SCR-08 next step | Nothing is launched without a choice |
| AC-19 | US-06 → SCR-11 | The missing film journal has no screen; a test checks it |
| AC-20 | US-06 → SCR-08 deletion question | The setup record is kept either way |
