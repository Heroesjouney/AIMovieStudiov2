---
name: aimovie-cli
description: Operate the local AI Movie Studio 2 through a CLI, without screen access. Use for tasks inside the studio, including work with projects, screenplays, the library, scenes, storyboards, generation, cameras, 3D previs, audio, editing, export, and model settings.
---

# AI Movie Studio CLI

Carry out tasks yourself through the local FastAPI backend and the studio's modules. Reply in the user's language, defaulting to Ukrainian. When working with a project, do not open a browser, capture the screen, or edit storage files by hand. To launch the interface itself, use aimovie-start.

## Startup

Run commands from the repository root. They work in PowerShell and in bash or zsh; only setting a variable differs (`$cli = '...'` or `cli='...'`). Node 24 and an installed studio checkout are required. For an installation elsewhere, set AIMOVIE_ROOT. The CLI connects to http://127.0.0.1:8001. Specify a different local port with --base or AIMOVIE_URL.

```powershell
$cli = './.agents/skills/aimovie-cli/scripts/studio.cjs'
node $cli health
node $cli call list_projects
```

If the backend is unavailable, start only the backend with `node ./.agents/skills/aimovie-cli/scripts/start.cjs` and check health. The script reuses a healthy server, looks for Python in the project's .venv or venv and then on PATH (override with AIMOVIE_PYTHON), and writes logs to this skill's runtime directory. If a sandbox blocks local loopback, request permission for the specific local command. Before generating, check that the required driver and its dependencies are available. Start ComfyUI when needed by following the aimovie-start instructions.

## Working with data

- Find exact IDs with `call list_projects`, `call list_scenes --project ID`, `call list_shots --project ID`, or `overview --project ID`. Narrow large results with ConvertFrom-Json and Select-Object in PowerShell, or jq elsewhere. If a name is ambiguous, clarify the target.
- `routes shots` lists operations matching a name or path. `schema create_shot` returns parameters, nested schemas, types, and defaults. Both commands support --offline, which uses the schema snapshot in references/openapi.json. Calls use the live schema.
- `call OPERATION` accepts an object with path, query, body, or form. --project automatically puts project_id in the right field. Pass data as UTF-8 JSON through --input FILE, --input -, or --json. For arbitrary text, these patterns are convenient.

```powershell
@{body=@{name='Kitchen'; time_of_day='night'}} | ConvertTo-Json -Depth 30 -Compress | node $cli call create_scene --project demo --input -
```

```bash
node $cli call create_scene --project demo --input - <<'JSON'
{"body":{"name":"Kitchen","time_of_day":"night"}}
JSON
```

- For generation tasks, use `job`, `shot`, `clip`, or `regenerate`. Save the job ID and check the result in the project. For explicitly deferred execution, use --submit-only with --out to write the complete record, then `resume --input FILE`. Only one process should poll a given job. After an interruption, check the state and resume the previous job. Repeating the POST can create duplicates or new charges.
- Make changes only within the scope of the request. Before deleting, replacing, or running paid generation, identify the exact object, model, and amount of work the user asked for. For settings, supply secrets locally through stdin. In replies, show only the status of keys.
- Before writing a timeline or previs, check its current state. To review files, use `download` and local media analysis tools. After writing, re-read the changed object and check the file or status. Tell the user the result, the project name, and the path to the material.

## Reference by task

- [API and workflows](references/api.md) for projects, the library, generation, uploads, models, keys, and statuses.
- [Editing and previs](references/editor.md) for editor commands, trajectories, rendering, and export.

Local sign-in to the studio is disabled through AUTH_ENABLED. Tab selection, playback, interface zoom, and temporary browser state exist only in the current session. To work with what they show, use project data, frames, audio, and files. After an external change, the user can refresh the open project to see the result.
