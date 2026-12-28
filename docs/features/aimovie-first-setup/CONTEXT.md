---
status: Living
updated_at: "2026-12-28"
---

# Domain Context — aimovie-first-setup

## Glossary

- add-on node — a third-party extension that the generation engine needs for a particular model and that runs its own code. NOT a model file, which setup may download after consent.
- agent — the chat assistant that follows the skills and acts on the director's behalf. NOT the studio: the agent operates it.
- approved source list — the maintained record of where each starter file comes from, with its size, destination, license, and published checksum if there is one. NOT the result of an internet search made during setup.
- consent — the director's explicit agreement to a named download, test generation, or deletion of the test project. NOT acceptance of the offer to begin setup, which permits checks only.
- director — the person making the film, who does not write code or use a terminal. NOT a studio developer.
- first-time setup — the guided path from checking the computer to a confirmed test image and test video. NOT an ordinary start, which only opens the studio.
- generation engine — the separate program that creates images and video on the director's own computer. NOT the studio, which sends work to it.
- next skill — the skill the agent proposes after setup, with the reason it fits. NOT a skill the agent launches by itself.
- setup record — the saved local note of what setup confirmed, when, and with which models, together with the director's consents and any refusal of setup. NOT a film journal, which tracks one film.
- starter set — the smallest group of models that setup uses for one image and one short video. NOT every model the studio offers.
- test project — the separate studio project that holds only setup's test image and test video. NOT one of the director's films.
- unsuitable computer — a computer that does not meet, or cannot be shown to meet, the stated needs of the starter set. NOT a computer on which generation is proven impossible.

## Invariants

- A model can never be called ready until it has produced a real result that opens.
- Setup can never start a paid or remote generation.
- A file can never be downloaded without consent or from outside the approved source list.
- An incomplete file can never count as installed.
