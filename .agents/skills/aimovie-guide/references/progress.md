# Progress journal

Use $guide from SKILL.md. The journal path is AIMovieProgress/<key>/<project-name>.json. Spaces and special characters are replaced with hyphens. After renaming a project, update name through save. The folder key stays the same. Before writing, read the current key and revision. For a new project, pass revision 0 without a key. If there is no ID, create a draft. After the project is created in the studio, add projectId and createdAt to the same draft using its key. For an existing project, check both drafts and entries by ID. Confirm that the draft matches by goal and scenes before linking it. Do not create a second entry. Store only the facts you need, without secrets, signed URLs, or full API responses.

Here is an example of a new concept. Pass JSON through stdin, and pass the user's text as data. If PowerShell uses a different code page, set $OutputEncoding = [Text.UTF8Encoding]::new($false) for the current session.

```powershell
$event = @{
  revision = 0
  source = 'user'
  note = 'Agreed on the concept and format'
  changes = @{
    name = 'Night Forest'
    goal = '15-second video, 16:9'
    stages = @{ '1' = 'active' }
    next = 'Describe the action in the first scene'
  }
}
$event | ConvertTo-Json -Depth 30 -Compress | node $guide save
```

In bash or zsh, pass the same JSON through a quoted heredoc: `node $guide save <<'JSON'`.

To update, pass key and the latest revision. Change only the fields you need. The script keeps history and merges stages by number, and scenes, shots, and generations by id. The blockers array is replaced as a whole. Pass [] once the blockers are resolved. If nothing changed, save only a new decision or confirmation.

- source = studio for the CLI, local for local files, user for messages, and plan for suggestions. In note, state the decision or verified fact and the source of evidence. Use separate events for different sources. Pass verified = true only after checking the project's current state through the CLI. This updates verifiedAt.
- stages contains keys '1' through '5'. unknown means missing data, pending waiting, active work in progress, blocked an obstacle, done a confirmed result, and skipped omitted because of the goal. Mark done only when all required scenes have passed the stage. The script derives stage from the first unfinished stage. If that stage is unknown or all stages are closed, stage is null. Use stages to tell these cases apart.
- scenes and shots accept arrays of objects with id, stage, status, and evidence. For a shot, add sceneId and, if known, selectedTakeId. For a removed object, record removed = true and skipped, with evidence. Then recheck the project summary.
- generations accepts an array of objects with id, type, status, and, when available, shotId, modelId, error, result, takeId, and resumeFile. Statuses are described in [generation.md](generation.md). Do not replace historical IDs with new ones.
- After a successful write, use the returned key and revision. On a conflict, re-read the file, compare the changes, and retry once if they are compatible. If there is a lock, corrupted JSON, or an access denial, do not overwrite the data by hand. If needed, request permission for the progress folder. A lock left by a process that no longer exists is cleared automatically. If the lock error persists, check the PID and time in .write.lock and find out whether the write is still running. If list or save warns about a skipped journal, tell the user which one: its project is missing from the list, so do not create a replacement entry for it.
