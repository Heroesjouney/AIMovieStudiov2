---
status: Draft
owner: "neskor"
updated_at: "2026-12-28"
depth: "medium"
---

# Idea brief — aimovie-director

## 1. Raw idea

> зараз у нас іде робота у двох сесіях на скілами. Поки чекаю хочу із тобою побрейнштормита над наступними можливими скілами. Якщо я правильно зрозумів то уся ця студія є лише інструментом. Умовно я як некомпетентний незнаю як правильно робити відеокоентент (мультфілоьми фільми). ТОбто усі деталі операторські режисерські і так далі. Чи є сесн додавати відповідні скіли і вписувати їх у флоу?

## 2. Problem

- The owner does not know the directing and camera craft needed to make films (owner-reported).
- The studio offers shot and camera-movement presets, and `aimovie-guide` asks for shot size and angle, but neither the guide nor its production map explains how to choose them (source-verified, see §6).
- No film has been started, so no concrete failure has been observed (owner-reported: "я ще нічого не роблю. Лише налаштовую плагін").

## 3. Users

- A person who uses the studio without filmmaking knowledge; the owner describes themselves this way (owner-reported).
- Owner decision (2026-12-28): the skill is for all newcomers without filmmaking knowledge, not only for the owner. Their actual needs are an assumption; none have been consulted.
- They usually arrive with a vision of the film and lack the craft to carry it out (owner's expectation, not observed).

## 4. Why now

No urgency established. The owner is setting up the plugin and is considering the next skills while other skill work runs in parallel (owner-reported).

## 5. Out of scope

- Existing constraint: creative approval stays with the director, and artistic quality is not judged automatically (`docs/features/aimovie-skills-polish/spec.md` §3).
- The owner uses local models only (owner-reported earlier). Whether that limit applies to other newcomers is not established.

## 6. Risks

- Weakest assumption: craft advice in a skill will lead to visibly better films. Class: assumption; no film exists to test it on.
- The journal is being redesigned in `aimovie-skills-polish`, so integrating before that settles risks rework.

| Claim | Class | Source | Finding / limit |
|---|---|---|---|
| Presets exist without guidance on choosing by story | source-verified | `frontend/src/lib/cinematicPresets.ts` | 18 shot presets, 23 camera movements, one fixed coverage sequence; short descriptions only |
| Studio hints can conflict | source-verified | same file, `wouldCrossLine` | OTS Left (225°) then OTS Right (135°) counts as crossing the line; read in code, not run |
| The guide requires shot size and angle | source-verified | `.agents/skills/aimovie-guide/references/production.md` §3 | Says what to describe, not how to choose |
| A mature director skill already exists | source-verified | github.com/wuwangzhang1216/DirectorSKILL, SKILL.md v3.0.0, 2026-12-28 | MIT, 583 stars; covers beats, blocking, shot lists, continuity, prompts, editing, sound. Main file and part of the references inspected, not all |
| That skill beats a plain LLM request | unknown | its `evals/run.md` | Its tests check rule-following; no comparison with a plain request was found in the files read |
| Common professional order: story beats, blocking, then shots | source-verified | nofilmschool.com/how-to-plan-scene-coverage; studiobinder.com/blog/film-coverage; creativebloq.com/advice/storyboard-tips | Educational articles, not an industry standard; Creative Bloq read only to tip 3 of 17 |
| One camera move per shot; use the model's published camera terms | source-verified | ltx.io/blog/camera-movement-prompt-guide | Written for LTX-2.5; the studio uses LTX 2.3, so transfer is an assumption |
| Models recognise camera movement poorly | source-verified | arxiv.org/html/2506.21356v2 (ShotBench) | GPT-4o 48.3% on camera movement; tests understanding, not generation, and older models |

Research was read by helpers and inline; no film professional has reviewed it.

## 7. Recommendation

Owner decision (2026-12-28): the skill acts like a professional who takes the user's existing vision and refines the decisions according to established directing practice. It does not invent the film for them, and it is not limited to answering questions.

Owner decision (2026-12-28): when the vision conflicts with established practice, the skill says so directly once, explains what the scene would lose, and recommends a replacement or a way to strengthen the original intent. If the user keeps their choice, the skill carries it out as well as possible and does not argue again.

Owner decision (2026-12-28): the first version covers the storyboard only, as one skill called by `aimovie-guide`. It must beat a plain LLM request by building in researched best practice for video making.

Owner decision (2026-12-28): copy DirectorSKILL into the repository and adapt it. A first version is in `.agents/skills/aimovie-director/`, with the upstream MIT notice. Story, look, and editing with sound come later. The user keeps the final decision. Rejected alternative: separate skills per film profession, because the user would have to know which one to call.

Outcome: needs-evidence

## 8. Open questions

- Do the LTX-2.5 prompting rules hold for the studio's LTX 2.3? Consequence: prompt guidance | nonblocking | test on local clips | neskor
- Does the advice improve a result? Consequence: whether the skill is worth building in full | blocking | compare one short scene planned by a plain request, by DirectorSKILL, and by our draft, judged blind | neskor
