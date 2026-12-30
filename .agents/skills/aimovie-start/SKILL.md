---
name: aimovie-start
description: Start the local AI Movie Studio 2 application and ComfyUI for this user, verify readiness, and provide the browser link. Use when the user wants to open or run their movie studio without terminal commands.
---

# AI Movie Studio: startup

Work from the repository root. Reply in plain language, in the user's language, defaulting to Ukrainian. The user is not a programmer: execute the work yourself, rather than handing them terminal commands.

## Check the studio once

Run `node ./.agents/skills/aimovie-start/scripts/setup.cjs status` before opening the studio. [Studio check](references/setup.md) explains every answer.

- With `needed`, open the studio and run `check` without asking first, because it changes nothing. Report the result in plain words. If something does not work, say how to fix it and offer the choice: fix it now, or skip the check and go on to the film.
- With `passed` or `skipped`, open the studio and go straight to the films. Do not run or offer the check again unless the director asks for it.
- With `record.damaged`, briefly say that the saved check cannot be read and still open the studio. To continue, follow the recovery for this code in [Studio check](references/setup.md).

## Discover the current installation

- Read applicable AGENTS.md and the current README.md sections “Running the App (Day-to-Day)”, “Quick Start”, and “Troubleshooting”. Treat the installed documentation and configuration as authoritative if commands change. Do not fork, pull, stage, commit, or edit application source as part of routine startup.
- Check existing listeners and HTTP responses before starting anything. Reuse healthy services belonging to this app. Identify a port's owning process before treating it as this app; do not kill unrelated processes or quietly let Next.js switch ports.
- Find the existing Python environment and Node/npm installation. Inspect only relevant non-secret configuration values for ComfyUI location/URL; never print entire .env or settings.json files containing keys. Look for configured COMFY_DIR / COMFY_MODELS_DIR and existing ComfyUI process command lines, then common install folders on Desktop, Documents, and user home. Avoid an unbounded disk scan. Verify main.py belongs to ComfyUI, not this repository's backend.
- ComfyUI is a separate installation, not included in this repository. Prefer its existing launcher and Python environment, including a portable bundled Python if present. Let `check` decide what to ask, because it first establishes whether ComfyUI answers. If you still need its location to start it, ask in plain language where ComfyUI is installed; continue independent backend/frontend checks while waiting. Do not invent a path or install GPU packages/models blindly.

## Start and verify

The documented native workflow is:

| Component | Working directory | Command | Readiness |
| --- | --- | --- | --- |
| ComfyUI | Its verified installation folder | `python main.py` using its environment | `http://127.0.0.1:8188/system_stats` returns ComfyUI data |
| Backend | Repository's `backend` | `python main.py serve --reload` using its environment | `http://localhost:8001/health` returns healthy JSON |
| Frontend | Repository's `frontend` | `npm.cmd run dev -- --hostname 127.0.0.1 --port 3000` on Windows | `http://localhost:3000` serves this app and its `/api/projects/` proxy works |

- Use the configured ComfyUI URL if different. A configured remote service or an explicitly chosen cloud-only setup should be respected; cloud-only usage does not need local ComfyUI. Do not silently replace the requested local workflow with cloud services or Docker.
- Start services as separate persistent background processes with explicit working directories, preserving them after this turn. On Windows use `Start-Process -WindowStyle Hidden` and redirect stdout/stderr to distinct logs under this skill's `runtime` directory. To start only the backend on any platform, you can use `node ./.agents/skills/aimovie-cli/scripts/start.cjs`. Record process IDs, executable paths, working directories, URLs, and timestamps there, without credentials. Check recorded IDs against process identity before reuse or stop operations. Never use a single blocking shell command for all three services.
- If dependencies are missing, identify the concrete prerequisite. Routine documented project dependency setup may be performed when authorized by the invocation/environment; use an isolated Python environment rather than installing globally. Respect permissions/network constraints and explain an actual blocker simply. Do not claim setup is already complete merely because the README assumes it.
- Poll with short HTTP timeouts and bounded waits (normally up to 120 seconds per service, with updates during longer startup). Inspect the relevant log on failure. Try a targeted reversible correction when supported by evidence, then stop retrying if the same error persists. No large model downloads, paid generation, source upgrades, or unrelated configuration changes as startup checks.
- ComfyUI readiness does not prove the required models are installed. Distinguish “interface ready”, “local generation service ready”, and “generation not yet tested”. Do not generate media merely to test startup.

### Backend start codes

- `studio.unexpected_service` means port 8001 is already occupied. Explain that another service is using the port or did not answer. Leave it running.
- `studio.part_missing` names the missing part in `details.part`. Explain whether the studio files or its Python environment are missing before trying to launch it.
- `studio.start_failed` means the backend stopped or failed its readiness check. Use `details.log` when a log path is available. Tell the director which part failed and report frontend and local generation readiness separately.

## Finish for the user

Once verified, lead with a clickable `[Open AI Movie Studio](http://localhost:3000)`, with the link text in the user's language. Briefly state whether local generation is available. Then lead on to the films:

- Run `studio.cjs films` from the [CLI](../aimovie-cli/SKILL.md). With no film, offer to create the first film. With one or more, continue the one the director means, or ask which.
- When the director agrees, or already said what they want to do, continue with [aimovie-guide](../aimovie-guide/SKILL.md) in the same conversation, without the director having to name it.
- If a question from the check is still open, ask that first.

The main link is the application, not the backend API explorer. Include ComfyUI's link only as a useful secondary link.

If anything is blocked, clearly label what is available and what failed; never announce full readiness after only starting processes. Keep diagnostic details out of the main response unless needed. Explain that the app remains available while its services and the computer are running. Offer to stop it for them; stop only verified app processes when asked, preserving projects and generated files.
