## Asset Library Performance: Real Thumbnails, Persistent Mount, Lazy Decode

The library took seconds to expand because the "thumbnail" field was a lie — it aliased the full-resolution primary PNG. Every expand fetched and decoded ~40MB of lossless PNGs (avg 1.9MB, max 4MB each × 22 assets) to render 60px grid squares, and PNG decode of that volume froze the main thread.

Three compounding fixes:

1. **Real server-side thumbnails** — Pillow-resized 256px JPEGs (q82), generated at asset save time (upload + save-generated, both create and update paths) in `routes_assets.py`. Planet master: 1.4MB PNG → 8.3KB thumb, a ~170× reduction per image. All 22 existing assets backfilled; backend restarted; verified 22/22 serving.
2. **Keep-mounted library** — collapse no longer unmounts `AssetLibrary`; it hides via CSS. React state, fetched data, and decoded images survive collapse, so re-expanding costs nothing after the first open.
3. **Lazy/async image attributes** — `loading="lazy" decoding="async"` on all MediaLibrary `<img>` tags; offscreen images no longer decode eagerly at mount.

## The Vanilla Qwen Regime: Quality Pipeline Overhaul, Compositor Seclusion

### The turbo overshoot discovery — why everything was painterly
- The Generate tab workflow loaded qwen_image_2.1_turbo LoRA (a 4-8 step
  distillation accelerator) unconditionally. At any quality step count the
  compressed trajectory overshoots and overworks texture into a painterly,
  matte-painting finish. Meanwhile the ring chain — no turbo, 28 vanilla
  steps — produced photographic landscapes. Same base model, opposite texture.
- Driver now neutralizes the turbo LoRA (strength 0) whenever steps >= 16 —
  distilled acceleration exists only to enable few-step rendering, and has no
  purpose in the many-step regime. Fast drafts (steps < 16) still engage it.

### Official qwen baseline adopted everywhere
- Qwen-Image official inference: 50 steps, true_cfg 4.0. The 8-step/cfg-1.0
  regime was Lightning-LoRA-specific and had contaminated every default in
  the app. New baselines: Generate panel defaults steps 32 / cfg 4.0;
  establishing shots hardcode 32/4.0; coverage inheritance floors to 32/4.0
  even for pre-fix legacy masters.
- Steps/cfg auto-pairing in the UI: >= 16 steps pairs cfg 4.0 (vanilla),
  below pairs 1.0 (turbo) — the mismatch in either direction is the bug
  class this whole episode taught.
- Negative prompt channel is live for the first time in project history
  (mathematically inert at cfg 1.0).

### Resolution honesty
- Type-aware aspect presets at the full ~2MP envelope: locations get cinematic
  ratios (2176x912 default, widescreen, vista, vertical canyon); characters
  full-body/bust/sheet; props square/horizontal/tall; vehicles profile/wide/box.
  The old "Wide 1280x720" preset secretly downgraded render density — a preset
  must never be a trap.
- CRITICAL FIX: megapixels now derives from canvas dimensions for ALL types —
  previously reset to null for non-locations, and the driver filled null with
  1.0MP, silently halving every character/prop/vehicle render.
- Location canvas snap is assertive at type-switch time rather than conditional
  on the previous size being exactly 1024.

### Prompt enhancement infrastructure
- Enhance with AI button in Generate: text-only VL query (image input is
  optional on AILab_QwenVL) rewrites terse ideas into dense craft language,
  type-aware. Photographic anchoring rules hard-encoded: process language
  (camera/film/lens/DoF) not claims; 8K/unreal-engine class tokens banned
  (they invoke CGI aesthetics, not photography); deep focus for landscapes;
  "photograph" must anchor the start.

### Lightbox/modal compositor seclusion
- Multi-day ghosting bug: shot-panel/compass ring thumbnails painted through
  even opaque z-200 overlays. Root cause: elements inside 3D-transformed
  contexts composite into GPU layers that desync from z-order in Chromium —
  hit-testing reported correct order while pixels disagreed. Not fixable in
  CSS because CSS was never wrong.
- The cure is seclusion, not stacking: while any lightbox or asset modal is
  open, the entire app root is visibility-hidden (body[data-lightbox] flag,
  refcounted for nesting). Asset modal portaled to document.body so it
  survives the hiding. Verified pixel-perfect in live reproduction.

### Operations
- ComfyUI pre-flight health check: /system_stats ping before job acceptance,
  fails fast instead of 15-minute silent void.
- Generation job persistence: ComfyUI prompt_ids persist to disk per status
  transition, rehydrated at driver init — backend restarts resume polling
  in-flight renders instead of orphaning them.
- Ring build errors surface in the UI (red text under the button) — no more
  devtools archaeology.


## Angle Ring Canon: Asset-Level Ownership, Exterior Breakthrough, Operations Hardening

### Ring generation completed and wired end-to-end
- Chained ring endpoint (POST /scenes/{project}/{scene}/ring): renders 90/180/270
  sequentially from the master alone — location product photos proved to be active
  poison (showroom drag), so master-only anchoring is architectural law. Each member
  references master + all prior members so invention propagates coherently.
- Angle-aware reference selection in coverage compile: the nearest ring view within
  60 degrees rides into references alongside the master (0-deg excluded — it IS the
  master). Compass thumbnails in the orbit widget with proximity emphasis: ring
  thumbs grow and brighten when the camera approaches a canon direction.
- Ring chip in scene card header: build/building/ready states, expandable viewer
  strip with lightbox, rebuild link.

### Rings belong to places: asset-level ownership
- Architectural pivot: angles are a property of the place, not one frame of it.
  Location assets now carry their ring (POST /generate/location-ring) — chained
  90/180/270 renders stored in the asset folder, metadata travels with the asset.
- Compile precedence: coverage shots prefer a ringed recipe location's canon;
  scene-chained ring survives as fallback for scenes without ringed locations.
- Scene enrichment: scenes borrowing a ringed location expose its views as their
  own angle_ring — compass, proximity emphasis, and reference selection work
  unchanged regardless of which ownership model supplied the canon.
- "Build angle ring" button in the asset detail panel with live progress.

### Prompt engineering: the hard-won lessons encoded
- Never say "empty room" — reads as absence-of-context and invites the white void.
  Describe the environment positively so the place itself is the subject.
- CFG 1.0 means negatives are decorative — the positive prompt is the only channel.
- Prompt nouns are construction orders: "walls, windows, ceiling" literally built
  walls into the alien planet exteriors. First fix (neutral language) was
  insufficient — the multiangle LoRA is a turntable model and boxes unbounded
  landscapes into dioramas regardless.
- BREAKTHROUGH: anti-boundedness dialect validated on the alien planet master —
  "camera rotates in place", "endless wilderness stretching to the horizon in
  every direction", "open sky overhead, no walls, no ceiling", "terrain continues
  unbounded" — defeated the container prior. Verified visually: open sky, correct
  spire displacement, repositioned suns, coherent grade.
- Dual-dialect system: a one-shot VL classification (interior/exterior) selects
  the ring prompt dialect at build time. Exterior verdict gets anti-container
  language; interior/uncertain gets bounded-volume anchoring (validated office
  chain). Uncertainty defaults interior — boxed exteriors are catastrophic,
  relaxed interiors still have the master anchoring them. Wired into both the
  asset ring and the scene fallback ring.

### Location generation quality ladder (Generate panel)
- Landscape scaffold: location prompts auto-enriched with cinematic wide-shot /
  atmospheric-depth / scale / directional-light language — short prompts starve
  the CFG-1.0 pipeline and render muddy without it.
- Type-aware defaults: locations get 2176x912 canvas (~2MP at 2.39:1 — correct
  for both z-image native density and qwen megapixels) and 2.0 megapixels;
  subjects keep square 1024 / auto. User-customized values always respected.
- Pixelation root-caused: z-image txt2img renders width x height natively — the
  megapixels knob is a qwen-only concept (ImageScaleToTotalPixels), so the
  "model doesn't support resolution" message meant the canvas itself was the
  density control all along.

### State-loss and operations hardening
- Candidate-loss fix: poll completion delivered into unmounted panels vaporized
  results. pendingCandidates moved to the global store; panels hydrate on mount.
- Immortal-spinner fix: async ring builds die with the process, so orphaned
  "building" markers (scene rings and asset rings) are swept to honest "failed"
  at startup with rebuild instructions.
- Building-state poll: scenes list slow-polls whenever any ring is building —
  no more manual refresh regardless of who started the build.
- Ring render dimensions follow the scene's own aspect from scene DNA instead
  of a hardcoded size.
- THE ZOMBIE ERA ENDS: --reload removed from backend operation. Windows socket
  inheritance let orphaned uvicorn workers serve stale code through inherited
  sockets across multiple incidents (404s on existing endpoints, phantom version
  lottery). Backend now runs as a single deterministic process — the server you
  have is the code you have. Manual restart after backend edits.


## [IN PROGRESS] Coverage-system build — approved full build, blueprint ready

## Pre-Upscale Chain: Punch-In Sharpness Fix
- Root-caused coverage pixelation: crops (192-309px) were stretched 4-7x by pure Lanczos
  interpolation before diffusion — zero detail added, softness inherited by the render.
- Fix wired into qwen_punchin workflow: crop -> 4x-UltraSharp AI upscale -> Lanczos
  remainder -> img2img. The AI upscaler hallucinates real edge/texture detail into the
  input, so diffusion starts from rich pixels instead of interpolated mush.
- Validated: facial detail, hair strands, skin texture clearly resolved at zoom 7 — the
  uniform-softness ceiling broken. DoF contrast now readable (sharp subject, melted
  foreground/background) because a sharp plane finally exists.
- Scene DNA: style/aspect moved to scene recipe (create + inline editors on selected
  scene); shot creation never asks — master inherits scene, coverage inherits master,
  backend carries style tokens into coverage prompts automatically.
- Orbit tuning: angles LoRA 0.9 -> 1.1, rotation reinforcement + frozen-moment pose
  pinning + master scene-state carry-over in coverage prompts.


## Direct-Manipulation Framing
- Crop rectangle is draggable in the composition preview: frame placement is now a direct
  spatial decision, independent of focus. Thirds buttons become quick-snaps, not the only
  option. 'free frame x' reset returns to subject-aimed framing. Backend accepts explicit
  frame_cx/frame_cy overriding focus-derived composition; DoF focal plane stays on the
  focus point regardless — framing and focus are independent decisions, as in real
  cinematography.
- Vertical composition (Headroom control): upper/middle/lower thirds — tight headroom =
  intensity, low subject = isolation.


## Filmstrip Redesign + Derive-From-Any-Shot
- Storyboard is now a horizontal filmstrip: sprocket rails, master pinned at position zero
  (wider, amber-ringed), coverage in sequence, dashed + card for creation, skeleton/spinner
  states on rendering cards. Coverage batch bar merged away — presets in the creation drawer
  already covered the same ground in craft form.
- Creation drawer is visual-first: live composition preview (same size as camera widget)
  showing the exact crop rectangle, rule-of-thirds gridlines, dimmed out-of-frame area,
  click-to-override focus, ORBIT badge when the angle leaves crop territory. The crop IS
  the frame — visible before the 80s render commits.
- Derive-from-any-shot: every frame card has a branch action — derive coverage from ANY
  existing frame, not just the master. Essential for angle coverage (the master can't
  supply pixels for angles it doesn't contain). Backend anchor_frame override routes
  punch-in crop, refs, orbit baseline and VL auto-focus off the anchor; scene-level
  inheritance unchanged.


## Coverage Surface Convergence
- Scene Coverage panel moved out of ShotDetail and into ShotComposer, anchored to the
  scene master — batch coverage operations (ladder/orbits/action beats) are master-level
  operations and now live where the master lives. ShotDetail no longer carries creation
  surfaces; it's inspection + regenerate only.
- ShotCreatePanel: composition + lens controls added beside the focus picker; style/aspect
  dropdowns hidden for coverage shots (they were mechanically inert inheritance traps) —
  replaced with 'inherits master aspect & style' note. Focus warning demoted: auto-aim is
  default, click is override.
- Orbit blind side closed: coverage shots 60°+ off the master azimuth now include the
  character turnaround as a second reference — the far side of a character is unrenderable
  from a front-view master alone.
- Design rule now enforced in UI: master = scene DNA (aspect/style set once); per-shot
  controls are only genuinely per-shot (angle, zoom, focus, composition, lens, action).


## Composition + Lens Controls for Coverage
- Composition param: center / left_third / right_third — pure crop geometry placing the
  subject on the rule-of-thirds line; the DoF focus transform follows automatically
  (validated: focus_out_x=0.67 exactly on the right third, subject framed with negative space).
- Lens override (35/50/85/100mm or auto-zoom-laddered): drives prompt lens grammar AND
  decouples DoF strength from zoom — 100mm forces max bokeh even at moderate zooms.
- CoveragePanel: composition segmented control + lens dropdown in the punch-in section;
  focus hint updated (auto-aim default, click = override).
- DoF focus_range 0.15 -> 0.10 (0.15 swallowed the office's compressed depth range).
- Known ceiling: punch-in sharpness is bounded by crop-upscale input softness
  (309px -> 1344px before diffusion); de-quant switch + Polish 4x are the sharpness levers.


## Auto-Focus: VL-Aimed Punch-Ins (Zero-Click Framing)
- Punch-ins now auto-aim at the scene's subject: on first use per master, the backend
  queries Qwen2.5-VL (bbox grounding prompt) for the main person's bounding box,
  normalizes pixel coords, aims at upper-body third (face/chest), and caches the
  result per master frame. Manual focus clicks remain as override.
- Root-caused three parse/cascade bugs: VL point-estimates too imprecise (switched to
  trained bbox grounding), coords are absolute pixels not 0-1000 (per-axis divide by
  real image dims), and the digit in `bbox_2d` poisoned naive number extraction
  (bracket-scoped regex).
- Validated end-to-end: crop x=594 exactly on subject vs x=517 dead-center before;
  subject centered in frame with zero clicks.
- DoF focus_range widened 0.08 -> 0.15 (uniform-softness fix — focal band too narrow).


**Status: NOT STARTED (blueprint complete, zero code written). Session ended at context limit.**

### Completed in prior session (audits + fixes, all verified tsc/syntax clean)
- ShotComposer/ShotDetail: stopped pinning legacy recipe steps/cfg on regeneration (turbo-era trap)
- CameraAngleWidget: stale drag-plane closure fixed (positionRef), zoom slider max 10, previous-shot marker drop-lines fixed
- MultiAnglePanel: 1024x1024 -> 1344x768 (was center-cropping the master via workflow node 142 ImageScale crop:center!)
- backend `QWEN_MULTIANGLE_PROMPTS` (core/schemas/camera.py): added rotation reinforcement hints to all 7 rotation presets (was bare grammar, empirically insufficient per angles_to_mva_prompt docstring)
- routes_shots.py /angles endpoint: strips <mva> segments from base_prompt before prepending preset (double-trigger guard)

### BUILD BLUEPRINT — execute in this order

**1. `backend/core/workflows/qwen_punchin.json`** (copy loader nodes 37/38/39/67/126/142/79/80 structure from qwen_image_edit.json):
- Keep TextEncodeQwenImage21 (node 126) for text+reference conditioning; image_1 = FULL master resized to {width}x{height} via node 142 ImageScale
- NEW chain for the latent: LoadImage master -> ImageCrop {crop_x},{crop_y},{crop_w},{crop_h} -> ImageScale to {width}x{height} lanczos -> VAEEncode -> wire into KSampler latent_image INSTEAD of 126 output 2
- KSampler: copy edit workflow exactly (euler/simple, steps 8, cfg 1, turbo LoRA chain fine — no rotation needed so turbo harmless), denoise {denoise} default 0.6
- output VAEDecode -> SaveImage prefix qwen_punchin
- KSampler model input chain: 37 UNET -> 89 turbo -> 67 QwenImage21Cache -> KSampler (match edit workflow exactly; check whether edit workflow chains 143 angles LoRA — if yes, OMIT it in punchin, no rotation wanted)

**2. Driver (comfy_image.py)**: register `qwen_punchin` model id; extend param injection for crop_x/crop_y/crop_w/crop_h. Crop geometry v1: center-crop derived from zoom factor — zoom z => crop fraction f = 1/(1+z*0.45) ish (calibrate: medium z~3 => crop ~45% of width; close-up z~5-6 => ~30%; XCU z~8 => ~20%), centered horizontally, vertically biased to upper-middle (subject heads). Focus-point override later.

**3. Routing in `/frame` (routes_shots.py)**: when model resolves to qwen_multiangle AND a master exists AND |requested_h - master_h| < 30 deg AND zoom INCREASES vs master => redirect to qwen_punchin with computed crop; else orbit path unchanged. Master h/zoom read from establishing shot's generation_recipe.

**4. Coverage endpoint**: POST /projects/{pid}/shots/{shot_id}/coverage — body: list of coverage items {kind: punchin|orbit, preset: medium|close_up|xcu|side_l|side_r|3q_l|3q_r|back}. Creates real shot records (shot_type correct, sequence_order after master, scene inherited), queues generation per item with correct mechanism. Returns job ids per shot.

**5. Frontend `CoveragePanel.tsx`** (replaces MultiAnglePanel+VariationPanel inside ShotDetail): two sections — PUNCH-INS [Medium][Close-up][Extreme CU] and ORBITS [3/4 L][3/4 R][Side L][Side R][Back] — multi-select + "Build Coverage" button, results poll and auto-refresh; NO vault round-trip. Delete VariationPanel.tsx and its import; remove MultiAnglePanel or repurpose internals.

**6. Validate against live ComfyUI (127.0.0.1:8188): submit punchin graph JSON validation first, then one real render on master `/assets/default/images/494639f6-...qwen_edit_02626_.png` (in backend assets dir), compare with proven experiment output.**

### Key facts
- qwen_image_edit.json nodes: 37 UNET, 38 CLIP, 39 VAE, 89 turbo LoRA, 126 TextEncodeQwenImage21 outputs [positive, negative, latent], 67 QwenImage21Cache wraps model (67 input model <- 143 in multiangle; CHECK edit), 3 KSampler inputs: model<-67, positive<-126:0, negative<-126:1, latent<-126:2
- Proven experiment: crop+img2img denoise 0.6, ~60-90s, zero compositing — crop IS the camera
- Punch-in rule: same-direction zoom (|dAz|<30) = crop geometry; orbit = angles LoRA at 0.9, 20 steps, NO turbo
- ImageCrop is core ComfyUI (x,y,width,height static ints — must be injected as params)

# Changelog

All notable changes to AI Movie Studio 2 will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

---

## [Unreleased]

### Added

#### Long Take Scene Continuity
- **Scene context prompt prefix** — Long Take segments now inherit the same scene-context prompt prefix as regular video generation: scene description, time of day, mood, lighting, and character names are prepended to the global prompt so every segment shares the scene's visual identity. A new `_build_scene_context_prefix()` helper centralizes this logic so Long Take and regular video don't drift apart.
- **Establishing frame injection** — When the user has not supplied a first keyframe image, the scene's establishing frame is automatically injected as the first keyframe. The long take starts from the scene's established composition instead of a model-invented one. Injection happens before T2I identification so the injected frame doesn't trigger text-to-image generation.
- **Reference images for Long Take segments** — `LongTakeRequest` now accepts `reference_image_paths`. The establishing frame is auto-injected as a reference image for every segment (scene identity lock), matching the regular video path. User-provided reference images are merged with the establishing frame. Each segment's `VideoGenerationRequest` now carries `reference_image_paths` through to the driver, so FLF2V workflows with reference-image placeholders are populated instead of stripped.
- **Frontend establishing-frame hint** — Camera Director shows a small indicator below the keyframe cards when the establishing frame will be automatically used as the first long-take keyframe. Only visible when Long Take mode is on, the first keyframe is empty, the scene has an establishing frame, and continuity isn't skipped.
- **`skip_continuity` honored** — All Long Take scene-continuity features (prompt prefix, establishing-frame injection, reference-image injection) are gated on `skip_continuity`. Freestyle long takes and explicit opt-out preserve the original behavior.

### Fixed

#### Polling Race Conditions (Sequential Polling)
- **Overlapping async polling eliminated** — All 10 polling surfaces across the app previously used `setInterval(async () => ...)` patterns that could overlap requests when a status call took longer than the polling interval. Since status endpoints mutate state (persist takes, advance segments, download audio, save assets), overlapping polls could double-persist, double-download, or race on file writes. Every polling surface now uses a sequential `setTimeout` chain that schedules the next poll only after the previous completes.
  - `useGenerationPolling.ts` (shared hook) — sequential chain with cross-instance liveness guard
  - `CameraDirector.tsx` — 3 pollers (long take, regular video, resume) converted
  - `GenerationPanel.tsx` — 2 pollers (resume, generate) converted
  - `DialoguePanel.tsx` — 3 pollers (speech, music, foley) converted
  - `AudioPanel.tsx` — TTS poller converted
  - `AssetDetailPanel.tsx` — 2 pollers (analysis, sheet) converted
  - `TimelineEditor.tsx` — render poll converted

#### Shared Polling Hook Ownership
- **Cross-instance liveness guard** — The shared `useGenerationPolling` hook now tracks the active timer ID in a module-level map. The poll chain re-schedules only if its own timer ID is still the registered one for the job. This single guard handles every stop path: `stopPolling()`, store-sync cleanup, takeover from another instance, and `reset()`.
- **Stale completion rejection** — A `runRef` counter invalidates completion callbacks from old hook instances so a previous instance can't fire `onComplete` or cancel a replacement instance's polling.
- **Ownership-aware reset** — `reset()` only removes the active frame job from the store if the current instance owns it, preventing a stale instance from clearing a replacement's job.
- **Elapsed timer lifecycle** — The elapsed timer now starts and stops in the correct order and is cleared alongside the poll timer on `stopPolling()`.

#### Panel Cleanup & Unmount Safety
- **Polling cannot restart after unmount** — `GenerationPanel`, `CameraDirector`, `AudioPanel`, and `TimelineEditor` now use `mountedRef` / generation-token guards checked after every `await`. A delayed response arriving after unmount or reset is discarded without scheduling a new poll.
- **DialoguePanel dependency array fix** — The speech/music/foley poll effects previously depended on the full job object, which restarted the interval on every progress update. The dependency array now keys on `jobId` and terminal status, keeping the chain uninterrupted during progress.

#### Audio Finalization Concurrency
- **`_audio_status_inflight` guard** — `get_audio_job_status` now tracks in-flight status requests per job. Concurrent polls return `processing` while another request is finalizing, preventing double-downloads.
- **`finalizing` state transition** — The job is marked `finalizing` before the audio download begins. Subsequent polls see `finalizing` and skip the driver check, returning the in-progress state until the download finishes.
- **Filesystem/download failure recovery** — Filesystem errors or download failures during finalization now produce a terminal `failed` status instead of leaving the job stuck in `finalizing`.
- **Cancelled download is retryable** — If the download is cancelled (e.g. `CancelledError`), the job is restored to `processing` so a subsequent poll can retry. The inflight set is always cleared in `finally`.
- **Return copy, not reference** — `get_audio_job_status` now returns `dict(job)` so callers can't mutate the in-memory job store.

#### Camera Director First-Frame Clearing
- **Intentional clear persists across refreshes** — A deliberately cleared I2V first frame (to keep the backend last-frame chain active) now survives same-shot refreshes and shot switching. `firstFrameClearedRef` tracks the user's intent; `firstFrameOriginShotRef` tracks which shot the current frame belongs to.
- **Stale automatic frames refresh** — A first frame left over from a different shot is refreshed to the new shot's frame on shot change, unless the user deliberately cleared it.
- **I2V validation gate** — I2V validation now allows generation when the backend continuity chain will provide a valid anchor, even if the first-frame slot is empty. It still rejects I2V when neither a picked frame nor a chain anchor is available.

#### Long Take Retry & Terminal Handling
- **Retry seed variation** — Retried long-take segments now use `seed = base_seed + seg_idx + retry_count * 10000`, so a failed attempt isn't deterministically repeated. The first attempt keeps the original seed exactly (`retry_count` defaults to 0).
- **Terminal grace re-delivery** — `completed`, `failed`, and `partial_failure` statuses are re-delivered once before the job is removed from memory. A lost response no longer surfaces as a 404 on the next poll.
- **`partial_failure` early-return** — The status endpoint returns early on terminal statuses, preventing grace polls from re-running segment/retry logic (which would duplicate partial-take saves).

#### Continuity Chain Visualizer
- **Read-only continuity visualization** — Camera Director now shows a continuity chain panel when a previous shot's last frame or the scene's establishing frame is available. Displays the chain source (previous shot name + last frame thumbnail) and the scene identity anchor (establishing frame thumbnail), with a status line indicating whether the chain will anchor this generation.

---

## [Previous Release]

### Added

#### Configurable ComfyUI Model Paths
- **Models Directory setting** — Set the base `models` folder for your ComfyUI installation in Settings → ComfyUI Server → Models Directory. The app derives `loras/`, `checkpoints/`, `unet/`, and `diffusion_models/` subdirectories automatically. No `.env` editing required.
- **LoRAs Directory override** — Optional field to point LoRAs to a non-standard path if your setup stores them outside `{models_dir}/loras/`.
- **Extra Model Directories** — Add additional model folders with a **+ Add** button under Models Directory. All folders are scanned for model files and merged into the Model Override dropdown. Useful for shared model folders on other drives.
- **Settings persistence** — All ComfyUI path settings are stored in `backend/assets/settings.json` and loaded into environment variables (`COMFY_MODELS_DIR`, `COMFY_LORAS_DIR`, `COMFY_EXTRA_MODEL_DIRS`) at backend startup and on save.
- **UTF-8 BOM handling** — Settings loader now reads `settings.json` with `utf-8-sig` encoding so files written by PowerShell's `Set-Content` (which adds a BOM) parse correctly.

#### Model Override (Checkpoint Swap)
- **Model Override dropdown** — New dropdown in the Advanced section of all 4 generation surfaces (Generate tab, Shot Detail retake, Shot Create panel, Camera Director). Lists all model files from `checkpoints/`, `unet/`, and `diffusion_models/` directories. Select a different model to swap the base model in the workflow before sending to ComfyUI — no JSON editing required.
- **Override injection** — `ComfyImageDriver` and `ComfyVideoDriver` now check `extra_params.checkpoint_override` and swap the `ckpt_name` (CheckpointLoaderSimple) or `unet_name` (UNETLoader / UnetLoaderGGUF) in the workflow. Works alongside LoRA injection — the LoRA is applied to the overridden model.
- **Multi-directory model scan** — `GET /api/generate/models` now queries ComfyUI API for `CheckpointLoaderSimple`, `UNETLoader`, and `UnetLoaderGGUF` node types, and falls back to scanning `checkpoints/`, `unet/`, `diffusion_models/`, and any configured extra directories on disk.

#### Offline LoRA & Model Discovery
- **Filesystem fallback for LoRAs** — `GET /api/generate/loras` now falls back to scanning the `loras/` directory on disk when ComfyUI is offline or returns an empty list. LoRAs appear in the dropdown whether ComfyUI is running or not.
- **Filesystem fallback for models** — `GET /api/generate/models` falls back to scanning `checkpoints/`, `unet/`, `diffusion_models/`, and extra directories on disk when ComfyUI is offline.
- **Shorter API timeout** — ComfyUI API queries now use a 3-second timeout (was 10s) so the filesystem fallback kicks in quickly when ComfyUI is down.

#### Upload Improvements
- **Overwrite support** — LoRA and checkpoint upload endpoints now accept an `overwrite` query parameter. When a file with the same name exists, the frontend prompts to confirm overwrite instead of silently failing with a 409.
- **Updated error messages** — Upload error messages now direct users to set the Models Directory in Settings → ComfyUI Server instead of referencing environment variables.

### Fixed

#### Scene Deletion Preserves Videos, Deletes Images
- **Video preservation on scene/shot deletion** (CRITICAL) — Deleting scenes (single or bulk) previously called `shutil.rmtree(shot_folder)` which destroyed all files in the shot folder, including generated video takes. Now, before deleting a shot folder, the backend moves all video files (`.mp4`, `.mov`, `.avi`, `.mkv`, `.webm`) to `assets/<project>/videos/` so they survive the deletion.
- **Images are deleted with the shot folder** — frame images (`last_frame.png`, `first_frame.png`, `angle_*.jpg`, retake anchors) are continuity assets tied to the shot and are deleted along with the shot folder. Storyboard card images (`frame_image_path`) are typically remote URLs or in `/assets/generated/` and are not affected.
- **New helper** `_preserve_videos_from_shot()` in `routes_scenes.py` handles moving videos to the vault's `videos/` directory with collision-safe naming.
- **Bulk delete** now only deletes the scene list, storyboard cards, and associated images — all generated videos are preserved in the vault.

### Added

#### 3D Camera Previs & Motion Reference
- **3D Previs Stage** (`frontend/src/components/previs/`) — Interactive browser-based 3D stage for blocking out camera moves before spending generation credits. Includes proxy primitives (characters, cubes, spheres, cylinders, cones, planes, torus) with transform gizmos, ground grid with distance markers, and world axis vectors.
- **Dual Viewport** — Perspective editor view (center) + live "through-the-lens" shot view (right) that renders from the previs camera's perspective and updates in real time.
- **Multitrack Keyframe Timeline** (`PrevisTransport.tsx`) — After Effects / Unreal Sequencer-style timeline with a camera track plus per-object tracks, diamond keyframes, and a shared playhead. Duration presets (2s/4s/6s/10s/15s) plus a custom duration input (up to 120s).
- **Unreal-style Camera Fly Mode** (`EditorScene.tsx` `CameraFlyController`) — Press **C** to toggle between Perspective and Camera viewport modes. In Camera mode, the editor viewport becomes the camera's view with letterboxed framing matching the selected aspect ratio. Hold **RMB** + drag to look, **WASD** to move, **Q/E** for elevation, mouse wheel to dolly, **K** to drop a keyframe. Movement writes the current frame's keyframe in real time.
- **Trajectory Splines** (`TrajectoryVisual.tsx`) — Camera path + FOV frustum visualization that updates live as keyframes change. Keyframe markers are clickable to delete.
- **Proxy Pivot Fix** — Removed doubled transform application in `ProxyMesh.tsx` so gizmo handles sit at the visual center of each proxy (was offsetting position/rotation/scale twice).
- **Camera Playback Fix** — The camera marker now animates along the trajectory during playback even when selected (previously skipped when `cameraSelected` was true, blocking playback animation). The gizmo is hidden during playback to avoid fighting the trajectory.
- **Previs Render to MP4** (`POST /api/generate/previs/render`) — Browser canvas `captureStream` → `MediaRecorder` (WebM) → backend transcode via bundled `imageio_ffmpeg` to H.264/AAC MP4 (`libx264`, `-preset fast`, `-crf 23`, `-movflags +faststart`, `-pix_fmt yuv420p`). No GPU or API key required. Saved to `backend/assets/{project_id}/videos/`.
- **Project ID Sync** — `timeline.projectId` is now synchronized from the URL parameter on project load so previs renders save to the correct project (was stuck at `"default"`).
- **Library Preview** — Uploaded/rendered videos in `MediaLibrary.tsx` now have a Play button that opens an autoplaying, looping video modal.
- **Camera Settings** (`PrevisInspector.tsx`) — Focal length selector (24mm / 35mm / 50mm / 85mm), aspect ratio (16:9 / 2.39:1), render resolution (480p / 720p / 1080p), and depth pass toggle with adjustable depth range slider.
- **Depth Pass** (`ViewfinderScene.tsx`) — Custom linear depth shader (replaces `THREE.MeshDepthMaterial`) that maps view-space distance linearly across `[0, depthRange]` — white at camera, black at `depthRange` meters. Adjustable range slider (2–40m) so the gradient covers the scene. Affects the rendered MP4, producing a depth-reference clip for downstream video-to-video models.
- **Viewport Letterboxing** — In Camera mode, the editor canvas is scissored to the target aspect ratio with CSS letterbox bars so the user sees the exact framing the camera will capture.

#### Previs Professional Upgrade
- **Eased Camera Motion** — Keyframe segments now interpolate with smoothstep ease-in/out by default (accelerate/settle like real camera hardware) instead of robotic linear ramps. Per-key easing is toggleable (smooth ↔ linear) via **shift+click** on a channel keyframe in the timeline.
- **Dutch Angle (Roll)** — New `roll` camera channel (degrees) applied as a rotation around the view forward axis in the viewfinder, fly mode, and camera marker. **Keyframable from the rotate gizmo**: the camera gizmo now uses local space (rings = pan / tilt / roll) and decomposes the gizmo rotation against the zero-roll lookAt orientation so the twist around the lens keys the `roll` channel exactly — gizmo, inspector slider, and timeline all write the same channel and round-trip losslessly.
- **Focal Length Animation** — New `focal` channel enables dolly-zoom (Vertigo) shots. When keyed, the viewfinder + frustum sample the animated focal; the focal buttons also update the key at the current frame (marked "animated").
- **Scene Persistence** — Previs scenes (proxies, camera channels, proxy keyframes, timeline + capture settings) now save to the Vault at `assets/<project>/previs/scene.json` (`GET/PUT /api/previs/{project_id}`), hydrate on mount, and **auto-save 1s after any authoring change** (flushed on tab switch). A Save button + status indicator lives in the transport bar. Reloads no longer lose work.
- **Undo / Redo** — 50-step authoring history (proxies, keyframes, trajectory, duration) with `Ctrl+Z` / `Ctrl+Shift+Z` (or `Ctrl+Y`) and transport-bar buttons. Gizmo drags push one entry per drag (mouse-down boundary), fly-mode WASD one per gesture, so continuous writes don't flood the stack.
- **Top-Down Plan View** — New **Plan** viewport mode (**P**): orthographic floor-plan schematic with camera path, keyframe markers, and proxy name labels — the classic previs deliverable. Pan + wheel-zoom navigation; gizmos hidden.
- **Gizmo Grid Snapping** — Magnet toggle in the viewport toolbar snaps gizmo drags to 0.5m translation / 15° rotation increments.
- **Performance: Frustum Buffer** — The FOV frustum in `TrajectoryVisual` no longer allocates a new geometry + ~10 vectors every frame; writes into a preallocated `Float32Array` with reusable scratch vectors (eliminates GC stutter during playback).
- **Performance: Sprite Labels** — Replaced all drei `<Html>` DOM labels (keyframe tags, distance markers, camera marker, 180° warning) with canvas-texture sprites (`SceneLabel.tsx`) — single GPU quads that billboard in both perspective and ortho views, fully offline (no font CDN).
- **Smarter Empty-Channel Defaults** — Sampling an empty position or target channel now falls back to the standard default pose per side instead of snapping the camera to the origin when only one side is keyed.

#### Audio System Overhaul

##### ComfyUI Audio Driver
- **`ComfyAudioDriver`** (`backend/core/drivers/comfy_audio.py`) — New driver supporting ComfyUI audio workflows with async polling, parameter injection, and output download
- **MiniMax Music 3** workflow (`backend/core/workflows/minimax_music3.json`) — Text-to-music generation with caption, lyrics, duration, seed, steps, and CFG controls
- **Chatterbox TTS** workflow (`backend/core/workflows/chatterbox_tts.json`) — Text-to-speech with voice cloning via ComfyUI; reference audio uploaded to ComfyUI before generation
- **HunyuanVideo Foley** workflow (`backend/core/workflows/hunyuan_foley.json`) — Video-to-foley sound effects generation; injects video path, prompt, negative prompt, duration, CFG, steps, and seed into the HunyuanFoleySampler node
- **Audio workflow category** — `POST /api/settings/workflows` now accepts `"audio"` as a valid category (previously only `"image"` and `"video"`)
- **Audio model upload** — `POST /api/generate/models/upload-to` now accepts `audio` and `audio_models` subdirectories
- **Driver registration** — `get_audio_driver()` and `list_audio_drivers()` now include `comfy_audio`, `chatterbox_tts`, and `hunyuan_foley`

##### Audio API Extensions
- **`AudioGenerationRequest`** extended with `lyrics`, `duration_seconds`, `seed`, `steps`, `cfg`, `clip_name`, `video_path`, `negative_prompt`, and `extra_params` fields
- **`AudioJobRequest`** extended with `lyrics`, `seed`, `steps`, `cfg`, and `negative_prompt` fields
- **Async job polling** — `GET /api/audio/status/{job_id}` now polls the driver for ComfyUI jobs (previously only returned the in-memory job state); downloads audio output from ComfyUI when complete
- **`POST /api/audio/job`** now handles async `PROCESSING` responses from ComfyUI drivers (returns `processing` status instead of incorrectly marking as `completed`)
- **Foley video path resolution** — `/job` endpoint searches `videos/`, `foley_videos/`, `shots/` subdirectories recursively to find the input video

##### Audio Bug Fixes
- **Generated audio persistence** (CRITICAL) — `POST /api/audio/job` now downloads remote audio URLs into the vault; previously marked jobs as completed without saving the file, leaving the audio library empty
- **Reference voice for Fish Speech** (CRITICAL) — Reference voice is now sent for Fish Speech (supports voice cloning), not just Chatterbox TTS
- **Replicate voice cloning** (CRITICAL) — `FishSpeechDriver._generate_replicate` now base64-encodes reference audio as a data URI instead of passing a local file path (Replicate requires a public URL or data URI)
- **Waveform endpoint** (MEDIUM) — `GET /api/assets/waveform/{project_id}/{filename}` now searches `audio/<uuid>/` subdirectories recursively; previously only searched the flat `audio/` directory and never found generated/uploaded audio files

##### Audio UI Improvements
- **Music tab re-enabled** — MiniMax Music 3 (ComfyUI) with prompt builder, duration slider, and optional lyrics textarea
- **Foley tab re-enabled** — HunyuanVideo Foley (ComfyUI) with video source selector, sound presets, prompt, negative prompt, and duration slider
- **Chatterbox TTS** option added to the speech engine selector
- **Reference voice** section now shows for both Fish Speech and Chatterbox TTS
- **Reference voice helper text** is now engine-specific (mentions ComfyUI for Chatterbox, Fish Speech for Fish Speech)
- **Error clearing** — Switching audio tabs now clears the error message
- **Foley duration** is now a UI slider (1–30s) instead of hardcoded to 10s
- **Engine labels** updated to reflect actual backends (e.g. "MiniMax Music 3 (ComfyUI)", "HunyuanVideo Foley (ComfyUI)")

#### Cloud Audio Drivers

##### Fal Audio Driver (`backend/core/drivers/fal_audio.py`)
- **`FalAudioDriver`** — New cloud audio driver using the `fal_client` SDK
- **`fal_music`** — MiniMax Music 3 via Fal (`minimax/music-3` endpoint) for text-to-music with lyrics and duration control
- **`fal_foley`** — HunyuanVideo Foley via Fal (`fal-ai/hunyuan-video-foley` endpoint) for video-to-foley generation
- **`fal_elevenlabs`** — ElevenLabs v3 via Fal (`fal-ai/elevenlabs/tts/eleven-v3` endpoint) for high-quality TTS with 20+ pre-built voices and inline emotion tags (`[excited]`, `[whispers]`, `[laughs]`)
- **`fal_chatterbox_hd`** — Chatterbox HD via Fal (`resemble-ai/chatterboxhd/text-to-speech` endpoint) for 48kHz TTS with zero-shot voice cloning from reference audio
- **`fal_chatterbox`** — Chatterbox OSS via Fal (`fal-ai/chatterbox/text-to-speech` endpoint) for 24kHz TTS with voice cloning
- **Reference audio upload** — `FalAudioDriver._upload_reference_audio()` uploads local reference audio to Fal storage via `fal_client.upload_file()` for cloud voice cloning
- **Engine selector** in Music tab now offers local ComfyUI or cloud Fal
- **Engine selector** in Foley tab now offers local ComfyUI, cloud Fal, or cloud Replicate
- **Engine selector** in Speech tab now offers local (Fish Speech, Chatterbox TTS) or cloud (ElevenLabs v3, Chatterbox HD, Chatterbox OSS)
- **ElevenLabs voice selector** — 20 pre-built voices (Rachel, Aria, Roger, Sarah, etc.) shown when ElevenLabs v3 is selected
- **Public URL video source** — Foley tab now has a "Public URL" video source option for cloud backends (cloud APIs require a publicly accessible video URL)

##### Replicate Foley Driver (`backend/core/drivers/replicate_foley.py`)
- **`ReplicateFoleyDriver`** — New cloud foley driver using the Replicate REST API
- **`replicate_foley`** — HunyuanVideo Foley via Replicate (`tencent/hunyuanvideo-foley` model) for video-to-foley generation
- Uses `aiohttp` for async API calls with Bearer token auth
- Polls `/v1/predictions/{id}` for completion

##### Audio API Extensions (Cloud)
- **`AudioJobRequest`** extended with `input_video_url` field for cloud foley drivers
- **`AudioGenerationRequest.extra_params["video_url"]`** — Cloud drivers read the public video URL from extra_params
- **`get_audio_driver()`** and **`list_audio_drivers()`** now include `fal_music`, `fal_foley`, and `replicate_foley`

#### Docker Compose Setup
- **One-command stack** — `docker compose up --build` starts both backend and frontend containers
- **Backend Dockerfile** — Python image with `build-essential` for future dependencies without prebuilt wheels
- **Frontend Dockerfile** — Node image with `NEXT_IGNORE_BUILD_ERRORS=1` for pragmatic container builds
- **Bind mounts for data persistence** — `backend/assets/`, `settings.json`, and `workflows/` persist across container rebuilds
- **Privacy-first networking** — Both services bind to `127.0.0.1` only; `.dockerignore` excludes `.env` and `assets/` from build context
- **ComfyUI on host** — Backend container reaches ComfyUI at `host.docker.internal:8188` (no container GPU setup needed)
- **CI workflow** — `docker-build.yml` builds both images and runs a compose smoke test on every push/PR
- **DOCKER.md** — Dedicated documentation for Docker setup, troubleshooting, and configuration
- **`.env.example` fix** — Commented out `COMFY_URL` and `COMFY_OUTPUT_DIR` defaults that would break under Docker (pointed to container loopback instead of host)
- **GitHub issue templates** — Bug report and feature request templates tailored to the project (generation setup, backend logs, environment fields)

#### Workflow Model Analysis & Upload
- **Workflow analysis endpoint** (`POST /api/settings/workflows/analyze`) — Parses ComfyUI workflow JSON (both API and UI format) and extracts all required model references (checkpoints, LoRAs, VAEs, CLIP, UNet, ControlNet, upscale models, etc.) with their node types, filenames, and target subdirectories
- **Model existence check endpoint** (`POST /api/settings/workflows/check-models`) — Queries ComfyUI's `/object_info` API for each node type and compares available model filenames against the required ones, returning found/missing status per model
- **Generic model upload endpoint** (`POST /api/generate/models/upload-to`) — Uploads a model file to any ComfyUI model subdirectory (checkpoints, loras, vae, clip, unet, controlnet, upscale_models, gligen, hypernetworks, style_models, diffusion_models, text_encoders)
- **Auto-analyze workflow JSON in Settings panel** — When workflow JSON is pasted or loaded from file, a debounced auto-analysis extracts required models and checks them against ComfyUI (500ms debounce)
- **Required Models UI in Settings panel** — Displays each model reference with filename, type label, target subdirectory, and found/missing status. Models already in ComfyUI show a green "In ComfyUI" badge. Missing models show an Upload button that targets the correct subdirectory
- **Frontend API functions** — `analyzeWorkflow()`, `checkWorkflowModels()`, `uploadModelToSubdir()` in `api.ts` with `WorkflowModelRef` and `ModelCheckResult` types

#### Auto-Refresh Driver Dropdowns
- **Driver dropdowns auto-refresh after workflow operations** — Registering or deleting a custom workflow now calls `getDrivers()` and updates the Zustand store (`setDrivers`) immediately — no page refresh needed
- **`refreshDrivers` callback** in `SettingsPanel.tsx` — Re-fetches all drivers (image, video, audio) and updates the global store after workflow register/delete

#### Expanded LoRA Support
- **LoRA selector added to ShotCreatePanel** — LoRAs can now be applied when creating new shots, passed via `extraParams.loras` to `generateShotFrame()`
- **LoRA selector added to RetakePanel** — LoRAs can now be applied to video retakes, passed via `extraParams.loras` to `retakeVideo()`
- **LoRA preservation on regenerate** — `ShotComposer.tsx` regenerate now reads `loras` from the stored generation recipe and passes them to `generateShotFrame()`
- **Retake endpoint supports `extra_params`** — `POST /api/shots/retake` now accepts an `extra_params` query parameter (JSON-encoded) and passes it to `VideoGenerationRequest`
- **`retakeVideo()` API function updated** — Now accepts optional `extraParams` argument

#### LoRA Support
- **LoRA Selector component** (`LoRASelector.tsx`) — Reusable UI component with searchable dropdown, per-LoRA strength sliders (0–2), and inline upload
- **LoRA upload endpoint** (`POST /api/generate/loras/upload`) — Upload `.safetensors`, `.pt`, `.pth`, `.ckpt`, or `.gguf` files directly to ComfyUI's `models/loras/` directory
- **LoRA listing endpoint** (`GET /api/generate/loras`) — Fetches available LoRAs from ComfyUI's `/object_info/LoraLoader` endpoint
- **LoRA injection utility** (`lora_utils.py`) — Shared module that injects `LoraLoader` nodes into ComfyUI workflow JSON, supporting chained multiple LoRAs
- **LoRA injection in all ComfyUI drivers** — `comfy_image.py`, `comfy_video.py`, and `comfy_camera.py` now inject LoRA nodes when `extra_params.loras` is provided
- **`supports_loras` flag** — Added to `DriverInfo` schema in `base.py` and set to `True` for all local ComfyUI drivers in `__init__.py`
- **LoRA selector integrated into 5 surfaces** — Generate (GenerationPanel), Shots (ShotDetail), Camera Director (CameraDirector), Shot Create Panel (ShotCreatePanel), and Retake Panel (RetakePanel) — appears in Advanced Settings when the selected driver supports LoRAs
- **`extra_params.loras` wired through API** — `generateImage()` and `generateShotFrame()` in `api.ts` now accept and pass LoRA selections

#### Settings Panel
- **Settings panel component** (`SettingsPanel.tsx`) — Modal dialog accessible via gear icon (⚙) in the project header
- **Cloud API key management** — Add, update, and remove Fal.ai and Replicate API keys from the UI without editing `.env`
- **API key storage** — Keys stored in `backend/assets/settings.json`, loaded into environment variables at backend startup via `load_api_keys_into_env()`
- **Settings routes** (`routes_settings.py`) — `GET/POST/DELETE /api/settings/api-keys` for key management
- **Model upload endpoint** (`POST /api/generate/models/upload`) — Upload checkpoint models to ComfyUI's `models/checkpoints/` directory
- **Model listing endpoint** (`GET /api/generate/models`) — Lists available checkpoints from ComfyUI

#### Custom Workflows
- **Custom workflow registration** — Upload ComfyUI workflow JSON (API format) through the Settings panel to add new models without writing code
- **Workflow endpoints** — `GET/POST/DELETE /api/settings/workflows` for listing, registering, and deleting custom workflows
- **Dynamic driver registration** — `list_image_drivers()` and `list_video_drivers()` in `__init__.py` automatically include custom workflows from `settings.json`
- **Dynamic driver instantiation** — `get_image_driver()` and `get_video_driver()` handle custom workflow IDs by injecting workflow metadata into `MODEL_INFO`
- **Workflow JSON storage** — Custom workflows saved to `backend/core/workflows/{driver_id}.json`
- **Frontend API functions** — `listWorkflows()`, `registerWorkflow()`, `deleteWorkflow()` in `api.ts`
- **Custom Workflows UI section** — Added to SettingsPanel with form for display name, driver ID, category (image/video), and JSON paste/file upload

#### Long Take Mode (Experimental)
- **Keyframe interpolation for continuous shots** — Chain multiple first-last-frame-to-video (FLF2V) segments to generate shots longer than a single clip allows
- **Flexible keyframe definitions** — Each keyframe can be defined by an image, a prompt, or both. Prompt-only keyframes automatically generate an image via T2I (Flux 2 / Qwen Image fallback) before interpolation
- **Per-keyframe prompts** — Each keyframe has its own action prompt describing what happens *by* that keyframe. Combined with the global scene prompt for per-segment generation
- **Mode-aware UI** — T2V mode uses prompt-only keyframes (images auto-generated). I2V/R2V modes allow image+prompt or image-only keyframes
- **Long Take schema** (`LongTakeRequest` in `shot.py`) — Validates at least 2 keyframes (image or prompt), segment duration, and model FLF2V support
- **Backend endpoint** (`POST /long-take`, `GET /long-take/status/{job_id}`) — Manages multi-segment generation pipeline: T2I for missing keyframe images → sequential FLF2V segment generation → ffmpeg concat stitching → stores as single take on shot
- **Frontend UI** (`CameraDirector.tsx`) — Long Take toggle (visible only for FLF2V-capable models), keyframe cards with image thumbnails or prompt placeholders, per-keyframe prompt inputs, segment duration slider, progress bar with polling
- **Global Scene Prompt labeling** — In Long Take mode, the main prompt is relabeled to "Global Scene Prompt" to distinguish scene context from per-keyframe action prompts
- **Seed continuity** — Base seed derived from request or time, incremented per segment for variety while maintaining consistency
- **Take metadata** — Completed long takes store `segment_prompts` and `keyframe_paths` for reproducibility
- **Memory cleanup** — Long take jobs are cleaned up from in-memory dict after completion or failure
- **Shared asset path resolution** — Extracted `_resolve_asset_path()` helper used by `_concat_videos`, `_splice_video`, and `_extract_last_frame`

> ⚠️ **Experimental status** — Long Take Mode is under active development. The multi-segment pipeline may fail mid-generation without retry capability. T2I image generation for prompt-only keyframes blocks the initial request. Results may vary significantly between models. Use with LTX Video 2.3 or Wan Video for best results.

#### Screenplay Import (Fountain + Final Draft)
- **Fountain parser** (`screenplay_parser.py`) — Parses plain-text Fountain screenplays (`.fountain`, `.txt`, `.spmd`) into structured scenes with shot breakdowns. Supports scene headings (sluglines), action lines, character cues, parentheticals, dialogue, transitions, shot headings, and title-page metadata
- **Final Draft (.fdx) parser** — Parses Final Draft's XML format using the same internal data model. Maps FDX `<Paragraph Type="...">` elements (Scene Heading, Action, Character, Parenthetical, Dialogue, Transition, Shot) to the same structure as Fountain. Handles namespace-prefixed tags, dual-dialogue blocks (flattened), and skips ScriptNote/Section Heading/Act Break
- **Format auto-detection** (`parse_screenplay()`) — Dispatcher detects format by filename extension (`.fdx` → FDX) or by content (text starting with `<?xml` or `<FinalDraft` → FDX; otherwise Fountain). Pasted FDX content is detected even without a filename
- **Scenes-only import workflow** — Importing a screenplay creates scene entries only; the storyboard stays clean. The parsed shot breakdown is stored on each scene as `script_breakdown` for reference. This preserves the existing establish-then-continue shot workflow (set up recipe → generate establishing shot → build subsequent shots manually)
- **Import endpoints** — `POST /api/screenplay/preview` (parse without creating), `POST /api/screenplay/import` (create scenes), `POST /api/screenplay/upload` (upload `.fountain`/`.txt`/`.spmd`/`.fdx` files). Request model includes optional `filename` for extension-based format detection
- **Screenplay import modal** (`ScreenplayImportModal.tsx`) — Drag-and-drop or browse to upload a screenplay file, with a live preview of detected scenes/shots before importing. Accepts `.fountain`, `.txt`, `.spmd`, and `.fdx`
- **Screenplay Breakdown reference panel** — Each scene's recipe now displays the imported script breakdown formatted as a screenplay (monospace, indented character cues, parentheticals, dialogue, right-aligned transitions, separate action paragraphs). Each shot has a copy-to-clipboard button so the user can paste dialogue/action into a manually-created shot's description. Only appears on scenes that have a breakdown (imported scenes); manually-created scenes show nothing extra
- **Structured breakdown data** — Each breakdown shot includes `action_lines` (individual action paragraphs) and `dialogue_blocks` (`{character, parenthetical, text}`) for screenplay-formatted rendering, alongside the flat `action`/`dialogue` strings for backward compatibility
- **Scene-level metadata inference** — Time of day, mood, and lighting are inferred from scene headings and content (action/dialogue keyword heuristics). `int_ext` and `location` are parsed from sluglines
- **Parser robustness fixes** — Shot-heading matching uses word boundaries so character names like "CUSTOMER" aren't misclassified as close-up shots; transitions are checked before shot headings so "CUT TO:" isn't treated as a shot

#### Bulk Scene Delete
- **Bulk delete endpoint** (`DELETE /api/scenes/{project_id}/all`) — Deletes every scene in a project along with all associated shots (removed from `shots.json`) and their on-disk folders (frames, angle images, video takes, audio). Returns `{status, project_id, scenes_deleted, shots_deleted}`. Idempotent (safe on an empty project). Route is placed before the single-scene `/{project_id}/{scene_id}` route so `/all` matches correctly
- **"Delete all" button in ScenePanel** — Destructive button in the Scenes header (visible only when scenes exist) with a two-step inline confirmation matching the existing per-scene delete UX. On success, clears the selected scene and refreshes both scenes and shots so the storyboard is cleared
- **Frontend API** — `deleteAllScenes(projectId)` in `api.ts` with `DeleteAllScenesResult` type

#### Generation Job Persistence & Polling Concurrency Fix
- **Job persistence across tab switches** — Active generation jobs (frame, video, image, audio) are now tracked in the Zustand store so polling continues or resumes when the user switches tabs and returns. The storyboard/shots update from the global store even if the job completed while the user was on another tab
- **Module-level interval Map** (`useGenerationPolling.ts`) — Polling intervals are now keyed by `job_id` in a `Map<string, intervalId>` instead of a single module-level slot. This allows **concurrent frame generations** (e.g., regenerate in ShotComposer while a ShotDetail generation is running) without one poll killing another's interval
- **`activeFrameJobs` array in store** — Replaced the single `activeFrameJob` slot with an `activeFrameJobs` array + `addActiveFrameJob` / `removeActiveFrameJob`. Each job is tracked independently; completing one removes only its own entry
- **`jobId` parameter on `startPolling`** — Each `useGenerationPolling` consumer now passes its `job_id` so the hook can key its interval and clean up only its own entry on completion/failure
- **`activeVideoJob` / `activeImageJob` / `activeAudioJobs`** — Video, image, and audio generation jobs are tracked in the store with resume-on-remount `useEffect` hooks in `CameraDirector.tsx`, `GenerationPanel.tsx`, and `DialoguePanel.tsx`

### Changed
- **`routes_generate.py`** — Added `UploadFile` and `File` imports; added LoRA upload, model listing, model upload, and generic model upload-to-subdirectory endpoints
- **`routes_shots.py`** — Shot frame generation now merges `extra_params` (including LoRAs) into the generation request; generation recipe now stores `loras` and `composition_preset` in `params`; retake endpoint accepts `extra_params` query parameter
- **`routes_settings.py`** — Added workflow analysis and model check endpoints; `MODEL_NODE_MAP` maps 17 ComfyUI node types to model subdirectories
- **`camera.py` schema** — Added `extra_params` field to `MultiAngleRequest`
- **`app.py`** — Registered settings router; loads saved API keys into env vars at startup
- **`README.md`** — Updated with LoRA Support, Settings & Configuration, Custom Workflows sections; updated directory layout, environment variables, FAQ, and roadmap; added Long Take Mode (Experimental) to Features and Roadmap; added Workflow Model Analysis & Expanded LoRA Support sections
- **`ShotDetail.tsx`** — Added `ChevronDown` import for collapsible Advanced section
- **`ShotCreatePanel.tsx`** — Added `LoRASelector` import, `loras` state, and passes `extraParams.loras` to `generateShotFrame()`
- **`ShotComposer.tsx`** — Regenerate now reads `loras` from stored recipe and passes as `extraParams`
- **`RetakePanel.tsx`** — Added `LoRASelector` import, `loras` state, and passes `extraParams.loras` to `retakeVideo()`
- **`SettingsPanel.tsx`** — Added `refreshDrivers` callback, workflow model analysis state, and required models UI with upload buttons; auto-refreshes driver dropdowns after workflow register/delete
- **`api.ts`** — Added `analyzeWorkflow()`, `checkWorkflowModels()`, `uploadModelToSubdir()` functions; `retakeVideo()` now accepts `extraParams`; added `WorkflowModelRef` and `ModelCheckResult` types
- **`routes_scenes.py`** — `delete_scene` now deletes all shots belonging to the scene from `shots.json` and removes their folders from disk (frame images, video takes, angle images)
- **`ScenePanel.tsx`** — Replaced `confirm()` dialog with two-step inline confirmation for scene deletion; refreshes shots in Zustand store after deletion; added "Delete all" bulk-delete button with two-step confirmation; added Screenplay Breakdown reference panel with screenplay-formatted rendering and copy-to-clipboard; added script-shot count badge on scene cards
- **`routes_screenplay.py`** — New router for screenplay import (Fountain + FDX). Preview/import/upload endpoints. Uses `parse_screenplay()` format dispatcher. Removed the `generate-shots` endpoint (replaced by the reference workflow). Cleaned up unused shot helpers/imports
- **`screenplay_parser.py`** — New parser module. `parse_fountain()`, `parse_fdx()`, `parse_screenplay()` dispatcher, and `screenplay_to_import_data()`. `ParsedShot` now includes `action_lines` and the breakdown output includes `dialogue_blocks` for screenplay-formatted rendering
- **`ScreenplayImportModal.tsx`** — New component for uploading/pasting screenplays with live preview. Accepts `.fountain`, `.txt`, `.spmd`, `.fdx`
- **`api.ts`** — Added `previewScreenplay()`, `importScreenplay()`, `uploadScreenplay()`, `deleteAllScenes()` functions; added `ScreenplayImportPreview`, `ScreenplayImportResult`, `SceneScriptBreakdownShot` (with `action_lines` and `dialogue_blocks`), `DeleteAllScenesResult` types; removed `generateSceneShots()` and `GenerateSceneShotsResult`
- **`useGenerationPolling.ts`** — Replaced module-level singleton intervals with `Map<string, intervalId>` keyed by `job_id`; added `jobId` parameter to `startPolling`; uses `activeFrameJobs` array from store instead of single `activeFrameJob` slot; `stopPolling`/`stopTimer` now clear only the current instance's interval
- **`store.ts`** — Added `activeVideoJob`, `activeImageJob`, `activeAudioJobs` (with `addActiveAudioJob`/`removeActiveAudioJob`); replaced `activeFrameJob` single slot with `activeFrameJobs` array + `addActiveFrameJob`/`removeActiveFrameJob`
- **`ShotComposer.tsx`**, **`ShotDetail.tsx`**, **`ShotCreatePanel.tsx`**, **`MultiAnglePanel.tsx`**, **`VariationPanel.tsx`**, **`RetakePanel.tsx`** — Changed `setActiveFrameJob()` → `addActiveFrameJob()`; pass `jobId` to `startPolling()` options
- **`CameraDirector.tsx`** — Added `activeVideoJob` tracking with resume-on-remount `useEffect`; `setActiveVideoJob(null)` on completion/failure/reset
- **`GenerationPanel.tsx`** — Added `activeImageJob` tracking with resume-on-remount `useEffect`
- **`DialoguePanel.tsx`** — Added `activeAudioJobs` tracking for speech/music/foley jobs

### Fixed
- **`supports_loras` not appearing in API response** — Root cause: `list_image_drivers()` and `list_video_drivers()` in `__init__.py` construct `DriverInfo` objects directly rather than calling `driver.get_info()`. Fixed by adding `supports_loras=True` to the hardcoded `DriverInfo` entries in `__init__.py`
- **Scene deletion leaving orphaned shots** — `delete_scene` only removed the scene from `scenes.json` but left all its shots, storyboard frames, and video files on disk. Fixed by also filtering `shots.json` and deleting each shot's folder from disk
- **Non-localhost API access broken by FastAPI slash-redirect** — Collection endpoints (`/api/projects`, `/api/scenes`, `/api/shots`, `/api/assets`) registered only at `"/"`, causing FastAPI to issue a `307` redirect with an absolute `Location` header pointing to `localhost:8001`. When the browser is on a different machine than the backend, the browser follows the redirect directly and bypasses the Next.js proxy, hitting `localhost:8001` on the client's own machine. Fixed by registering affected endpoints at both `""` and `"/"` with `include_in_schema=False` on duplicates to keep `/docs` clean. *(Contributed by [@edasque](https://github.com/edasque) — PR #3)*
- **Concurrent frame generation polls killing each other** — `useGenerationPolling` used a single module-level `_moduleIntervalId` slot. `startPolling()` called `stopPolling()` first, which cleared the global interval — so starting a second frame generation killed the first one's poll, leaving the job running on the backend with no UI detection of completion. Fixed by keying intervals in a `Map<job_id, intervalId>` so each poll is independent
- **Single `activeFrameJob` slot overwritten by concurrent jobs** — A second frame job overwrote the first in the store; when the first completed and cleared the slot, the second appeared "not running" even though it was. Fixed by replacing the single slot with an `activeFrameJobs` array
- **`ShotDetail.tsx` type mismatch** — `AssetResponse.primary_image` is `string | null` but `AssetPicker` expects `primary_image?: string` (`string | undefined`). Fixed by mapping `null` → `undefined` at the call site (`a.primary_image ?? undefined`)

---

## [Previous Releases]

Prior version history was not tracked in this changelog. See git history for details on earlier changes.

## [In Progress] Punch-In Routing Build — precise state for continuation

**Design approved by user: full streamlining, backend first.** Two-step UX target:
(1) build scene from references -> wide master; (2) coverage (punch-in ladder + orbits) as real shots.
Routing brain: dAzimuth < 30 deg + zoom-in vs master -> punch-in path; >= 30 deg -> orbit path (angles LoRA); action change -> chained refs.

### DONE this session
- `backend/core/workflows/qwen_punchin.json` created: crop chain ImageCrop(150, params {crop_x},{crop_y},{crop_w},{crop_h}) -> ImageScale(142, to output, crop disabled) -> VAEEncode(151) -> KSampler latent. TextEncodeQwenImage21(126) still encodes text + receives crop as image_1 ref. No angles LoRA (model chain 37->67 direct). denoise parameterized (must stay 0.6-ish; driver does NOT force 1.0 for qwen_punchin since it is not in the qwen_image_edit/qwen_multiangle force-list).
- `qwen_punchin` registered in MODEL_INFO in comfy_image.py.
- ImageCrop node verified present on live ComfyUI.
- Frontend audit fixes: ShotComposer/ShotDetail no longer pin legacy steps/cfg on regenerate (workflow owns defaults); CameraAngleWidget stale-drag-plane closure fixed (positionRef), zoom slider max 10, previous-shot drop-lines fixed; MultiAnglePanel 1024x1024 -> 1344x768 (was center-cropping the master reference!); QWEN_MULTIANGLE_PROMPTS entries now carry rotation reinforcement hints matching angles_to_mva_prompt; angles endpoint strips `<mva>` segments from base_prompt.

### TODO next (in order)
1. ~~Crop plumbing~~ DONE: no schema change needed — crop_rect dict {x,y,width,height} flows via extra_params; generate() sets self._pending_crop_rect, injector fills ImageCrop node placeholders (defaults 0,0,512,512 if absent).
2. ~~Routing in routes_shots.py~~ DONE: punch-in resolution in /frame after has_action detection. Conditions: establishing_frame exists AND horizontal_angle set AND no action verbs AND preset not pov/ots AND dh<30 AND dv<15 AND target_zoom > master_zoom+0.5. Master camera read from master shot's generation_recipe. Crop scale = tan(halfAngle(target))/tan(halfAngle(master)) [NOTE: NOT inverted — target/master], halfAngle(z)=lerp(0.55,0.18,z/10), clamped [0.1,1.0], center-crop v1. Punch-in: sks_tag=plain framing prose (no mva), refs=[master] only, denoise 0.6, extra_params crop_rect + shot_type=punch_in, recipe records crop_rect.
2b. CRITICAL BUG FIXED: get_image_driver factory whitelist in core/drivers/__init__.py missing qwen_punchin — would have silently fallen back to multiangle driver. Added + verified.
2c. VALIDATED end-to-end: direct driver test with office master (1344x768), zoom 1->6 crop 813x465 center, denoise 0.6 -> clean medium punch-in, zero compositing, geometrically perfect, identity intact. Output: assets/generated/4f601bd3-...qwen_punchin_00003_.png compare requested horizontal_angle/zoom vs the scene establishing master's recipe params. If coverage shot AND angular delta < 30 AND target zoom > master zoom: use driver qwen_punchin with master frame as reference_image_paths[0], denoise 0.6, crop geometry from zoom ratio. Crop factor mapping consistent with widget FOV: halfAngle(z) = lerp(0.55, 0.18, z/10); crop_scale = tan(halfAngle(z_master))/tan(halfAngle(z_target)), clamped min frame dimension/8*8 aligned. v1 crop center = frame center (focus-point UI later). mva grammar NOT used in punch-in prompt; use scene/character descriptions + framing prose.
3. ~~Validate end-to-end~~ DONE (see 2c). Remaining validation: real UI test through /frame endpoint with the office scene.
4. ~~Frontend coverage panel~~ DONE: CoveragePanel.tsx created — three sections matching the three routing paths: Punch-In Ladder (one click: medium zoom+2.5 + close-up zoom+5, same master azimuth), Orbit Coverage (azimuth presets 45-315, auto-filters angles within 30deg of master as degenerate), Action Beat (custom prompt box). Children created via createShot + generateShotFrame with correct camera params — routing picks the mechanism server-side. Wired into ShotDetail REPLACING MultiAnglePanel and VariationPanel usage (files still on disk, unused). Master lookup: shot whose frame_image_path == scene.establishing_frame_path, falls back to current shot.
5. ~~Widget path awareness~~ DONE: CameraAngleWidget computes routePath from previousShots[0] (master) — PUNCH-IN pill (emerald) when dh<30 + zooming in, ORBIT pill (amber) when dh>=30, shown in AngleReadout. Geometry-only hint.
6. Commit everything (nothing is committed to git yet!).

### Key cautions
- Do NOT add qwen_punchin to the denoise force-1.0 list in comfy_image.py — img2img needs 0.6.
- Angles LoRA baked-only in multiangle; punchin has no LoRA.
- Turbo LoRA stays removed everywhere (rotation killer).

## Streamlining Batch 1 — master first-classing + master candidates (DONE)

- **Master candidates**: first shot in a scene now fires 3 seeds, user picks the best frame in a candidate grid ( ShotCreatePanel ). Picking saves to vault + updateShot -> establishing frame auto-set (backend wide-type logic). Discard & retry supported. Cost: ~4.5min serial render per scene master (3x90s).
- **Master visual hierarchy**: master card gets amber border + MASTER badge in ShotComposer filmstrip (master = shot whose frame_image_path == scene.establishing_frame_path).
- **Master regen warning**: regenerating the master confirms with coverage count ("N coverage shots derive from this frame").
- **Quality fixes (same session)**: punchin workflow VL encoder now sees FULL master (node 78) instead of crop — fixed pose hallucination (staring-at-camera); coverage shots at zoom<3 now get anti-close-up negatives ("close-up shot, tight framing, cropped environment") — fixed orbit blow-up to giant close-ups. Validated by controlled experiments (cfg4 vs cfg1: kept cfg1, cfg4 broke pose consistency).
- RetakePanel is VIDEO retake — not storyboard scope, untouched.

## Punch-in calibration + focus aiming (DONE, user-reported bugs)

- **Zoom curve recalibrated**: widget's tan/FOV curve was too shallow (zoom 8 = only 46% crop = medium-wide). Replaced with cinematic table: z3.5~0.55, z5~0.36, z6~0.28, z8~0.19 of frame. Close-ups are now actual close-ups.
- **Aspect inheritance**: ShotCreatePanel coverage shots now use the scene master's width/height (was defaulting 16:9 — master was 2.39:1, causing stretched crop geometry). CoveragePanel already inherited correctly.
- **Focus aiming end-to-end**: center-crop missed off-center subjects entirely at tight zooms (validated failure: empty chairs close-up). Now: extra_params focus_x/focus_y (normalized 0-1) centers the crop, clamped to frame. Click-to-set focus pickers in ShotCreatePanel (on reference frame thumbnail) and CoveragePanel (on master thumbnail, in punch-in section).
- Validated: focus(0.32,0.5) zoom-8-level crop = true close-up, subject centered in profile, sharp, zero compositing (qwen_punchin_00010).
- Lesson recorded: estimating focus coords blind is unreliable — the picker exists because even 0.07 normalized offset breaks tight framing.

## Session: lens-aware punch-in + upscale polish tool (continuation)

### Lens-aware punch-in (routes_shots.py)
User correctly diagnosed that crop+img2img alone is optically just a zoom
from the same position — deep DoF, wide-lens character inherited. Fix:
- Zoom ladder injects lens grammar into punch-in prompts: z3.5-5 50mm
  natural perspective, z5-7 85mm portrait shallow-DoF bokeh, z7+ 100mm
  telephoto very shallow DoF creamy bokeh compressed perspective.
- Matching negative for z>=5: deep depth of field / everything in focus /
  flat focus / wide-angle distortion prepended.
- Denoise now ladders with zoom (was fixed 0.6): z<3.5 -> 0.6,
  3.5-5 -> 0.65, 5-7 -> 0.72, 7+ -> 0.78. Rationale: tight crops need
  more re-imagination freedom so the model synthesizes optical character
  instead of locking to inherited deep-focus detail. UNVALIDATED beyond
  baseline — watch consistency at 0.78 (validation render fired at z8).
- Cinematic truth: crop = zoom lens at fixed position, NOT camera
  translation. Perspective change per se is unreachable by punch-in;
  shallow DoF / compression character is promptable detail-level info.

### Upscale polish tool — BUILT + VALIDATED
- 4x-UltraSharp.pth downloaded into ComfyUI upscale_models.
- POST /api/shots/upscale {project_id, shot_id, model?}: uploads frame,
  runs trivial workflow (LoadImage, UpscaleModelLoader,
  ImageUpscaleWithModel, SaveImage), saves sibling frame_upscaled.png in
  the shot vault folder, records shot.upscaled_frame_path. Original never
  overwritten. Deterministic = zero consistency risk by design.
- Validated: 1344x560 punch-in -> 5376x2240, visibly crisper hair/brow.
  Cannot invent detail absent from source (soft source = soft upscale).
- Frontend: api.ts upscaleShotFrame(); ShotDetail frame preview gets
  hover Polish-4x button (top-right) + View-4K badge when
  upscaled_frame_path exists. tsc clean.

### Research verdicts this session
- Qwen-Image 2.1 IS competitive at photorealism (won Cynxio blind bench
  vs FLUX.2 Klein on portraits); user already runs it locally. The waxy
  look was blow-up artifact + int8 quant + turbo steps, not the model.
  Real fidelity lever: de-quantize (int8 to fp8/bf16) + more steps.
- Upscalers: SUPIR best quality but non-commercial + heavy;
  4x-UltraSharp best deterministic (CC BY-NC-SA, fine personally);
  4x-Remacri alt for skin; Topaz commercial pro answer.
- Higgsfield/Nano Banana comparison validated our architecture:
  master-anchored coverage is industry best practice; pixel-inheritance
  punch-ins are uniquely strong; orbits are re-render for everyone.

### Open threads
- Validate zoom-8 lens-aware render — check bokeh synthesis and
  consistency at denoise 0.78.
- Consider fp8/bf16 qwen weights + higher-step final-pass switch.
- SUPIR tier-2 hero-frame polish optional (24GB just fits).
- Batch 2 filmstrip redesign pending; master flow user validation pending.
- User commits manually — never commit.

## Depth-driven synthetic DoF build (in progress, validating)

Root-caused user complaint: zoom-8 punch-in framing off + no shallow DoF.
- Framing: focus point never reached backend in user's test (center-crop
  math evident in logs). Plumbing exists in ShotCreatePanel/CoveragePanel
  but picker was visually invisible — now amber pulsing warning hint.
- No-DoF root cause: mechanical, not prompting. 255x109 crop upscaled is
  uniformly low-detail; img2img re-render sharpens UNIFORMLY — no signal
  for what should stay soft. Lens grammar insufficient; cfg-1 negatives
  are nearly dead weight. Industry answer: depth-estimate + graded lens
  blur post-process (smartphone portrait mode approach).

Build:
- Installed kijai/ComfyUI-DepthAnythingV2 (auto-downloads vitb_fp16
  ~195MB to models/depthanything; NOTE: first run also grabbed vitl_fp32
  1.3GB via snapshot_download — wasted disk, harmless).
- WROTE custom node depth_of_field_pro.py (ComfyUI custom_nodes root):
  DepthOfFieldPro — per-pixel graded gaussian blur driven by depth map,
  focal plane auto-sampled at focus point (median of small patch),
  multi-band linear-interp blur (partition-of-unity hat weights — first
  version had double-count bug at integer boundaries, fixed before ship).
  max_blur=0 bypasses.
- qwen_punchin.json: added nodes 200 (depth loader), 201 (inference on
  VAEDecode out), 202 (DepthOfFieldPro) -> SaveImage now reads 202.
  Placeholders {focus_x} {focus_y} {dof_max_blur}.
- routes_shots.py: punch-in crop dict now carries focus_out_x/focus_out_y
  — focus transformed from master-normalized to CROP-RELATIVE coords
  (output frame spans only the crop — critical correctness) — plus
  dof_max_blur zoom ladder: z<3.5=0 (off), 3.5-5=6, 5-7=11, 7+=16.
- comfy_image.py injector fills DepthOfFieldPro placeholders from
  _pending_crop_rect.
- PATCHED kijai nodes.py normalize: manual broadcasting (torchvision
  in-place sub_ crashed: tensor a(4) vs b(3) dim1 — non-contiguous
  permuted tensor issue). If error recurs, inspect actual input shape.
- ComfyUI restarted twice (custom nodes need restart). User runs it via
  python_embeded; relaunched with same flags in background.

VALIDATION IN FLIGHT: zoom-8 render focus 0.32/0.4 on shot
34a24dd4-faef-4541-8ce1-f87a8ef2b9a4 — check output for: (1) depth node
survives, (2) bokeh visible in background with sharp subject, (3)
framing centers on subject via focus, (4) invert_depth correctness —
DepthAnything output may be disparity (near=bright); if blur lands on
subject instead of background, flip invert_depth to true in workflow.

Open: zoom-cap routing decision (punch-in z>6 to reference path) —
reevaluate AFTER seeing if DoF pass rescues tight punch-ins.
Batch-2 filmstrip still pending. User commits manually.

