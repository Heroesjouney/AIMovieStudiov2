---
id: T35
title: "Refuse a loopback engine address when the studio runs in Docker"
layer: "infra"
deps: []
blocks: ["T41", "T43"]
acs: ["AC-12", "AC-16"]
files_hint: [".agents/skills/aimovie-start/scripts/engine.cjs", ".agents/skills/aimovie-start/scripts/setup.cjs", ".agents/skills/aimovie-start/scripts/setup-rules.cjs", ".agents/skills/aimovie-start/references/setup.md", "docs/features/aimovie-first-setup/contracts/cli.md", "tests/skills/setup-engine.test.cjs", "tests/skills/setup-check.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T35 — Refuse a loopback engine address when the studio runs in Docker

## Place in the sequence

- **Blocked by:** — · **Blocks:** T41 — Tell the director about uncertainty, free space, and the risk of a repeat, T43 — Test the corrected path as a whole and update the architecture · **Wave:** 1, needs only finished tasks.
- **Lane:** shares files with T30, T31, T32, T33, T34, T36, T37, T38, T39, T40, T41 — serialized.

## Why (user story)

> **As a** director
> **I want** a real test image and a short test video
> **So that** I can trust the studio before starting a film
>
> — `spec.md §4, US-04, verbatim` · full text: [spec.md](../spec.md)

This task stops a test that cannot reach the engine before it spends the consent.

## Inlined context

> **S4.** With a Docker backend, a `127.0.0.1` engine address counts as local, although it names the container itself. The test would then end as `unknown` and spend the consent, without telling the director which address is needed. Accept only `host.docker.internal` there and report the setting.
>
> Evidence: Classification reproduced, consequence read. `scripts/engine.cjs:202`
>
> — `_review/review-2026-12-29-2.md §Findings, S4, verbatim` · full text: [review](../_review/review-2026-12-29-2.md)

In the review, script paths are relative to `.agents/skills/aimovie-start/`, and line numbers refer to revision `ffe71a9`.

> With a Docker backend, accept only `host.docker.internal` and show the director which address to set.
>
> — `_review/review-2026-12-29-2.md §Dispositions, S4, abridged` · full text: [_review/review-2026-12-29-2.md](../_review/review-2026-12-29-2.md)

> the studio's engine address points to this computer (loopback, or `host.docker.internal` in the documented Docker setup)
>
> — `sad.md §6, Rules behind the check, abridged` · full text: [sad.md](../sad.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

No DB changes.

## API contract

No new fields. For this case `check` returns `scope: unconfirmed` with `scopeReasons: ["address"]`, one `settings` entry with the current address and `http://host.docker.internal:<same port>`, `askInstalled: false`, and `nextStep: setting`. Tests and downloads give `engine.not_local`. Describe the case in `contracts/cli.md`.

> Explain, leave the setting as it is (AC-12)
>
> — `contracts/cli.md §7, Engine refusals, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

## Acceptance criteria

### AC-12 (US-04) — domain invariant, local only

> **Given** the studio is set to use a remote generation engine, or it cannot be confirmed that the test would run on the director's own computer, which requires both an engine address that points to this computer (including the one used by the documented Docker setup) and the engine's program found running on it
> **When** the test would start
> **Then** the agent does not start it, explains why, and leaves that setting as it is
>
> — `spec.md §5, AC-12, verbatim` · full text: [spec.md](../spec.md)

### AC-16 (US-05) — domain invariant, existing configuration

> **Given** the studio already has working settings, keys, models, or custom workflows
> **When** setup runs
> **Then** none of them is changed or removed; if a setting must change, the agent shows the old and new value and where the director can change it in the studio, and does not change it itself
>
> — `spec.md §5, AC-16, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [x] Write failing tests for every pair of backend (native, Docker) and address (loopback, `host.docker.internal`) — `tests/skills/setup-engine.test.cjs`
- [x] Permit loopback only for a native backend and `host.docker.internal` only for Docker — `scripts/engine.cjs`
- [x] Add the settings entry — `scripts/setup.cjs`
- [x] Let a required setting come before a silent or unconfirmed engine in `nextStep` — `scripts/setup-rules.cjs`
- [x] Test the whole report, and document the case — `tests/skills/setup-check.test.cjs`, `contracts/cli.md`, `references/setup.md`

## Edge cases

| Case | Behaviour |
|---|---|
| Docker with `127.0.0.1`, `localhost`, or `[::1]` | Refused, with the address to set |
| Docker with `host.docker.internal` | Local, if the other facts hold |
| Native backend with loopback | Unchanged |
| An address on another computer | Still `remote` and `stop`, without a suggested address |

## Definition of Done

- [x] Tests in setup-engine.test.cjs and setup-check.test.cjs cover all four pairs, and the refused pair names the needed address without using a consent
- [x] The new tests fail before the change and pass after it
- [x] The whole suite passes: `node --test "tests/skills/*.test.cjs"`
- [x] `node --check` passes for every changed script
- [x] No file under `backend/` or `frontend/` changed
