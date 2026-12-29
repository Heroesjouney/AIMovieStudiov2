---
status: Accepted
owner: "neskor"
reviewers: ["Tech Lead", "Security Lead"]
updated_at: "2026-12-29"
feature_size: "S"
ticket: "none"
---

# 0004 — Ask the director for models instead of fixing defaults

- **Status:** Accepted
- **Date:** 2026-12-29
- **Deciders:** neskor

## Context

Today the gateway holds a table of default models and uses it whenever the agent names none. Each film should have its own models. One image model cannot do all the work: the starter model Z-Image draws from text only, while a frame that keeps a character's look needs a model that accepts reference images. The studio reports what each model can do.

## Decision drivers

- Spec AC-08: the director chooses, and the studio's defaults are never relied on.
- Spec AC-09: a missing model holds up only the work that needs it.
- The owner's decision during design: do not tie the tools to specific models; see what is installed, offer to install when needed, and ask.

## Considered options

1. **Ask, based on what is installed and what the work needs** — the tool lists suitable models, and the director chooses.
2. **Two image models in every plan** — the main one and one for frames with references, approved together.
3. **One main image model only** — anything it cannot do is refused until the director names a model for that shot.

## Decision outcome

**Chosen:** Option 1. It works with whatever the director has installed now or later, and keeps the choice with them. The other two decide in advance which kinds of models a film needs.

## Consequences

**Positive**
- The director can choose a model that is new in the studio without a change to the tools.
- The director learns at the right moment why another model is needed.

**Negative**
- The director gets one more question when the main model cannot do the work. They may answer it for the whole film, without a new plan approval.
- The tool must find out which files each model needs, and for some models it can only say "unknown".

**Neutral**
- The list of models that count as free stays, because it protects money and does not choose a model. A local model outside it asks for consent as paid work until it is added.
- Only the two starter models can be downloaded by the agent. For any other, it explains what to install.

## Links

- Spec: [spec.md](../spec.md) US-04, AC-08, AC-09, AC-10, AC-15
- SAD: [sad.md](../sad.md) §4
- Related ADR: builds on [skills-polish 0005](../../aimovie-skills-polish/adr/0005-require-consent-for-paid-generation.md)
