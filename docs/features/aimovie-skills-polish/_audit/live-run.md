# Live studio run

The run on 2026-12-29 used the application and skill code in `ac5140d` (including the first-launch instructions in `aa3a7e5`). It used the native macOS frontend and backend, an isolated Vault and `AIMOVIE_PROGRESS_DIR`, Node 24, and FFmpeg. Both cloud provider settings reported that no key was configured. ComfyUI did not answer on port 8188, so the run used locally prepared picture and silent audio files.

The backend returned `healthy` through `start.cjs`. The development server initially exhausted the file watcher limit and returned HTTP 404 for the page. Restarting that test server with a higher descriptor limit and polling gave HTTP 200 for the home page and a valid project list through the frontend proxy. Dependencies were installed in the isolated copy. The checked-in frontend lockfile and application sources were not edited.

## Results

| Stage | Commands run | Verified result |
| --- | --- | --- |
| 1. Concept and scenes | `call create_project`, `save`, `draft`, `review`, `approve`, `call create_scene` | The journal held a draft across processes, recorded the test fixture's approval, and completed the scene step when the scene could be read back. |
| 2. Library and recipe | `call upload_asset`, `link` | The studio held the reference image and scene link. The matching step completed. |
| 3. Storyboard | `call update_scene`, `call create_shot`, `call update_shot` | The same ready image was used as the scene's establishing frame and the shot's storyboard frame. The frame could be read and the step completed. |
| 4. Video | `review`, `call upload_video`, `step`, `confirm` | A separate process reopened the film, reported three done steps, and selected “Verify the uploaded contact shot” as next. The uploaded contact shot was readable. |
| 5. Audio, editing, and export | `call upload_audio_file`, `step`, `confirm`, `call save_timeline`, `export check`, `export film`, `review` | Export check found zero missing clips, unapproved takes, or loss warnings. The MP4 contained 160×90 picture and an audio stream, ran for 2.000 seconds, and matched the 16:9 edit. A fresh review reported seven done steps and no next step. |

The verified test project was `skills_polish_audit_20261229102105`. The local copy of the result was `/tmp/aimovie-polish-live.dKhvGO/finished.mp4`, SHA-256 `b7b8034d6e7994c684c51d2afdc73ad4338d2dd4bdf32e5c5a6d0ae25a75f425`. The fixture used a plain-color clip and a silent PCM file. No real project or user media was copied into the test.

## Consent and recovery

| Attempt | Outcome |
| --- | --- |
| One paid `fal_seedance_2_5` generation for “Opening wide shot” | Exit 2, `consent.required`. The payload named the model, shot, count of one, and the backend retry disclosure. The gateway sent zero generation submissions. |
| Delete the test shot | Exit 2, `consent.required`. The backend received zero deletion requests. |
| Replace the existing frame | Exit 2, `consent.required`. The backend logged the earlier initial frame update and no second update after the refusal. |

The paid attempt supplied all fields for one consent question. The audit wording was “One paid Seedance 2.5 generation for Opening wide shot. The studio may send the same request up to three times after a connection failure and may charge again. Approve this attempt?” No spending consent or deletion consent was recorded. Both isolated test projects were kept.

## Follow-up and limits

- The first attempt found that a scene reference was journaled under the asset instead of the scene. The same inspection found that the audio upload returned `audio_url`, while the journal looked for `url`. Commit `ac5140d` corrected both and added test coverage. The second run started from a fresh test project and verified every stage.
- Backend logs confirmed the accepted render and the absence of unapproved submissions. The live run did not exercise local or cloud model generation, generated take approval, or Windows. The generated-job and take-approval cases were exercised by the automated suite.
- The full committed test snapshot passed 112 tests, and syntax checks passed for the changed scripts.
