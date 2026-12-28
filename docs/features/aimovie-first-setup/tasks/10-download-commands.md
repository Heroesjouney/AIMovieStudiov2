---
id: T10
title: "Offer, agree to, start, follow, and stop a download"
layer: "app"
deps: ["T7", "T9"]
blocks: ["T12"]
acs: ["AC-04", "AC-07", "AC-09", "AC-10", "AC-15"]
files_hint: [".agents/skills/aimovie-start/scripts/setup.cjs", "tests/skills/setup-download.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T10 — Offer, agree to, start, follow, and stop a download

## Place in the sequence

- **Blocked by:** T7 — Report on the computer with the check command, T9 — Download and verify files in a background process · **Blocks:** T12 — Offer a test and start it in the test project · **Wave:** 5, because it needs the results of T7, T9.
- **Lane:** shares `setup.cjs` with T4, T6, T7, T11, T12, T13, T14 — serialized with them.

## Why (user story)

> **As a** director
> **I want** the agent to download the needed files after I agree
> **So that** I do not search for them or put them in the wrong place
>
> — `spec.md §4, US-03, verbatim` · full text: [spec.md](../spec.md)

This task lets the agent show the exact list, record the agreement, and follow the download.

## Inlined context

> - No list is offered and no download starts unless a local run is confirmed and the engine answers. A download that is already running continues if the engine stops.
> - Consent covers a list of file, size, source, and destination. Any difference voids it. Retries and later sessions use the same consent until the files are complete.
> - Only one download process runs at a time. A process that died is recognised by its identity and start time, and the next `download` continues its partial file.
>
> — `sad.md §6, Rules behind downloads, abridged` · full text: [sad.md](../sad.md)

> | Aspect | Target | Measurement |
> |---|---|---|
> | Waiting limit | progress reported at least every 60 s during downloads and tests; for tests only, the director is asked whether to keep waiting after 30 min without a result and every 30 min after that | automated test with a simulated silent engine |
>
> — `spec.md §6, NFR, abridged` · full text: [spec.md](../spec.md)

> - The tool must allow only one process at a time, recognise one that died, and offer a way to stop it.
> - Some agent applications may close the process together with the chat. The next session then continues the partial file.
>
> — `adr/0002-download-in-background-process.md §Consequences, ADR-0002, abridged` · full text: [adr/0002-download-in-background-process.md](../adr/0002-download-in-background-process.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

No new fields: `offers`, `consents`, and `download` as built in T8 and T9.

## API contract

- `consent`: `{"offerId","words"}` → `{"consentId","kind"}`; error `consent.offer_changed`.
- `download list [--model M]` → `offerId`, `items`, `totalSize`, `volumes`, `withheld`, `consentCovers`.
- `download status`, `start`, `stop` → `state`, `downloadId`, `receivedBytes`, `totalSize`, `files`, `completed`.

| Code | `details` |
|---|---|
| `consent.required` | `reasons`: `none_recorded`, `used_up`, or `changed` with the file and the changed `size`, `source`, or `destination`. Run `download list` |
| `download.not_enough_space` | `volumes` as above |
| `download.file_blocked` | `files` with their `blocked` value |
| `file.mismatch` | `files`. They stay untouched |
| `model.image_first` | The video files are agreed, but the test image is not confirmed and an earlier verdict or image failure holds them back |
| `download.start_failed` | The process did not report itself within 10 seconds. `details.log` |

— `contracts/cli.md §5, download start, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

| `state` | Meaning |
|---|---|
| `none` | There is no download |
| `running` | The process is alive. The agent reports progress at least every 60 seconds |
| `stopped` | It ended with unfinished files. `download start` continues without new consent |
| `finished` | Every agreed file is verified |

— `contracts/cli.md §5, download status, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

- Also `download.destination_unknown` and the engine refusals of T6.

## Acceptance criteria

### AC-04 (US-02) — error, unsuitable computer

> **Given** the verdict for the image model or the video model is "does not fit" or "not proven"
> **When** the agent reports the check
> **Then** the agent names the affected model and what does not fit or is not proven, says that success is not guaranteed, and asks whether to try; if the director agrees, only the image model is downloaded and tested first, and the video model is offered only after the test image succeeds
>
> — `spec.md §5, AC-04, verbatim` · full text: [spec.md](../spec.md)

### AC-07 (US-03) — authorization, download

> **Given** starter files are missing and the director has not consented to downloading them
> **When** the next step would be a download
> **Then** the agent downloads nothing and shows each file's name, purpose, size, source, destination, and license or access restriction, with the total size and free space, before asking for consent to that exact list
>
> — `spec.md §5, AC-07, verbatim` · full text: [spec.md](../spec.md)

### AC-09 (US-03) — error, not enough space

> **Given** the free space is smaller than the listed files plus the reserve
> **When** the agent prepares the download
> **Then** the download does not start, and the agent says how much space is missing and deletes nothing to make room
>
> — `spec.md §5, AC-09, verbatim` · full text: [spec.md](../spec.md)

### AC-10 (US-03) — error, interrupted or damaged file

> **Given** a download was interrupted or the finished file does not match its expected size or published checksum
> **When** the agent checks the result
> **Then** the file is not counted as installed, the agent says what happened, and a retry of the same file is possible without new consent and without disturbing files that are already complete; where no checksum is published, the agent says that only the size was checked
>
> — `spec.md §5, AC-10, verbatim` · full text: [spec.md](../spec.md)

### AC-15 (US-05) — happy path, resume

> **Given** setup stopped partway in an earlier session
> **When** the director returns to it
> **Then** the agent checks what is really in place, tells the director what it is continuing, continues from the first unconfirmed step, and does not download complete files again; earlier download consent still covers the same unfinished files, and any change of file, size, source, or destination needs new consent
>
> — `spec.md §5, AC-15, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [ ] `setup.cjs consent`: accept the current offer of any kind
- [ ] `download list`: read the engine again, apply T8, and store the offer
- [ ] `download start`: check everything again, start `download.cjs` detached, and wait up to 10 seconds for it to report itself
- [ ] `download status` and `download stop`: recognise a process that died by its ID and start time
- [ ] `setup-download.test.cjs`: the whole path, each refusal, and continuing after a stop

## Edge cases

| Case | Behaviour |
|---|---|
| A download is already running | Its state is returned; no second process starts |
| Free space is too small | `offerId` is `null`, or `download.not_enough_space`; nothing is deleted |
| The engine stops during a download | The download continues |
| A `pid` now belongs to another program | The download counts as stopped; that program is not touched |

## Definition of Done

- [ ] `node --test tests/skills/setup-download.test.cjs` passes, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [ ] each refusal in the table has a test
- [ ] the exact list the director saw equals the list that is downloaded
- [ ] `download stop` ends only the process recorded by setup
- [ ] `node --check` passes for every changed script (the repository has no linter for them)
- [ ] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
