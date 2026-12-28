# Editing and 3D previs

The CLI loads TypeScript modules from frontend/src/lib and runs Zustand actions in Node memory. `timeline --project P` and `previs --project P` return the current editor state. An empty project uses the default tracks or starting objects. `call get_timeline` and `call get_previs_scene` show the data without processing.

Pass `{"actions":[["actionName",argument1,argument2]]}` through --input. Actions run sequentially. --preview calculates the result without writing it. After checking it, repeat with the required parameters and without --preview to save. The CLI checks for server-side changes before the PUT. While editing, avoid simultaneous autosaves from an open tab.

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

`job render_timeline --project P` accepts `{"query":{"preset":"720p"}}`. Options are source, 720p, 1080p, and 4k. Check result.video_url, file_size, get_render_status, and list_renders. Retrieve the MP4 with download. For editing software, use `call export_edl --project P --out C:/work/edit.edl` or `call export_xml --project P --out C:/work/edit.xml`.

The server's FFmpeg places video clips one after another in startTime order and mixes audio tracks from the beginning. Set trimOutSeconds to control duration. The standard render ignores transitions, speed, volume, audio delays, overlaps, and some other playback parameters. If the task requires these effects to be reproduced exactly, do a separate local edit with FFmpeg on the resulting files.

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
