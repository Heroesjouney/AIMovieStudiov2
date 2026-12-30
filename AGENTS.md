# Instructions for AI agents

This repository contains AI Movie Studio 2 and the skills for making films in it. A skill is a folder of instructions in `.agents/skills/`.

## Use the skills

When a request matches a row, read that `SKILL.md` in full before acting, even if your tool does not list or load skills by itself. Open the files it links to only when the task needs them. If the user names a skill, use that one.

| The user wants to | Read |
| --- | --- |
| Open or start the studio | [aimovie-start](.agents/skills/aimovie-start/SKILL.md) |
| Learn how the interface works | [aimovie-tutor](.agents/skills/aimovie-tutor/SKILL.md) |
| Plan a film, continue it, or learn the next step | [aimovie-guide](.agents/skills/aimovie-guide/SKILL.md) |
| Decide how to stage or film a scene, or break it into shots | [aimovie-director](.agents/skills/aimovie-director/SKILL.md) |
| Do something in the studio: projects, frames, video, sound, editing, export | [aimovie-cli](.agents/skills/aimovie-cli/SKILL.md) |

Reply in the user's language, defaulting to Ukrainian. Users of these skills are not expected to be programmers.

## Maintain the skills

- `.agents/skills/<name>/` holds the only copy. Edit it there.
- `.claude/skills/<name>` is a symbolic link to that folder, for Claude Code. Do not replace it with a copy.
- For a new skill, add its folder, its link (`ln -s ../../.agents/skills/<name> .claude/skills/<name>`), and a row in the table above.
- `.agents/hooks/studio-gateway.cjs` is the shared hook that stops changes sent to the studio past its gateway. `.claude/settings.json` and `.codex/hooks.json` only run it. Codex users must trust the project and review the hook with `/hooks`.
- Keep instructions independent of any one AI tool. Give links relative to the file that contains them.
