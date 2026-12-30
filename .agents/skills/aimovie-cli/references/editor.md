# Editing and 3D previs

The CLI loads TypeScript modules from frontend/src/lib and runs Zustand actions in Node memory. `timeline --project P` and `previs --project P` return the current editor state. An empty project uses the default tracks or starting objects. `call get_timeline` and `call get_previs_scene` show the data without processing.

Pass `{"actions":[["setFocalLength",35]]}` through --input. Actions run sequentially. --preview calculates the result without writing it. After checking it, repeat with the required parameters and without --preview to save. The CLI checks for server-side changes before the PUT. While editing, avoid simultaneous autosaves from an open tab.

## Editing

```json
{
  "project_id": "demo",
  "actions": [
    ["setTimelineFormat", {"aspectRatio":"16:9","width":1920,"height":1080}],
    ["addTimelineClip", "video", {"sourceType":"asset_image","sourceId":"A","name":"Park","sourceUrl":"/assets/demo/images/park.png","trimOutSeconds":4}],
    ["addTimelineClip", "audio", {"sourceType":"audio","name":"Voice","sourceUrl":"/assets/demo/audio/ID/voice.wav","startTime":0,"trimOutSeconds":3}, "a1"]
  ]
}
```

Keep the exact sourceUrl from the library or shot.video_clip_path. The sourceType for a shot with video is shot. Times are in seconds. Before making changes, find clip.id in the relevant track. Actions:

- addVideoTrack, addAudioTrack, removeVideoTrack(id), removeAudioTrack(id), setActiveAudioTrackId(id), setAudioTrackVolume(id, volume), moveAudioClipToTrack(clipId, trackId).
- addTimelineClip(type, clip, trackId), updateTimelineClip(type, clipId, patch), moveTimelineClip(type, clipId, direction) with up or down, renameClip(type, clipId, name), splitClipAtPlayhead(type, clipId, time), removeTimelineClip(type, clipId), rippleDeleteClip(type, clipId), unlinkClipGroup(clipId), removeTimelineClipsBySourceId(sourceId).
- Give linked clips the same groupId. Patch fields include startTime, trimInSeconds, trimOutSeconds, speed, volume, fadeInSeconds, fadeOutSeconds, transitionIn, and transitionOut. A transition has the form `{"type":"dissolve","durationSeconds":0.5}`. The other types are fade_black, fade_white, wipe_left, and wipe_right.
- pushUndoSnapshot, undo, redo, addMarker, removeMarker, clearMarkers, toggleTrackLock, toggleTrackMute, and toggleTrackSolo live in the current process. The timeline file stores tracks, clips, format, and fps. For a full replacement, use `call save_timeline` with a body containing the complete document; `save_timeline_post` is a compatible variant.

## Export

Run `export check --project P` before rendering. `scenes` says which scenes are `ready`, `unfinished`, `empty`, `notInEdit`, or `leftOut`, and which clips are `unready` because their scene is not finished.

A finished film needs every planned scene: its video step finished or skipped, something to show, and a clip in the edit. A scene with a skipped video step stays in the film with its frames, which may enter the edit even before its storyboard is approved.

| Code | Next action |
| --- | --- |
| `export.scenes_not_ready` | Name the scenes in each list. Offer to complete them, to skip only their video step, to leave them out with `leave-out`, or to make a draft with `export draft`. Scenes in `notInEdit` need a clip in the edit, and clips of those in `leftOutInEdit` have to be taken out. Clips in `unready` belong to an unfinished scene, perhaps one outside the plan: finish it, or take the clips out with the usual consent |
| `export.nothing_ready` | There is nothing for a draft yet. Say what is `missing`. Scenes in `notInEdit` are ready and only need a clip in the edit |
| `export.not_saved` | The draft is in the studio at `file`, but it could not be read or saved to the place given with `--out`. Say why, and fetch it with `download` to another place instead of rendering again |
| `export.draft_holds_unready` | The studio renders the whole saved edit, and it holds clips of unfinished scenes. Name them, and offer to finish the scene or to take these clips out with the usual consent |

 The optional JSON preset is `{"preset":"720p"}`. Available presets are source, 720p, 1080p, and 4k. Report missing files and unapproved takes by shot or clip name. Uploaded media, stills, previs, and sound need to be available. Takes also need the director's recorded approval.

The renderer concatenates video in start order and mixes audio from the beginning. It ignores transitions, speed, volume, fades, audio delays, and overlaps. A clip without an end trim uses five seconds. Check the listed gaps and picture-shape changes, and offer to adjust the edit or hand it off. Record the director's agreement to each listed loss with `accept-losses`.

| Command | When to use it |
| --- | --- |
| `export film --project P --session NAME` | Every planned scene is ready, the edit is ready, and the director accepted every named loss. The file must match the edit's shape, resolution, and length within 0.5 seconds. Use `--out FILE` to also save a local copy. |
| `export draft --project P --session NAME` | The director wants to see the scenes that are ready. Call the result a draft and name the scenes in `leftOutScenes`. It finishes nothing and skips nothing. |
| `export edl --project P --out FILE` or `export xml --project P --out FILE` | Hand the files to an editor. It follows the rules of a draft. Tell the director beforehand that sound is excluded and the media must be relinked. Include the returned media list. |

If `export.mismatch` reports that a clip was skipped, the length differs, or another check failed, show the differences and keep the step open. A film without an export step records the result in its journal.

## Previs

```json
{
  "project_id":"demo",
  "actions":[
    ["setDurationFrames",120],
    ["setAspectRatio","16:9"],
    ["setFocalLength",35],
    ["setRenderResolution","720p"],
    ["applyPreset","dolly"],
    ["addProxy","character"]
  ]
}
```

- Available objects are character, set (scenery), cube, sphere, cylinder, plane, cone, and torus. After addProxy, read the ID. updateProxy(id, patch) accepts position, rotation, and scale as arrays of three numbers, plus color. renameProxy, removeProxy, selectProxy, duplicateSelectedProxy, and resetScene are also available.
- Use setTrajectory(patch), applyPreset with dolly, arc, crane, or custom, setActionAxisAngle, setFocalLength, setAspectRatio, and setDurationFrames. Get exact values from presets. Coordinates are XYZ, object rotation is in radians, camera roll is in degrees, and focal length is in mm.
- addKeyframeAtFrame(frame, position, target, roll, focal), setKeyframePosition, setKeyframeTarget, removeKeyframeAtFrame. For individual channels, use addChannelKeyframe(channel, frame, value, ease), removeChannelKeyframe, and toggleChannelKeyframeEase. Channels are posX, posY, posZ, targetX, targetY, targetZ, roll, and focal. Interpolation is smooth or linear.
- addProxyKeyframe(id, frame, position, rotation, scale), removeProxyKeyframe(id, frame). `sample --project P` with `{"frame":24}` calculates object positions and the camera's position, direction, and field of view. To preview changes, you can pass actions to sample.
- setDepthMode, setDepthRange, setRenderResolution. To save a complete scene through the API, use save_previs_scene with body.version, proxies, proxyKeyframes, cameraChannels, trajectory, and the camera parameters.
- `capture --project P` renders the saved scene without a display. It uses the studio's Three.js geometry and trajectories, software lighting, and FFmpeg. The look may differ from WebGL. The clip is sent as WebM to render_previs_to_mp4, and the result goes to the video library. For an already recorded clip, pass form.file, form.resolution, and form.aspect_ratio directly. Use the resulting video_url for the timeline or as reference_video_path in r2v mode.
