"""
Shot Routes - Shot CRUD, frame generation, camera direction, video generation.

Shots are the core unit of the storyboard. Each shot stores its full
generation recipe for reproducibility.
"""

import asyncio
import os
import json
import uuid
import random
import shutil
import subprocess
import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import List, Optional, Dict
from datetime import datetime

import httpx
from fastapi import APIRouter, HTTPException
from pydantic import ValidationError

from core.schemas.shot import (
    Shot, ShotCreateRequest, ShotType, ShotStatus,
    ShotAssetRef, GenerationRecipe, ShotFrameGenerateRequest,
    ShotVariationRequest, ShotVideoGenerateRequest, RetentionLevel,
    LongTakeRequest,
)
from core.schemas.camera import (
    CameraParams, CameraMovement, CameraAnglePreset,
    MultiAngleRequest, QWEN_MULTIANGLE_PROMPTS,
    angles_to_mva_prompt,
)
from core.drivers import get_image_driver, get_video_driver
from core.drivers.base import VideoGenerationRequest, VideoGenerationMode, AspectRatio, GenerationStatus
from core.logic.prompt_builder import build_prompt, parse_dialogue_tags, build_qwen_reference_prompt, character_name_matches
from core.logic.vault_io import backup_before_write

router = APIRouter()
VAULT_DIR = Path(__file__).parent.parent / "assets"


def _project_dir(project_id: str) -> Path:
    d = VAULT_DIR / project_id
    d.mkdir(parents=True, exist_ok=True)
    return d


def _shots_index(project_id: str) -> Path:
    return _project_dir(project_id) / "shots.json"


def _load_shots(project_id: str) -> List[dict]:
    idx = _shots_index(project_id)
    if idx.exists():
        with open(idx, "r", encoding="utf-8") as f:
            return json.load(f)
    return []


def _save_shots(project_id: str, shots: List[dict]):
    backup_before_write(_shots_index(project_id))
    with open(_shots_index(project_id), "w", encoding="utf-8") as f:
        json.dump(shots, f, indent=2, default=str)


def _find_shot(project_id: str, shot_id: str) -> Optional[dict]:
    for s in _load_shots(project_id):
        if s["id"] == shot_id:
            return s
    return None


def _find_shot_global(shot_id: str) -> tuple[Optional[dict], Optional[str]]:
    """Search all project directories for a shot by ID.
    Returns (shot_dict, project_id) or (None, None) if not found.
    """
    if not VAULT_DIR.exists():
        return None, None
    for project_dir in VAULT_DIR.iterdir():
        if not project_dir.is_dir():
            continue
        shots_idx = project_dir / "shots.json"
        if not shots_idx.exists():
            continue
        try:
            with open(shots_idx, "r", encoding="utf-8") as f:
                shots = json.load(f)
            for s in shots:
                if s.get("id") == shot_id:
                    return s, project_dir.name
        except (json.JSONDecodeError, KeyError):
            continue
    return None, None


def _shot_dir(project_id: str, shot_id: str) -> Path:
    d = _project_dir(project_id) / "shots" / shot_id
    d.mkdir(parents=True, exist_ok=True)
    return d


async def _download_image_to_vault(project_id: str, shot_id: str, image_url: str, prefix: str = "frame") -> str:
    """Download a generated image URL to the Vault and return the local served path."""
    try:
        async with httpx.AsyncClient(timeout=60.0) as client:
            resp = await client.get(image_url)
            if resp.status_code != 200:
                return image_url  # Fallback to remote URL
            image_bytes = resp.content
    except Exception:
        return image_url  # Fallback to remote URL

    content_type = resp.headers.get("content-type", "")
    if "png" in content_type:
        ext = ".png"
    elif "webp" in content_type:
        ext = ".webp"
    elif "jpeg" in content_type or "jpg" in content_type:
        ext = ".jpg"
    else:
        ext = ".png"

    shot_folder = _shot_dir(project_id, shot_id)
    filename = f"{prefix}{ext}"
    filepath = shot_folder / filename
    await asyncio.to_thread(filepath.write_bytes, image_bytes)

    return f"/assets/{project_id}/shots/{shot_id}/{filename}"


def _load_scenes(project_id: str) -> List[dict]:
    idx = _project_dir(project_id) / "scenes.json"
    if idx.exists():
        with open(idx, "r", encoding="utf-8") as f:
            return json.load(f)
    return []


def _save_scenes(project_id: str, scenes: List[dict]):
    idx = _project_dir(project_id) / "scenes.json"
    with open(idx, "w", encoding="utf-8") as f:
        json.dump(scenes, f, indent=2, default=str)


# Serialize read-modify-write cycles on the vault's JSON files. Handlers run
# concurrently on one event loop; a load → mutate → save section that awaits
# in the middle (e.g. ffmpeg frame extraction off-thread) could otherwise be
# interleaved by another writer and lose updates. Re-entrant per task so a
# locked section can call helpers that also lock.
_vault_lock = asyncio.Lock()
_vault_lock_depth: Dict[object, int] = {}


@asynccontextmanager
async def _vault_write_lock():
    task = asyncio.current_task()
    if _vault_lock_depth.get(task):
        _vault_lock_depth[task] += 1
        try:
            yield
        finally:
            _vault_lock_depth[task] -= 1
        return
    async with _vault_lock:
        _vault_lock_depth[task] = 1
        try:
            yield
        finally:
            _vault_lock_depth.pop(task, None)


def _build_scene_context_prefix(shot: dict, scene_obj: dict, prompt: str) -> str:
    """Build a scene context prompt prefix for visual identity continuity.

    Prepends scene description, time of day, mood, lighting, and character
    names to the prompt so all shots in the same scene share visual identity
    even if the user's prompt is brief. Returns the original prompt unchanged
    if no context applies.
    """
    context_parts = []
    scene_desc = scene_obj.get("description", "")
    if scene_desc:
        context_parts.append(scene_desc)
    tod = scene_obj.get("time_of_day", "")
    if tod:
        # Cinematographically dense — at CFG 1.0 every token is the only channel,
        # and thin labels like "dawn light" barely move the grade.
        tod_labels = {
            "pre_dawn": "pre-dawn, deep blue twilight before sunrise, world half-visible in cold dimness",
            "dawn": "dawn, cold blue-gray first light, long soft shadows, faint low mist",
            "midday": "midday, harsh overhead sun, short hard shadows, bright flat illumination",
            "afternoon": "afternoon, warm settling daylight, lengthening shadows",
            "morning": "morning, crisp clear daylight, fresh cool tones",
            "day": "daytime, bright neutral daylight",
            "golden_hour": "golden hour, warm low amber sun, long glowing shadows, warm rim light",
            "dusk": "dusk, fading magenta sky, deepening blue shadows, first artificial lights glowing",
            "evening": "evening, warm artificial lights dominating, residual dim sky",
            "night": "nighttime, deep blue-black sky, pools of artificial light in darkness",
            "midnight": "midnight, pitch darkness, sparse isolated light sources, deepest black shadows",
            "interior": "interior setting",
        }
        tod_label = tod_labels.get(tod, tod.replace("_", " "))
        if tod_label not in prompt.lower():
            context_parts.append(tod_label)
    mood = scene_obj.get("mood", "")
    if mood and mood != "neutral":
        mood_labels = {
            "tense": "tense coiled atmosphere, uneasy stillness, shadow-weighted framing",
            "joyful": "joyful bright atmosphere, lively warmth, open airy feeling",
            "melancholic": "melancholic atmosphere, muted desaturated tones, quiet loneliness",
            "mysterious": "mysterious atmosphere, veiled shadow, withheld detail, hazy depth",
            "action": "high energy, kinetic intensity, dynamic urgency",
            "romantic": "romantic atmosphere, soft warm intimacy, gentle golden glow",
            "horror": "dread-laden horror atmosphere, oppressive darkness, cold sickly pallor",
            "serene": "serene tranquil atmosphere, calm balanced stillness, gentle even tones",
            "epic": "epic sweeping grandeur, monumental scale, awe-inspiring vastness",
            "intimate": "intimate close atmosphere, warm personal proximity, shallow enclosing softness",
            "ominous": "ominous foreboding atmosphere, approaching dread, heavy brooding weight",
            "whimsical": "whimsical playful atmosphere, lighthearted charm, fanciful brightness",
            "nostalgic": "nostalgic atmosphere, warm faded memory tones, gentle aged softness",
            "triumphant": "triumphant atmosphere, soaring victorious energy, radiant uplift",
            "chaotic": "chaotic atmosphere, turbulent disordered energy, unstable visual rhythm",
        }
        mood_label = mood_labels.get(mood, f"{mood} mood")
        if mood_label not in prompt.lower():
            context_parts.append(mood_label)
    lighting = scene_obj.get("lighting", "")
    if lighting and lighting != "natural":
        lighting_labels = {
            "low_key": "low-key lighting, deep shadow dominance, single hard source, high contrast",
            "high_key": "high-key lighting, bright even illumination, minimal shadow, airy tones",
            "rembrandt": "Rembrandt lighting, dramatic key with deep shadow falloff on one side",
            "split": "split lighting, one half lit one half in shadow, stark dramatic contrast",
            "backlit": "strong backlight, rim-lit edges, glowing silhouettes, atmospheric haze",
            "practical": "practical lighting from visible sources — lamps, screens, candles — warm pools of light in surrounding darkness",
            "chiaroscuro": "chiaroscuro lighting, extreme sculptural light-dark contrast",
            "golden_hour": "golden hour lighting, warm amber directional light, long soft shadows",
            "blue_hour": "blue hour lighting, cool twilight-blue ambient with warm artificial accents",
            "neon": "neon lighting, saturated color spill, electric glow, reflective surfaces",
            "moonlight": "moonlight, cold silver-blue light, soft deep shadows",
            "candlelight": "candlelight, warm flickering amber glow, dancing shadows, intimate falloff",
            "fluorescent": "fluorescent lighting, cold institutional green-white overhead light, flat even harshness",
            "volumetric": "volumetric lighting, visible light shafts cutting through atmospheric haze, dramatic god rays",
            "window_light": "soft window light, directional natural daylight, gentle shadow gradient",
            "screen_glow": "screen glow, cold blue-white light from monitors illuminating faces in darkness",
            "overcast": "overcast lighting, soft shadowless diffusion, muted even gray daylight",
            "spotlight": "spotlight, hard focused beam isolating the subject, surrounding darkness",
        }
        light_label = lighting_labels.get(lighting, lighting.replace("_", " "))
        if light_label not in prompt.lower():
            context_parts.append(light_label)
    for a in shot.get("assets", []):
        role = a.get("asset_type", a.get("role", ""))
        name = a.get("asset_name", "")
        if role == "character" and name and name.lower() not in prompt.lower():
            context_parts.append(f"featuring {name}")
    if context_parts:
        prefix = ", ".join(context_parts)
        return f"{prefix}. {prompt}"
    return prompt


def _load_assets(project_id: str) -> List[dict]:
    idx = _project_dir(project_id) / "assets.json"
    if idx.exists():
        with open(idx, "r", encoding="utf-8") as f:
            return json.load(f)
    return []


@router.get("/{project_id}")
async def list_shots(project_id: str, scene_id: Optional[str] = None):
    shots = _load_shots(project_id)
    if scene_id:
        shots = [s for s in shots if s.get("scene_id") == scene_id]
    return shots


# Registered at both "" and "/" so FastAPI never issues its slash-redirect.
# That redirect returns an absolute Location built from the host the backend
# was called on (http://localhost:8001/...). The browser is told to follow it
# directly, bypassing the Next.js proxy, which only resolves when the browser
# happens to be on the same machine as the backend.
@router.post("", include_in_schema=False)
@router.post("/")
async def create_shot(req: ShotCreateRequest):
    shot_id = str(uuid.uuid4())
    now = datetime.utcnow().isoformat()

    # Auto-bind scene defaults if scene_id is provided and no assets explicitly set
    auto_assets = [a.model_dump() for a in req.assets]
    if req.scene_id and not auto_assets:
        scenes = _load_scenes(req.project_id)
        scene = next((s for s in scenes if s["id"] == req.scene_id), None)
        if scene:
            # First, bind scene reference_assets (the recipe)
            for ref in scene.get("reference_assets", []):
                auto_assets.append({
                    "asset_id": ref["asset_id"],
                    "asset_name": ref.get("asset_name", ""),
                    "image_path": ref.get("image_path"),
                    "role": ref.get("asset_type", "character"),
                    "retention": ref.get("retention", "fully_preserved"),
                })
            # Then, bind scene defaults (hero cast, location, prop) if not already in ref_assets
            ref_ids = {a["asset_id"] for a in auto_assets}
            defaults = scene.get("defaults", {})
            assets_list = _load_assets(req.project_id)
            for default_key, default_val in defaults.items():
                if default_val and default_key in ("hero_cast_id", "location_id", "prop_id"):
                    if default_val in ref_ids:
                        continue
                    asset = next((a for a in assets_list if a["id"] == default_val), None)
                    if asset:
                        role = "character" if "cast" in default_key else ("location" if "location" in default_key else "prop")
                        auto_assets.append({
                            "asset_id": asset["id"],
                            "asset_name": asset.get("name", ""),
                            "image_path": asset.get("primary_image"),
                            "role": role,
                        })

    shot = {
        "id": shot_id,
        "project_id": req.project_id,
        "scene_id": req.scene_id,
        "name": req.name,
        "shot_type": req.shot_type.value,
        "status": ShotStatus.DRAFT.value,
        "description": req.description,
        "notes": req.notes,
        "hidden": req.hidden,
        "sequence_order": len(_load_shots(req.project_id)),
        "assets": auto_assets,
        "frame_image_path": None,
        "angle_images": {},
        "video_clip_path": None,
        "video_takes": [],
        "audio_clip_path": None,
        "last_frame_path": None,
        "camera_params": None,
        "camera_movement": None,
        "generation_recipe": None,
        "created_at": now,
        "updated_at": now,
    }
    shots = _load_shots(req.project_id)
    shots.append(shot)
    _save_shots(req.project_id, shots)
    return shot


# =============================================================================
# Shot Frame Generation (must be before /{project_id}/{shot_id} routes)
# =============================================================================

def _shot_reference_paths(
    shot_assets: List[dict], asset_map: dict, continuity_paths: List[str],
    establishing_frame: Optional[str], explicit_paths: Optional[List[str]], model_id: str,
    reference_limit: Optional[int] = None,
    ring_view: Optional[str] = None,
) -> List[str]:
    required = [establishing_frame] if establishing_frame else []
    # The ring view sits directly behind the master: it is the scene's canonical
    # environment from the camera's actual direction — the difference between
    # referencing what the room looks like over there and improvising it.
    if ring_view and ring_view != establishing_frame and ring_view not in required:
        required.append(ring_view)
    def _asset_role(asset: dict) -> str:
        record = asset_map.get(asset.get("asset_id"), {})
        return record.get("type") or asset.get("role") or asset.get("asset_type", "subject")
    has_character = any(_asset_role(a) == "character" for a in shot_assets)
    # The establishing frame already depicts the location with the characters
    # inside it, so the location reference adds little beyond tripling the KV
    # cache cost (3-ref runs take 5-10x longer than 2-ref runs). Drop it when
    # a character reference is present to carry identity detail; keep it for
    # location-only shots where it is the sole environment source.
    drop_location = bool(establishing_frame) and has_character
    for asset in sorted(shot_assets, key=lambda a: a.get("role", a.get("asset_type")) != "location"):
        image = asset_map.get(asset.get("asset_id"), {}).get("primary_image") or asset.get("image_path")
        if not image:
            raise HTTPException(status_code=400, detail=f"Recipe asset '{asset.get('asset_name') or asset.get('asset_id')}' has no reference image. Assign an image or remove it from the shot.")
        if drop_location and _asset_role(asset) == "location":
            print(f"[routes_shots] dropping redundant location ref '{asset.get('asset_name') or asset.get('asset_id')}' (establishing frame anchors the environment)")
            continue
        if image not in required:
            required.append(image)
    for image in explicit_paths or []:
        if image and image not in required:
            required.append(image)
    limit = reference_limit if reference_limit is not None else (3 if model_id == "qwen_image_edit" else None)
    if limit is not None and len(required) > limit:
        model_name = "Qwen Image Edit" if model_id == "qwen_image_edit" else model_id
        raise HTTPException(
            status_code=400,
            detail=f"{model_name} supports {limit} reference images, but this shot needs {len(required)} "
            "including recipe assets, linked images, and the establishing frame. "
            "Reduce the shot's assets or linked images before generating; no recipe images were dropped.",
        )
    for image in continuity_paths:
        if image not in required and (limit is None or len(required) < limit):
            required.append(image)
    return required


# Auto-focus cache: master frame path -> (fx, fy) normalized subject position.
# One VL query per master (~30-60s first time, cached forever after) replaces
# the mandatory manual focus click — punch-ins aim at the person by default.
_focus_cache: dict = {}

async def _vl_detect_subject_position(frame_path: str, driver) -> tuple:
    """Ask QwenVL where the main person is in the master frame. Returns (fx, fy)
    normalized 0-1, or None on any failure (caller falls back to center)."""
    if frame_path in _focus_cache:
        return _focus_cache[frame_path]
    result = None
    try:
        import re as _re
        resp = await driver.analyze_character(frame_path)
        if resp.status == GenerationStatus.FAILED:
            return None
        # override the VL custom_prompt with a coordinate-extraction query:
        # reuse the submitted workflow but swap the prompt text before it's sent.
        # NOTE: analyze_character submits immediately, so instead we patch after
        # the fact is impossible — see direct implementation below.
    except Exception:
        return None
    return result


async def _vl_run_query(image_path: str, custom_prompt: str, driver, max_tokens: int = 60, text_only: bool = False) -> Optional[str]:
    """Generic VL query: upload image, run qwen_vl_caption with a custom prompt,
    poll for the text reply. Returns raw reply text or None."""
    try:
        workflow = driver._load_workflow("qwen_vl_caption")
        if not workflow:
            return None
        local = None if text_only else driver._resolve_local_path(image_path)
        if not text_only and not local:
            return None
        async with driver._get_session() as session:
            comfy_name = await driver._upload_to_comfy(session, local) if local else None
            wf = json.loads(json.dumps(workflow))
            fpfx = f"qwen_vlq_{uuid.uuid4().hex[:8]}"
            drop_nodes = []
            for node_id, node in wf.items():
                ct = node.get("class_type")
                if ct == "LoadImage" and "{input_image}" in str(node["inputs"].get("image", "")):
                    if comfy_name:
                        wf[node_id]["inputs"]["image"] = comfy_name
                    else:
                        drop_nodes.append(node_id)  # text-only: drop the image node
                        continue
                elif ct == "AILab_QwenVL":
                    wf[node_id]["inputs"]["custom_prompt"] = custom_prompt
                    wf[node_id]["inputs"]["max_tokens"] = max_tokens
                    if text_only:
                        wf[node_id]["inputs"].pop("image", None)
                elif ct == "SaveStringKJ":
                    wf[node_id]["inputs"]["filename_prefix"] = fpfx
            for _dn in drop_nodes:
                wf.pop(_dn, None)
            async with session.post(f"{driver.comfy_url}/prompt", json={"prompt": wf}) as resp:
                if resp.status != 200:
                    return None
            for _ in range(90):
                await asyncio.sleep(2)
                try:
                    txt = driver._read_save_string_output(fpfx) if hasattr(driver, "_read_save_string_output") else None
                except Exception:
                    txt = None
                if txt is None:
                    for cand in [
                        Path("D:/AI_Master/ComfyUI-Easy-Install/ComfyUI-Easy-Install/ComfyUI/output"),
                    ]:
                        matches = sorted(cand.glob(f"{fpfx}*.txt"), key=lambda x: x.stat().st_mtime if x.exists() else 0)
                        if matches:
                            try:
                                txt = matches[-1].read_text(encoding="utf-8", errors="replace")
                            except Exception:
                                pass
                            break
                if txt:
                    return txt
            return None
    except Exception as e:
        print(f"[routes_shots] VL query failed: {e}")
    return None


async def _vl_detect_subject_bbox(frame_path: str, driver) -> Optional[tuple]:
    """VL bbox of the main person as (x1, y1, x2, y2) normalized, or None."""
    try:
        import re as _re
        local = driver._resolve_local_path(frame_path)
        if not local:
            return None
        coord_prompt = (
            "Detect the main person in this image. Output ONLY their bounding box as "
            "JSON in this exact format: {\"bbox_2d\": [x1, y1, x2, y2]} where x1,y1 is "
            "the top-left corner and x2,y2 the bottom-right corner, all normalized "
            "between 0 and 1 relative to image width and height. No other text."
        )
        txt = await _vl_run_query(frame_path, coord_prompt, driver, max_tokens=60)
        if not txt:
            return None
        _arr = _re.search(r"\[([\d.,\s]+)\]", txt)
        nums = [float(n) for n in _re.findall(r"\d*\.\d+|\d+", _arr.group(1) if _arr else txt)][:4]
        if len(nums) != 4:
            return None
        x1, y1, x2, y2 = nums
        if max(nums) > 1.5:
            try:
                from PIL import Image as _Img
                with _Img.open(local) as _im:
                    iw, ih = _im.size
            except Exception:
                iw, ih = 1344.0, 576.0
            x1, y1, x2, y2 = x1 / iw, y1 / ih, x2 / iw, y2 / ih
        if 0.0 <= x1 < x2 <= 1.0 and 0.0 <= y1 < y2 <= 1.0:
            return (x1, y1, x2, y2)
    except Exception as e:
        print(f"[routes_shots] bbox detect failed: {e}")
    return None


async def _vl_detect_subject_position_direct(frame_path: str, driver) -> tuple:
    """Direct VL coordinate query: bbox of the main person, normalized."""
    if frame_path in _focus_cache:
        return _focus_cache[frame_path]
    try:
        import re as _re
        local = driver._resolve_local_path(frame_path)
        if not local:
            return None
        coord_prompt = (
            "Detect the main person in this image. Output ONLY their bounding box as "
            "JSON in this exact format: {\"bbox_2d\": [x1, y1, x2, y2]} where x1,y1 is "
            "the top-left corner and x2,y2 the bottom-right corner, all normalized "
            "between 0 and 1 relative to image width and height. No other text."
        )
        txt = await _vl_run_query(frame_path, coord_prompt, driver, max_tokens=60)
        if txt:
            _arr = _re.search(r"\[([\d.,\s]+)\]", txt)
            nums = [float(n) for n in _re.findall(r"\d*\.\d+|\d+", _arr.group(1) if _arr else txt)][:4]
            if len(nums) == 4:
                x1, y1, x2, y2 = nums
                if max(nums) > 1.5:
                    # Qwen2.5-VL outputs absolute pixel coords of the input image
                    try:
                        from PIL import Image as _Img
                        with _Img.open(local) as _im:
                            iw, ih = _im.size
                    except Exception:
                        iw, ih = 1344.0, 576.0
                    x1, y1, x2, y2 = x1/iw, y1/ih, x2/iw, y2/ih
                fx, fy = (x1 + x2) / 2.0, (y1 + y2) / 2.0
                if 0.0 <= fx <= 1.0 and 0.0 <= fy <= 1.0 and x2 > x1 and y2 > y1:
                    fy = y1 + (y2 - y1) * 0.35
                    _focus_cache[frame_path] = (fx, fy)
                    print(f"[routes_shots] auto-focus: subject bbox focus ({fx:.2f},{fy:.2f}) from VL: {txt[:60]}")
                    return (fx, fy)
            print(f"[routes_shots] auto-focus: VL reply unparseable: {txt[:80]}")
            return None
    except Exception as e:
        print(f"[routes_shots] auto-focus failed: {e}")
    return None


async def _vl_detect_all_people(frame_path: str, driver) -> Optional[tuple]:
    """Detect ALL people in the frame, return the cluster center (normalized).
    Multi-subject composition targets the group arrangement, not an individual —
    the precision crop centers the ensemble where the director placed it."""
    try:
        import re as _re
        prompt = (
            "Detect every person in this image. Output ONLY their bounding boxes as a JSON "
            "array in this exact format: [[x1, y1, x2, y2], [x1, y1, x2, y2]] — one entry per "
            "person, all values normalized between 0 and 1. No other text."
        )
        txt = await _vl_run_query(frame_path, prompt, driver, max_tokens=200)
        if not txt:
            return None
        quads = _re.findall(r"\[\s*([\d.,\s]+?)\s*\]", txt)
        centers = []
        for q in quads:
            nums = [float(n) for n in _re.findall(r"\d*\.\d+|\d+", q)][:4]
            if len(nums) == 4:
                x1, y1, x2, y2 = nums
                if max(nums) > 1.5:
                    try:
                        from PIL import Image as _Img
                        local = driver._resolve_local_path(frame_path)
                        with _Img.open(local) as _im:
                            iw, ih = _im.size
                    except Exception:
                        iw, ih = 1344.0, 576.0
                    x1, y1, x2, y2 = x1 / iw, y1 / ih, x2 / iw, y2 / ih
                if x2 > x1 and y2 > y1:
                    centers.append(((x1 + x2) / 2.0, y1 + (y2 - y1) * 0.35))
        if not centers:
            print(f"[routes_shots] multi-detect: no people parsed from VL reply: {txt[:80]}")
            return None
        cx = sum(c[0] for c in centers) / len(centers)
        cy = sum(c[1] for c in centers) / len(centers)
        print(f"[routes_shots] multi-detect: {len(centers)} people, cluster center ({cx:.2f},{cy:.2f})")
        return (cx, cy)
    except Exception as e:
        print(f"[routes_shots] multi-detect failed: {e}")
    return None


async def _vl_identity_check(frame_path: str, sheet_paths: List[str], driver) -> Optional[dict]:
    """Identity verification: composite the coverage frame beside the character
    sheet(s) into one image and ask the VL model whether the main person matches.
    Converts silent identity drift into a visible verdict on the shot. Returns
    {"verdict": "same"|"different"|"uncertain", "detail": str} or None on failure."""
    if not sheet_paths:
        return None
    try:
        from PIL import Image
        vault_dir = Path(__file__).parent.parent / "assets"

        def _local(path):
            if path.startswith("/assets/"):
                lp = vault_dir / path[len("/assets/"):]
            else:
                lp = Path(path)
            return lp if lp.exists() else None

        frame_local = _local(frame_path)
        if not frame_local:
            return None
        # Person-crop normalization: comparing a full wide frame against a studio
        # sheet stacks the deck — the frame's face is tiny and differently lit,
        # which the VL reads as difference in the PERSON (false-positive drift
        # verdicts on well-preserved identities, validated). Crop tightly around
        # the subject first so both sides present a comparable person-scale.
        cropped_frame = frame_local
        bbox = await _vl_detect_subject_bbox(frame_path, driver)
        if bbox:
            try:
                with Image.open(frame_local) as im:
                    W0, H0 = im.size
                    x1, y1, x2, y2 = bbox
                    # generous margin around the person — hair and shoulders matter
                    mx = (x2 - x1) * 0.35
                    my = (y2 - y1) * 0.25
                    cx1 = max(0, int((x1 - mx) * W0))
                    cy1 = max(0, int((y1 - my) * H0))
                    cx2 = min(W0, int((x2 + mx) * W0))
                    cy2 = min(H0, int((y2 + my) * H0))
                    if cx2 - cx1 > 32 and cy2 - cy1 > 32:
                        person = im.crop((cx1, cy1, cx2, cy2))
                        cropped_frame = vault_dir / "generated" / f"identity_person_{uuid.uuid4().hex[:8]}.png"
                        cropped_frame.parent.mkdir(parents=True, exist_ok=True)
                        person.save(cropped_frame, "PNG")
            except Exception as e:
                print(f"[identity] person crop failed, using full frame: {e}")
                cropped_frame = frame_local
        # Normalize heights and concatenate horizontally: [person | sheet A | sheet B]
        imgs = []
        target_h = 512
        for lp in [cropped_frame] + [_local(sp) for sp in sheet_paths[:2]]:
            if lp is None:
                continue
            try:
                with Image.open(lp) as im:
                    im = im.convert("RGB")
                    w, h = im.size
                    nw = max(1, int(w * target_h / h))
                    imgs.append(im.resize((nw, target_h), Image.LANCZOS))
            except Exception:
                continue
        if len(imgs) < 2:
            return None
        total_w = sum(i.width for i in imgs) + 8 * (len(imgs) - 1)
        comp = Image.new("RGB", (total_w, target_h), (0, 0, 0))
        x = 0
        for i, im in enumerate(imgs):
            comp.paste(im, (x, 0))
            x += im.width + 8
        comp_local = vault_dir / "generated" / f"identity_check_{uuid.uuid4().hex[:8]}.png"
        comp_local.parent.mkdir(parents=True, exist_ok=True)
        comp.save(comp_local, "PNG")
        comp_url = "/assets/" + comp_local.relative_to(vault_dir).as_posix()

        n_sheets = len(imgs) - 1
        prompt = (
            f"This is a side-by-side comparison. The leftmost image is a person cropped from a film frame. "
            f"The other {'image is a character reference sheet' if n_sheets == 1 else 'images are character reference sheets'}. "
            "The images differ in lighting, color grading and photographic quality — IGNORE those differences entirely. "
            "Compare only facial structure, hair shape and color, age, and build. "
            "Is the person the SAME individual as a reference character? "
            "If the face is too small, turned away, or occluded to judge confidently, answer UNCERTAIN. "
            "Answer with exactly one word: SAME, DIFFERENT, or UNCERTAIN."
        )
        txt = await _vl_run_query(comp_url, prompt, driver, max_tokens=20)
        try:
            comp_local.unlink(missing_ok=True)
            if cropped_frame != frame_local:
                Path(cropped_frame).unlink(missing_ok=True)
        except Exception:
            pass
        if not txt:
            return None
        low = txt.strip().lower()
        verdict = "same" if "same" in low and "different" not in low else "different" if "different" in low else "uncertain"
        print(f"[identity] coverage identity check: {verdict} — VL: {txt[:60]}")
        return {"verdict": verdict, "detail": txt.strip()[:120]}
    except Exception as e:
        print(f"[identity] check failed: {e}")
        return None


def _auto_select_qwen_workflow(model_id: str, horizontal_angle, composition_preset) -> str:
    """Pick the qwen workflow mechanically: the angle LoRA is required iff the
    shot carries camera angles and is not POV. Both qwen ids are the same base
    model — this is not a user decision."""
    if model_id not in ("auto", "qwen_image_edit", "qwen_multiangle"):
        return model_id
    needs_angle_lora = horizontal_angle is not None and (composition_preset or "") != "pov"
    selected = "qwen_multiangle" if needs_angle_lora else "qwen_image_edit"
    if selected != model_id or model_id == "auto":
        print(f"[routes_shots] workflow auto-selected: {selected} (angle_lora={needs_angle_lora})")
    return selected


@router.post("/frame")
async def generate_shot_frame(req: ShotFrameGenerateRequest):
    """Generate a storyboard frame for a shot using the selected image driver."""
    req.model_id = _auto_select_qwen_workflow(req.model_id, req.horizontal_angle, req.composition_preset)
    driver = get_image_driver(req.model_id)
    if not driver:
        raise HTTPException(status_code=400, detail=f"Unknown model: {req.model_id}")

    # Look up the shot to get asset metadata (types and names)
    shot, shot_project_id = _find_shot_global(req.shot_id)
    if not shot:
        raise HTTPException(status_code=404, detail="Shot not found")
    shot_assets = shot.get("assets", [])

    # Load full asset records early (needed for scene context and asset descriptions)
    all_assets = _load_assets(shot_project_id) if shot else []
    asset_map = {a["id"]: a for a in all_assets}

    # Look up scene for lighting/mood/time_of_day context and establishing frame
    scene_context = ""
    establishing_frame = None
    scene_obj = None
    if shot and shot.get("scene_id"):
        scenes = _load_scenes(shot_project_id)
        scene_obj = next((s for s in scenes if s["id"] == shot["scene_id"]), None)
        if scene_obj:
            parts = []
            # Include scene description for narrative context
            scene_desc = scene_obj.get("description", "")
            if scene_desc:
                parts.append(scene_desc)
            # Include location description (not auto-generated name) for environment context
            for ref in scene_obj.get("reference_assets", []):
                if ref.get("asset_type") == "location":
                    # Look up full asset to get description (name is often auto-generated)
                    loc_asset = next((a for a in all_assets if a["id"] == ref.get("asset_id")), None)
                    loc_desc = (loc_asset or {}).get("description", "")
                    loc_name = (loc_asset or {}).get("name", "")
                    # Strip style keywords that got saved as part of the description
                    # (e.g. "Photoreal, realistic, circus tent." -> "circus tent")
                    style_keywords = [
                        "photoreal", "photorealistic", "realistic", "8k", "4k",
                        "high quality", "detailed", "cinematic", "hyperrealistic",
                        "ultra realistic", "real", "photo", "photography",
                    ]
                    if loc_desc:
                        desc_words = loc_desc.replace(".", "").split(",")
                        cleaned = [w.strip() for w in desc_words if w.strip().lower() not in style_keywords]
                        loc_desc = ", ".join(cleaned) if cleaned else loc_desc
                    # The description is the curated visual language — always prefer it.
                    # Names like "lps-desks-concinnity-9" are auto-imported filenames that
                    # carry zero visual meaning even though they lack the substring "generated".
                    if loc_desc:
                        parts.append(f"at {loc_desc}")
                    elif loc_name:
                        parts.append(f"at {loc_name}")
                    break
            # Always include time of day — even "day" provides useful context
            tod = scene_obj.get("time_of_day", "")
            if tod:
                tod_labels = {
                    "dawn": "dawn light, first light of day",
                    "morning": "morning light, bright clear daylight",
                    "day": "daytime, bright daylight",
                    "golden_hour": "golden hour, warm directional sunlight",
                    "dusk": "dusk, fading light",
                    "night": "nighttime, darkness",
                    "interior": "interior setting",
                }
                parts.append(tod_labels.get(tod, tod.replace("_", " ")))
            # Always include mood with professional cinematography adjective
            mood = scene_obj.get("mood", "")
            if mood:
                mood_labels = {
                    "neutral": "balanced composition",
                    "tense": "tense atmosphere",
                    "joyful": "joyful atmosphere, warm tones",
                    "melancholic": "melancholic atmosphere, muted tones",
                    "mysterious": "mysterious atmosphere, shadows and fog",
                    "action": "high energy action, dynamic composition",
                    "romantic": "romantic atmosphere, soft focus",
                    "horror": "dread and horror, dark shadows",
                }
                parts.append(mood_labels.get(mood, f"{mood} mood"))
            lighting = scene_obj.get("lighting", "")
            if lighting and lighting != "natural":
                lighting_labels = {
                    "low_key": "low-key lighting",
                    "high_key": "high-key lighting",
                    "rembrandt": "Rembrandt lighting",
                    "split": "split lighting",
                    "backlit": "backlit lighting",
                    "practical": "practical lighting",
                    "chiaroscuro": "chiaroscuro lighting",
                    "golden_hour": "golden hour lighting",
                    "blue_hour": "blue hour lighting",
                    "neon": "neon lighting",
                    "moonlight": "moonlight lighting",
                }
                parts.append(lighting_labels.get(lighting, lighting.replace("_", " ")))
            if parts:
                scene_context = ", ".join(parts)
            establishing_frame = scene_obj.get("establishing_frame_path")
            if establishing_frame and shot.get("frame_image_path") == establishing_frame:
                # Regenerating the master shot itself: treat as an establishing shot
                # (location + character refs), never conditioned on its own prior output.
                establishing_frame = None
                print(f"[routes_shots] shot is the scene master — regenerating as establishing shot")
            if establishing_frame:
                print(f"[routes_shots] scene has establishing frame: {establishing_frame}")

    # Separate assets by role for multi-reference workflow
    print(f"[routes_shots] shot_assets={len(shot_assets)}, scene_id={shot.get('scene_id') if shot else 'none'}")

    # Detect if the user's prompt focuses on a specific character by name.
    # If so, only include that character's reference image and enrichment text.
    user_prompt_lower = req.prompt.lower().strip()
    focused_character_names = []

    location_image = None
    character_images = []
    other_images = []
    # First pass: collect character names to check for focus
    for a in shot_assets:
        role = a.get("role", a.get("asset_type", ""))
        if role != "character":
            continue
        name = a.get("asset_name", "")
        asset_id = a.get("asset_id", "")
        full_asset = asset_map.get(asset_id, {})
        desc = full_asset.get("description", "")
        display_name = name
        if name and "generated" in name.lower():
            display_name = desc if desc else name
        if character_name_matches(display_name, user_prompt_lower):
            focused_character_names.append(display_name)

    if focused_character_names and establishing_frame:
        print(f"[routes_shots] named characters: {focused_character_names}")

    # Second pass: separate assets by role for multi-reference workflow.
    # Prompt enrichments are built by build_prompt() — this pass only
    # collects reference images and filters characters by focus.
    for a in shot_assets:
        role = a.get("role", a.get("asset_type", ""))
        name = a.get("asset_name", "")
        asset_id = a.get("asset_id", "")
        retention = a.get("retention", "fully_preserved")
        full_asset = asset_map.get(asset_id, {})
        desc = full_asset.get("description", "")
        # Prefer the asset's current primary_image (always up-to-date),
        # falling back to the snapshot image_path only if the asset record
        # is missing (e.g. asset was deleted but shot still references it).
        img = full_asset.get("primary_image") or a.get("image_path")
        if role == "location" and img:
            location_image = img
        elif role == "character":
            display_name = name
            if name and "generated" in name.lower():
                display_name = desc if desc else name
            # Skip non-focused characters when a focus is detected (subsequent shots only)
            if focused_character_names and establishing_frame and display_name not in focused_character_names:
                print(f"[routes_shots] skipping character '{display_name}' (not focused)")
                continue
            if img:
                character_images.append(img)
        elif role == "prop":
            if img:
                other_images.append(img)
        elif role == "vehicle":
            if img:
                other_images.append(img)

    # Build the effective prompt with scene context and character/prop names
    # For establishing shots: professional baseline + full character descriptions
    # + scene context first, user's action prompt LAST (strongest position).
    # For subsequent shots: continuity prefix + context first, user's composition
    # instruction last (strongest position for the model).
    is_establishing = not establishing_frame
    # Master DNA persistence: the style/aspect chosen at master creation are the
    # scene's visual truth — write them into scene defaults so every coverage shot
    # inherits them by recipe rather than by re-asking.
    if is_establishing and scene_obj is not None:
        _dna_changed = False
        _style = (req.extra_params or {}).get("art_style")
        if _style and (scene_obj.get("defaults") or {}).get("art_style") != _style:
            scene_obj.setdefault("defaults", {})["art_style"] = _style
            _dna_changed = True
        _aspect_val = f"{req.width}x{req.height}" if req.width and req.height else None
        if _aspect_val and (scene_obj.get("defaults") or {}).get("aspect") != _aspect_val:
            scene_obj.setdefault("defaults", {})["aspect"] = _aspect_val
            _dna_changed = True
        if _dna_changed:
            scenes = _load_scenes(shot_project_id)
            for sc in scenes:
                if sc["id"] == scene_obj["id"]:
                    sc["defaults"] = scene_obj["defaults"]
                    break
            _save_scenes(shot_project_id, scenes)
            print(f"[routes_shots] scene DNA saved: {scene_obj['defaults']}")
    # Derive-from-any-shot: coverage may anchor to any existing frame, not just the
    # master. Essential for angle coverage — the master physically cannot supply
    # pixels for an angle it doesn't contain. Quality ceiling note: each derivation
    # level compounds reinterpretation drift, master remains the best source when
    # it contains the angle.
    anchor_frame = (req.extra_params.get("anchor_frame") if req.extra_params else None) or establishing_frame
    if anchor_frame != establishing_frame:
        print(f"[routes_shots] deriving from non-master anchor: {anchor_frame}")

    # Detect action verbs in the user's prompt and amplify them.
    # The VL encoder sees static character portraits, which biases the model
    # toward static poses. Adding dynamic action descriptors helps override this.
    action_verbs = [
        "fight", "fights", "fighting", "battling", "attacks", "attacking",
        "running", "chasing", "fleeing", "charging", "lunging", "striking",
        "dodging", "blocking", "parrying", "clashing", "wielding",
        "punching", "kicking", "grabbing", "pushing", "pulling",
        "jumping", "leaping", "falling", "diving", "rolling",
        "shooting", "aiming", "throwing", "catching",
        "riding", "galloping", "sprinting", "escaping",
    ]
    user_prompt_lower = req.prompt.lower()
    has_action = any(verb in user_prompt_lower for verb in action_verbs)
    action_prefix = ""
    if has_action:
        action_prefix = "dynamic action, characters in motion"

    # ---- Punch-in routing ---------------------------------------------------
    _comp_lang = ""

    def _zone_language(xf, yf):
        """Translate output-frame subject position (0-1) into composition language.
        Granular rather than third-bucketed — the language only needs to steer the
        render roughly toward the intent; the post-render precision crop corrects
        the rest. Center/middle is the model's default — only off-center placement
        needs saying."""
        def _axis(v, lo_far, lo, lo_near, hi_near, hi, hi_far):
            if v < 0.25: return lo_far
            if v < 0.42: return lo
            if v < 0.47: return lo_near
            if v <= 0.53: return ""
            if v <= 0.58: return hi_near
            if v <= 0.75: return hi
            return hi_far
        parts = []
        xw = _axis(xf, "on the far left of the frame", "on the left third of the frame", "slightly left of center",
                   "slightly right of center", "on the right third of the frame", "on the far right of the frame")
        yw = _axis(yf, "in the top of the frame", "in the upper third of the frame", "slightly above center",
                   "slightly below center", "in the lower third of the frame", "in the bottom of the frame")
        for w in (xw, yw):
            if w:
                parts.append(w)
        if parts:
            return "subject positioned " + ", ".join(parts)
        return ""
    # --- Composition intent ---------------------------------------------------
    # Extraction is retired: coverage is always re-rendered, never cropped from
    # the master. The frame drag/snap therefore means "the subject belongs THERE
    # in my output frame" and compiles to two channels:
    #   1. steering language in the prompt — approximate, diffusion obeys
    #      composition directionally
    #   2. a pending post-render precision crop: the shot renders one zoom step
    #      wider than requested, the subject is VL-detected in the full-
    #      resolution render, and the frame is cropped so the subject lands
    #      exactly where directed. Language steers roughly, the crop nails it —
    #      real pixels at full resolution, zero invention.
    pending_composition = None
    effective_lang_zoom = req.zoom if req.zoom is not None else 3.0
    _comp_lang = ""
    if anchor_frame and not is_establishing and req.horizontal_angle is not None and (req.composition_preset or "") != "pov":
        target_zoom = req.zoom if req.zoom is not None else 3.0
        # Calibrated cinematic scale table — same cinematographic targets the
        # extraction path used, now repurposed: the RATIO between adjacent zoom
        # steps is how much the post-render crop re-tightens the wider render.
        _CROP_SCALE_TABLE = [
            (1.0, 1.0), (2.0, 0.75), (3.0, 0.62), (4.0, 0.47),
            (5.0, 0.36), (6.0, 0.28), (7.0, 0.23), (8.0, 0.19),
            (9.0, 0.16), (10.0, 0.13),
        ]
        def _crop_scale(z):
            z = min(max(z, 1.0), 10.0)
            for i in range(len(_CROP_SCALE_TABLE) - 1):
                z0, s0 = _CROP_SCALE_TABLE[i]
                z1, s1 = _CROP_SCALE_TABLE[i + 1]
                if z0 <= z <= z1:
                    t = (z - z0) / (z1 - z0)
                    return s0 + (s1 - s0) * t
            return _CROP_SCALE_TABLE[-1][1]

        frame_cx = (req.extra_params or {}).get("frame_cx")
        frame_cy = (req.extra_params or {}).get("frame_cy")
        _comp = ((req.extra_params or {}).get("composition") or "center").lower()
        _compv = ((req.extra_params or {}).get("composition_v") or "middle").lower()

        # Where the subject(s) sit in the output frame (0-1). Default center.
        # Computed at any zoom — placement intent is meaningful on wide shots
        # too; only the render-wide widening is zoom-gated below.
        # Multi-subject: the composer sends a subjects array — one entry per
        # placed character, names included. Positions compile individually into
        # language; the precision crop targets the group midpoint.
        placed_subjects = []
        for _ps in (req.extra_params or {}).get("subjects") or []:
            try:
                placed_subjects.append({
                    "name": str(_ps.get("name") or "").strip(),
                    "x": min(max(float(_ps.get("x")), 0.0), 1.0),
                    "y": min(max(float(_ps.get("y")), 0.0), 1.0),
                })
            except (TypeError, ValueError):
                continue
        subj_x, subj_y = 0.5, 0.5
        if placed_subjects:
            subj_x = sum(p["x"] for p in placed_subjects) / len(placed_subjects)
            subj_y = sum(p["y"] for p in placed_subjects) / len(placed_subjects)
        elif frame_cx is not None:
            # Direct output-space placement: the composer UI's subject dot IS the
            # output-frame position — no transform, no inference. What you place
            # is what the precision crop targets.
            subj_x = min(max(float(frame_cx), 0.0), 1.0)
            subj_y = min(max(float(frame_cy if frame_cy is not None else 0.5), 0.0), 1.0)
        else:
            subj_x = 0.333 if "left" in _comp else 0.667 if "right" in _comp else 0.5
            subj_y = 0.333 if "upper" in _compv else 0.667 if "lower" in _compv else 0.5
        has_explicit_placement = bool(placed_subjects) or frame_cx is not None

        # Render-wide-then-crop: one zoom step wider in the framing language,
        # re-tightened by the precision crop on the full-resolution render.
        # Zoom-gated: below ~2.5 the frame is already wide — a crop would
        # sacrifice environment the wide shot exists to show, and framing
        # scale correction matters less. Language steers alone down there.
        wide_zoom = max(target_zoom - 1.0, 1.0)
        crop_ratio = _crop_scale(target_zoom) / max(_crop_scale(wide_zoom), 1e-3)
        # Zoom gate: default coverage crops at z>=2.5. Explicit placement lowers
        # the gate to z>=2 — a director who drags dots on a wide shot is stating
        # deliberate composition intent, and honoring it outweighs the small
        # environment cost of the crop.
        _zoom_gate = 2.0 if has_explicit_placement else 2.5
        if target_zoom >= _zoom_gate and crop_ratio < 0.92:
            effective_lang_zoom = wide_zoom
            pending_composition = {
                "created_at": datetime.utcnow().isoformat(),
                "subject_x": round(subj_x, 4),
                "subject_y": round(subj_y, 4),
                "crop_scale": round(crop_ratio, 4),
                "multi_subject": len(placed_subjects) > 1,
            }
            print(f"[routes_shots] composition: render-wide z{effective_lang_zoom:.1f} then precision-crop {crop_ratio:.2f} — subject target ({subj_x:.2f}, {subj_y:.2f})")

        # Composition language: per-character named positions when the ensemble
        # is placed, single-subject zone language otherwise.
        if len(placed_subjects) > 1:
            _named = []
            for _p in placed_subjects:
                _zl = _zone_language(_p["x"], _p["y"])
                if _zl:
                    # replace generic "subject" with the character name so the
                    # model can bind position to identity through the Picture refs
                    _zl = _zl.replace("subject positioned", f"{_p['name'] or 'subject'} positioned", 1)
                    _named.append(_zl)
            _comp_lang = ", ".join(_named)
            if _comp_lang:
                print(f"[routes_shots] multi-subject composition compiled: {_comp_lang}")
        elif placed_subjects:
            _comp_lang = _zone_language(placed_subjects[0]["x"], placed_subjects[0]["y"])
        else:
            _comp_lang = _zone_language(subj_x, subj_y)

    if is_establishing:

        # Establishing shot: now uses <mva> camera angle prompt when angles are
        # provided (front/eye/wide by default from frontend), plus scene context.
        # The Multiple-Angles LoRA guides framing while the VL encoder
        # sees all 3 reference images (location + characters).
        if req.horizontal_angle is not None:
            sks_tag = angles_to_mva_prompt(
                req.horizontal_angle, req.vertical_angle or 0, req.zoom if req.zoom is not None else 1.0
            )
        else:
            sks_tag = "wide establishing shot"
        effective_prompt = build_prompt(
            model_id=req.model_id,
            scene_context=scene_context,
            shot_assets=shot_assets,
            asset_map=asset_map,
            action_prefix=action_prefix,
            user_prompt=req.prompt,
            sks_tag=sks_tag,
            is_pov=False,
            is_establishing=True,
            prompt_override=req.prompt_override,
        )
    else:
        # Subsequent shot: use camera angle controls if provided, otherwise
        # send the user's prompt directly. The multi-angles LoRA expects
        # prompts in the format "<mva> {azimuth}, {elevation}[ close-up]".
        preset = req.composition_preset or ""
        is_pov = preset == "pov"
        is_ots = preset in ("ots_left", "ots_right", "dirty_ots_left", "dirty_ots_right")

        if req.horizontal_angle is not None and not is_pov:
            # For OTS: reverse the horizontal angle 180° so the <mva> tag
            # describes the subject facing the camera, not the character
            # whose shoulder we're behind.
            sks_h = req.horizontal_angle
            if is_ots:
                sks_h = (sks_h + 180) % 360
            sks_tag = angles_to_mva_prompt(
                sks_h, req.vertical_angle or 0, effective_lang_zoom
            )
            # Composition compile: frame placement arrives as _comp_lang from
            # the intent math above. Language steers the render roughly; the
            # pending post-render crop (pending_composition) nails it exactly.
            if _comp_lang:
                sks_tag = sks_tag.rstrip() + ", " + _comp_lang
                print(f"[routes_shots] composition compiled to language: {_comp_lang}")
            # Orbit reinforcement: the VL reference anchors composition semantically
            # and the model happily reproduces the master instead of rotating.
            # Explicit change-of-viewpoint language backs the LoRA's rotation signal.
            if anchor_frame and req.horizontal_angle is not None:
                _ah = 0.0
                for ms in _load_shots(shot_project_id):
                    if ms.get("frame_image_path") == anchor_frame:
                        _ah = ((ms.get("generation_recipe") or {}).get("params") or {}).get("horizontal_angle") or 0.0
                        break
                _dh = abs(((req.horizontal_angle - _ah + 180) % 360) - 180)
                if _dh >= 30:
                    _dir = "right" if 0 < ((req.horizontal_angle - _ah) % 360) < 180 else "left"
                    sks_tag = sks_tag.rstrip() + (
                        f", camera orbited {_dh:.0f} degrees to the {_dir} around the subject,"
                        f" completely different viewpoint from the reference, subject rotated in frame,"
                        f" exact same pose and body position as the reference image, frozen moment in time,"
                        f" only the camera has moved, subject has not moved"
                    )
            effective_prompt = build_prompt(
                model_id=req.model_id,
                scene_context=scene_context,
                shot_assets=shot_assets,
                asset_map=asset_map,
                action_prefix=action_prefix,
                user_prompt=req.prompt,
                sks_tag=sks_tag,
                is_pov=False,
                is_establishing=False,
                prompt_override=req.prompt_override,
            )
            print(f"[routes_shots] camera angles: h={req.horizontal_angle}, v={req.vertical_angle}, zoom={req.zoom}, preset={preset}")
        elif is_pov:
            # POV: the Multi-Angles LoRA cannot handle first-person perspective.
            # Skip the <mva> tag entirely and use only descriptive text.
            effective_prompt = build_prompt(
                model_id=req.model_id,
                scene_context=scene_context,
                shot_assets=shot_assets,
                asset_map=asset_map,
                action_prefix=action_prefix,
                user_prompt=req.prompt,
                sks_tag=None,
                is_pov=True,
                is_establishing=False,
                prompt_override=req.prompt_override,
            )
            print(f"[routes_shots] POV shot: skipping <sks> tag, using descriptive text only")
        else:
            effective_prompt = build_prompt(
                model_id=req.model_id, scene_context=scene_context, shot_assets=shot_assets,
                asset_map=asset_map, action_prefix=action_prefix, user_prompt=req.prompt,
                is_pov=True, prompt_override=req.prompt_override,
            )

    # Find previous shot in the same scene for action continuity
    prev_frame_image = None
    establishing_seed = None
    shot_index_in_scene = 0
    if shot and shot.get("scene_id"):
        all_shots = _load_shots(shot_project_id)
        scene_shots = [s for s in all_shots if s.get("scene_id") == shot.get("scene_id") and s["id"] != req.shot_id]
        scene_shots.sort(key=lambda s: s.get("sequence_order", 0))
        current_order = shot.get("sequence_order", 0)
        prev_shots = [s for s in scene_shots if s.get("sequence_order", 0) < current_order and s.get("frame_image_path")]
        shot_index_in_scene = len(prev_shots)
        if prev_shots:
            prev_shots.sort(key=lambda s: s.get("sequence_order", 0), reverse=True)
            prev_frame_image = prev_shots[0]["frame_image_path"]
            print(f"[routes_shots] continuity: using prev shot frame {prev_frame_image}")
            # Extract seed from the establishing shot's recipe for seed continuity
            est_recipe = prev_shots[-1].get("generation_recipe") or {}
            est_seed = est_recipe.get("seed") if isinstance(est_recipe, dict) else None
            print(f"[routes_shots] continuity: establishing shot recipe seed={est_seed}, recipe type={type(est_recipe).__name__}")
            if est_seed is not None:
                establishing_seed = est_seed
                print(f"[routes_shots] continuity: using establishing seed {est_seed}")

    # Build ref_paths.
    # ESTABLISHING SHOT: 3 refs (location + characters/props) — uses the
    #   qwen_image_edit_establishing workflow with 3 LoadImage nodes.
    # SUBSEQUENT SHOTS: 2 refs (establishing frame + previous shot frame) — uses
    #   the qwen_image_edit workflow with LoadImage nodes. The establishing frame
    #   provides scene/character identity; the previous shot frame provides
    #   action continuity (e.g. character pose from the prior angle).
    ref_paths = []
    if anchor_frame:
        ref_paths.append(anchor_frame)
        # Identity consistency: the master shows characters small — face and
        # wardrobe detail live in the character sheets. EVERY scene character's
        # sheet rides as a reference, not just the first: with only the master
        # as anchor, a second character's identity drifts freely. Identity
        # outranks pose chaining when the 3 slots are scarce — a wrong pose is
        # a note, a wrong face is a reshoot.
        # The encoder accepts up to 16 reference images; the workflow wires 6.
        # Restraint still applies — every reference dilutes attention — but
        # multi-character identity is exactly what the slots are for: master +
        # up to 3 character sheets + pose chaining when action demands it.
        MAX_REFS = 6
        for ci in character_images[:3]:
            if ci not in ref_paths and len(ref_paths) < MAX_REFS:
                ref_paths.append(ci)
        if len(character_images) > 1:
            print(f"[routes_shots] multi-character scene: {min(len(character_images), 3)} character sheets added as identity references")
        elif character_images:
            print(f"[routes_shots] character sheet added as identity reference")
        # Chain the previous shot's frame only when the action progresses — pose
        # continuity across a sequence — and only while slots remain. Pure
        # coverage anchors to the master alone: chaining a reinterpreted frame
        # compounds drift away from the master.
        if prev_frame_image and prev_frame_image != establishing_frame and has_action:
            if len(ref_paths) < MAX_REFS:
                ref_paths.append(prev_frame_image)
                print(f"[routes_shots] ref_paths: prev shot frame chained (action continuity)")
            else:
                print(f"[routes_shots] ref_paths: pose chaining dropped — identity references win the slots")
        else:
            print(f"[routes_shots] ref_paths (subsequent): establishing frame + character sheets (coverage anchors to master)")
    else:
        if location_image:
            ref_paths.append(location_image)
        if character_images:
            ref_paths.append(character_images[0])
        if len(character_images) > 1 and len(ref_paths) < 3:
            ref_paths.append(character_images[1])
        elif other_images and len(ref_paths) < 3:
            ref_paths.append(other_images[0])
        print(f"[routes_shots] ref_paths (establishing): {ref_paths}")
    # Add any explicitly passed refs not already included
    for r in (req.reference_image_paths or []):
        if r not in ref_paths:
            ref_paths.append(r)

    # Angle-aware environment anchoring: when the scene has a built ring, the
    # nearest member to the camera's direction rides as a reference. Coverage
    # stops inventing the room's unseen sides — it references them. The 0°
    # member IS the master, already referenced; only non-zero members add.
    ring_view = None
    if scene_obj and not is_establishing and req.horizontal_angle is not None:
        # Canon precedence: a location asset carrying angle_views outranks the
        # scene-derived ring — angles belong to the place, and the asset canon
        # was rendered from richer truth than a master chain.
        _ring_views = None
        try:
            # shot_assets entries carry "role", never "type" — the type lives on
            # the library record. Look it up or the precedence never fires.
            for _a in (shot_assets or []):
                _rec = asset_map.get(_a.get("asset_id"), {}) if asset_map else {}
                if (_rec.get("type") == "location") and (_rec.get("ring_status") == "ready") and _rec.get("angle_views"):
                    _ring_views = _rec["angle_views"]
                    print(f"[routes_shots] ring canon from location asset '{_rec.get('name','?')}'")
                    break
        except Exception:
            pass
        _ring = (scene_obj.get("angle_ring") or {})
        if not _ring_views and _ring.get("status") == "ready" and _ring.get("views"):
            _ring_views = _ring["views"]
        if _ring_views:
            def _angdist(a, b):
                return abs(((a - b + 180) % 360) - 180)
            _best_deg, _best_path, _best_d = None, None, 999.0
            for _deg_str, _vp in _ring_views.items():
                _d = _angdist(req.horizontal_angle, float(_deg_str))
                if _d < _best_d:
                    _best_deg, _best_path, _best_d = _deg_str, _vp, _d
            if _best_path and _best_deg != "0" and _best_d <= 60:
                ring_view = _best_path
                print(f"[routes_shots] ring anchor: nearest view {_best_deg}deg for camera {req.horizontal_angle}deg (dist {_best_d:.0f})")

    ref_paths = _shot_reference_paths(
        shot_assets, asset_map, ref_paths, establishing_frame, req.reference_image_paths, req.model_id,
        reference_limit=driver.get_info().max_reference_images,
        ring_view=ring_view,
    )
    # Lens character applies to ALL coverage, extraction or re-render: optical
    # language (compression, bokeh, DoF) is how a close-up stops looking like a
    # magnified wide. Zoom ladder mirrors cinematography unless overridden.
    _LENS_TABLE = {
        35:  ("shot on a 35mm wide-angle lens, deep depth of field, expansive perspective, environmental context", 3.0),
        50:  ("shot on a 50mm lens, natural perspective, moderate depth of field", 6.0),
        85:  ("shot on an 85mm portrait lens, shallow depth of field, soft bokeh background, sharp focus on the subject", 11.0),
        100: ("shot on a 100mm telephoto portrait lens, very shallow depth of field, creamy bokeh background, compressed perspective, razor-sharp focus on the subject", 16.0),
    }
    lens_text = ""
    _lens_mm = (req.extra_params or {}).get("lens_mm")
    if _lens_mm:
        _mm = min((35, 50, 85, 100), key=lambda m: abs(m - int(_lens_mm)))
        lens_text = _LENS_TABLE[_mm][0]
    else:
        _z = req.zoom if req.zoom is not None else 3.0
        if not is_establishing:
            if _z >= 7.0:
                lens_text = _LENS_TABLE[100][0]
            elif _z >= 5.0:
                lens_text = _LENS_TABLE[85][0]
            elif _z >= 3.5:
                lens_text = _LENS_TABLE[50][0]
    if lens_text and lens_text not in effective_prompt and not is_establishing:
        effective_prompt = effective_prompt.rstrip() + ", " + lens_text
        print(f"[routes_shots] lens character compiled into re-render prompt: '{lens_text[:45]}'")
    if req.model_id in ("qwen_image_edit", "qwen_multiangle") and not (req.prompt_override and req.prompt_override.strip()):
        effective_prompt = build_qwen_reference_prompt(effective_prompt, shot_assets, asset_map, ref_paths, establishing_frame)
    if len(effective_prompt) > 4000:
        raise HTTPException(status_code=400, detail="The combined shot prompt and recipe instructions exceed 4000 characters. Shorten the prompt or asset descriptions.")

    # Phantom-person defense: left to its priors, diffusion populates environmental
    # frames — offices statistically contain bystanders, and every one is a cast
    # member nobody hired. Positive instruction carries most of the weight
    # (negatives are weak at low cfg), negative backs it up.
    n_chars = len(character_images)
    phantom_negative = ""
    # Crowd-intent bypass: a prompt that explicitly asks for population ("busy
    # office", "crowded lobby") means the phantoms are the point — defense off.
    import re as _re_crowd
    _crowd_intent = bool(_re_crowd.search(r"(?i)(crowd|crowded|busy|bustling|people walking|pedestrians|extras|background people)", req.prompt or ""))
    if not _crowd_intent and n_chars == 1:
        effective_prompt = effective_prompt.rstrip() + ", exactly one person in the entire frame, no other people anywhere"
        phantom_negative = "multiple people, second person, extra people, background figures, bystanders, crowd, "
        print("[routes_shots] phantom defense: single-character scene — singleton instruction + negative injected")
    elif not _crowd_intent and n_chars > 1:
        effective_prompt = effective_prompt.rstrip() + f", exactly {n_chars} people in the frame, no other people anywhere"
        phantom_negative = "extra people, background figures, bystanders, crowd, "
        print(f"[routes_shots] phantom defense: {n_chars}-character scene — cast-count instruction + negative injected")

    print(f"[routes_shots] characters={len(character_images)}, location={'yes' if location_image else 'no'}, has_establishing={'yes' if establishing_frame else 'no'}, action={'yes' if has_action else 'no'}")
    print(f"[routes_shots] effective_prompt={effective_prompt}")
    print(f"[routes_shots] ref_paths={ref_paths}")

    # Default negative prompt — kept short for qwen_image_edit (cfg=1 means
    # minimal negative guidance influence)
    base_negative = phantom_negative + "deformed, extra limbs, blurry, low quality, watermark, text"
    if has_action:
        base_negative = "static pose, standing still, " + base_negative
    if is_establishing:
        base_negative = "close-up shot, cropped environment, " + base_negative
    elif (req.zoom if req.zoom is not None else 3.0) < 3:
        # Wide/medium coverage: the angles LoRA is subject-centric by training —
        # without an explicit negative the orbit blows up to a close-up even
        # though the framing hints say wide.
        base_negative = "close-up shot, tight framing, cropped environment, " + base_negative
    if not req.negative_prompt and not is_establishing:
        # Coverage re-renders generate their own optics from the lens language —
        # suppress the wide shot's deep-focus statistical prior at close-up zooms.
        _z = req.zoom if req.zoom is not None else 3.0
        if _z >= 5.0:
            base_negative = "deep depth of field, everything in focus, flat focus, wide-angle distortion, " + base_negative
    effective_negative = req.negative_prompt or base_negative
    print(f"[routes_shots] effective_negative={effective_negative}")

    # Denoise: user override > defaults.
    # For qwen_image_edit: always 1.0. The VL encoder provides scene/character
    # consistency via reference images. Lower denoise locks the latent and
    # produces near-identical copies of the establishing frame.
    denoise = None
    if req.model_id == "qwen_punchin":
        # img2img: the cropped latent carries the scene, the sampler re-renders
        # detail at the new resolution. Denoise ladders with zoom: tight crops
        # need MORE re-imagination freedom so the model can synthesize lens
        # character (bokeh, compression) instead of being locked to the wide
        # shot's deep-focus detail; loose crops inherit maximally. 0.6 remains
        # the validated baseline for mediums.
        if req.denoise is not None:
            denoise = req.denoise
        else:
            _z = req.zoom if req.zoom is not None else 3.0
            denoise = 0.78 if _z >= 7.0 else 0.72 if _z >= 5.0 else 0.65 if _z >= 3.5 else 0.6
        print(f"[routes_shots] punch-in denoise={denoise} (zoom={req.zoom})")
    elif req.model_id == "qwen_image_edit":
        if req.denoise is not None:
            denoise = req.denoise
        elif establishing_frame:
            # All subsequent shots: denoise=1.0. The VL encoder sees the
            # establishing frame (image1) for scene/character consistency.
            # At denoise=0.8 with 4 steps, the latent dominates and the output
            # looks identical to the establishing frame. denoise=1.0 gives the
            # model freedom to change camera angle and composition while still
            # maintaining consistency through VL context.
            denoise = 1.0
        else:
            denoise = 1.0
        print(f"[routes_shots] using denoise={denoise} (action={has_action}, establishing={not bool(establishing_frame)})")

    # Scene DNA inheritance: coverage prompts carry the master's style tokens —
    # consistency is recipe-driven, not memory-driven.
    if not is_establishing and scene_obj is not None:
        _dna_style = (scene_obj.get("defaults") or {}).get("art_style")
        if _dna_style and _dna_style not in effective_prompt:
            effective_prompt = effective_prompt.rstrip() + ", " + _dna_style
            print(f"[routes_shots] scene DNA: inherited art_style into coverage prompt")

    # Scene-state carry-over: the master shot's original description holds the subject's
    # pose and activity ("seated at the desk, working"). Coverage re-renders without it
    # improvise posture from statistics — the standing-man-in-office failure. Carry the
    # master's user prompt as scene-state context (framing words stripped).
    if not is_establishing and establishing_frame and not has_action:
        for ms in _load_shots(shot_project_id):
            if ms.get("frame_image_path") == establishing_frame:
                _mp = ((ms.get("generation_recipe") or {}).get("params") or {}).get("user_prompt") or ""
                if _mp:
                    import re as _re2
                    _state = _re2.sub(r"(?i)(wide|establishing|medium|close-up|extreme close-up)\s+(shot|view|angle)s?", "", _mp).strip(" ,.")
                    _state = _re2.sub(r"(?i)^(cinematic film still|photorealistic)[^,.]*,?\s*", "", _state).strip(" ,.")
                    if _state and _state.lower() not in effective_prompt.lower():
                        effective_prompt = effective_prompt.rstrip() + f", subject exactly as in the master: {_state}"
                        print(f"[routes_shots] scene-state carried from master: '{_state[:70]}'")
                break

    from core.drivers.base import ImageGenerationRequest
    # Seed: for subsequent shots, use a DIFFERENT seed than the establishing shot.
    # With denoise=1.0, the model generates from noise. Same seed + same VL refs
    # = identical output. A different seed ensures the model explores a different
    # composition/camera angle.
    effective_seed = req.seed
    if effective_seed is None:
        if establishing_seed is not None:
            # Each subsequent shot gets a unique seed offset by its position
            # in the scene, so shots 2, 3, 4... all get different seeds.
            effective_seed = (establishing_seed + 1 + shot_index_in_scene) % (2**32)
            print(f"[routes_shots] using offset seed for variation: {effective_seed} (establishing was {establishing_seed}, shot index {shot_index_in_scene})")
        else:
            effective_seed = random.randint(0, 2**32 - 1)
            print(f"[routes_shots] using random seed: {effective_seed}")

    extra_params = {}
    if req.cfg is not None:
        extra_params["cfg"] = req.cfg
    else:
        extra_params["cfg"] = 4.0  # vanilla qwen guidance — negative channel live
    if req.steps is not None:
        extra_params["steps"] = req.steps
    elif is_establishing:
        # Masters are the resolution/detail ceiling for the whole scene — every
        # crop, orbit reference and img2img anchor inherits their pixels. The
        # workflow default of 8 steps is a draft setting that leaves masters
        # cartoony-smooth; photoreal micro-texture only emerges in later steps.
        extra_params["steps"] = 32
        print("[routes_shots] establishing shot: quality steps=32 (vanilla qwen baseline)")
    extra_params["shot_type"] = "establishing" if is_establishing else "subsequent"
    if req.composition_preset:
        extra_params["composition_preset"] = req.composition_preset
    # Merge caller-supplied extra_params (e.g. loras)
    if req.extra_params:
        extra_params.update(req.extra_params)

    gen_req = ImageGenerationRequest(
        prompt=effective_prompt,
        negative_prompt=effective_negative,
        width=req.width,
        height=req.height,
        seed=effective_seed,
        reference_image_paths=ref_paths,
        denoise_strength=denoise,
        extra_params=extra_params,
    )

    response = await driver.generate(gen_req)
    if response.status == GenerationStatus.FAILED:
        return response.model_dump()

    # Store recipe in shot
    if shot:
        sampler = next(iter(response.metadata.get("samplers", [])), {})
        recipe = GenerationRecipe(
            resolved_prompt=effective_prompt,
            resolved_negative_prompt=effective_negative,
            seed=effective_seed,
            model_id=req.model_id,
            workflow_hash=response.metadata.get("workflow_hash"),
            params={
                "user_prompt": req.prompt,
                "linked_reference_paths": req.reference_image_paths,
                "execution": response.metadata,
                "checkpoint_override": extra_params.get("checkpoint_override"),
                "megapixels": extra_params.get("megapixels"),
                "width": req.width, "height": req.height,
                "cfg": sampler.get("cfg", extra_params.get("cfg", req.cfg)),
                "steps": sampler.get("steps", extra_params.get("steps", req.steps)),
                "horizontal_angle": req.horizontal_angle,
                "vertical_angle": req.vertical_angle,
                "zoom": req.zoom,
                "prompt_override": req.prompt_override,
                "composition_preset": req.composition_preset,
                "loras": extra_params.get("loras", []),
            },
            reference_paths=ref_paths,
            denoise=denoise,
        )
        shot["generation_recipe"] = recipe.model_dump()
        shot["status"] = ShotStatus.PLANNED.value
        if pending_composition:
            # Precision crop pending: when the frame lands, the composition
            # finalize pass VL-detects the subject in the full-resolution render
            # and crops so it lands exactly at the directed position.
            shot["pending_composition"] = pending_composition
        else:
            shot.pop("pending_composition", None)
        shots = _load_shots(shot_project_id)
        for s in shots:
            if s["id"] == req.shot_id:
                s.update(shot)
                break
        _save_shots(shot_project_id, shots)

    out = response.model_dump()
    out["resolved_model_id"] = req.model_id
    return out


async def _finalize_composition_crop(project_id: str, shot: dict, frame_path: str, driver) -> str:
    """Post-render precision crop: the shot was rendered one zoom step wider than
    requested; crop the full-resolution render so the VL-detected subject lands
    exactly at the directed output-frame position. Lossless — the render produced
    real pixels at this scale, unlike extraction's crop of the master. Returns the
    cropped frame's /assets/ path, or the original on any failure."""
    comp = shot.get("pending_composition")
    if not comp:
        return frame_path
    try:
        from PIL import Image
        vault_dir = Path(__file__).parent.parent / "assets"
        local = vault_dir / frame_path[len("/assets/"):] if frame_path.startswith("/assets/") else Path(frame_path)
        if not local.exists():
            print(f"[compose] frame not found locally, skipping precision crop: {frame_path}")
            return frame_path
        if comp.get("multi_subject"):
            # Ensemble placement: crop centers the group, not an individual.
            det = await _vl_detect_all_people(frame_path, driver)
        else:
            det = await _vl_detect_subject_position_direct(frame_path, driver)
        with Image.open(local) as im:
            W, H = im.size
            scale = float(comp.get("crop_scale") or 1.0)
            scale = min(max(scale, 0.2), 1.0)
            crop_w = max(8, int(W * scale))
            crop_h = max(8, int(H * scale))
            if det:
                sx, sy = det
            else:
                # VL detection failed — assume the steering language landed the
                # subject near center; the crop still corrects framing scale.
                sx, sy = 0.5, 0.5
                print("[compose] VL subject detection failed — center-assumption crop")
            cx = float(comp.get("subject_x", 0.5))
            cy = float(comp.get("subject_y", 0.5))
            x = int(min(max(sx * W - cx * crop_w, 0), max(W - crop_w, 0)))
            y = int(min(max(sy * H - cy * crop_h, 0), max(H - crop_h, 0)))
            # Near-edge clamping shifts the subject off the exact intent — physics,
            # not a bug: the frame can't extend beyond the render.
            cropped = im.crop((x, y, x + crop_w, y + crop_h))
            # Resize back to the render dimensions — frames in a scene keep uniform
            # size (downstream video pipelines expect it), and a ~1.3x upscale of
            # real rendered detail is benign. The crop exists for composition
            # precision, not resolution.
            if (crop_w, crop_h) != (W, H):
                cropped = cropped.resize((W, H), Image.LANCZOS)
            out_local = local.with_name(local.stem + "_composed.png")
            cropped.save(out_local, "PNG")
        out_url = "/assets/" + out_local.relative_to(vault_dir).as_posix()
        print(f"[compose] precision crop applied: subject detected at ({sx:.2f},{sy:.2f}) → target ({cx:.2f},{cy:.2f}), crop {crop_w}x{crop_h}+({x},{y}) of {W}x{H} → {out_url}")
        return out_url
    except Exception as e:
        print(f"[compose] precision crop failed, keeping uncropped render: {e}")
        return frame_path


@router.post("/upscale")
async def upscale_shot_frame(req: dict):
    """Polish tool: deterministic 4x upscale of a shot's frame via ESRGAN-class
    model. Deterministic = zero consistency risk (pure function of validated
    pixels — no re-hallucination, unlike generative upscalers). Original frame
    is never overwritten; result saves as a sibling 'frame_upscaled.png' and is
    recorded on the shot as upscaled_frame_path."""
    project_id = req.get("project_id")
    shot_id = req.get("shot_id")
    model_name = req.get("model") or "4x-UltraSharp.pth"
    if not project_id or not shot_id:
        raise HTTPException(status_code=400, detail="project_id and shot_id required")
    shot = _find_shot(project_id, shot_id)
    if not shot:
        raise HTTPException(status_code=404, detail="Shot not found")
    frame = shot.get("frame_image_path")
    if not frame:
        raise HTTPException(status_code=400, detail="Shot has no frame to upscale")

    # Resolve vault path on disk
    vault_dir = Path(__file__).parent.parent / "assets"
    if frame.startswith("/assets/"):
        local = vault_dir / frame[len("/assets/"):]
    else:
        local = Path(frame)
    if not local.exists():
        raise HTTPException(status_code=404, detail=f"Frame file missing: {frame}")

    comfy_url = os.getenv("COMFY_URL", "http://127.0.0.1:8188")
    async with httpx.AsyncClient(timeout=300.0) as client:
        # 1. Upload the frame to ComfyUI's input folder
        with open(local, "rb") as f:
            files = {"image": (local.name, f, "image/png")}
            up = await client.post(f"{comfy_url}/upload/image", files=files)
        if up.status_code != 200:
            raise HTTPException(status_code=502, detail=f"ComfyUI upload failed: {up.status_code}")
        comfy_name = up.json().get("name", local.name)

        # 2. Submit the trivial upscale workflow
        workflow = {
            "1": {"class_type": "LoadImage", "inputs": {"image": comfy_name}},
            "2": {"class_type": "UpscaleModelLoader", "inputs": {"model_name": model_name}},
            "3": {"class_type": "ImageUpscaleWithModel", "inputs": {"upscale_model": ["2", 0], "image": ["1", 0]}},
            "4": {"class_type": "SaveImage", "inputs": {"filename_prefix": "polish", "images": ["3", 0]}},
        }
        sub = await client.post(f"{comfy_url}/prompt", json={"prompt": workflow})
        if sub.status_code != 200:
            raise HTTPException(status_code=502, detail=f"ComfyUI submit failed: {sub.text[:200]}")
        prompt_id = sub.json()["prompt_id"]

        # 3. Poll history until done (ESRGAN is seconds, but be patient)
        outputs = None
        for _ in range(120):
            await asyncio.sleep(2)
            hist = await client.get(f"{comfy_url}/history/{prompt_id}")
            if hist.status_code == 200 and hist.json():
                entry = hist.json().get(prompt_id, {})
                outputs = (entry.get("outputs") or {}).get("4", {}).get("images")
                if outputs:
                    break
        if not outputs:
            raise HTTPException(status_code=504, detail="Upscale timed out in ComfyUI")

        # 4. Fetch result and save to vault as sibling of the original frame
        img = outputs[0]
        view = await client.get(f"{comfy_url}/view?filename={img['filename']}&subfolder={img.get('subfolder','')}&type={img.get('type','output')}")
        if view.status_code != 200:
            raise HTTPException(status_code=502, detail="Failed to fetch upscaled result")
        out_name = "frame_upscaled.png"
        out_path = _shot_dir(project_id, shot_id) / out_name
        await asyncio.to_thread(out_path.write_bytes, view.content)

    vault_path = f"/assets/{project_id}/shots/{shot_id}/{out_name}"
    shot["upscaled_frame_path"] = vault_path
    shot["updated_at"] = datetime.utcnow().isoformat()
    shots = _load_shots(project_id)
    for s in shots:
        if s["id"] == shot_id:
            s.update(shot)
            break
    _save_shots(project_id, shots)
    print(f"[routes_shots] upscale complete: {vault_path} (model={model_name})")
    return {"status": "ok", "upscaled_frame_path": vault_path, "model": model_name}


@router.get("/status/{job_id}")
async def check_generation_status(job_id: str, model_id: str = "qwen_image_edit"):
    """Check the status of a generation job."""
    if model_id == "auto":
        model_id = "qwen_image_edit"
    driver = get_image_driver(model_id)
    if not driver:
        raise HTTPException(status_code=400, detail=f"Unknown model: {model_id}")
    response = await driver.check_status(job_id)
    return response.model_dump()


@router.get("/{project_id}/{shot_id}")
async def get_shot(project_id: str, shot_id: str):
    s = _find_shot(project_id, shot_id)
    if not s:
        raise HTTPException(status_code=404, detail="Shot not found")
    return s


@router.put("/{project_id}/reorder")
async def reorder_shots(project_id: str, shot_ids: List[str]):
    """Bulk reorder shots by providing an ordered list of shot IDs."""
    shots = _load_shots(project_id)
    shot_map = {s["id"]: s for s in shots}
    reordered = []
    for idx, sid in enumerate(shot_ids):
        if sid in shot_map:
            shot_map[sid]["sequence_order"] = idx
            shot_map[sid]["updated_at"] = datetime.utcnow().isoformat()
            reordered.append(shot_map[sid])
    # Append any shots not in the reorder list (e.g. new ones)
    for s in shots:
        if s["id"] not in shot_ids:
            reordered.append(s)
    _save_shots(project_id, reordered)
    return {"status": "ok", "count": len(reordered)}


@router.put("/{project_id}/{shot_id}")
async def update_shot(project_id: str, shot_id: str, updates: dict):
    shots = _load_shots(project_id)
    for s in shots:
        if s["id"] == shot_id:
            s.update(updates)
            s["updated_at"] = datetime.utcnow().isoformat()
            _save_shots(project_id, shots)

            # Precision composition crop: coverage rendered one zoom step wide
            # gets cropped here, at full resolution, so the subject lands exactly
            # where the director placed it. Runs before anything downstream reads
            # the frame path — the cropped image becomes the shot's frame.
            if updates.get("frame_image_path") and s.get("pending_composition"):
                _driver = get_image_driver("qwen_image_edit")
                if _driver:
                    _cropped = await _finalize_composition_crop(project_id, s, updates["frame_image_path"], _driver)
                    if _cropped != updates["frame_image_path"]:
                        s["uncropped_frame_path"] = updates["frame_image_path"]
                        updates["frame_image_path"] = _cropped
                        s["frame_image_path"] = _cropped
                    s.pop("pending_composition", None)
                    _save_shots(project_id, shots)

            # Auto-save establishing frame for the scene
            # - If no establishing frame exists yet, set it
            # - If this shot IS an establishing shot, update it (regenerated)
            frame_path = updates.get("frame_image_path")
            scene_id = s.get("scene_id")
            shot_type = s.get("shot_type", "")
            if frame_path and scene_id:
                scenes = _load_scenes(project_id)
                for sc in scenes:
                    if sc["id"] == scene_id:
                        is_wide_type = shot_type in ("establishing", "wide")
                        is_tight_type = shot_type in ("close_up", "insert", "extreme_closeup")
                        should_update = False
                        if is_wide_type:
                            # A wide/establishing shot IS the master — regeneration updates it.
                            should_update = sc.get("establishing_frame_path") != frame_path
                        elif not sc.get("establishing_frame_path") and not is_tight_type:
                            # Fallback: first non-tight frame in the scene anchors coverage.
                            should_update = True
                        if should_update:
                            sc["establishing_frame_path"] = frame_path
                            sc["updated_at"] = datetime.utcnow().isoformat()
                            _save_scenes(project_id, scenes)
                            print(f"[routes_shots] auto-saved establishing frame for scene {scene_id}: {frame_path}")
                        break

                # Identity verification: score coverage frames against the character
                # sheets. Silent drift is the worst kind — the frame looks plausible
                # until you compare. Masters are exempt: they ARE the reference truth.
                _sc_obj = next((sc for sc in scenes if sc["id"] == scene_id), None)
                _is_master_frame = _sc_obj and frame_path == _sc_obj.get("establishing_frame_path")
                if not _is_master_frame and not s.get("identity_check"):
                    _assets = _load_assets(project_id)
                    _amap = {a["id"]: a for a in _assets}
                    _sheets = []
                    for a in s.get("assets", []):
                        if (a.get("role") or a.get("asset_type")) != "character":
                            continue
                        _rec = _amap.get(a.get("asset_id"), {})
                        _img = _rec.get("primary_image") or a.get("image_path")
                        if _img and _img not in _sheets:
                            _sheets.append(_img)
                    if _sheets:
                        _driver2 = get_image_driver("qwen_image_edit")
                        if _driver2:
                            _check = await _vl_identity_check(frame_path, _sheets, _driver2)
                            if _check:
                                s["identity_check"] = _check
                                _save_shots(project_id, shots)
                                if _check.get("verdict") == "different":
                                    print(f"[identity] ⚠ DRIFT: shot {shot_id} person does not match character sheet — flagged on the shot")

            return s
    raise HTTPException(status_code=404, detail="Shot not found")


@router.delete("/video/take")
async def delete_video_take(project_id: str, shot_id: str, take_id: str):
    """Delete a video take from a shot.

    Removes the take from video_takes[], deletes the MP4 file from the vault.
    If the deleted take was the active (selected) one:
    - Promotes the most recent remaining take to active (re-extracts last frame)
    - If no takes remain, clears video_clip_path, last_frame_path, and resets status
    """
    shots = _load_shots(project_id)
    shot = next((s for s in shots if s["id"] == shot_id), None)
    if not shot:
        raise HTTPException(status_code=404, detail="Shot not found")

    takes = shot.get("video_takes", [])
    take_to_delete = next((t for t in takes if t["id"] == take_id), None)
    if not take_to_delete:
        raise HTTPException(status_code=404, detail="Take not found")

    was_selected = take_to_delete.get("selected", False)
    take_path = take_to_delete.get("path", "")

    async with _vault_write_lock():
        # Delete the MP4 file from vault
        if take_path and take_path.startswith("/assets/"):
            local_file = VAULT_DIR / take_path[len("/assets/"):]
            if local_file.exists():
                try:
                    local_file.unlink()
                    print(f"[routes_shots] deleted take file: {local_file}")
                except Exception as e:
                    print(f"[routes_shots] failed to delete take file: {e}")

        # Also delete spliced retake file if it exists
        spliced_path = shot.get("video_clip_path", "")
        if take_to_delete.get("retake_of") and spliced_path.startswith("/assets/"):
            spliced_file = VAULT_DIR / spliced_path[len("/assets/"):]
            if spliced_file.exists() and spliced_file != local_file:
                try:
                    spliced_file.unlink()
                    print(f"[routes_shots] deleted spliced file: {spliced_file}")
                except Exception as e:
                    print(f"[routes_shots] failed to delete spliced file: {e}")

        # Remove the take from the list
        takes = [t for t in takes if t["id"] != take_id]
        shot["video_takes"] = takes

        if was_selected:
            if takes:
                # Promote the last remaining take to active
                takes[-1]["selected"] = True
                shot["video_clip_path"] = takes[-1]["path"]
                shot["video_takes"] = takes

                # Re-extract last frame from the new active take
                shot_folder = _shot_dir(project_id, shot_id)
                last_frame_path = shot_folder / "last_frame.png"
                if await asyncio.to_thread(_extract_last_frame, takes[-1]["path"], last_frame_path):
                    shot["last_frame_path"] = f"/assets/{project_id}/shots/{shot_id}/last_frame.png"
                else:
                    shot["last_frame_path"] = None
            else:
                # No takes left — clear video state
                shot["video_clip_path"] = None
                shot["last_frame_path"] = None
                shot["status"] = ShotStatus.PLANNED.value

        shot["updated_at"] = datetime.utcnow().isoformat()
        _save_shots(project_id, shots)

    return {"status": "deleted", "take_id": take_id, "remaining_takes": len(takes)}


@router.delete("/{project_id}/{shot_id}")
async def delete_shot(project_id: str, shot_id: str):
    shots = _load_shots(project_id)
    filtered = [s for s in shots if s["id"] != shot_id]
    if len(filtered) == len(shots):
        raise HTTPException(status_code=404, detail="Shot not found")
    _save_shots(project_id, filtered)
    return {"status": "deleted", "id": shot_id}


# =============================================================================
# Shot Variation Generation - Build scene in frames from a base shot
# =============================================================================

@router.post("/variation")
async def generate_shot_variation(req: ShotVariationRequest):
    """Create a new shot as a variation of an existing shot's frame.

    Copies the source shot's frame as a reference image and generates a new
    frame with the variation prompt (different angle, composition, or action).
    The new shot inherits the scene_id and assets from the source shot.
    """
    source_shot = _find_shot(req.project_id, req.source_shot_id)
    if not source_shot:
        raise HTTPException(status_code=404, detail="Source shot not found")

    if not source_shot.get("frame_image_path"):
        raise HTTPException(status_code=400, detail="Source shot has no frame to vary from")

    # Create the new shot
    new_shot_id = str(uuid.uuid4())
    now = datetime.utcnow().isoformat()

    # Inherit assets from source shot
    inherited_assets = source_shot.get("assets", [])

    new_shot = {
        "id": new_shot_id,
        "project_id": req.project_id,
        "scene_id": req.scene_id or source_shot.get("scene_id"),
        "name": req.name,
        "shot_type": req.shot_type.value,
        "status": ShotStatus.DRAFT.value,
        "description": req.prompt,
        "notes": f"Variation of: {source_shot.get('name', '')}",
        "sequence_order": len(_load_shots(req.project_id)),
        "assets": inherited_assets,
        "frame_image_path": None,
        "angle_images": {},
        "video_clip_path": None,
        "video_takes": [],
        "audio_clip_path": None,
        "last_frame_path": None,
        "camera_params": None,
        "camera_movement": None,
        "generation_recipe": None,
        "created_at": now,
        "updated_at": now,
    }

    source_recipe = source_shot.get("generation_recipe") or {}
    source_params = source_recipe.get("params") or {}
    req.model_id = _auto_select_qwen_workflow(req.model_id, None, None)
    _family = lambda m: "qwen" if m in ("qwen_image_edit", "qwen_multiangle") else m
    same_model = _family(source_recipe.get("model_id")) == _family(req.model_id)
    linked_paths = req.reference_image_paths
    if linked_paths is None:
        linked_paths = source_params.get("linked_reference_paths") or []
    driver = get_image_driver(req.model_id)
    if not driver:
        raise HTTPException(status_code=400, detail=f"Unknown model: {req.model_id}")

    # Build reference paths: source frame first, then bound asset images
    asset_map = {a["id"]: a for a in _load_assets(req.project_id)}
    ref_paths = _shot_reference_paths(
        inherited_assets, asset_map, [], source_shot["frame_image_path"], linked_paths, req.model_id,
        reference_limit=driver.get_info().max_reference_images,
    )
    effective_prompt = req.prompt
    if req.model_id in ("qwen_image_edit", "qwen_multiangle"):
        effective_prompt = build_qwen_reference_prompt(req.prompt, inherited_assets, asset_map, ref_paths, source_shot["frame_image_path"])
    if len(effective_prompt) > 4000:
        raise HTTPException(status_code=400, detail="The variation prompt and recipe instructions exceed 4000 characters.")
    effective_seed = req.seed if req.seed is not None else random.randint(0, 2**32 - 1)
    effective_negative = req.negative_prompt if req.negative_prompt is not None else source_recipe.get("resolved_negative_prompt")
    extra_params = {key: source_params[key] for key in ("cfg", "steps", "loras", "checkpoint_override", "megapixels")
                    if same_model and source_params.get(key) is not None}
    extra_params.setdefault("cfg", 4.0)
    extra_params.setdefault("steps", 32)
    extra_params.update(req.extra_params)
    denoise = req.denoise if req.denoise is not None else (source_recipe.get("denoise") if same_model else None)

    # Generate the frame using the edit driver (supports reference images)
    from core.drivers.base import ImageGenerationRequest
    try:
        gen_req = ImageGenerationRequest(
            prompt=effective_prompt,
            negative_prompt=effective_negative,
            width=req.width if req.width is not None else source_params.get("width") or 1024,
            height=req.height if req.height is not None else source_params.get("height") or 1024,
            seed=effective_seed,
            reference_image_paths=ref_paths,
            denoise_strength=denoise,
            extra_params=extra_params,
        )
    except ValidationError as exc:
        raise HTTPException(status_code=400, detail=f"Invalid variation settings: {exc.errors()[0]['msg']}") from exc
    response = await driver.generate(gen_req)
    if response.status == GenerationStatus.FAILED:
        return {"shot": new_shot, "generation": response.model_dump()}

    # Store recipe
    sampler = next(iter(response.metadata.get("samplers", [])), {})
    recipe = GenerationRecipe(
        resolved_prompt=effective_prompt,
        resolved_negative_prompt=effective_negative,
        seed=effective_seed,
        model_id=req.model_id,
        workflow_hash=response.metadata.get("workflow_hash"),
        params={**extra_params, "width": gen_req.width, "height": gen_req.height, "user_prompt": req.prompt,
                "linked_reference_paths": linked_paths, "execution": response.metadata,
                "cfg": sampler.get("cfg", extra_params.get("cfg")), "steps": sampler.get("steps", extra_params.get("steps"))},
        reference_paths=ref_paths,
        denoise=denoise,
    )
    new_shot["generation_recipe"] = recipe.model_dump()
    new_shot["status"] = ShotStatus.PLANNED.value

    # Update shot in storage
    shots = _load_shots(req.project_id)
    new_shot["sequence_order"] = len(shots)
    shots.append(new_shot)
    _save_shots(req.project_id, shots)

    return {
        "shot": new_shot,
        "generation": response.model_dump(),
    }


# =============================================================================
# Camera Direction - Multi-Angle Generation
# =============================================================================

@router.post("/angles")
async def generate_camera_angles(req: MultiAngleRequest):
    """Generate multiple camera angles from a reference frame.

    Supports two methods:
    - qwen_multiangle: Uses Qwen Image 2.1 + Multiple-Angles LoRA with <mva> prompt format
    - 3d_camera: Uses depth-based 3D camera reconstruction
    """
    if req.method == "qwen_multiangle":
        # Use ComfyImageDriver with qwen_multiangle workflow
        # Each angle gets its own <mva> prompt prepended to base_prompt
        driver = get_image_driver("qwen_multiangle")
        if not driver:
            raise HTTPException(status_code=400, detail="Qwen Multiangle driver not available")

        # Build reference image list: source frame first, then additional refs
        ref_paths = [req.source_image_path] + req.reference_image_paths

        # Generate all angles as sub-jobs
        import uuid as _uuid
        parent_job_id = str(_uuid.uuid4())
        sub_jobs = []

        import re as _re
        # Strip any <mva>...</mva> segments or leading <mva> grammar from the
        # base prompt: the per-angle preset owns camera direction here, and a
        # second trigger or leftover camera language conflicts with it.
        base_clean = _re.sub(r"<mva>[^.)]*[.)]?", "", req.base_prompt or "").strip()

        for angle in req.angles:
            angle_prompt = QWEN_MULTIANGLE_PROMPTS.get(angle, "")
            full_prompt = f"{angle_prompt} {base_clean}".strip()

            from core.drivers.base import ImageGenerationRequest
            gen_req = ImageGenerationRequest(
                prompt=full_prompt,
                width=req.width,
                height=req.height,
                seed=req.seed,
                reference_image_paths=ref_paths,
            )
            response = await driver.generate(gen_req)
            sub_jobs.append({
                "sub_job_id": response.job_id,
                "angle": angle.value,
                "status": response.status,
                "error_message": response.error_message,
            })

        all_failed = all(sub["status"] == GenerationStatus.FAILED for sub in sub_jobs)
        return {
            "job_id": parent_job_id,
            "status": "failed" if all_failed else "processing",
            "error_message": (next((sub["error_message"] for sub in sub_jobs if sub["error_message"]), None)
                              or "No camera-angle jobs were submitted") if all_failed else None,
            "method": "qwen_multiangle",
            "sub_jobs": sub_jobs,
            "angles": [a.value for a in req.angles],
        }

    elif req.method == "3d_camera":
        from core.drivers.comfy_camera import ComfyCameraDriver
        driver = ComfyCameraDriver()
        response = await driver.generate_angles(req)
        return response.model_dump()

    else:
        raise HTTPException(status_code=400, detail=f"Unknown method: {req.method}")


@router.get("/angles/status/{job_id}")
async def check_angles_status(job_id: str, model_id: str = "qwen_multiangle"):
    """Check the status of a multi-angle generation job."""
    if model_id == "qwen_multiangle":
        driver = get_image_driver("qwen_multiangle")
        if not driver:
            raise HTTPException(status_code=400, detail="Qwen Multiangle driver not available")
        response = await driver.check_status(job_id)
        return response.model_dump()
    else:
        from core.drivers.comfy_camera import ComfyCameraDriver
        driver = ComfyCameraDriver()
        response = await driver.check_status(job_id)
        return response.model_dump()


# =============================================================================
# Shot Video Generation (multi-take, model-aware references)
# =============================================================================

# In-memory store: job_id → {shot_id, project_id, model_id, take_id, request}
_video_jobs: dict = {}


async def _download_video_to_vault(project_id: str, shot_id: str, video_url: str, take_id: str) -> str:
    """Download a generated video URL to the Vault and return the local served path."""
    try:
        async with httpx.AsyncClient(timeout=120.0) as client:
            resp = await client.get(video_url)
            if resp.status_code != 200:
                return video_url  # Fallback to remote URL
            video_bytes = resp.content
    except Exception:
        return video_url  # Fallback to remote URL

    shot_folder = _shot_dir(project_id, shot_id)
    filename = f"take_{take_id}.mp4"
    filepath = shot_folder / filename
    await asyncio.to_thread(filepath.write_bytes, video_bytes)
    return f"/assets/{project_id}/shots/{shot_id}/{filename}"


def _extract_last_frame(video_path: str, output_path: Path) -> bool:
    """Extract the last frame of a video as a PNG using ffmpeg.

    Returns True on success, False on failure.
    """
    # Resolve /assets/... URLs to local paths
    resolved = _resolve_asset_path(video_path)
    if not resolved:
        return False
    video_path = resolved

    try:
        result = subprocess.run(
            ["ffmpeg", "-y", "-sseof", "-0.1", "-i", video_path,
             "-frames:v", "1", "-q:v", "2", str(output_path)],
            capture_output=True, text=True, timeout=15,
        )
        return result.returncode == 0 and output_path.exists()
    except Exception:
        return False


def _extract_first_frame(video_path: str, output_path: Path) -> bool:
    """Extract the first frame of a video as a PNG using ffmpeg.

    Returns True on success, False on failure.
    """
    import subprocess
    if video_path.startswith("/assets/"):
        local = VAULT_DIR / video_path[len("/assets/"):]
        if not local.exists():
            return False
        video_path = str(local)
    elif not Path(video_path).exists():
        return False

    try:
        result = subprocess.run(
            ["ffmpeg", "-y", "-i", video_path,
             "-frames:v", "1", "-q:v", "2", str(output_path)],
            capture_output=True, text=True, timeout=15,
        )
        return result.returncode == 0 and output_path.exists()
    except Exception:
        return False


@router.post("/video")
async def generate_shot_video(req: ShotVideoGenerateRequest):
    """Generate a video clip (take) for a shot using the selected video driver.

    Supports T2V, I2V (first/last frame), and R2V (subject/scene/motion/audio lock).
    The result is stored as a new take in shot.video_takes. The first take is
    auto-selected as video_clip_path; subsequent takes require explicit selection.
    """
    driver = get_video_driver(req.model_id)
    if not driver:
        raise HTTPException(status_code=400, detail=f"Unknown video model: {req.model_id}")

    shot = _find_shot(req.project_id, req.shot_id)
    if not shot:
        raise HTTPException(status_code=404, detail="Shot not found")

    # Auto-pass previous shot's last frame as first_frame for continuity
    # (only if user didn't explicitly provide one and didn't opt out)
    effective_first_frame = req.first_frame_path
    continuity_warning = None
    effective_seed = req.seed
    if not effective_first_frame and not req.skip_continuity and shot.get("scene_id"):
        all_shots = _load_shots(req.project_id)
        scene_shots = [s for s in all_shots if s.get("scene_id") == shot.get("scene_id") and s["id"] != req.shot_id]
        scene_shots.sort(key=lambda s: s.get("sequence_order", 0))
        current_order = shot.get("sequence_order", 0)
        prev_shots = [s for s in scene_shots if s.get("sequence_order", 0) < current_order]
        prev_with_frame = [s for s in prev_shots if s.get("last_frame_path")]
        if prev_with_frame:
            prev_with_frame.sort(key=lambda s: s.get("sequence_order", 0), reverse=True)
            effective_first_frame = prev_with_frame[0]["last_frame_path"]
            print(f"[routes_shots] video: auto-using prev shot last frame as first_frame: {effective_first_frame}")
        elif prev_shots:
            # Previous shots exist but none have a completed video (no last_frame_path)
            prev_shots.sort(key=lambda s: s.get("sequence_order", 0), reverse=True)
            prev_shot = prev_shots[0]
            if not prev_shot.get("video_clip_path"):
                continuity_warning = f"Previous shot '{prev_shot.get('name', 'unnamed')}' has no completed video. Generate it first for visual continuity."
            else:
                continuity_warning = f"Previous shot '{prev_shot.get('name', 'unnamed')}' has a video but last frame was not extracted."
            print(f"[routes_shots] video: continuity warning — {continuity_warning}")

        # --- Seed continuity: carry seed forward from previous shot's video takes ---
        if effective_seed is None and prev_shots:
            prev_shots_sorted = sorted(prev_shots, key=lambda s: s.get("sequence_order", 0), reverse=True)
            for ps in prev_shots_sorted:
                takes = ps.get("video_takes", [])
                selected_take = next((t for t in takes if t.get("selected")), takes[0] if takes else None)
                if selected_take and selected_take.get("seed") is not None:
                    effective_seed = selected_take["seed"]
                    print(f"[routes_shots] video: seed continuity — reusing seed {effective_seed} from shot '{ps.get('name')}'")
                    break
            # Fallback: establishing shot's image generation recipe seed
            if effective_seed is None:
                est_recipe = prev_shots_sorted[-1].get("generation_recipe") or {}
                est_seed = est_recipe.get("seed") if isinstance(est_recipe, dict) else None
                if est_seed is not None:
                    effective_seed = est_seed
                    print(f"[routes_shots] video: seed continuity — using establishing shot recipe seed {est_seed}")

    # Auto-pass establishing frame as reference image for scene identity lock
    effective_ref_images = list(req.reference_image_paths or [])
    scene_obj = None
    if not req.skip_continuity and shot.get("scene_id"):
        scenes = _load_scenes(req.project_id)
        scene_obj = next((s for s in scenes if s["id"] == shot["scene_id"]), None)
        if scene_obj:
            est_frame = scene_obj.get("establishing_frame_path")
            if est_frame and est_frame not in effective_ref_images:
                effective_ref_images.insert(0, est_frame)
                print(f"[routes_shots] video: auto-adding establishing frame as ref image: {est_frame}")

    # Parse aspect ratio
    try:
        ar = AspectRatio(req.aspect_ratio)
    except ValueError:
        ar = AspectRatio.LANDSCAPE_16_9

    # Parse mode
    try:
        mode = VideoGenerationMode(req.mode)
    except ValueError:
        mode = VideoGenerationMode.T2V

    # Also pass establishing frame as reference for I2V mode (not just R2V)
    # so the model has scene/character identity even in I2V generation.
    if (not req.skip_continuity and shot.get("scene_id")
            and mode in (VideoGenerationMode.I2V, VideoGenerationMode.IA2V)
            and scene_obj):
        est_frame = scene_obj.get("establishing_frame_path")
        if est_frame and est_frame not in effective_ref_images:
            effective_ref_images.insert(0, est_frame)
            print(f"[routes_shots] video: I2V identity lock — adding establishing frame as ref: {est_frame}")

    # Build effective prompt (with override support)
    effective_prompt = req.prompt
    if req.prompt_override and req.prompt_override.strip():
        effective_prompt = req.prompt_override.strip()
        print(f"[routes_shots] video: using prompt override, skipping auto-compile")
    elif req.model_id == "minimax_h3":
        # For H3, parse dialogue tags
        effective_prompt = parse_dialogue_tags(req.prompt, shot.get("assets", []))

    # --- Prompt prefix continuity: prepend scene context + character names ---
    # This ensures all video shots in the same scene share visual identity
    # (location, time of day, mood, lighting, characters) even if the user's
    # prompt is brief. Skipped when prompt_override is used or for H3 structured prompts.
    if not req.prompt_override and shot.get("scene_id") and scene_obj:
        context_parts = []
        scene_desc = scene_obj.get("description", "")
        if scene_desc:
            context_parts.append(scene_desc)
        # Time of day
        tod = scene_obj.get("time_of_day", "")
        if tod:
            tod_labels = {
                "dawn": "dawn light", "morning": "morning light", "day": "daytime",
                "golden_hour": "golden hour", "dusk": "dusk", "night": "nighttime",
                "interior": "interior setting",
            }
            tod_label = tod_labels.get(tod, tod.replace("_", " "))
            if tod_label not in effective_prompt.lower():
                context_parts.append(tod_label)
        # Mood
        mood = scene_obj.get("mood", "")
        if mood and mood != "neutral":
            mood_labels = {
                "tense": "tense atmosphere", "joyful": "joyful atmosphere",
                "melancholic": "melancholic atmosphere", "mysterious": "mysterious atmosphere",
                "action": "high energy", "romantic": "romantic atmosphere",
                "horror": "dark horror atmosphere",
            }
            mood_label = mood_labels.get(mood, f"{mood} mood")
            if mood_label not in effective_prompt.lower():
                context_parts.append(mood_label)
        # Lighting
        lighting = scene_obj.get("lighting", "")
        if lighting and lighting != "natural":
            lighting_labels = {
                "low_key": "low-key lighting", "high_key": "high-key lighting",
                "rembrandt": "Rembrandt lighting", "split": "split lighting",
                "backlit": "backlit lighting", "practical": "practical lighting",
                "chiaroscuro": "chiaroscuro lighting", "golden_hour": "golden hour lighting",
                "blue_hour": "blue hour lighting", "neon": "neon lighting",
                "moonlight": "moonlight",
            }
            light_label = lighting_labels.get(lighting, lighting.replace("_", " "))
            if light_label not in effective_prompt.lower():
                context_parts.append(light_label)
        # Character names from shot assets
        for a in shot.get("assets", []):
            role = a.get("asset_type", a.get("role", ""))
            name = a.get("asset_name", "")
            if role == "character" and name and name.lower() not in effective_prompt.lower():
                context_parts.append(f"featuring {name}")

        if context_parts:
            prefix = ", ".join(context_parts)
            effective_prompt = f"{prefix}. {effective_prompt}"
            print(f"[routes_shots] video: prompt prefix continuity — added {len(context_parts)} context elements")

    gen_req = VideoGenerationRequest(
        prompt=effective_prompt,
        negative_prompt=req.negative_prompt,
        mode=mode,
        duration_seconds=req.duration_seconds,
        aspect_ratio=ar,
        seed=effective_seed,
        first_frame_path=effective_first_frame,
        last_frame_path=req.last_frame_path,
        reference_image_paths=effective_ref_images,
        reference_video_path=req.reference_video_path,
        reference_audio_path=req.reference_audio_path,
        camera_movement=req.camera_movement,
        extra_params=req.extra_params or {},
    )

    response = await driver.generate(gen_req)

    if response.status == GenerationStatus.FAILED:
        return response.model_dump()

    # Create a take ID and track the job for later persistence
    take_id = str(uuid.uuid4())[:8]
    _video_jobs[response.job_id] = {
        "shot_id": req.shot_id,
        "project_id": req.project_id,
        "model_id": req.model_id,
        "take_id": take_id,
        "request": {**req.model_dump(), "seed": effective_seed},
    }

    return {
        **response.model_dump(),
        "take_id": take_id,
        "shot_id": req.shot_id,
        "continuity_warning": continuity_warning,
    }


@router.get("/video/status/{job_id}")
async def check_video_status(job_id: str, model_id: str = "fal_seedance_2_5"):
    """Check the status of a video generation job.

    When the job completes, the video is downloaded to the Vault and stored as a
    new take in the shot's video_takes list. The first take is auto-selected.
    """
    driver = get_video_driver(model_id)
    if not driver:
        raise HTTPException(status_code=400, detail=f"Unknown model: {model_id}")

    response = await driver.check_status(job_id)

    # If completed, persist the take to the shot
    if response.status == GenerationStatus.COMPLETED and response.video_url:
      try:
        job_info = _video_jobs.get(job_id)
        if job_info:
            shot_id = job_info["shot_id"]
            project_id = job_info["project_id"]
            take_id = job_info["take_id"]
            req_data = job_info["request"]

            # Download to vault
            local_path = await _download_video_to_vault(
                project_id, shot_id, response.video_url, take_id
            )

            # Load shot and append take
            async with _vault_write_lock():
                shots = _load_shots(project_id)
                shot = next((s for s in shots if s["id"] == shot_id), None)
                if shot:
                    takes = shot.get("video_takes", [])
                    # Skip if take already persisted (re-poll after completion)
                    if any(t.get("id") == take_id for t in takes):
                        print(f"[routes_shots] take {take_id} already persisted, skipping")
                    else:
                        new_take = {
                            "id": take_id,
                            "path": local_path,
                            "seed": req_data.get("seed"),
                            "prompt": req_data.get("prompt"),
                            "negative_prompt": req_data.get("negative_prompt"),
                            "model_id": req_data.get("model_id"),
                            "camera_movement": req_data.get("camera_movement"),
                            "mode": req_data.get("mode"),
                            "created_at": datetime.utcnow().isoformat(),
                            "selected": len(takes) == 0,  # Auto-select first take
                        }
                        takes.append(new_take)
                        shot["video_takes"] = takes

                        # Auto-select first take → set video_clip_path
                        if len(takes) == 1:
                            shot["video_clip_path"] = local_path
                            shot["status"] = ShotStatus.VIDEO_GENERATED.value

                        # Extract last frame for continuity chain
                        shot_folder = _shot_dir(project_id, shot_id)
                        last_frame_path = shot_folder / "last_frame.png"
                        if await asyncio.to_thread(_extract_last_frame, local_path, last_frame_path):
                            shot["last_frame_path"] = f"/assets/{project_id}/shots/{shot_id}/last_frame.png"
                            print(f"[routes_shots] extracted last frame for shot {shot_id}: {shot['last_frame_path']}")
                        else:
                            print(f"[routes_shots] failed to extract last frame for shot {shot_id}")

                        # Extract first frame as storyboard image if shot has no frame_image_path
                        if not shot.get("frame_image_path"):
                            first_frame_path = shot_folder / "first_frame.png"
                            if await asyncio.to_thread(_extract_first_frame, local_path, first_frame_path):
                                shot["frame_image_path"] = f"/assets/{project_id}/shots/{shot_id}/first_frame.png"
                                print(f"[routes_shots] extracted first frame as storyboard image for shot {shot_id}: {shot['frame_image_path']}")
                            else:
                                print(f"[routes_shots] failed to extract first frame for shot {shot_id}")

                        # Handle retake: splice new segment back into original video
                        if job_info.get("is_retake"):
                            original_path = job_info["original_video_path"]
                            start_sec = job_info["start_seconds"]
                            end_sec = job_info["end_seconds"]
                            spliced_path = shot_folder / f"take_{take_id}_spliced.mp4"
                            if await asyncio.to_thread(_splice_video, original_path, local_path, start_sec, end_sec, spliced_path):
                                spliced_url = f"/assets/{project_id}/shots/{shot_id}/take_{take_id}_spliced.mp4"
                                new_take["path"] = spliced_url
                                new_take["retake_of"] = original_path
                                new_take["retake_range"] = [start_sec, end_sec]
                                print(f"[routes_shots] retake spliced into {spliced_url}")
                            else:
                                print(f"[routes_shots] retake splice failed, keeping unspliced segment")

                        shot["updated_at"] = datetime.utcnow().isoformat()
                        _save_shots(project_id, shots)

            # Remove job from memory after processing
            _video_jobs.pop(job_id, None)

            # Override video_url with the local vault path so the frontend
            # can play it from our backend instead of the raw ComfyUI URL
            if local_path:
                response.video_url = local_path
      except Exception as e:
        import traceback
        print(f"[routes_shots] error persisting video take: {e}")
        traceback.print_exc()

    return response.model_dump()


@router.post("/video/take/select")
async def select_video_take(project_id: str, shot_id: str, take_id: str):
    """Select a specific take as the shot's active video clip.

    Updates shot.video_clip_path to the selected take's path and marks it as selected.
    """
    async with _vault_write_lock():
        shots = _load_shots(project_id)
        shot = next((s for s in shots if s["id"] == shot_id), None)
        if not shot:
            raise HTTPException(status_code=404, detail="Shot not found")

        takes = shot.get("video_takes", [])
        selected_take = next((t for t in takes if t["id"] == take_id), None)
        if not selected_take:
            raise HTTPException(status_code=404, detail="Take not found")

        for t in takes:
            t["selected"] = (t["id"] == take_id)

        shot["video_clip_path"] = selected_take["path"]
        shot["video_takes"] = takes
        shot["status"] = ShotStatus.VIDEO_GENERATED.value

        # Re-extract last frame from the newly selected take so the continuity
        # chain uses the correct ending frame for subsequent shots.
        shot_folder = _shot_dir(project_id, shot_id)
        last_frame_path = shot_folder / "last_frame.png"
        if await asyncio.to_thread(_extract_last_frame, selected_take["path"], last_frame_path):
            shot["last_frame_path"] = f"/assets/{project_id}/shots/{shot_id}/last_frame.png"
            print(f"[routes_shots] re-extracted last frame for shot {shot_id} from take {take_id}")
        else:
            print(f"[routes_shots] failed to re-extract last frame for shot {shot_id} from take {take_id}")

        shot["updated_at"] = datetime.utcnow().isoformat()
        _save_shots(project_id, shots)

    return {"status": "selected", "take_id": take_id, "video_clip_path": selected_take["path"]}


# =============================================================================
# Retake Mode - Regenerate a portion of a video and splice it back
# =============================================================================

def _splice_video(original_path: str, new_segment_path: str, start_sec: float, end_sec: str, output_path: Path) -> bool:
    """Splice a new video segment into an original video, replacing the marked range.

    Uses ffmpeg to: extract [0, start) from original, concat with new segment,
    concat with [end, duration) from original.
    """
    # Resolve /assets/... URLs to local paths
    original_path = _resolve_asset_path(original_path)
    if not original_path:
        return False
    new_segment_path = _resolve_asset_path(new_segment_path)
    if not new_segment_path:
        return False

    temp_dir = output_path.parent / f"retake_temp_{output_path.stem}"
    temp_dir.mkdir(exist_ok=True)

    try:
        # Part 1: before the retake range
        part1 = temp_dir / "part1.mp4"
        subprocess.run(
            ["ffmpeg", "-y", "-ss", "0", "-to", str(start_sec), "-i", original_path,
             "-c", "copy", str(part1)],
            capture_output=True, text=True, timeout=30,
        )

        # Part 2: the new segment (already a file)
        part2 = new_segment_path

        # Part 3: after the retake range
        part3 = temp_dir / "part3.mp4"
        subprocess.run(
            ["ffmpeg", "-y", "-ss", str(end_sec), "-i", original_path,
             "-c", "copy", str(part3)],
            capture_output=True, text=True, timeout=30,
        )

        # Concat all three parts
        concat_list = temp_dir / "concat.txt"
        concat_lines = []
        if part1.exists():
            concat_lines.append(f"file '{part1}'")
        concat_lines.append(f"file '{part2}'")
        if part3.exists():
            concat_lines.append(f"file '{part3}'")
        concat_list.write_text("\n".join(concat_lines))

        result = subprocess.run(
            ["ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", str(concat_list),
             "-c:v", "libx264", "-preset", "medium", "-crf", "18",
             "-c:a", "aac", "-b:a", "192k", "-pix_fmt", "yuv420p",
             "-movflags", "+faststart", str(output_path)],
            capture_output=True, text=True, timeout=120,
        )

        shutil.rmtree(temp_dir, ignore_errors=True)
        return result.returncode == 0 and output_path.exists()
    except Exception as e:
        print(f"[routes_shots] retake splice error: {e}")
        shutil.rmtree(temp_dir, ignore_errors=True)
        return False


@router.post("/retake")
async def generate_retake(
    project_id: str,
    shot_id: str,
    start_seconds: float,
    end_seconds: float,
    prompt: str,
    model_id: str = "minimax_h3",
    seed: Optional[int] = None,
    extra_params: Optional[str] = None,
):
    """Regenerate a portion of a shot's video and splice it back.

    1. Extract the frame at start_seconds as first_frame anchor.
    2. Extract the frame at end_seconds as last_frame anchor.
    3. Generate a new video segment with the given prompt.
    4. Splice the new segment back into the original video.
    5. Save as a new take with retake_of metadata.
    """
    shot = _find_shot(project_id, shot_id)
    if not shot:
        raise HTTPException(status_code=404, detail="Shot not found")

    video_path = shot.get("video_clip_path")
    if not video_path:
        raise HTTPException(status_code=400, detail="Shot has no video to retake")

    driver = get_video_driver(model_id)
    if not driver:
        raise HTTPException(status_code=400, detail=f"Unknown video model: {model_id}")

    shot_folder = _shot_dir(project_id, shot_id)

    # Extract anchor frames
    import subprocess
    anchor_start = shot_folder / "retake_anchor_start.png"
    anchor_end = shot_folder / "retake_anchor_end.png"

    orig_local = video_path
    if video_path.startswith("/assets/"):
        orig_local = str(VAULT_DIR / video_path[len("/assets/"):])

    await asyncio.to_thread(
        subprocess.run,
        ["ffmpeg", "-y", "-ss", str(start_seconds), "-i", orig_local,
         "-frames:v", "1", "-q:v", "2", str(anchor_start)],
        capture_output=True, text=True, timeout=15,
    )
    await asyncio.to_thread(
        subprocess.run,
        ["ffmpeg", "-y", "-ss", str(end_seconds), "-i", orig_local,
         "-frames:v", "1", "-q:v", "2", str(anchor_end)],
        capture_output=True, text=True, timeout=15,
    )

    anchor_start_url = f"/assets/{project_id}/shots/{shot_id}/retake_anchor_start.png"
    anchor_end_url = f"/assets/{project_id}/shots/{shot_id}/retake_anchor_end.png"

    duration = end_seconds - start_seconds

    # Parse extra_params (e.g. loras)
    parsed_extra: dict = {}
    if extra_params:
        try:
            parsed_extra = json.loads(extra_params)
        except (json.JSONDecodeError, TypeError):
            parsed_extra = {}

    try:
        ar = AspectRatio("16:9")
    except ValueError:
        ar = AspectRatio.LANDSCAPE_16_9

    gen_req = VideoGenerationRequest(
        prompt=prompt,
        mode=VideoGenerationMode.I2V,
        duration_seconds=max(1.0, duration),
        aspect_ratio=ar,
        seed=seed,
        first_frame_path=anchor_start_url,
        last_frame_path=anchor_end_url,
        extra_params=parsed_extra,
    )

    response = await driver.generate(gen_req)

    if response.status == GenerationStatus.FAILED:
        return response.model_dump()

    take_id = f"retake_{str(uuid.uuid4())[:8]}"
    _video_jobs[response.job_id] = {
        "shot_id": shot_id,
        "project_id": project_id,
        "model_id": model_id,
        "take_id": take_id,
        "request": {"prompt": prompt, "seed": seed, "model_id": model_id, "mode": "i2v"},
        "is_retake": True,
        "original_video_path": video_path,
        "start_seconds": start_seconds,
        "end_seconds": end_seconds,
    }

    return {
        **response.model_dump(),
        "take_id": take_id,
        "shot_id": shot_id,
        "is_retake": True,
    }


@router.post("/video/cleanup")
async def cleanup_stale_video_refs(project_id: str):
    """Remove video take references for files that no longer exist on disk.

    For each shot, checks every take's file path. Removes takes whose MP4 is
    missing. If the active video_clip_path points to a missing file, clears it
    and promotes a remaining take (or resets status if none survive).
    """
    async with _vault_write_lock():
        shots = _load_shots(project_id)
        cleaned = 0

        for shot in shots:
            takes = shot.get("video_takes", [])
            if not takes:
                continue

            surviving = []
            for take in takes:
                path = take.get("path", "")
                if path and path.startswith("/assets/"):
                    local_file = VAULT_DIR / path[len("/assets/"):]
                    if local_file.exists():
                        surviving.append(take)
                    else:
                        cleaned += 1
                        print(f"[cleanup] removing stale take {take.get('id')} from shot {shot['id']}")
                else:
                    surviving.append(take)

            if len(surviving) == len(takes):
                # Check if active video_clip_path still exists
                vcp = shot.get("video_clip_path", "")
                if vcp and vcp.startswith("/assets/"):
                    vcp_file = VAULT_DIR / vcp[len("/assets/"):]
                    if not vcp_file.exists():
                        shot["video_clip_path"] = None
                        shot["status"] = ShotStatus.PLANNED.value
                        shot["last_frame_path"] = None
                        cleaned += 1
                        print(f"[cleanup] cleared missing video_clip_path for shot {shot['id']}")
                continue

            # Some takes were removed
            if surviving:
                # Ensure one take is selected
                has_selected = any(t.get("selected") for t in surviving)
                if not has_selected:
                    surviving[-1]["selected"] = True
                shot["video_takes"] = surviving
                shot["video_clip_path"] = surviving[-1]["path"]
                # Re-extract last frame from new active take
                shot_folder = _shot_dir(project_id, shot["id"])
                last_frame_path = shot_folder / "last_frame.png"
                if await asyncio.to_thread(_extract_last_frame, surviving[-1]["path"], last_frame_path):
                    shot["last_frame_path"] = f"/assets/{project_id}/shots/{shot['id']}/last_frame.png"
                else:
                    shot["last_frame_path"] = None
            else:
                # All takes gone
                shot["video_takes"] = []
                shot["video_clip_path"] = None
                shot["last_frame_path"] = None
                shot["status"] = ShotStatus.PLANNED.value

        _save_shots(project_id, shots)
    return {"status": "ok", "cleaned": cleaned}


# =============================================================================
# Long Take — Keyframe interpolation for continuous shots >15s
# =============================================================================

def _resolve_asset_path(path: str) -> Optional[str]:
    """Resolve a /assets/... URL or local path to a filesystem path.

    Returns the local path if it exists, None otherwise.
    Shared by _concat_videos, _splice_video, and _extract_last_frame.
    """
    if path.startswith("/assets/"):
        local = VAULT_DIR / path[len("/assets/"):]
        return str(local) if local.exists() else None
    p = Path(path)
    return str(p) if p.exists() else None


def _concat_videos(segment_paths: List[str], output_path: Path) -> bool:
    """Concatenate video segments into one using ffmpeg concat demuxer.

    All segments should have the same resolution, fps, and codec.
    Works with 1+ segments (single segment is just a re-encode/copy).
    """
    if len(segment_paths) < 1:
        return False

    # Single segment: just copy/re-encode
    if len(segment_paths) == 1:
        resolved = _resolve_asset_path(segment_paths[0])
        if not resolved:
            print(f"[long-take] concat: segment file not found: {segment_paths[0]}")
            return False
        result = subprocess.run(
            ["ffmpeg", "-y", "-i", resolved,
             "-c:v", "libx264", "-preset", "medium", "-crf", "18",
             "-c:a", "aac", "-b:a", "192k", "-pix_fmt", "yuv420p",
             "-movflags", "+faststart", str(output_path)],
            capture_output=True, text=True, timeout=300,
        )
        if result.returncode != 0:
            print(f"[long-take] single-segment re-encode failed: {result.stderr[-500:]}")
            return False
        return output_path.exists()

    temp_dir = output_path.parent / f"concat_temp_{output_path.stem}"
    temp_dir.mkdir(exist_ok=True)

    try:
        concat_list = temp_dir / "concat.txt"
        lines = []
        for sp in segment_paths:
            resolved = _resolve_asset_path(sp)
            if not resolved:
                print(f"[long-take] concat: segment file not found: {sp}")
                return False
            lines.append(f"file '{resolved}'")
        concat_list.write_text("\n".join(lines))

        result = subprocess.run(
            ["ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", str(concat_list),
             "-c:v", "libx264", "-preset", "medium", "-crf", "18",
             "-c:a", "aac", "-b:a", "192k", "-pix_fmt", "yuv420p",
             "-movflags", "+faststart", str(output_path)],
            capture_output=True, text=True, timeout=300,
        )

        if result.returncode != 0:
            print(f"[long-take] concat failed: {result.stderr[-500:]}")
            return False

        shutil.rmtree(temp_dir, ignore_errors=True)
        return output_path.exists()
    except Exception as e:
        print(f"[long-take] concat error: {e}")
        shutil.rmtree(temp_dir, ignore_errors=True)
        return False


# Track long take jobs: job_id -> metadata
_long_take_jobs: Dict[str, dict] = {}


@router.post("/long-take")
async def generate_long_take(req: LongTakeRequest):
    """Generate a long take via keyframe interpolation.

    Splits the keyframes into pairs and generates a FLF2V segment for each pair.
    Each segment uses keyframe[i] as first_frame and keyframe[i+1] as last_frame.
    After all segments complete, they are stitched together with ffmpeg.

    Returns a job_id that can be polled via /long-take/status/{job_id}.
    """
    driver = get_video_driver(req.model_id)
    if not driver:
        raise HTTPException(status_code=400, detail=f"Unknown video model: {req.model_id}")

    # Check model supports first+last frame (FLF2V)
    caps = driver.get_info()
    if "first_last_frame" not in (caps.supported_features or []):
        raise HTTPException(
            status_code=400,
            detail=f"Model {req.model_id} does not support first+last frame interpolation. Use LTX 2.3 or similar."
        )

    # Validate segment duration against model's max
    if req.segment_duration > caps.max_duration_seconds:
        raise HTTPException(
            status_code=400,
            detail=f"Segment duration {req.segment_duration}s exceeds model {req.model_id} max of {caps.max_duration_seconds}s"
        )

    shot = _find_shot(req.project_id, req.shot_id)
    if not shot:
        raise HTTPException(status_code=404, detail="Shot not found")

    # Normalize keyframe arrays to the same length
    n_keyframes = max(len(req.keyframe_paths), len(req.keyframe_prompts))
    kf_paths = list(req.keyframe_paths) + [""] * (n_keyframes - len(req.keyframe_paths))
    kf_prompts = list(req.keyframe_prompts) + [""] * (n_keyframes - len(req.keyframe_prompts))

    # --- Scene continuity for Long Take ---
    # 1. Apply scene context prompt prefix (description, time of day, mood,
    #    lighting, character names) so all segments share visual identity —
    #    same logic as the regular video path.
    # 2. Inject the scene's establishing frame as the first keyframe image
    #    when the user hasn't provided one, so the long take starts from the
    #    scene's established composition. This happens before T2I
    #    identification so the injected frame doesn't trigger T2I generation.
    # 3. Auto-inject the establishing frame as a reference image for every
    #    segment (scene identity lock), matching the regular video path.
    effective_prompt = req.prompt
    effective_ref_images = list(req.reference_image_paths or [])
    if not req.skip_continuity and shot.get("scene_id"):
        scenes = _load_scenes(req.project_id)
        scene_obj = next((s for s in scenes if s["id"] == shot["scene_id"]), None)
        if scene_obj:
            effective_prompt = _build_scene_context_prefix(shot, scene_obj, req.prompt)
            if effective_prompt != req.prompt:
                print(f"[long-take] prompt prefix continuity — added scene context")
            est_frame = scene_obj.get("establishing_frame_path")
            if est_frame and n_keyframes > 0 and not kf_paths[0]:
                kf_paths[0] = est_frame
                print(f"[long-take] injected establishing frame as first keyframe: {est_frame}")
            # Scene identity lock: establishing frame as reference image for
            # every segment (same as the regular video path).
            if est_frame and est_frame not in effective_ref_images:
                effective_ref_images.insert(0, est_frame)
                print(f"[long-take] auto-adding establishing frame as ref image: {est_frame}")

    # Identify which keyframes need T2I generation (no image path)
    t2i_needed = [i for i in range(n_keyframes) if not kf_paths[i]]
    if t2i_needed:
        # Check that an image driver is available before starting the job
        image_driver = get_image_driver("flux2") or get_image_driver("qwen_image_edit")
        if not image_driver:
            raise HTTPException(status_code=500, detail="No image driver available to generate keyframe images for prompt-only keyframes")

    # Build segment prompts now (don't need resolved paths yet for prompts)
    segments = []
    for i in range(n_keyframes - 1):
        kf_prompt = (kf_prompts[i + 1] or "").strip() if i + 1 < len(kf_prompts) else ""
        if kf_prompt and effective_prompt.strip():
            seg_prompt = f"{effective_prompt}. {kf_prompt}"
        elif kf_prompt:
            seg_prompt = kf_prompt
        else:
            seg_prompt = effective_prompt
        segments.append({
            "index": i,
            "first_frame": "",  # Will be filled after T2I
            "last_frame": "",   # Will be filled after T2I
            "prompt": seg_prompt,
        })

    total_duration = len(segments) * req.segment_duration
    print(f"[long-take] starting: {len(segments)} segments × {req.segment_duration}s = {total_duration}s total")
    if t2i_needed:
        print(f"[long-take] {len(t2i_needed)} keyframes need T2I generation: {t2i_needed}")

    base_seed = req.seed if req.seed is not None else int(time.time()) % (2**32)

    try:
        ar = AspectRatio(req.aspect_ratio)
    except ValueError:
        ar = AspectRatio.LANDSCAPE_16_9

    job_id = str(uuid.uuid4())[:12]
    take_id = str(uuid.uuid4())[:8]

    _long_take_jobs[job_id] = {
        "shot_id": req.shot_id,
        "project_id": req.project_id,
        "model_id": req.model_id,
        "take_id": take_id,
        "segments": segments,
        "segment_duration": req.segment_duration,
        "total_duration": total_duration,
        "prompt": effective_prompt,
        "negative_prompt": req.negative_prompt,
        "aspect_ratio": ar,
        "camera_movement": req.camera_movement,
        "extra_params": req.extra_params,
        "base_seed": base_seed,
        "reference_image_paths": effective_ref_images,
        "current_segment": 0,
        "segment_job_ids": [],
        "segment_video_urls": [],
        "segment_retries": {},
        "status": "preparing" if t2i_needed else "generating",
        "error": None,
        # T2I state
        "t2i_needed": t2i_needed,
        "t2i_current_idx": 0,
        "t2i_job_id": None,
        "t2i_resolved_paths": {str(i): kf_paths[i] for i in range(n_keyframes) if kf_paths[i]},
        "t2i_kf_prompts": kf_prompts,
        "t2i_aspect_ratio": req.aspect_ratio,
        "t2i_seed": base_seed,
    }

    # If no T2I needed, resolve paths and start first segment immediately
    if not t2i_needed:
        for i, seg in enumerate(segments):
            seg["first_frame"] = kf_paths[i]
            seg["last_frame"] = kf_paths[i + 1]
        await _start_next_segment(job_id)

    return {
        "job_id": job_id,
        "take_id": take_id,
        "shot_id": req.shot_id,
        "total_segments": len(segments),
        "total_duration": total_duration,
        "status": "generating",
    }


async def _start_next_segment(long_take_job_id: str):
    """Start generating the next segment in a long take chain."""
    job = _long_take_jobs.get(long_take_job_id)
    if not job:
        return

    seg_idx = job["current_segment"]
    segments = job["segments"]
    if seg_idx >= len(segments):
        return  # All segments started; caller handles stitching

    seg = segments[seg_idx]
    driver = get_video_driver(job["model_id"])
    if not driver:
        job["status"] = "failed"
        job["error"] = f"Driver {job['model_id']} not found"
        return

    # Vary the seed on retries so a failed attempt isn't deterministically
    # repeated — the first attempt keeps the original seed exactly.
    retry_count = job.get("segment_retries", {}).get(str(seg_idx), 0)

    # Build the video generation request for this segment
    gen_req = VideoGenerationRequest(
        prompt=seg.get("prompt", job["prompt"]),
        negative_prompt=job["negative_prompt"],
        mode=VideoGenerationMode.I2V,
        duration_seconds=job["segment_duration"],
        aspect_ratio=job["aspect_ratio"],
        seed=job["base_seed"] + seg_idx + retry_count * 10000,
        first_frame_path=seg["first_frame"],
        last_frame_path=seg["last_frame"],
        reference_image_paths=job.get("reference_image_paths", []),
        camera_movement=job["camera_movement"],
        extra_params=job["extra_params"],
    )

    print(f"[long-take] generating segment {seg_idx + 1}/{len(segments)} (seed={gen_req.seed})")
    response = await driver.generate(gen_req)

    if response.status == GenerationStatus.FAILED:
        job["status"] = "failed"
        job["error"] = f"Segment {seg_idx + 1} failed: {response.error_message}"
        return

    # Track the ComfyUI job ID for this segment
    job["segment_job_ids"].append(response.job_id)


async def _save_partial_long_take(job: dict, seg_idx: int) -> None:
    """Stitch completed segments and store as a partial take on the shot.

    Called when a segment fails permanently after retry and we have
    at least one completed segment to save.
    """
    completed = job["segment_video_urls"]
    project_id = job["project_id"]
    shot_id = job["shot_id"]
    shot_folder = _shot_dir(project_id, shot_id)
    take_id = job["take_id"]
    final_path = shot_folder / f"take_{take_id}_longtake.mp4"

    if len(completed) >= 2:
        stitch_ok = await asyncio.to_thread(_concat_videos, completed, final_path)
    else:
        import shutil as _shutil
        single_local = _resolve_asset_path(completed[0])
        if single_local and Path(single_local).exists():
            await asyncio.to_thread(_shutil.copy2, single_local, final_path)
            stitch_ok = True
        else:
            stitch_ok = False

    if stitch_ok:
        final_url = f"/assets/{project_id}/shots/{shot_id}/take_{take_id}_longtake.mp4"
        job["final_video_url"] = final_url
        print(f"[long-take] saved partial take: {len(completed)} segments → {final_url}")

        async with _vault_write_lock():
            shots = _load_shots(project_id)
            shot = next((s for s in shots if s["id"] == shot_id), None)
            if shot:
                takes = shot.get("video_takes", [])
                new_take = {
                    "id": take_id,
                    "path": final_url,
                    "seed": job["base_seed"],
                    "prompt": job["prompt"],
                    "negative_prompt": job["negative_prompt"],
                    "model_id": job["model_id"],
                    "camera_movement": job["camera_movement"],
                    "mode": "long_take",
                    "segment_count": len(completed),
                    "total_segments": len(job["segments"]),
                    "total_duration": len(completed) * job["segment_duration"],
                    "partial": True,
                    "segment_prompts": [s["prompt"] for s in job["segments"][:len(completed)]],
                    "keyframe_paths": [s["first_frame"] for s in job["segments"][:len(completed)]] + [job["segments"][len(completed) - 1]["last_frame"]],
                    "created_at": datetime.utcnow().isoformat(),
                    "selected": len(takes) == 0,
                }
                takes.append(new_take)
                shot["video_takes"] = takes
                if len(takes) == 1:
                    shot["video_clip_path"] = final_url
                    shot["status"] = ShotStatus.VIDEO_GENERATED.value
                last_frame_path = shot_folder / "last_frame.png"
                if await asyncio.to_thread(_extract_last_frame, final_url, last_frame_path):
                    shot["last_frame_path"] = f"/assets/{project_id}/shots/{shot_id}/last_frame.png"
                shot["updated_at"] = datetime.utcnow().isoformat()
                _save_shots(project_id, shots)
    else:
        job["status"] = "failed"
        job["error"] = f"Segment {seg_idx + 1} failed after retry and stitching partial result also failed."


@router.get("/long-take/status/{job_id}")
async def check_long_take_status(job_id: str):
    """Poll the status of a long take generation.

    Checks the current segment's ComfyUI job. When it completes, starts the next
    segment. When all segments are done, stitches them with ffmpeg and stores
    the result as a single take on the shot.
    """
    job = _long_take_jobs.get(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Long take job not found")

    # Terminal statuses (completed / failed / partial_failure) are re-delivered
    # once before cleanup — a grace re-delivery covers a lost response so the
    # frontend doesn't see a 404 for a job that actually finished. Returning
    # early also keeps a grace poll from re-running the segment/retry logic
    # (which would duplicate partial-take saves).
    if job["status"] in ("completed", "failed", "partial_failure"):
        job["terminal_deliveries"] = job.get("terminal_deliveries", 0) + 1
        if job["terminal_deliveries"] >= 2:
            _long_take_jobs.pop(job_id, None)
        if job["status"] == "failed":
            return {"status": "failed", "error": job["error"], "progress": {"current": job["current_segment"], "total": len(job["segments"])}}
        if job["status"] == "completed":
            return {
                "status": "completed",
                "video_url": job.get("final_video_url"),
                "take_id": job["take_id"],
                "shot_id": job["shot_id"],
                "progress": {"current": len(job["segments"]), "total": len(job["segments"])},
            }
        return {
            "status": "partial_failure",
            "error": job.get("error"),
            "video_url": job.get("final_video_url"),
            "take_id": job["take_id"],
            "shot_id": job["shot_id"],
            "progress": {"current": job["current_segment"], "total": len(job["segments"])},
        }

    if job["status"] == "stitching":
        return {"status": "stitching", "progress": {"current": len(job["segments"]), "total": len(job["segments"])}}

    # Handle T2I preparation phase (prompt-only keyframes)
    if job["status"] == "preparing":
        t2i_needed = job.get("t2i_needed", [])
        t2i_idx = job.get("t2i_current_idx", 0)

        if t2i_idx >= len(t2i_needed):
            # All T2I done — resolve segment paths and start video generation
            resolved = job.get("t2i_resolved_paths", {})
            for i, seg in enumerate(job["segments"]):
                seg["first_frame"] = resolved.get(str(i), "")
                seg["last_frame"] = resolved.get(str(i + 1), "")
            job["status"] = "generating"
            await _start_next_segment(job_id)
            return {"status": "generating", "progress": {"current": 0, "total": len(job["segments"])}}

        # Generate T2I for the current keyframe
        kf_idx = t2i_needed[t2i_idx]
        kf_prompts = job.get("t2i_kf_prompts", [])
        kf_prompt = (kf_prompts[kf_idx] if kf_idx < len(kf_prompts) else "").strip()
        global_prompt = job["prompt"].strip()

        if kf_prompt and global_prompt:
            gen_prompt = f"{global_prompt}. {kf_prompt}"
        elif kf_prompt:
            gen_prompt = kf_prompt
        else:
            gen_prompt = global_prompt

        print(f"[long-take] generating T2I image for keyframe {kf_idx}: {gen_prompt[:80]}...")

        try:
            image_driver = get_image_driver("flux2") or get_image_driver("qwen_image_edit")
            if not image_driver:
                job["status"] = "failed"
                job["error"] = "No image driver available for T2I keyframe generation"
                return {"status": "failed", "error": job["error"], "progress": {"current": 0, "total": len(job["segments"])}}

            from core.drivers.base import ImageGenerationRequest as ImgReq
            ar_map = {
                "16:9": (1024, 576), "9:16": (576, 1024),
                "1:1": (768, 768), "4:3": (1024, 768),
                "3:4": (768, 1024), "21:9": (1024, 440),
            }
            w, h = ar_map.get(job.get("t2i_aspect_ratio", "16:9"), (1024, 576))
            img_req = ImgReq(
                prompt=gen_prompt,
                negative_prompt=job.get("negative_prompt"),
                width=w, height=h,
                seed=(job.get("t2i_seed") or int(time.time())) % (2**32) + kf_idx,
            )
            img_resp = await image_driver.generate(img_req)
            if img_resp.image_paths:
                resolved = job.get("t2i_resolved_paths", {})
                resolved[str(kf_idx)] = img_resp.image_paths[0]
                job["t2i_resolved_paths"] = resolved
                print(f"[long-take] T2I keyframe {kf_idx} generated: {img_resp.image_paths[0]}")
            else:
                job["status"] = "failed"
                job["error"] = f"Failed to generate T2I image for keyframe {kf_idx}"
                return {"status": "failed", "error": job["error"], "progress": {"current": 0, "total": len(job["segments"])}}
        except Exception as e:
            job["status"] = "failed"
            job["error"] = f"T2I generation error for keyframe {kf_idx}: {e}"
            return {"status": "failed", "error": job["error"], "progress": {"current": 0, "total": len(job["segments"])}}

        # Move to next T2I keyframe
        job["t2i_current_idx"] = t2i_idx + 1
        t2i_progress = t2i_idx + 1
        return {
            "status": "preparing",
            "progress": {"current": 0, "total": len(job["segments"])},
            "t2i_progress": {"current": t2i_progress, "total": len(t2i_needed)},
        }

    # Check current segment
    seg_idx = job["current_segment"]
    segment_job_ids = job["segment_job_ids"]
    if seg_idx >= len(segment_job_ids):
        return {"status": "generating", "progress": {"current": seg_idx, "total": len(job["segments"])}}

    driver = get_video_driver(job["model_id"])
    if not driver:
        job["status"] = "failed"
        job["error"] = f"Driver {job['model_id']} not found"
        return {"status": "failed", "error": job["error"]}

    seg_job_id = segment_job_ids[seg_idx]
    response = await driver.check_status(seg_job_id)

    if response.status == GenerationStatus.COMPLETED and response.video_url:
        # Download this segment to vault
        project_id = job["project_id"]
        shot_id = job["shot_id"]
        shot_folder = _shot_dir(project_id, shot_id)

        local_path = await _download_video_to_vault(
            project_id, shot_id, response.video_url, f"lt_seg_{seg_idx}"
        )
        job["segment_video_urls"].append(local_path)
        print(f"[long-take] segment {seg_idx + 1} complete: {local_path}")

        # Move to next segment
        job["current_segment"] = seg_idx + 1
        await _start_next_segment(job_id)

        # If all segments done, stitch
        if job["current_segment"] >= len(job["segments"]):
            job["status"] = "stitching"
            print(f"[long-take] all segments done, stitching {len(job['segment_video_urls'])} segments")

            take_id = job["take_id"]
            final_path = shot_folder / f"take_{take_id}_longtake.mp4"
            segment_urls = job["segment_video_urls"]

            stitch_ok = await asyncio.to_thread(_concat_videos, segment_urls, final_path)
            if stitch_ok:
                final_url = f"/assets/{project_id}/shots/{shot_id}/take_{take_id}_longtake.mp4"
                job["final_video_url"] = final_url
                job["status"] = "completed"
                print(f"[long-take] stitched final video: {final_url}")

                # Store as a take on the shot
                async with _vault_write_lock():
                    shots = _load_shots(project_id)
                    shot = next((s for s in shots if s["id"] == shot_id), None)
                    if shot:
                        takes = shot.get("video_takes", [])
                        new_take = {
                            "id": take_id,
                            "path": final_url,
                            "seed": job["base_seed"],
                            "prompt": job["prompt"],
                            "negative_prompt": job["negative_prompt"],
                            "model_id": job["model_id"],
                            "camera_movement": job["camera_movement"],
                            "mode": "long_take",
                            "segment_count": len(segment_urls),
                            "total_duration": job["total_duration"],
                            "segment_prompts": [s["prompt"] for s in job["segments"]],
                            "keyframe_paths": [s["first_frame"] for s in job["segments"]] + [job["segments"][-1]["last_frame"]],
                            "created_at": datetime.utcnow().isoformat(),
                            "selected": len(takes) == 0,
                        }
                        takes.append(new_take)
                        shot["video_takes"] = takes

                        if len(takes) == 1:
                            shot["video_clip_path"] = final_url
                            shot["status"] = ShotStatus.VIDEO_GENERATED.value

                        # Extract last frame for continuity chain
                        last_frame_path = shot_folder / "last_frame.png"
                        if await asyncio.to_thread(_extract_last_frame, final_url, last_frame_path):
                            shot["last_frame_path"] = f"/assets/{project_id}/shots/{shot_id}/last_frame.png"

                        shot["updated_at"] = datetime.utcnow().isoformat()
                        _save_shots(project_id, shots)
            else:
                job["status"] = "failed"
                job["error"] = "ffmpeg stitching failed"

    elif response.status == GenerationStatus.FAILED:
        seg_idx = job["current_segment"]
        retries = job.get("segment_retries", {})
        retry_count = retries.get(str(seg_idx), 0)

        if retry_count < 1:
            # Retry this segment once with a new seed
            retries[str(seg_idx)] = retry_count + 1
            job["segment_retries"] = retries
            print(f"[long-take] segment {seg_idx + 1} failed, retrying (attempt {retry_count + 1})...")
            # Remove the failed job ID and restart this segment
            if seg_idx < len(job["segment_job_ids"]):
                job["segment_job_ids"].pop()
            await _start_next_segment(job_id)
            # If _start_next_segment failed synchronously, try partial recovery
            if job["status"] == "failed":
                completed = job["segment_video_urls"]
                if len(completed) >= 1:
                    retry_err = job.get("error", "unknown error")
                    job["status"] = "partial_failure"
                    job["error"] = f"Segment {seg_idx + 1} failed after retry: {retry_err}. {len(completed)} of {len(job['segments'])} segments completed."
                    print(f"[long-take] segment {seg_idx + 1} failed permanently. Saving {len(completed)} partial segments.")
                    await _save_partial_long_take(job, seg_idx)
                # else: no completed segments, keep "failed" status
        else:
            # Already retried — check if we have any completed segments to save as partial
            completed = job["segment_video_urls"]
            if len(completed) >= 1:
                job["status"] = "partial_failure"
                job["error"] = f"Segment {seg_idx + 1} failed after retry. {len(completed)} of {len(job['segments'])} segments completed."
                print(f"[long-take] segment {seg_idx + 1} failed permanently. Saving {len(completed)} partial segments.")
                await _save_partial_long_take(job, seg_idx)
            else:
                job["status"] = "failed"
                job["error"] = f"Segment {seg_idx + 1} generation failed: {response.error_message}"

    result = {
        "status": job["status"],
        "progress": {
            "current": min(job["current_segment"] + 1, len(job["segments"])),
            "total": len(job["segments"]),
        },
        "error": job.get("error"),
    }

    # Include video_url for partial_failure so frontend can show the result
    if job["status"] == "partial_failure" and job.get("final_video_url"):
        result["video_url"] = job["final_video_url"]
        result["take_id"] = job["take_id"]
        result["shot_id"] = job["shot_id"]

    # NOTE: terminal cleanup is handled by the early-return at the top of
    # this endpoint (with grace re-delivery) — the job stays in memory for
    # one more poll so a lost response doesn't surface as a 404.

    return result
