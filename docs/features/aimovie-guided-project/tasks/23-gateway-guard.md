---
id: T23
title: "Refuse studio changes that go past the gateway"
layer: "infra"
deps: ["T20"]
blocks: ["T22"]
acs: ["AC-11", "AC-27"]
files_hint: ["backend/app.py", "backend/core/gateway_guard.py", "backend/.env.example", "backend/tests/test_gateway_guard.py", "frontend/src/lib/api.ts", ".agents/skills/aimovie-cli/scripts/studio.cjs", ".agents/skills/aimovie-cli/SKILL.md", ".agents/hooks/studio-gateway.cjs", ".claude/settings.json", ".codex/hooks.json", "AGENTS.md", "tests/skills/gateway-guard.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T23 — Refuse studio changes that go past the gateway

## Place in the sequence

- **Blocked by:** T20 — Update the instructions for studio work, staging, and the interface · **Blocks:** T22 — Run the flow live on Windows and record what happened · **Wave:** 9, because it needs the results of T20.
- **Lane:** shares `studio.cjs` with T18 and `aimovie-cli/SKILL.md` with T20 — both are finished before it starts.

## Why

The gateway checks order, models, and consent, but an agent can still call the API directly. This task makes the studio refuse such changes and name the right command. The reasons and limits are in [ADR-0005](../adr/0005-refuse-studio-changes-past-the-gateway.md).

This is the only task that may change `backend/` and `frontend/`, and only in the files named above.

## Data delta

No DB changes.

## API contract

The guard covers `POST`, `PUT`, `PATCH`, and `DELETE` under `/api/`. A request passes when one of these is true:

| Client | Header |
|---|---|
| Gateway | `X-AIMovie-Client: studio-cli` |
| Interface | `X-AIMovie-Client: studio-ui` |
| The backend's own `/docs` page | `Sec-Fetch-Site: same-origin`, sent by the browser |

Any other change gets HTTP 403 before its handler runs:

```json
{
  "detail": "Changes go through the studio gateway: node .agents/skills/aimovie-cli/scripts/studio.cjs call OPERATION. If this is the studio's own window, reload the page.",
  "code": "gateway.required"
}
```

`detail` is a string because the interface shows it to the director as it is.

`AIMOVIE_GATEWAY_GUARD` sets the mode: `block` (default) refuses, `warn` lets the request through and logs its method and path. An unknown value means `block`.

## Acceptance criteria

### AC-11 (US-05), as far as this task goes

A change sent past the gateway cannot jump ahead, because it does not reach the studio's data at all. Full text: [spec.md](../spec.md) §5.

### AC-27 (US-05), as far as this task goes

The director can still do everything in the studio's own window without the agent. Full text: [spec.md](../spec.md) §5.

## Checklist

- [x] `studio.cjs`: `request` adds the gateway's header and keeps the headers of the call
- [x] `api.ts`: `apiFetch` adds the interface's header and keeps the others; uploads must keep the content type that the browser sets
- [x] `backend/core/gateway_guard.py`: a plain ASGI middleware, so uploads and media are not buffered. Register it inside CORS, so that a refusal carries the CORS headers too
- [x] `backend/.env.example`: describe `AIMOVIE_GATEWAY_GUARD`
- [x] Try the interface in `warn` mode first. The log must show no change without a header before `block` becomes the default
- [x] `.agents/hooks/studio-gateway.cjs`, one script with the rules for every AI tool: refuse shell commands that send changes to the studio (8001, 3000) or ComfyUI (8188), and shell or file-tool writes to `backend/assets/`. Reads, health checks, and the skills' own scripts pass
- [x] `.claude/settings.json` and `.codex/hooks.json`: run that script on `PreToolUse` for shell commands and file edits. Before writing them, check the current hook documentation of both tools for the input, the answer, and the exit codes
- [x] Codex: file edits are reported as `apply_patch`, so take the paths from the file headers in the patch text
- [x] `AGENTS.md`: one line on where the shared hook lives, and that Codex users must trust the project and review the hook with `/hooks`
- [x] `aimovie-cli/SKILL.md`: say what to do after `gateway.required`, without tying it to one AI tool

## Edge cases

| Case | Behaviour |
|---|---|
| Direct change on port 8001, or through the proxy on port 3000 | 403 `gateway.required`, nothing changes |
| The interface opened by a network address over plain HTTP | Works: the browser omits `Sec-Fetch-Site`, but `apiFetch` names the client |
| The interface under Docker Compose | Works: the proxy passes the header to the other container |
| A tab opened before the update | 403, and the message says to reload the page |
| `OPTIONS` and all reads | Pass |
| A read that saves a finished video or long take | Passes; its job was started by a known client |
| Codex, and the project or the hook is not trusted yet | The hook does not run; the backend still refuses direct changes |
| A Codex patch touches several files, one of them under `backend/assets/` | The whole patch is refused |
| The hook gets input it cannot read | It lets the action through with a warning, so that a changed format does not stop all work; the backend still protects the API |
| An agent copies the header on purpose | Not stopped, see ADR-0005 |

## Definition of Done

- [x] `backend/tests/test_gateway_guard.py` passes: every operation in the live schema that uses a changing method is refused without a header and reaches its route with each known client
- [x] `node --test tests/skills/gateway-guard.test.cjs` passes: every gateway request carries the header, and the hook refuses and allows the cases above with sample input from both Claude Code and Codex
- [ ] in a live session of Claude Code and of Codex, a direct change is refused by the hook and a gateway command runs
- [x] the whole suite passes: `node --test "tests/skills/*.test.cjs"`
- [x] with the real Next.js proxy, a direct change on port 3000 gets 403 and the same change with the interface's header passes. This was not proven when the task was written
- [x] in a browser in `block` mode: create and change a scene, upload a file, start a generation, and save the edit
- [x] nothing else under `backend/` or `frontend/` changed

## Left to check

- Codex, live: the owner has to trust the project and review the hook with `/hooks`, then try one direct change. The hook passes with sample input of Codex. In Claude Code a live direct change was refused and a gateway command ran on 2026-12-30.
- The proxy and browser checks ran on macOS, on temporary ports and copies, without ComfyUI: the studio accepted a generation, but it produced no picture. T22 covers a real one.
