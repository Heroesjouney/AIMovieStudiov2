---
id: T9
title: "Download and verify files in a background process"
layer: "infra"
deps: ["T1", "T8"]
blocks: ["T10"]
acs: ["AC-08", "AC-10"]
files_hint: [".agents/skills/aimovie-start/scripts/download.cjs", "tests/skills/setup-download-process.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T9 — Download and verify files in a background process

## Place in the sequence

- **Blocked by:** T1 — Build the fake engine, file source, and record builders for the setup tests, T8 — Decide what may be offered, agreed to, and downloaded · **Blocks:** T10 — Offer, agree to, start, follow, and stop a download · **Wave:** 4, because it needs the results of T1, T8.
- **Lane:** own lane.

## Why (user story)

> **As a** director
> **I want** the agent to download the needed files after I agree
> **So that** I do not search for them or put them in the wrong place
>
> — `spec.md §4, US-03, verbatim` · full text: [spec.md](../spec.md)

This task moves the bytes, and gives a file its real name only when it is proven complete.

## Inlined context

> **Chosen:** Background process. The download goes on without hundreds of commands in the chat and can continue after the chat is closed.
> The process writes a partial file with its own extension. It gives the file its real name only after the size and any published checksum match, and only if that name is free.
>
> — `adr/0002-download-in-background-process.md §Decision outcome, ADR-0002, verbatim` · full text: [adr/0002-download-in-background-process.md](../adr/0002-download-in-background-process.md)

> - A partial file has its own extension, so the engine cannot load it, and it stays in the destination folder. Renaming fails if the real name is already taken. The process deletes or replaces only partial files that the record says it created.
> - The source and every redirect must use HTTPS and a host named in the source list.
> - Only one download process runs at a time. A process that died is recognised by its identity and start time, and the next `download` continues its partial file.
>
> — `sad.md §6, Rules behind downloads, abridged` · full text: [sad.md](../sad.md)

> | Aspect | Target | Measurement |
> |---|---|---|
> | Download safety | 0 files downloaded without consent or from outside the approved source list | automated tests of the setup tool |
> | Interrupted downloads | 0 incomplete files counted as installed in 20 interrupted downloads | automated test with small sample files |
>
> — `spec.md §6, NFR, abridged` · full text: [spec.md](../spec.md)

> `setup.cjs` starts it with the download ID. An agent never starts it. It accepts nothing else, and before each file it checks consent, the source list, the free space, and that every address uses HTTPS and an allowed host. It writes its log to the skill's `runtime` folder.
>
> — `contracts/cli.md §5, Background process, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

> - A verified file leaves `files`, enters the root `files`, and uses up its consent item in one write.
> - If the process dies between renaming the file and that write, the file is treated like one the director put in place: its size and checksum are compared, and nothing is downloaded again.
> - A `damaged` file starts again from zero; an `interrupted` one continues.
> - Progress is written at most every 5 seconds, plus on every change of state.
>
> — `data-model.md §Entities, download, abridged` · full text: [data-model.md](../data-model.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `id` | string | required, `download-<uuid>` | New for each start. The process must present it, so a second process cannot take over |
| `consentId` | string | required, must exist | |
| `process` | object `{pid, startedAt}` | absent until the process reports itself | `startedAt` is the start time given by the operating system; with `pid` it recognises a process that died |
| `files[].name`, `partialPath` | string | required | Only a file listed here may be deleted or replaced by setup |
| `files[].source`, `size` | string, number | required | If either differs from the current item, the partial file starts again from zero |
| `files[].state` | string | `waiting`, `downloading`, `verifying`, `interrupted`, `damaged` | |
| `files[].receivedBytes` | whole number | 0 to `size` | For progress only. Resuming uses the real size on disk |
| `files[].reason` | string | for `interrupted` and `damaged` | `connection_lost`, `stopped`, `process_died`, `no_space`, `size_mismatch`, `checksum_mismatch`, `name_taken`, `source_refused`, `host_not_allowed` |

— `data-model.md §Entities, download and partial_file, abridged` · full text: [data-model.md](../data-model.md)

## API contract

Internal — started only by `setup.cjs` with a download ID. Any other input ends the process without a request.

## Acceptance criteria

### AC-08 (US-03) — domain invariant, approved sources

> **Given** a needed file is not in the approved source list, or its source requires an account or acceptance of terms
> **When** the agent prepares the download list
> **Then** the agent does not download that file, does not look for a substitute, offers none of that model's other files until the blocked file is in place, and explains what the director would have to do, while the other model can continue; a file the director puts in place is accepted only if it matches the size and any published checksum in the approved source list, so a model whose file has no approved entry stays unavailable
>
> — `spec.md §5, AC-08, verbatim` · full text: [spec.md](../spec.md)

### AC-10 (US-03) — error, interrupted or damaged file

> **Given** a download was interrupted or the finished file does not match its expected size or published checksum
> **When** the agent checks the result
> **Then** the file is not counted as installed, the agent says what happened, and a retry of the same file is possible without new consent and without disturbing files that are already complete; where no checksum is published, the agent says that only the size was checked
>
> — `spec.md §5, AC-10, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [ ] `download.cjs`: present the download ID, report `pid` and start time, and stop if another process owns the download
- [ ] Before each file check consent, the source list, free space, and every address
- [ ] Continue with a byte range from the real size on disk; start again if the server ignores the range
- [ ] Compare size and checksum, then give the real name without replacing an existing file
- [ ] Save each result in one write, and log to the skill's `runtime` folder without address parameters
- [ ] `setup-download-process.test.cjs`: 20 interruptions, damage, redirects, a taken name, and a full disk

## Edge cases

| Case | Behaviour |
|---|---|
| A redirect leads to HTTP or to an unlisted host | `host_not_allowed`; nothing is requested there |
| The real name is already taken | `name_taken`; that file stays as it is |
| The checksum differs | `damaged`; the next try starts from zero |
| The source asks for an account | `source_refused` |

## Definition of Done

- [ ] `node --test tests/skills/setup-download-process.test.cjs` passes, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [ ] 20 interrupted downloads count 0 incomplete files as installed
- [ ] the file source received no request without a matching consent
- [ ] files that setup did not create are never deleted or replaced
- [ ] `node --check` passes for every changed script (the repository has no linter for them)
- [ ] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
