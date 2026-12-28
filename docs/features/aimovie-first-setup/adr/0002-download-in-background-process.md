---
status: Accepted
owner: "neskor"
reviewers: ["Tech Lead", "Security Lead"]
updated_at: "2026-12-28"
feature_size: "S"
ticket: "none"
---

# 0002 — Download model files in a background process

- **Status:** Accepted
- **Date:** 2026-12-28
- **Deciders:** neskor

## Context

The two video files alone are about 39 GB, so a download can take hours. An agent's command has a limited running time, and the director may close the chat. An incomplete file must never count as installed.

## Decision drivers

- 0 incomplete files counted as installed in 20 interrupted downloads.
- Progress reported at least every 60 s during downloads.
- Spec AC-10 and AC-15: a retry or a later session continues under the same consent.

## Considered options

1. **Background process** — `setup.cjs` starts a separate process that downloads, verifies, and saves its progress, while the agent asks for the state.
2. **Short parts** — each command downloads for up to 60 seconds, saves what it received, and ends, and the agent starts the next one.

## Decision outcome

**Chosen:** Background process. The download goes on without hundreds of commands in the chat and can continue after the chat is closed.

The process writes a partial file with its own extension. It gives the file its real name only after the size and any published checksum match, and only if that name is free.

## Consequences

**Positive**
- Progress reports are short commands.
- A stopped process loses nothing that was already saved.

**Negative**
- The tool must allow only one process at a time, recognise one that died, and offer a way to stop it.
- Some agent applications may close the process together with the chat. The next session then continues the partial file.

**Neutral**
- The process checks consent and the approved source list itself, so starting it directly gives no way around them.

## Links

- Spec: [spec.md](../spec.md) US-03, AC-07 to AC-10b, AC-15
- SAD: [sad.md](../sad.md) §4
- Related ADR: [0001](./0001-enforce-setup-rules-in-separate-setup-cjs.md), [0003](./0003-keep-setup-record-beside-film-journals.md)
