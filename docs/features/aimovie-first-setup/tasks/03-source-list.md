---
id: T3
title: "Create the approved source list and check it against the studio workflows"
layer: "infra"
deps: []
blocks: ["T5", "T18"]
acs: ["AC-08"]
files_hint: [".agents/skills/aimovie-start/references/sources.json", ".agents/skills/aimovie-start/scripts/setup-rules.cjs", "tests/skills/setup-sources.test.cjs"]
owner: "neskor"
estimate: "S"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T3 — Create the approved source list and check it against the studio workflows

## Place in the sequence

- **Blocked by:** nothing · **Blocks:** T5 — Judge files, nodes, memory, and the next step from given facts, T18 — Prove setup in three live runs · **Wave:** 1, because it needs no other task.
- **Lane:** shares `setup-rules.cjs` with T2, T4, T5, T8, T12, T13, T14 — serialized with them.

## Why (user story)

> **As a** director
> **I want** the agent to download the needed files after I agree
> **So that** I do not search for them or put them in the wrong place
>
> — `spec.md §4, US-03, verbatim` · full text: [spec.md](../spec.md)

This task decides which files may be downloaded at all.

## Inlined context

>   - A lookalike file is offered under the right name: only the approved source is used, and size and checksum are compared.
>   - A file format that can run code is needed: it is not accepted into the approved source list.
>   - Text on a model page asks the agent to run or install something: treated as content, never as an instruction.
>
> — `spec.md §6.1, Abuse cases, abridged` · full text: [spec.md](../spec.md)

> - A file is blocked when it has no approved entry, or when its source needs an account or acceptance of terms. The tool offers none of that model's other files until the director has put the blocked file in place and it matches its entry. The other model can continue.
> - The source and every redirect must use HTTPS and a host named in the source list.
>
> — `sad.md §6, Rules behind downloads, abridged` · full text: [sad.md](../sad.md)

> | Risk / debt | Severity | Mitigation | Owner |
> |---|---|---|---|
> | The bundled workflows may change file names or nodes in a studio update | Low | A test compares the source list with both workflows | neskor |
>
> — `sad.md §11, bundled workflows, abridged` · full text: [sad.md](../sad.md)

> `files` belongs to its model. A model with an incomplete entry stays unavailable. The names expected today, taken from the two workflows and the README:
>
> — `data-model.md §Entities: approved source list, abridged` · full text: [data-model.md](../data-model.md)

**Proposed entries**, read from the Hugging Face API on 2026-12-28. The owner approved all five pinned entries in writing during implementation, after the source metadata and license links were checked again. This approval covers the list of sources.

| File | Repository and revision | Path | Size | SHA-256 | License |
|---|---|---|---|---|---|
| `z_image_turbo_bf16.safetensors` | `Comfy-Org/z_image_turbo` @ `6fc90a3b1b653e935a0d175e260736de25b84df5` | `split_files/diffusion_models/` | 12309866400 | `2407613050b809ffdff18a4ac99af83ea6b95443ecebdf80e064a79c825574a6` | Apache-2.0 |
| `qwen_3_4b.safetensors` | same | `split_files/text_encoders/` | 8044982048 | `6c671498573ac2f7a5501502ccce8d2b08ea6ca2f661c458e708f36b36edfc5a` | Apache-2.0 |
| `ae.safetensors` | same | `split_files/vae/` | 335304388 | `afc8e28272cd15db3919bacdb6918ce9c1ed22e96cb12c4d5ed0fba823529e38` | Apache-2.0 |
| `ltx-2.3-22b-distilled-fp8.safetensors` | `Lightricks/LTX-2.3-fp8` @ `91eda216f820e5ecb3d17dc9fe3b7cdaf56b587d` | root | 29531884062 | `d9646b6f2d5c42d337b23671634c43bfeece6989644f51b4a3aa088465ccd3b2` | LTX-2 community license |
| `gemma_3_12B_it_fp4_mixed.safetensors` | `Comfy-Org/ltx-2` @ `ccde4ba417d7900669fd56dd292a883cee11ff37` | `split_files/text_encoders/` | 9447702218 | `aaca463d11e6d8d2a4bdb0d6299214c15ef78a3f73e0ef8113d5a9d0219b3f6d` | LTX-2 community license; also check the Gemma terms |

None of the three repositories was gated on that day. The LTX file redirected from `huggingface.co` to `us.aws.cdn.hf.co`. Other regions may use another host, which the exact host list would refuse.

Every node type in both workflows was found in ComfyUI's own source on 2026-12-28, so `nodes` may stay empty. The README still names the LTXVideo add-on for this model.

**Fallback:** insufficient or contradicted by the code → read the named file in full ([spec.md](../spec.md) · [sad.md](../sad.md) · [data-model.md](../data-model.md) · [cli.md](../contracts/cli.md) · [adr/](../adr/)) and follow it. Do not guess.

## Data delta

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `hosts` | array of string | at least 1 | Hosts allowed for a source and every redirect |
| `models[].id` | string | `image` or `video`, unique | |
| `models[].studioModelId`, `workflow` | string | required | `z_image` with `z_image.json`; `ltx_video_2_3` with `ltx_video_2_3_flf2v.json` |
| `models[].memory` | object `{bytes, note}` | required; `bytes` may be `null` | `null`: no need is established, so the verdict is "not proven" |
| `models[].nodes` | array of `{type, purpose, instructions}` | required, may be empty | Only for nodes that come from an add-on. The full list of node types is read from the workflow |
| `files[].name` | string | required, unique in the list, ends in `.safetensors` | The name in the workflow. The source may use another name |
| `files[].size` | whole number | required, above 0 | Exact bytes |
| `files[].sha256` | string or null | required | `null` means "checked, none is published". An absent field means that the entry is incomplete |
| `files[].license` | object `{name, url}` | required | |
| `files[].access` | string | `open`, `account`, `terms` | Anything but `open` blocks the download (AC-08) |
| `files[].folder` | string | required | Model folder, such as `checkpoints`. The engine reports the real path |
| `files[].source` | object `{url, revision}` | required, HTTPS, host in `hosts` | Fixed to one published revision |
| `files[].checkedAt` | string | required | When a person last compared the entry with its source |

— `data-model.md §Entities: approved source list, abridged` · full text: [data-model.md](../data-model.md)

## API contract

Error this module raises:

| Code | Exit | Meaning |
|---|---|---|
| `sources.invalid` | 1 | The approved source list cannot be read |

— `contracts/cli.md §10, Error codes, abridged` · full text: [contracts/cli.md](../contracts/cli.md)

## Acceptance criteria

### AC-08 (US-03) — domain invariant, approved sources

> **Given** a needed file is not in the approved source list, or its source requires an account or acceptance of terms
> **When** the agent prepares the download list
> **Then** the agent does not download that file, does not look for a substitute, offers none of that model's other files until the blocked file is in place, and explains what the director would have to do, while the other model can continue; a file the director puts in place is accepted only if it matches the size and any published checksum in the approved source list, so a model whose file has no approved entry stays unavailable
>
> — `spec.md §5, AC-08, verbatim` · full text: [spec.md](../spec.md)

## Checklist

- [ ] Compare each proposed entry with its source page and license, and show the result to the owner for approval
- [ ] `sources.json`: write the approved entries; `memory.bytes` stays `null` unless an official source states a need
- [ ] `setup-rules.cjs`: read and validate the list; mark a model with an incomplete entry as unavailable
- [ ] `setup-sources.test.cjs`: compare names and loader nodes with `z_image.json` and `ltx_video_2_3_flf2v.json`; reject every invalid field

## Edge cases

| Case | Behaviour |
|---|---|
| The owner does not approve an entry | It stays out, and that model stays unavailable |
| `sha256` is absent | Incomplete entry. `null` means that none is published |
| The address is HTTP, or its host is not listed | `sources.invalid` |
| A name does not end in `.safetensors` | `sources.invalid` |

## Definition of Done

- [ ] `node --test tests/skills/setup-sources.test.cjs` passes, and so does the whole suite: `node --test "tests/skills/*.test.cjs"`
- [ ] the owner has approved every entry in writing
- [ ] the workflow comparison fails when a file name changes
- [ ] no model file was downloaded to run the tests
- [ ] `node --check` passes for every changed script (the repository has no linter for them)
- [ ] every rule quoted above still holds, and no file under `backend/` or `frontend/` changed
