"""
Asset Routes - CRUD for characters, locations, props, vehicles.

All assets are stored in the Vault as JSON + media files.
"""

import json
import uuid
import shutil
import asyncio
from pathlib import Path
from typing import List, Optional
from datetime import datetime
from urllib.parse import unquote

import httpx
from fastapi import APIRouter, UploadFile, File, Form, HTTPException, Query
from fastapi.responses import JSONResponse, FileResponse
from pydantic import BaseModel

from core.logic.vault_io import backup_before_write
from core.schemas.asset import (
    Asset, AssetType, AssetStatus, AssetCreateRequest,
    AssetGenerateRequest, AssetResponse,
)

router = APIRouter()

VAULT_DIR = Path(__file__).parent.parent / "assets"


def _project_dir(project_id: str) -> Path:
    d = VAULT_DIR / project_id
    d.mkdir(parents=True, exist_ok=True)
    return d


def _assets_index(project_id: str) -> Path:
    return _project_dir(project_id) / "assets.json"


def _load_assets(project_id: str) -> List[dict]:
    idx = _assets_index(project_id)
    if idx.exists():
        with open(idx, "r", encoding="utf-8") as f:
            return json.load(f)
    return []


def _save_assets(project_id: str, assets: List[dict]):
    idx = _assets_index(project_id)
    backup_before_write(idx)
    with open(idx, "w", encoding="utf-8") as f:
        json.dump(assets, f, indent=2, default=str)


def _find_asset(project_id: str, asset_id: str) -> Optional[dict]:
    for a in _load_assets(project_id):
        if a["id"] == asset_id:
            return a
    return None


def _asset_to_response(a: dict) -> dict:
    return {
        "id": a["id"],
        "project_id": a["project_id"],
        "type": a["type"],
        "name": a["name"],
        "version": a.get("version", 1),
        "status": a.get("status", "draft"),
        "primary_image": a.get("primary_image"),
        "thumbnail": a.get("thumbnail"),
        "folder_path": a.get("folder_path"),
        "tags": a.get("tags", []),
        "description": a.get("description"),
        "generation_prompt": a.get("generation_prompt"),
        "character_data": a.get("character_data"),
        "location_data": a.get("location_data"),
        "created_at": a.get("created_at"),
        "updated_at": a.get("updated_at"),
    }


# =============================================================================
# Video Upload Endpoints (MUST be before parameterized routes to avoid conflicts)
# =============================================================================

async def _stream_upload_to_file(file: UploadFile, dest: Path, chunk_size: int = 1024 * 1024) -> int:
    """Stream an uploaded file to disk in chunks without buffering it all in memory.

    Returns the total number of bytes written.
    """
    total = 0
    with open(dest, "wb") as out:
        while True:
            chunk = await file.read(chunk_size)
            if not chunk:
                break
            await asyncio.to_thread(out.write, chunk)
            total += len(chunk)
    return total


def _ffprobe_duration(path: Path) -> Optional[float]:
    """Return a media file's duration in seconds via ffprobe, or None."""
    import subprocess
    try:
        result = subprocess.run(
            ["ffprobe", "-v", "error", "-show_entries", "format=duration",
             "-of", "default=noprint_wrappers=1:nokey=1", str(path)],
            capture_output=True, text=True, timeout=10,
        )
        if result.returncode == 0:
            d = float(result.stdout.strip())
            if d > 0:
                return d
    except Exception:
        pass
    return None


def _list_videos_sync(videos_dir: Path, project_id: str, allowed_extensions: set) -> list:
    """Build the video listing (stat + ffprobe per file). Runs in a worker thread."""
    videos = []
    for p in sorted(videos_dir.iterdir(), key=lambda x: x.stat().st_mtime, reverse=True):
        if p.is_file() and p.suffix.lower() in allowed_extensions:
            stat = p.stat()
            videos.append({
                "filename": p.name,
                "video_url": f"/assets/{project_id}/videos/{p.name}",
                "size_bytes": stat.st_size,
                "modified_at": datetime.utcfromtimestamp(stat.st_mtime).isoformat(),
                "duration_seconds": _ffprobe_duration(p),
            })
    return videos


@router.post("/videos/upload")
async def upload_video(
    file: UploadFile = File(..., description="Video file to upload"),
    project_id: str = Form(default="default", description="Project ID"),
):
    allowed_extensions = {".mp4", ".mov", ".avi", ".mkv", ".webm"}
    ext = Path(file.filename).suffix.lower() if file.filename else ""

    if ext not in allowed_extensions:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid file type. Allowed: {', '.join(allowed_extensions)}"
        )

    videos_dir = VAULT_DIR / project_id / "videos"
    videos_dir.mkdir(parents=True, exist_ok=True)

    file_path = videos_dir / file.filename

    counter = 1
    original_stem = file_path.stem
    while file_path.exists():
        file_path = videos_dir / f"{original_stem}_{counter}{ext}"
        counter += 1

    size_bytes = await _stream_upload_to_file(file, file_path)

    # Extract duration using ffprobe (in a worker thread — it blocks)
    duration_seconds = await asyncio.to_thread(_ffprobe_duration, file_path)

    return {
        "filename": file_path.name,
        "path": str(file_path),
        "size_bytes": size_bytes,
        "video_url": f"/assets/{project_id}/videos/{file_path.name}",
        "duration_seconds": duration_seconds,
    }


@router.get("/videos/list")
async def list_videos(project_id: str = Query(default="default")):
    videos_dir = VAULT_DIR / project_id / "videos"
    videos_dir.mkdir(parents=True, exist_ok=True)

    allowed_extensions = {".mp4", ".mov", ".avi", ".mkv", ".webm"}

    # stat + ffprobe per file blocks; run the whole listing off the event loop
    videos = await asyncio.to_thread(_list_videos_sync, videos_dir, project_id, allowed_extensions)

    return {"project_id": project_id, "videos": videos}


@router.delete("/videos/{project_id}/{filename:path}")
async def delete_video(project_id: str, filename: str):
    decoded_filename = unquote(filename)
    videos_dir = VAULT_DIR / project_id / "videos"
    file_path = videos_dir / decoded_filename

    if not file_path.exists():
        if videos_dir.exists():
            for f in videos_dir.iterdir():
                if f.name.lower() == decoded_filename.lower():
                    file_path = f
                    break

    if not file_path.exists():
        raise HTTPException(status_code=404, detail=f"Video not found: {decoded_filename}")

    file_path.unlink()
    return {"deleted": True, "filename": file_path.name}


# =============================================================================
# Image Upload Endpoints (for timeline library — plates, graphics, hold frames)
# =============================================================================

@router.post("/images/upload")
async def upload_image(
    file: UploadFile = File(..., description="Image file to upload"),
    project_id: str = Form(default="default", description="Project ID"),
):
    allowed_extensions = {".png", ".jpg", ".jpeg", ".webp", ".bmp", ".tiff", ".gif"}
    ext = Path(file.filename).suffix.lower() if file.filename else ""

    if ext not in allowed_extensions:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid file type. Allowed: {', '.join(allowed_extensions)}"
        )

    images_dir = VAULT_DIR / project_id / "images"
    images_dir.mkdir(parents=True, exist_ok=True)

    file_path = images_dir / file.filename

    counter = 1
    original_stem = file_path.stem
    while file_path.exists():
        file_path = images_dir / f"{original_stem}_{counter}{ext}"
        counter += 1

    size_bytes = await _stream_upload_to_file(file, file_path)

    return {
        "filename": file_path.name,
        "image_url": f"/assets/{project_id}/images/{file_path.name}",
        "size_bytes": size_bytes,
    }


@router.get("/images/list")
async def list_images(project_id: str = Query(default="default")):
    images_dir = VAULT_DIR / project_id / "images"
    images_dir.mkdir(parents=True, exist_ok=True)

    allowed_extensions = {".png", ".jpg", ".jpeg", ".webp", ".bmp", ".tiff", ".gif"}
    images = []

    for p in sorted(images_dir.iterdir(), key=lambda x: x.stat().st_mtime, reverse=True):
        if p.is_file() and p.suffix.lower() in allowed_extensions:
            images.append({
                "filename": p.name,
                "image_url": f"/assets/{project_id}/images/{p.name}",
                "size_bytes": p.stat().st_size,
                "modified_at": datetime.utcfromtimestamp(p.stat().st_mtime).isoformat(),
            })

    return {"project_id": project_id, "images": images}


@router.post("/images/save-from-url")
async def save_image_from_url(project_id: str, image_url: str, filename: Optional[str] = None):
    """Download a generated image from a remote URL and save it to the vault's images/ directory.

    Used to persist generated storyboard frames so they appear in the Library.
    """
    images_dir = VAULT_DIR / project_id / "images"
    images_dir.mkdir(parents=True, exist_ok=True)

    # Determine filename
    if not filename:
        # Try to extract from URL, or generate one
        from urllib.parse import urlparse, parse_qs
        parsed = urlparse(image_url)
        url_filename = Path(parsed.path).name
        if url_filename and "." in url_filename:
            filename = url_filename
        else:
            import uuid as _uuid
            filename = f"generated_{_uuid.uuid4().hex[:8]}.png"

    # Avoid collisions
    dest = images_dir / filename
    if dest.exists():
        stem = dest.stem
        suffix = dest.suffix
        counter = 1
        while dest.exists():
            dest = images_dir / f"{stem}_{counter}{suffix}"
            counter += 1
        filename = dest.name

    try:
        # Handle local /assets/ paths (ComfyUI output already in vault)
        if image_url.startswith("/assets/"):
            src = VAULT_DIR / image_url[len("/assets/"):]
            if src.exists():
                await asyncio.to_thread(shutil.copy2, str(src), str(dest))
            else:
                raise HTTPException(status_code=400, detail=f"Local image not found: {src}")
        else:
            # Download from remote URL (Fal, Replicate, ComfyUI view URL)
            async with httpx.AsyncClient(timeout=60.0) as client:
                resp = await client.get(image_url)
                resp.raise_for_status()
                await asyncio.to_thread(dest.write_bytes, resp.content)
    except httpx.HTTPError as e:
        raise HTTPException(status_code=502, detail=f"Failed to download image: {e}")
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to save image: {e}")

    return {
        "filename": filename,
        "image_url": f"/assets/{project_id}/images/{filename}",
        "size_bytes": dest.stat().st_size,
    }


@router.delete("/images/{project_id}/{filename:path}")
async def delete_image(project_id: str, filename: str):
    decoded_filename = unquote(filename)
    images_dir = VAULT_DIR / project_id / "images"
    file_path = images_dir / decoded_filename

    if not file_path.exists():
        if images_dir.exists():
            for f in images_dir.iterdir():
                if f.name.lower() == decoded_filename.lower():
                    file_path = f
                    break

    if not file_path.exists():
        raise HTTPException(status_code=404, detail=f"Image not found: {decoded_filename}")

    file_path.unlink()
    return {"deleted": True, "filename": file_path.name}


@router.get("/{project_id}")
async def list_assets(project_id: str, asset_type: Optional[str] = None):
    assets = _load_assets(project_id)
    if asset_type:
        assets = [a for a in assets if a["type"] == asset_type]
    return [_asset_to_response(a) for a in assets]


# Registered at both "" and "/" so FastAPI never issues its slash-redirect.
# That redirect returns an absolute Location built from the host the backend
# was called on (http://localhost:8001/...). The browser is told to follow it
# directly, bypassing the Next.js proxy, which only resolves when the browser
# happens to be on the same machine as the backend.
@router.post("", include_in_schema=False)
@router.post("/")
async def create_asset(req: AssetCreateRequest):
    asset_id = str(uuid.uuid4())
    now = datetime.utcnow().isoformat()
    asset = {
        "id": asset_id,
        "project_id": req.project_id,
        "type": req.type.value,
        "name": req.name,
        "version": 1,
        "status": AssetStatus.DRAFT.value,
        "primary_image": None,
        "thumbnail": None,
        "folder_path": None,
        "tags": req.tags,
        "description": req.description,
        "character_data": None,
        "location_data": None,
        "created_at": now,
        "updated_at": now,
    }
    assets = _load_assets(req.project_id)
    assets.append(asset)
    _save_assets(req.project_id, assets)
    return _asset_to_response(asset)


@router.get("/{project_id}/{asset_id}")
async def get_asset(project_id: str, asset_id: str):
    a = _find_asset(project_id, asset_id)
    if not a:
        raise HTTPException(status_code=404, detail="Asset not found")
    return _asset_to_response(a)


@router.put("/{project_id}/{asset_id}")
async def update_asset(project_id: str, asset_id: str, updates: dict):
    assets = _load_assets(project_id)
    for a in assets:
        if a["id"] == asset_id:
            a.update(updates)
            a["updated_at"] = datetime.utcnow().isoformat()
            _save_assets(project_id, assets)
            return _asset_to_response(a)
    raise HTTPException(status_code=404, detail="Asset not found")


@router.delete("/{project_id}/{asset_id}")
async def delete_asset(project_id: str, asset_id: str):
    assets = _load_assets(project_id)
    filtered = [a for a in assets if a["id"] != asset_id]
    if len(filtered) == len(assets):
        raise HTTPException(status_code=404, detail="Asset not found")
    _save_assets(project_id, filtered)
    return {"status": "deleted", "id": asset_id}


@router.post("/upload")
async def upload_asset(
    project_id: str = Form(...),
    name: str = Form(...),
    asset_type: str = Form(...),
    description: str = Form(None),
    file: UploadFile = File(...),
):
    asset_id = str(uuid.uuid4())
    asset_folder = _project_dir(project_id) / asset_id
    asset_folder.mkdir(parents=True, exist_ok=True)

    ext = Path(file.filename).suffix or ".png"
    filename = f"primary{ext}"
    filepath = asset_folder / filename
    with open(filepath, "wb") as f:
        shutil.copyfileobj(file.file, f)

    image_url = f"/assets/{project_id}/{asset_id}/{filename}"
    thumb_url = _make_thumbnail(filepath, asset_folder, project_id, asset_id) or image_url
    now = datetime.utcnow().isoformat()
    asset = {
        "id": asset_id,
        "project_id": project_id,
        "type": asset_type,
        "name": name,
        "version": 1,
        "status": AssetStatus.READY.value,
        "primary_image": image_url,
        "thumbnail": thumb_url,
        "folder_path": str(asset_folder),
        "tags": [],
        "description": description,
        "character_data": None,
        "location_data": None,
        "created_at": now,
        "updated_at": now,
    }
    assets = _load_assets(project_id)
    assets.append(asset)
    _save_assets(project_id, assets)

    # Auto-analyze uploaded asset with VLM for rich description
    asyncio.create_task(_auto_analyze_asset(project_id, asset_id, image_url))

    return _asset_to_response(asset)


def _make_thumbnail(filepath: Path, asset_folder: Path, project_id: str, asset_id: str) -> str | None:
    """Generate a real thumbnail: 256px max-dimension JPEG next to the primary.
    Library grids render ~60px squares — serving multi-MB PNG masters for that
    was the library-freeze root cause (40MB of decode per expand)."""
    try:
        from PIL import Image
        thumb_path = asset_folder / "thumb.jpg"
        with Image.open(filepath) as im:
            im = im.convert("RGB")
            im.thumbnail((256, 256), Image.LANCZOS)
            im.save(thumb_path, "JPEG", quality=82)
        return f"/assets/{project_id}/{asset_id}/thumb.jpg"
    except Exception as e:
        print(f"[assets] thumbnail generation failed for {asset_id}: {e}")
        return None


class SaveGeneratedRequest(BaseModel):
    project_id: str
    image_url: str
    asset_type: str = "character"
    name: str
    description: Optional[str] = None
    prompt: Optional[str] = None
    asset_id: Optional[str] = None  # If provided, update existing asset


@router.post("/save-generated")
async def save_generated_image(req: SaveGeneratedRequest):
    """Download a generated image from a URL (ComfyUI or cloud) and save it to the Vault.

    Creates a new asset or updates an existing one with the downloaded image
    as primary_image and thumbnail.
    """
    asset_id = req.asset_id or str(uuid.uuid4())
    asset_folder = _project_dir(req.project_id) / asset_id
    asset_folder.mkdir(parents=True, exist_ok=True)

    # Download the image
    image_bytes = None
    content_type = ""

    if req.image_url.startswith("/assets/"):
        # Relative URL — read directly from Vault
        local_path = VAULT_DIR / req.image_url[len("/assets/"):]
        if not local_path.exists():
            raise HTTPException(
                status_code=404,
                detail=f"Image not found in Vault: {req.image_url}",
            )
        image_bytes = local_path.read_bytes()
        # Guess content type from extension
        ext = local_path.suffix.lower()
        if ext == ".png":
            content_type = "image/png"
        elif ext == ".webp":
            content_type = "image/webp"
        elif ext in (".jpg", ".jpeg"):
            content_type = "image/jpeg"
        else:
            content_type = "image/png"
    else:
        try:
            async with httpx.AsyncClient(timeout=60.0) as client:
                resp = await client.get(req.image_url)
                if resp.status_code != 200:
                    raise HTTPException(
                        status_code=502,
                        detail=f"Failed to download image: HTTP {resp.status_code}",
                    )
                image_bytes = resp.content
                content_type = resp.headers.get("content-type", "")
        except httpx.RequestError as e:
            raise HTTPException(
                status_code=502,
                detail=f"Failed to download image: {str(e)}",
            )

    # Determine extension from content-type or URL
    if "png" in content_type:
        ext = ".png"
    elif "webp" in content_type:
        ext = ".webp"
    elif "jpeg" in content_type or "jpg" in content_type:
        ext = ".jpg"
    else:
        # Try to extract from URL
        url_path = req.image_url.split("?")[0]
        if "." in url_path.split("/")[-1]:
            ext = "." + url_path.split("/")[-1].rsplit(".", 1)[-1]
        else:
            ext = ".png"

    filename = f"primary{ext}"
    filepath = asset_folder / filename
    await asyncio.to_thread(filepath.write_bytes, image_bytes)

    # Also save a copy of the prompt as metadata
    if req.prompt:
        meta_path = asset_folder / "generation_meta.json"
        with open(meta_path, "w", encoding="utf-8") as f:
            json.dump({
                "prompt": req.prompt,
                "source_url": req.image_url,
                "saved_at": datetime.utcnow().isoformat(),
            }, f, indent=2)

    image_url = f"/assets/{req.project_id}/{asset_id}/{filename}"
    thumb_url = await asyncio.to_thread(_make_thumbnail, filepath, asset_folder, req.project_id, asset_id)
    thumb_url = thumb_url or image_url
    now = datetime.utcnow().isoformat()

    assets = _load_assets(req.project_id)

    if req.asset_id:
        # Update existing asset
        found = False
        for a in assets:
            if a["id"] == asset_id:
                a["primary_image"] = image_url
                a["thumbnail"] = thumb_url
                a["folder_path"] = str(asset_folder)
                a["status"] = AssetStatus.READY.value
                a["updated_at"] = now
                if req.prompt:
                    a["generation_prompt"] = req.prompt
                if req.prompt and not a.get("description"):
                    a["description"] = req.prompt
                found = True
                break
        if not found:
            raise HTTPException(status_code=404, detail="Asset not found")
    else:
        # Create new asset
        asset = {
            "id": asset_id,
            "project_id": req.project_id,
            "type": req.asset_type,
            "name": req.name,
            "version": 1,
            "status": AssetStatus.READY.value,
            "primary_image": image_url,
            "thumbnail": thumb_url,
            "folder_path": str(asset_folder),
            "tags": [],
            "description": req.description or req.prompt,
            "generation_prompt": req.prompt,
            "character_data": None,
            "location_data": None,
            "created_at": now,
            "updated_at": now,
        }
        assets.append(asset)

    _save_assets(req.project_id, assets)

    # Auto-analyze asset with VLM to generate a rich text description
    # This runs in the background so the API response isn't delayed
    asset = next((a for a in assets if a["id"] == asset_id), None)
    if asset and asset.get("primary_image"):
        asyncio.create_task(_auto_analyze_asset(req.project_id, asset_id, asset["primary_image"]))

    # Return the asset
    for a in assets:
        if a["id"] == asset_id:
            return _asset_to_response(a)
    raise HTTPException(status_code=500, detail="Failed to save asset")


async def _auto_analyze_asset(project_id: str, asset_id: str, image_path: str):
    """Background task: analyze asset image with Qwen2.5-VL and update description.

    Submits a VLM captioning job to ComfyUI, polls for completion, then
    updates the asset's description with the generated text. This ensures
    all assets have rich descriptions for storyboard prompt enrichment.
    """
    try:
        from core.drivers import get_image_driver
        driver = get_image_driver("qwen_image_edit")
        if not driver:
            print(f"[auto-analyze] no driver available, skipping asset {asset_id}")
            return

        print(f"[auto-analyze] starting VLM analysis for asset {asset_id}")
        response = await driver.analyze_character(image_path)
        if response.status != "processing" and response.status != "pending":
            print(f"[auto-analyze] analysis submission failed: {response.error_message}")
            return

        job_id = response.job_id
        # Poll for completion (max 120 seconds)
        for _ in range(60):
            await asyncio.sleep(2)
            status_resp = await driver.check_analysis_status(job_id)
            if status_resp.status == "completed":
                desc = (status_resp.metadata or {}).get("description", "")
                if desc:
                    print(f"[auto-analyze] got description for {asset_id}: {desc[:100]}...")
                    assets = _load_assets(project_id)
                    for a in assets:
                        if a["id"] == asset_id:
                            a["description"] = desc
                            a["updated_at"] = datetime.utcnow().isoformat()
                            _save_assets(project_id, assets)
                            print(f"[auto-analyze] updated asset {asset_id} description")
                            break
                else:
                    print(f"[auto-analyze] completed but no description returned for {asset_id}")
                return
            elif status_resp.status == "failed":
                print(f"[auto-analyze] analysis failed for {asset_id}: {status_resp.error_message}")
                return
        print(f"[auto-analyze] timed out for asset {asset_id}")
    except Exception as e:
        print(f"[auto-analyze] error for asset {asset_id}: {e}")


# =============================================================================
# Waveform & Thumbnail Generation (ffmpeg)
# =============================================================================

@router.get("/waveform/{project_id}/{filename:path}")
async def get_waveform(project_id: str, filename: str):
    """Generate waveform peaks from an audio/video file using ffmpeg."""
    # ffmpeg + sample parsing blocks; run off the event loop
    return await asyncio.to_thread(_waveform_sync, project_id, filename)


def _waveform_sync(project_id: str, filename: str) -> dict:
    """Blocking waveform generation. Runs in a worker thread."""
    import subprocess
    import struct

    decoded = unquote(filename)
    # Try to find the file in various locations
    candidates = [
        VAULT_DIR / project_id / "audio" / decoded,
        VAULT_DIR / project_id / "videos" / decoded,
        VAULT_DIR / project_id / decoded,
    ]
    # Also search recursively in audio/ subdirectories (audio/<uuid>/<filename>)
    audio_base = VAULT_DIR / project_id / "audio"
    if audio_base.exists():
        for sub in audio_base.iterdir():
            if sub.is_dir():
                candidates.insert(0, sub / decoded)
            elif sub.name == decoded:
                candidates.insert(0, sub)
    file_path = None
    for c in candidates:
        if c.exists():
            file_path = c
            break
    if not file_path:
        return {"peaks": [], "duration_seconds": 0}

    # Use ffmpeg to extract raw PCM audio data, downsample to get peaks
    # Output: raw s16le mono at low sample rate
    try:
        result = subprocess.run(
            [
                "ffmpeg", "-i", str(file_path),
                "-ac", "1",  # mono
                "-ar", "8000",  # 8kHz sample rate
                "-f", "s16le",  # raw 16-bit signed little-endian
                "-t", "300",  # cap at 5 minutes
                "pipe:1",
            ],
            capture_output=True,
            timeout=30,
        )
        if result.returncode != 0:
            return {"peaks": [], "duration_seconds": 0}

        if not result.stdout:
            return {"peaks": [], "duration_seconds": 0}

        # Parse raw s16le samples and compute peaks
        samples = result.stdout
        num_samples = len(samples) // 2
        if num_samples == 0:
            return {"peaks": [], "duration_seconds": 0}

        # Group samples into ~200 buckets for waveform display
        bucket_size = max(1, num_samples // 200)
        peaks = []
        for i in range(0, num_samples, bucket_size):
            chunk = samples[i * 2:(i + bucket_size) * 2]
            if len(chunk) < 2:
                break
            vals = [struct.unpack_from("<h", chunk, j)[0] for j in range(0, len(chunk) - 1, 2)]
            if vals:
                peak = max(abs(v) for v in vals) / 32768.0
                peaks.append(round(peak, 4))

        duration = num_samples / 8000.0
        return {"peaks": peaks, "duration_seconds": round(duration, 2)}

    except subprocess.TimeoutExpired:
        return {"peaks": [], "duration_seconds": 0}
    except Exception:
        return {"peaks": [], "duration_seconds": 0}


@router.get("/thumbnails/{project_id}/{filename:path}")
async def get_video_thumbnails(project_id: str, filename: str, count: int = Query(default=6, ge=1, le=20)):
    """Generate thumbnail strip from a video file using ffmpeg."""
    # ffprobe + ffmpeg per thumbnail blocks; run off the event loop
    return await asyncio.to_thread(_video_thumbnails_sync, project_id, filename, count)


def _video_thumbnails_sync(project_id: str, filename: str, count: int) -> dict:
    """Blocking thumbnail generation. Runs in a worker thread."""
    import subprocess
    import base64

    decoded = unquote(filename)
    candidates = [
        VAULT_DIR / project_id / "videos" / decoded,
        VAULT_DIR / project_id / decoded,
    ]
    file_path = None
    for c in candidates:
        if c.exists():
            file_path = c
            break
    if not file_path:
        return {"thumbnails": [], "duration_seconds": 0}

    try:
        # Get video duration first
        duration_result = subprocess.run(
            ["ffprobe", "-v", "error", "-show_entries", "format=duration",
             "-of", "default=noprint_wrappers=1:nokey=1", str(file_path)],
            capture_output=True, text=True, timeout=10,
        )
        if duration_result.returncode != 0:
            return {"thumbnails": [], "duration_seconds": 0}
        duration = float(duration_result.stdout.strip())

        if duration <= 0:
            return {"thumbnails": [], "duration_seconds": 0}

        # Generate thumbnails at evenly spaced timestamps
        thumbnails = []
        for i in range(count):
            t = (duration / (count + 1)) * (i + 1)
            result = subprocess.run(
                [
                    "ffmpeg", "-ss", str(t), "-i", str(file_path),
                    "-vframes", "1", "-vf", "scale=80:45",
                    "-f", "image2", "-vcodec", "mjpeg", "pipe:1",
                ],
                capture_output=True,
                timeout=10,
            )
            if result.returncode == 0 and result.stdout:
                b64 = base64.b64encode(result.stdout).decode("ascii")
                thumbnails.append(f"data:image/jpeg;base64,{b64}")

        return {"thumbnails": thumbnails, "duration_seconds": duration}

    except subprocess.TimeoutExpired:
        return {"thumbnails": [], "duration_seconds": 0}
    except Exception:
        return {"thumbnails": [], "duration_seconds": 0}
