# From storyboard to studio

Checked against the studio code on 2026-12-28 by reading it, without generating anything. If behaviour differs, trust the installed code and tell the user.

## Shot fields

Create shots with `create_shot` or the `shot` shortcut from [aimovie-cli](../../aimovie-cli/SKILL.md). Check `schema create_shot` first.

| Storyboard | Field |
| --- | --- |
| Number and short title | `name`, for example `03 Hand on the door` |
| Size | `shot_type`: wide, medium, close_up, extreme_close_up, over_the_shoulder, establishing, subsequent, insert, pov, aerial, two_shot. For a medium close-up use medium and say it in `description`. |
| What we see, start → end | `description` |
| Job, seconds, camera, link to the next shot | `notes` |

Order the shots with `reorder_shots`. The first frame saved in a scene becomes its establishing frame, whatever its `shot_type`, and later frames do not replace it. They use it as the reference for the place. Generate the wide view of the place first, even if the scene opens on a close shot, and approve its light and geography before the rest. To correct the anchor, set `establishing_frame_path` with `update_scene`.

## Framing: set zoom yourself

With an explicit `horizontal_angle`, the studio adds a framing tag to the prompt. The tag comes from zoom, and most presets have a zoom that contradicts their label: the Medium preset asks for "waist-up framing" in words while its tag says "close-up".

| Wanted size | Zoom | Tag |
| --- | --- | --- |
| Extreme wide | 0.5 | extreme wide shot |
| Wide | 1 | wide shot |
| Medium, two-shot | 3 | medium shot |
| Close-up | 5 | close-up |
| Extreme close-up, insert | 8 | extreme close-up |

- Presets whose label and tag differ: Medium, Close-Up, both OTS, both Dirty OTS, Low Angle, High Angle, both Dutch, both Reverse, and Clean. For these, pass the zoom from the table and state the size in the prompt. For over-the-shoulder start with zoom 3.
- Vertical angle: below -15 is low, -15 to 14 eye level, 15 to 44 elevated, 45 and above high.
- Horizontal angle: 0 front, 45 front-right, 90 right side, 180 back, 270 left side, 315 front-left. For over-the-shoulder presets (`composition_preset`), the studio turns the angle by 180° itself.
- Dutch tilt has no tag. Describe the tilt in words.
- `composition_preset: "pov"` sends no tag. Describe what the character sees.
- `prompt_override` replaces everything the studio adds, including reference instructions. Avoid it for normal frames.

The tag was written for a Qwen Image Edit add-on. How strongly other models follow it is untested.

## The studio's 180° warning

The warning compares only the horizontal angles of two shots, measured around the subject. A correct pair of singles in a conversation, one from front-left and one from front-right, can trigger it. Decide by the frame: each character keeps their side and looks towards the other. If that holds, tell the user the warning can be ignored here. Its absence does not prove that the cut works. The suggested reverse angle is the opposite angle, so check it the same way.

## Words the studio adds

- Frames receive the location, time of day, mood, and lighting of the scene. Mood adds content: mysterious adds "shadows and fog", romantic adds "soft focus". Choose neutral and describe the mood through staging and light when those additions would hurt.
- Video prompts also begin with the scene `description`. Keep it to the place and constant facts. An action written there is repeated in every clip.
- Naming a character in a frame prompt focuses on that character, and other characters may be left out. For a shot of two, name both.
- Words such as running, falling, or fighting add "dynamic action, characters in motion". For a frozen pose, use other words.
- The project's shared look (`look_prompt_suffix`) is stored but was not found in the code that builds prompts. Put the look in the scene and shot descriptions or in a style reference.

## Frame prompt

Write in English, in plain sentences: who is where in the frame, pose and look with direction, the prop or detail that matters, light source and side, then the size. Describe one frozen moment, normally the start state of the shot. Repeat the fixed list from the storyboard word for word. Keep names exactly as in the library.

Check that the references fit the model's limit. The standard Qwen Image Edit workflow has three slots, and the establishing frame may take one.

## Clip prompt

- Start from the approved frame. Describe only what moves, in the present tense, ending with the final pose. Do not describe again what the frame already shows.
- Pass the camera as `camera_movement.preset`, with one movement. The studio adds the words, so do not repeat or contradict them in the prompt. Values: static, dolly_in, dolly_out, pan_left, pan_right, tilt_up, tilt_down, crane_up, crane_down, orbit_left, orbit_right, handheld, zoom_in, zoom_out, dolly_zoom, truck_left, truck_right, pedestal_up, pedestal_down, arc_left, arc_right, shake, roll.
- The film's own video model is used unless the user names another one for this clip. The local drivers list LTX Video 2.3 and Wan up to 10 seconds, MiniMax H3 up to 15. Plan 3 to 5 seconds for a shot with a face, and trim in the edit.
- When the end pose matters, use a first and last frame. LTX Video 2.3 and Wan support this.
- For a cut to a new angle, pass the shot's own approved frame as `first_frame_path`. Without it, the studio may start the clip from the previous shot's last frame, which is right only for a continuous action. Prefer this to `skip_continuity: true`, which also drops the scene's description, mood, lighting, and character names from the prompt.
- Prompting advice for LTX in the craft library and online may be written for other versions. Try one clip before applying it to a scene.
