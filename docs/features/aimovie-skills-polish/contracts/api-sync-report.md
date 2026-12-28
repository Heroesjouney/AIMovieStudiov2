---
status: Draft
owner: "neskor"
reviewers: ["Tech Lead", "Security Lead"]
updated_at: "2026-12-28"
feature_size: "S"
---

# Contract sync report — aimovie-skills-polish

Contract: [cli.md](./cli.md). The form comes from `target_surfaces: [cli]` in `sad.md`. Sources: `data-model.md`, `sad.md` §5 and §6, `spec.md` §4 and §5, ADR-0001, 0002, 0003, 0005, and the current scripts. There is no `events.md`, because the feature publishes no events.

## Section A — field origins

Fields with the same origin share a row. **high**: a field of the data model. **medium**: computed, or response-only. **low**: taken only from a sequence message.

| Field | Origin | Confidence |
|---|---|---|
| all writes: `key`, `revision` | data-model.md → journal `key`, `revision` | high |
| all director answers: `words` | data-model.md → `words` of approval, skip, confirmation, consent, approved take, other film | high |
| `save.*` | current `progress.cjs` | high |
| `draft.note`, `draft.steps[]` (`id`, `stage`, `action`, `dependsOn`, `criterion`, `links`, `notes`) | data-model.md → draftPlan, step | high |
| `draft` temporary step names, `ids` | derived: permanent IDs are random, so new steps need names to refer to each other | medium |
| `draft.awaitingApproval` | spec AC-02 | medium |
| `plan.invalid` → `faults[]` | spec AC-03; data-model.md → `dependsOn` constraints | medium |
| `approve.next`, `reject.next`, `step.next`, `confirm.next`, `review.next` | data-model.md → Derived values | high |
| `step.stepId`, `obstacle`, `skip`, `status`, `links`, `notes` | data-model.md → step | high |
| `approve-takes.takes[]` | data-model.md → shot `approvedTakes` | high |
| `approve-takes.confirm` | sad.md §6 "Check a job and accept its result" | medium |
| `accept-losses.stepId`, `losses[]` | data-model.md → step `acceptedLosses`, history `acceptedLosses` | high |
| `consent.kind`, `operation`, `modelId`, `items[]` | data-model.md → consent, consent_item | high |
| `release.reservationId` | data-model.md → reservation `id` | high |
| `release.finding`, `review.finding` | sad.md §6 flow 3 messages | low |
| `link-project.projectId`, `createdAt` | data-model.md → journal | high |
| `link-project.recheck` | spec AC-08 | medium |
| `other-film.otherKey` | data-model.md → otherFilms `key` | high |
| `--session` | data-model.md → reservation `session` | high |
| `--step` | data-model.md → open point 2; step `id` | high |
| `--once` | sad.md §6 "Check a job and accept its result" | medium |
| `outcome` | sad.md §6, same flow | medium |
| `change` (`operation`, `object`, `before`, `after`) | data-model.md → history entry | high |
| `outsidePlan` | spec AC-32 | medium |
| `reservation` in results and refusals | data-model.md → reservation | high |
| `recipe` | data-model.md → history `recipe` | high |
| `recipeDifferences` | sad.md §6 "Choose inputs for a generation" | medium |
| `clip.continue_from` | spec AC-21; same flow | medium |
| `consent.required` → `reasons` | data-model.md → matching rule of consent | medium |
| `consent.required` → `mayBeSentAgain` | sad.md §1 second override | medium |
| `review.verifiedAt`, `key`, `revision`, `name` | data-model.md → journal | high |
| `review.studio`, `confirmed`, `plan`, `done`, `blocked`, `inProgress`, `draft`, `legacy` | spec AC-02, AC-04, AC-06, AC-07 | medium |
| `review.differences` | data-model.md → fingerprint names | high |
| `review.unapprovedTakes` | spec AC-07 | medium |
| `review.session_ended` | sad.md §6 flow 3: the director's answer comes before the job check | low |
| `confirm.steps` | data-model.md → step `id` | high |
| `export.preset` | studio schema, `render_timeline` | high |
| `export check` → `unavailable`, `unapproved`, `losses`, `accepted`, `edit` | spec AC-23, AC-24 | medium |
| `export edl`, `xml` → `file`, `media`, `soundIncluded`, `relinkNeeded` | spec AC-25 | medium |
| `start.*` | current `start.cjs` | high |

The two **low** rows need a look when `sequences` is next updated.

## Section B — drift checklist

| # | Point | Result |
|---|---|---|
| 1 | Command ↔ data model (core) | ✓ Every new command reads or writes a journal entity. Studio-wide operations have none, which was resolved as finding 2 |
| 2 | Error code ↔ repo definition (core) | ✓ No error registry found: today's errors are plain text. The codes are this contract's proposal; run `--reconcile` once the code defines them |
| 3 | Validation ↔ constraint (core) | ✓ Status, check, loss, and consent values match the model. Finding 1 took the stricter rule |
| 4 | Contract ↔ sequences (supporting) | ✗ Every §6 branch has a result or a code, but some codes have no branch. See finding 4 |

### Coverage

- Checked by script: all 105 operations in the studio schema snapshot are classified exactly once, every code used is in the code list, all JSON examples parse, and every criterion AC-01 to AC-32 is referenced.
- AC-28 and AC-29 are met mainly by the tutor's instructions. The commands only read and hide key values.
- AC-12 follows the override in `sad.md` §1: a paid long take is never checked.
- AC-26 is split: `start.cjs` starts the backend, and the `aimovie-start` skill starts the rest.

## Findings

| # | Finding | Resolution (neskor, 2026-12-28) |
|---|---|---|
| 1 | AC-14 stops any work on a reserved object, while `sad.md` §5 runs safe changes at once | Stricter rule: safe changes are refused too while another session holds the object. `sad.md` still says otherwise, see OQ-1 |
| 2 | Deleting a key or workflow and overwriting a model file belong to no film, so consent has no place in the data model. `sad.md` does not classify them | Refused; the director does it in the studio settings. See OQ-2 |
| 3 | A draft the director declines would stay awaiting approval in every later session | Command `reject` added. See OQ-3 |
| 4 | §6 has no branch for: recording consent, a stale or locked journal, an unclassified operation, several matching steps, and a manual step update | Saved as an open question. The rules exist in `sad.md` §5, ADR-0002, and the data model. See OQ-4 |

## Decisions made here

| Topic | Decision |
|---|---|
| Session name (open point of the data model) | The caller passes `--session`; a refusal suggests a random name |
| Matching work to a step (open point of the data model) | `--step`, or a unique match by check and link. `--step none` for work outside the plan |
| Exit codes | 0 finished, 1 error, 2 refused, 3 outcome unknown |
| Errors | One JSON line, last on stderr. This replaces today's plain text |
| Consent for work that creates a new object | Names the scene, or the project if there is no scene |
| Several generations in one request | Each uses one agreed generation |
| Export | Goes only through `export` and reserves the edit. `sad.md` §5 gives export no class |
| Current establishing frame field | `establishing_frame_path` of a scene, set with `update_scene` |

## Open questions

| # | Question | Owner | Due |
|---|---|---|---|
| OQ-1 | Add the reservation check for safe changes to the §5 class table and to "Make a safe change" in §6 | `design`, `sequences` (neskor) | before the contract is finalized |
| OQ-2 | Add the studio-wide and export classes to the §5 table | `design` (neskor) | before the contract is finalized |
| OQ-3 | Add a criterion for a declined draft, and its branch in "Save and approve a plan" | `specify`, `sequences` (neskor) | before the contract is finalized |
| OQ-4 | Add the missing branches of finding 4 to §6 | `sequences` (neskor) | before the contract is finalized |
