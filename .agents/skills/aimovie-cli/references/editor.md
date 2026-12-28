# Монтаж і 3D-превіз

CLI завантажує модулі TypeScript із frontend/src/lib та виконує дії Zustand у пам’яті Node. `timeline --project P` і `previs --project P` повертають поточний стан редактора. Для порожнього проєкту використовуються стандартні доріжки або стартові об’єкти. `call get_timeline` і `call get_previs_scene` показують дані без обробки.

Передай `{"actions":[["назваДії",аргумент1,аргумент2]]}` через --input. Дії виконуються послідовно. --preview обчислює результат без запису. Після перевірки повтори з потрібними параметрами без --preview для збереження. CLI перевіряє зміни на сервері перед PUT. Під час монтажу уникай одночасного автозбереження з відкритої вкладки.

## Монтаж

```json
{
  "project_id": "demo",
  "actions": [
    ["setTimelineFormat", {"aspectRatio":"16:9","width":1920,"height":1080}],
    ["addTimelineClip", "video", {"sourceType":"asset_image","sourceId":"A","name":"Парк","sourceUrl":"/assets/demo/images/park.png","trimOutSeconds":4}],
    ["addTimelineClip", "audio", {"sourceType":"audio","name":"Голос","sourceUrl":"/assets/demo/audio/ID/voice.wav","startTime":0,"trimOutSeconds":3}, "a1"]
  ]
}
```

Зберігай точний sourceUrl з бібліотеки або shot.video_clip_path. sourceType для кадру з відео є shot. Час у секундах. Перед змінами знайди clip.id у відповідній доріжці. Дії:

- addVideoTrack, addAudioTrack, removeVideoTrack(id), removeAudioTrack(id), setActiveAudioTrackId(id), setAudioTrackVolume(id, volume), moveAudioClipToTrack(clipId, trackId).
- addTimelineClip(type, clip, trackId), updateTimelineClip(type, clipId, patch), moveTimelineClip(type, clipId, direction) з up або down, renameClip(type, clipId, name), splitClipAtPlayhead(type, clipId, time), removeTimelineClip(type, clipId), rippleDeleteClip(type, clipId), unlinkClipGroup(clipId), removeTimelineClipsBySourceId(sourceId).
- Для зв’язаних кліпів дай однаковий groupId. Поля patch включають startTime, trimInSeconds, trimOutSeconds, speed, volume, fadeInSeconds, fadeOutSeconds, transitionIn і transitionOut. Перехід має форму `{"type":"dissolve","durationSeconds":0.5}`. Інші типи fade_black, fade_white, wipe_left, wipe_right.
- pushUndoSnapshot, undo, redo, addMarker, removeMarker, clearMarkers, toggleTrackLock, toggleTrackMute, toggleTrackSolo живуть у поточному процесі. У файлі монтажу зберігаються доріжки, кліпи, формат і fps. Для повної заміни є `call save_timeline` з body, що містить повний документ, і `save_timeline_post` як сумісний варіант.

## Експорт

`job render_timeline --project P` приймає `{"query":{"preset":"720p"}}`. Варіанти source, 720p, 1080p, 4k. Перевір result.video_url, file_size, get_render_status і list_renders. Вивантаж MP4 через download. Для монтажних програм використовуй `call export_edl --project P --out C:/work/edit.edl` або `call export_xml --project P --out C:/work/edit.xml`.

Серверний FFmpeg розташовує відеокліпи послідовно за startTime та змішує аудіодоріжки від початку. Для тривалості встановлюй trimOutSeconds. Звичайний рендер ігнорує переходи, швидкість, гучність, затримки звуку, перекриття та частину інших параметрів відтворення. Якщо завдання вимагає точного відтворення цих ефектів, використовуй окремий локальний монтаж через FFmpeg на отриманих файлах.

## Превіз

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

- Доступні персонаж character, декорація set, cube, sphere, cylinder, plane, cone, torus. Після addProxy прочитай ID. updateProxy(id, patch) приймає position, rotation, scale як масиви з трьох чисел і color. Є renameProxy, removeProxy, selectProxy, duplicateSelectedProxy та resetScene.
- Використовуй setTrajectory(patch), applyPreset з dolly, arc, crane або custom, setActionAxisAngle, setFocalLength, setAspectRatio, setDurationFrames. Точні значення з presets. Координати XYZ, обертання об’єкта в радіанах, нахил камери в градусах, фокусна відстань у мм.
- addKeyframeAtFrame(frame, position, target, roll, focal), setKeyframePosition, setKeyframeTarget, removeKeyframeAtFrame. Для окремих каналів addChannelKeyframe(channel, frame, value, ease), removeChannelKeyframe, toggleChannelKeyframeEase. Канали posX, posY, posZ, targetX, targetY, targetZ, roll, focal. Інтерполяція smooth або linear.
- addProxyKeyframe(id, frame, position, rotation, scale), removeProxyKeyframe(id, frame). `sample --project P` з `{"frame":24}` обчислює положення об’єктів, камери, напрям і поле зору. Для попереднього перегляду можна передати actions у sample.
- setDepthMode, setDepthRange, setRenderResolution. Для збереження цілісної сцени через API є save_previs_scene з body.version, proxies, proxyKeyframes, cameraChannels, trajectory та параметрами камери.
- `capture --project P` рендерить збережену сцену без екрана. Використовує геометрію Three.js і траєкторії студії, програмне освітлення та FFmpeg. Вигляд може відрізнятися від WebGL. Кліп передається як WebM до render_previs_to_mp4, результат у бібліотеці відео. Для вже записаного кліпу передай form.file, form.resolution і form.aspect_ratio напряму. Використовуй отриманий video_url для timeline або reference_video_path у режимі r2v.