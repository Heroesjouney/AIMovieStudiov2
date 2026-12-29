---
id: T18
title: "Rewrite the CLI skill and its references for the new commands"
layer: "docs"
deps: ["T13", "T15", "T17"]
blocks: ["T19"]
acs: ["AC-20", "AC-21", "AC-22", "AC-25"]
files_hint: [".agents/skills/aimovie-cli/SKILL.md", ".agents/skills/aimovie-cli/references/api.md", ".agents/skills/aimovie-cli/references/editor.md", "tests/skills/instructions.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T18 — Rewrite the CLI skill and its references for the new commands

## Place in the sequence

- **Blocked by:** T13 — Check references, continuation, look, and film name before starting; T15 — Review a film and an abandoned reservation; T17 — Export the film or a draft and check the file · **Blocks:** T19 — Rewrite the guide skill around the saved plan · **Wave:** 9, after T13, T15, T17.
- **Lane:** shares `instructions.test.cjs` with T19 — serialized with them.

## Why (user story)

> **As a** director
> **I want** the agent to choose inputs and models that suit the shot
> **So that** generation succeeds or I learn the limit beforehand
>
> — `spec.md §4, US-07, verbatim` · full text: [spec.md](../spec.md)

This task makes every documented command and limit match what the tools now do.

## Inlined context

> | Instruction accuracy | 100% of documented commands run or are refused as described | live run, plus a check of names against the studio |
>
> — `spec.md §6, NFR, abridged` · full text: [spec.md](../spec.md)

> | Concept | Convention | Where defined |
> |---|---|---|
> | Studio limits | Each known defect has one entry with its workaround in the CLI references | here |
>
> — `sad.md §8, Studio limits, abridged` · full text: [sad.md](../sad.md)

> | Risk / debt | Severity | Mitigation | Owner |
> |---|---|---|---|
> | The studio's cloud drivers can send one submission up to three times when the connection fails, so one agreed generation could be charged more than once | Medium | The consent question says so; the defect is reported to the studio's author | neskor |
> | A paid long take started in the browser cannot be finished through the skills | Low | The agent explains why and reads only saved results; the director can finish it in the browser | neskor |
> | An open browser tab can overwrite a change made by the tools | Medium | The existing check before saving the edit stays; the director is told to refresh the page | neskor |
>
> — `sad.md §11, risks to explain, abridged` · full text: [sad.md](../sad.md)

> - **How verify:** a live run, plus a test that compares operation names in the references with the studio's schema and the policy table.
>
> — `sad.md §10, QG-5, abridged` · full text: [sad.md](../sad.md)

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

No DB changes.

## API contract

| Situation | Commands |
|---|---|
| Paid work | generation → `consent.required` → director agrees → `consent` → same generation again |
| Take | `clip` → show the take → `approve-takes` → `confirm` |
| Reserved step, other session ended | `review` with `reservation_id` → tell the finding → director confirms → `release` |
| Unknown result | the same, after checking saved results |
| Export | `export check` → `accept-losses` if needed → `export film` |

— `contracts/cli.md §5, Common sequences, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

- `shot` example today: `{"scene_id":"S","body":{"prompt":"Fog over the river","model_id":"qwen_image","seed":42}}`. It fails once the scene has references.

## Acceptance criteria

### AC-20 (US-07) — happy path, storyboard

> **Given** a scene has reference images or an establishing frame
> **When** the director asks for a new storyboard frame
> **Then** the agent chooses a model that accepts those references within its limit, or explains the limit and offers a choice before starting
>
> — `spec.md §5, AC-20, verbatim` · full text: [spec.md](../spec.md)

### AC-21 (US-07) — happy path, continuation

> **Given** an earlier shot has a selected take
> **When** the director asks to continue from it
> **Then** the new video starts from the last frame of the selected take rather than from a rejected one
>
> — `spec.md §5, AC-21, verbatim` · full text: [spec.md](../spec.md)

### AC-22 (US-07) — error, sound

> **Given** a sound generation reports that it finished but produced no file
> **When** the agent checks the result
> **Then** the step is not marked done, and the agent explains the problem and offers to use a ready sound file
>
> — `spec.md §5, AC-22, verbatim` · full text: [spec.md](../spec.md)

### AC-25 (US-08) — happy path, handoff to an editor

> **Given** the director wants to continue in editing software
> **When** the agent prepares the handoff
> **Then** the director is told before the export that sound is not included and media must be relinked, and receives the list of files to pass on
>
> — `spec.md §5, AC-25, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [ ] `SKILL.md`: session name, reading refusals and exit codes, asking for consent, `review`, `confirm`, and `export`
- [ ] `references/api.md`: correct the storyboard example, name the model in every example, and mark which operations need consent
- [ ] `references/api.md`, `references/editor.md`: one entry for each studio limit with its workaround: references over the limit, sound without a file, missing clips in an export, last frame of a rejected take, lost jobs, paid long takes
- [ ] `references/editor.md`: replace direct export jobs with `export`
- [ ] `tests/skills/instructions.test.cjs`: every operation, command, option, and error code named in the skills exists; every JSON example parses

## Edge cases

| Case | Behaviour |
|---|---|
| An example uses `render_timeline`, `export_edl`, or `export_xml` directly | The test fails; use `export` |
| A new error code is documented but not defined | The test fails |
| The director works in another language | Skill files stay in English; replies use the director's language |

## Definition of Done

- [ ] `node --test tests/skills/instructions.test.cjs` passes, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [ ] `instructions.test.cjs` passes for the files in `files_hint`
- [ ] every documented command was run against the fake studio, or is refused as described
- [ ] the consent text says that a paid submission may be sent again after a connection failure
- [ ] `node --check` passes for every changed script (the repository has no linter for them)
- [ ] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
