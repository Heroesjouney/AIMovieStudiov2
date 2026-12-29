---
id: T40
title: "Unlock undated films, angles, and repeated exports"
layer: "app"
deps: ["T29","T31","T32"]
blocks: []
acs: ["AC-08","AC-10","AC-23"]
files_hint: [".agents/skills/aimovie-cli/scripts/studio.cjs",".agents/skills/aimovie-guide/scripts/journal.cjs","docs/features/aimovie-skills-polish/contracts/cli.md","docs/features/aimovie-skills-polish/data-model.md",".agents/skills/aimovie-cli/SKILL.md","tests/skills/identity.test.cjs","tests/skills/export-film.test.cjs"]
owner: "neskor"
estimate: "M"
context_budget: "M"
status: "done"
step: "COMMIT"
---

# T40 — Unlock undated films, angles, and repeated exports

A fix from the [second review of 2026-12-29](../_review/review-2026-12-29-2.md).

## Findings to fix

- **N10** (finding): Medium. A film without a creation date stays locked if the journal found belongs to another film, or if there is no journal yet. `save` followed by `link-project` with `createdAt: null` helps in the second case, but no skill says so. Accept `createdAt: null` in `other-film` and `consent`, and document the first step. Evidence: `journal.cjs:348`, `studio.cjs:256-258`.
- **N12** (finding): Low. `call generate_camera_angles` runs while another session holds the shot, and its job cannot be resumed. Refuse it and point to `job`, as for `generate_tts`. Evidence: `studio.cjs:1066-1071`, `studio.cjs:1378`, `contracts/cli.md:253`.
- **N13** (finding): Low. Exporting a finished film again ignores the losses accepted on its finished step, and accepting them again does not help. Read them from the finished export step too. Evidence: `studio.cjs:229`, `studio.cjs:1751-1755`.
- **N16** (finding): Low. `data-model.md:210` says `used` is never lowered, but `cancelReservation` lowers it when nothing was sent, as `contracts/cli.md:372` requires. Add the exception to the data model. Evidence: `journal.cjs:810-812`.

## Acceptance criteria

### AC-08 (US-02) — domain invariant

> **Given** two films share a name or a studio identity, or a journal belongs to a different copy of the studio
> **When** the agent looks for the film's journal
> **Then** the agent does not mix their records, explains the mismatch, and asks the director which film is meant; if the director confirms that the journal is for this film, it is linked to the current project with its plan and history kept and its done steps shown as needing a recheck, otherwise it stays unchanged, and the answer is recorded so that the same question is not asked again
>
> — `spec.md §5, AC-08, verbatim` · full text: [spec.md](../spec.md)

### AC-10 (US-04) — authorization

> **Given** the director has not consented to a paid action
> **When** the next step would be a paid action, meaning any work not certain to run on the director's own computer, even if the director has just asked for that generation directly
> **Then** the agent does not start it, and names the model, the exact shots, the number of generations, and that it costs money before asking for consent once for the whole named list; a retry after a failure, another model, or more work needs new consent
>
> — `spec.md §5, AC-10, verbatim` · full text: [spec.md](../spec.md)

### AC-23 (US-08) — happy path

> **Given** the edit contains approved takes and sound
> **When** the director asks for the finished film
> **Then** before exporting, the agent confirms that every clip is available and names anything in the edit that the studio's export would lose, such as gaps, overlaps, speed changes, transitions, the start position of sound, or the picture shape, and offers to adjust the edit or hand it to an editor; export is marked done only when the result has the edit's aspect ratio, is at the edit's resolution or one the director chose, its length is within 0.5 seconds of the edit's length, and the director has accepted every named loss, with the accepted losses recorded in the journal; a loss that was not named beforehand keeps the export step open
>
> — `spec.md §5, AC-23, verbatim` · full text: [spec.md](../spec.md)

## Definition of Done

- [x] an undated film can be started or refused as another film, angles run only as a job, and accepted losses hold for the next export
- [x] the new tests fail before the fix and pass after it
- [x] the whole suite passes: `node --test "tests/skills/*.test.cjs"`
- [x] `node --check` passes for every changed script
- [x] no file under `backend/` or `frontend/` changed
