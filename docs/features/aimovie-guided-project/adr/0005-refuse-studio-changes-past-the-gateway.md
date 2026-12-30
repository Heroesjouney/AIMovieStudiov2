---
status: Accepted
owner: "neskor"
reviewers: ["Tech Lead", "Security Lead"]
updated_at: "2026-12-30"
feature_size: "S"
ticket: "none"
---

# 0005 — Refuse studio changes that go past the gateway

- **Status:** Accepted
- **Date:** 2026-12-30
- **Deciders:** neskor

## Context

`studio.cjs` checks the order, models, and consent (ADR-0001), but only instructions keep an agent on that path. The backend accepts changes from any program on port 8001, and the interface's proxy on port 3000 passes them on too. The interface itself does not use the gateway: it calls the API through `apiFetch` in `frontend/src/lib/api.ts`. A guard therefore has to accept two clients.

## Decision drivers

- Spec §6 NFR: 100% of the operations that create or change film work are refused when they jump ahead.
- Spec AC-27: work in the studio's own window stays possible.
- `AGENTS.md`: protection must not depend on one AI tool.

## Considered options

1. **The backend accepts changes only from known clients, and a hook adds an earlier stop in Claude Code and Codex** — the gateway and the interface name themselves in a header.
2. **A hook only** — the agent's tool refuses direct calls. The studio does not change, but other agents are not covered and a script in a file gets past it.
3. **Isolate the agent** — it has no access to the studio's network or storage, and the gateway runs outside its sandbox.

## Decision outcome

**Chosen:** Option 1. It covers every agent and both ports, and the refusal names the right command. The hook's rules live in one shared script, `.agents/hooks/studio-gateway.cjs`; each AI tool only has a small settings file that runs it. Option 3 is the only strict boundary, but it needs a separate service and setup for each AI tool, which is too much for preventing accidental bypasses.

This is a narrow exception to spec §3, "Changing the studio itself". The backend checks who sends a change, and the interface sends one more header. Features, stored data, and the way the director works do not change.

## Consequences

**Positive**
- An agent that calls the API directly is refused before anything changes and learns which command to use.
- The interface needs a change in one function only.

**Negative**
- This is not a security boundary. An agent runs as the same user and can copy the header. A secret token would not help, because the agent could read it too.
- The user's own scripts that change data must use the gateway or send the header.
- Interface tabs opened before the update must be reloaded, or their changes are refused.

**Neutral**
- Reads stay open. Three of them, the status of a video, of a long take, and of a sound, save the result of a job. That job could only be started through a known client. Listing scenes, shots, or library items also makes the folder of a project that does not exist. The gateway asks for the project first and treats such an empty folder as no project.
- Direct edits of storage files and direct calls to ComfyUI do not reach the backend. Only the hook can stop them, only in Claude Code and Codex, and only in the common forms that it recognizes. It follows variables and loops, looks into commands given to another shell, knows how common programs name their output, reads Git Bash, WSL, and PowerShell paths, and recognizes ComfyUI and the studio on other ports by the paths of their API. It still misses, for example, a script in a file, a list of files piped to `xargs`, and a program with an output option that it does not know. It can also refuse a harmless command, for example a Python script that only writes such commands as text into another file; the agent's file editing tool is the way to do that. Gemini CLI and Cursor have similar hooks and can be added with another settings file when someone uses them.
- Codex runs a project's hooks only after the user trusts the project and reviews the hook. Until then only the backend protects the studio there.
- The hook checks the address and method within the same invocation after resolving shared variables. FFmpeg attachments and filter scripts are read inputs. Middleware tests exercise the registered REST routes, including the slashless aliases used through the proxy. The OpenAPI comparison checks the canonical operations separately.

## Links

- Spec: [spec.md](../spec.md) §3, §6, AC-11, AC-27
- SAD: [sad.md](../sad.md) §1, §4, §11
- Task: [T23](../tasks/23-gateway-guard.md)
- Related ADR: extends [0001](./0001-enforce-flow-order-in-studio-gateway.md)
