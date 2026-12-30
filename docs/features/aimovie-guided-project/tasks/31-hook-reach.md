---
id: T31
title: "Recognize ordinary direct changes, and let harmless commands through"
layer: "infra"
deps: ["T23"]
blocks: ["T33","T22"]
acs: ["AC-11"]
files_hint: [".agents/hooks/studio-gateway.cjs","tests/skills/gateway-guard.test.cjs"]
owner: "neskor"
estimate: "S"
context_budget: "M"
status: "blocked"
step: "GREEN — the change to the hook was not permitted; needs the owner's decision"
---

# T31 — Recognize ordinary direct changes, and let harmless commands through

A fix from the [review of 2026-12-30](../_review/review-2026-12-30.md).

## Findings to fix

- **R16.** On Windows the hook misses Git Bash paths such as `/c/...`, and a PowerShell path ending in `\"` hides the next command. Evidence: `studio-gateway.cjs:31-37`, `:160`. Simulated.
- **R17.** The hook lets ordinary writes to `backend/assets/` through: `ffmpeg` output, `curl -o`, `tar -C`, `unzip -d`, `for` loops, `bash -c`, `rm -rf backend`. Evidence: `studio-gateway.cjs:26-29`, `:122-145`.
- **R18.** The hook recognizes direct ComfyUI calls only on port 8188, though the address can be changed. Evidence: `studio-gateway.cjs:15`.
- **R19.** The hook refuses harmless commands that combine a studio address and a method word, such as `gh pr create` with such text, and `find backend/assets -exec wc`. Evidence: `studio-gateway.cjs:142`, `:161-170`.

## Acceptance criteria

### AC-11 (US-05) — domain invariant, no jumping ahead

> **Given** the studio check on this computer, or an earlier flow step of the film or of the scene concerned, is neither finished nor skipped
> **When** the director asks for work that belongs to a later step, such as a video before there is a plan
> **Then** the work does not start, even if it is free and even if the agent tries to start it, and nothing in the film changes; the agent says where the film is and what is missing, and offers the missing step
>
> — `spec.md §5, AC-11, verbatim` · full text: [spec.md](../spec.md)

## Definition of Done

- [ ] the forms named in the review are refused, the harmless commands named there pass, and Windows paths are tested
- [ ] the new tests fail without the fix
- [ ] the whole suite passes: `node --test tests/skills/*.test.cjs`
- [ ] `node --check` passes for every changed script

## Blocked

On 2026-12-30 the change to `.agents/hooks/studio-gateway.cjs` was not permitted in the session that worked on this task, so R16 to R19 are open and the hook is unchanged. The backend guard still refuses direct changes through the API. Direct edits of stored files and direct ComfyUI calls in the forms listed above are not stopped. The owner decides whether an agent may change this hook. [ADR-0005](../adr/0005-refuse-studio-changes-past-the-gateway.md) describes the hook as it is now and needs an update after the fix.
