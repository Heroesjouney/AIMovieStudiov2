"""
Timeline Routes - Save/load timeline state per project.

The timeline is the final assembly point where video clips, audio,
and images are arranged into a sequence.
"""

import json
import math
import os
import subprocess
import tempfile
import asyncio
from pathlib import Path
from typing import Optional, Dict, List
from dataclasses import dataclass
from datetime import datetime
from urllib.parse import unquote

from fastapi import APIRouter, HTTPException, BackgroundTasks
from fastapi.responses import FileResponse

router = APIRouter()
VAULT_DIR = Path(__file__).parent.parent / "assets"

# In-memory render job tracking
_render_jobs: Dict[str, dict] = {}


def _timeline_path(project_id: str) -> Path:
    return VAULT_DIR / project_id / "timeline.json"


@router.get("/{project_id}")
async def get_timeline(project_id: str):
    """Get the timeline state for a project."""
    tl_path = _timeline_path(project_id)
    if tl_path.exists():
        with open(tl_path, "r") as f:
            return json.load(f)
    return {
        "projectId": project_id,
        "fps": 24,
        "format": {"aspectRatio": "16:9", "width": 1920, "height": 1080},
        "videoTracks": [],
        "audioTracks": [],
    }


@router.put("/{project_id}")
async def save_timeline(project_id: str, timeline: dict):
    """Save the timeline state for a project."""
    tl_path = _timeline_path(project_id)
    tl_path.parent.mkdir(parents=True, exist_ok=True)
    with open(tl_path, "w") as f:
        json.dump(timeline, f, indent=2)
    return timeline


@router.post("/{project_id}")
async def save_timeline_post(project_id: str, timeline: dict):
    """Save the timeline state for a project (POST alias for compatibility)."""
    return await save_timeline(project_id, timeline)


# =============================================================================
# Render Timeline to MP4
# =============================================================================

def _resolve_source_url(source_url: str) -> Optional[Path]:
    """Resolve a clip sourceUrl to a local file path."""
    if not source_url:
        return None
    # Remove query params
    clean = source_url.split("?")[0]
    # Strip protocol+host if present (e.g. http://localhost:3000/assets/...)
    if "://" in clean:
        from urllib.parse import urlparse
        parsed = urlparse(clean)
        clean = parsed.path
    # If it starts with /assets/, map to VAULT_DIR
    if clean.startswith("/assets/"):
        rel = clean[len("/assets/"):]
        path = VAULT_DIR / rel
        if path.exists():
            return path
    # If it starts with /api/assets/, strip /api
    if clean.startswith("/api/assets/"):
        rel = clean[len("/api/assets/"):]
        path = VAULT_DIR / rel
        if path.exists():
            return path
    # Try as absolute path
    p = Path(clean)
    if p.exists():
        return p
    return None


_IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp", ".bmp", ".gif", ".tiff", ".svg", ".ico"}


def _is_image_clip(clip: dict) -> bool:
    """Check if a clip references an image file rather than a video."""
    if clip.get("sourceType") == "asset_image":
        return True
    url = (clip.get("sourceUrl") or "").split("?")[0].lower()
    return any(url.endswith(ext) for ext in _IMAGE_EXTENSIONS)


def _nonnegative_seconds(value, default: float = 0.0) -> float:
    if type(value) in (int, float) and math.isfinite(value) and value >= 0:
        return float(value)
    return default


def _volume_gain(value) -> float:
    if type(value) in (int, float) and math.isfinite(value):
        return max(0.0, min(1.0, float(value)))
    return 1.0


def _get_clip_duration(clip: dict) -> float:
    trim_in = _nonnegative_seconds(clip.get("trimInSeconds"))
    trim_out = _nonnegative_seconds(clip.get("trimOutSeconds"))
    if trim_out > trim_in:
        return trim_out - trim_in
    return _nonnegative_seconds(clip.get("mediaDurationSeconds")) or 5.0


@dataclass(frozen=True)
class _Transition:
    kind: str
    seconds: float

    @classmethod
    def from_clip(cls, value):
        if not isinstance(value, dict):
            return None
        kind = value.get("type")
        seconds = _nonnegative_seconds(value.get("durationSeconds"))
        if kind in ("fade_black", "fade_white", "wipe_left", "wipe_right", "dissolve") and seconds:
            return cls(kind, seconds)
        return None


@dataclass(frozen=True)
class _PictureClip:
    path: Path
    start: int
    end: int
    trim_in: float
    speed: float
    is_image: bool
    transition_in: Optional[_Transition]
    transition_out: Optional[_Transition]


def _picture_spans(clips: list[_PictureClip], end_frame: int):
    """Yield visible spans in timeline order, with the first clip taking priority."""
    boundaries = sorted({0, end_frame} | {frame for clip in clips for frame in (clip.start, clip.end)})
    previous = None
    for start, end in zip(boundaries, boundaries[1:]):
        clip = next((item for item in clips if item.start <= start < item.end), None)
        if previous is not None and previous[0] is clip:
            previous = (clip, previous[1], end)
        else:
            if previous is not None:
                yield previous
            previous = (clip, start, end)
    if previous is not None:
        yield previous


def _apply_picture_transitions(
    filters: list[str], stream: str, clip: _PictureClip, start: int, end: int,
    width: int, height: int, fps: int, span_index: int,
) -> str:
    """Add clip-edge mattes, measured from the original clip rather than the visible span."""
    edges = []
    if (
        clip.transition_in and clip.transition_in.kind != "dissolve"
        and (start - clip.start) / fps < clip.transition_in.seconds
    ):
        edges.append((clip.transition_in, f"t+{(start - clip.start) / fps}"))
    # The final frame is sampled one frame interval before the span ends.
    if (
        clip.transition_out and clip.transition_out.kind != "dissolve"
        and (clip.end - end + 1) / fps < clip.transition_out.seconds
    ):
        edges.append((clip.transition_out, f"{(clip.end - start) / fps}-t"))

    # The preview checks fades before wipes, and checks the in edge first for each type.
    edges.sort(key=lambda edge: edge[0].kind.startswith("wipe_"))
    previous_edges = []
    nframes = end - start
    for index, (transition, distance) in enumerate(edges):
        progress = f"clip(({distance.upper()})/{transition.seconds},0,1)"
        condition = f"lt(({distance}),{transition.seconds})"
        enabled = "*".join([condition, *(f"not({other})" for other in previous_edges)])
        previous_edges.append(condition)

        color = "white" if transition.kind == "fade_white" else "black"
        if transition.kind == "wipe_left":
            expr = f"if(lt(X,W*(1-{progress})),B,A)"
        elif transition.kind == "wipe_right":
            expr = f"if(gte(X,W*{progress}),B,A)"
        else:
            expr = f"A*{progress}+B*(1-{progress})"

        matte = f"[matte{span_index}_{index}]"
        output = f"[transition{span_index}_{index}]"
        filters.append(
            f"color=c={color}:s={width}x{height}:r={fps},format=yuv420p,trim=end_frame={nframes}{matte}"
        )
        filters.append(
            f"{stream}{matte}blend=all_expr='{expr}':shortest=1:enable='{enabled}'{output}"
        )
        stream = output
    return stream


def _dissolve_frames(spans, fps: int) -> tuple[list[int], list[int]]:
    """Reserve frames on both sides of paired transitions without moving the cut."""
    incoming = [0] * len(spans)
    outgoing = [0] * len(spans)
    for index, ((left, left_start, cut), (right, right_start, right_end)) in enumerate(zip(spans, spans[1:])):
        if (
            left is None or right is None or left.end != cut or right.start != cut or right_start != cut
            or left.transition_out is None or left.transition_out.kind != "dissolve"
            or right.transition_in is None or right.transition_in.kind != "dissolve"
        ):
            continue
        outgoing[index] = min(cut - left_start, max(1, round(left.transition_out.seconds * fps)))
        incoming[index + 1] = min(right_end - cut, max(1, round(right.transition_in.seconds * fps)))

    for index, (_, start, end) in enumerate(spans):
        available = end - start
        requested = incoming[index] + outgoing[index]
        if requested > available:
            if available == 1:
                # A one-frame clip can only contribute to one side.
                incoming[index], outgoing[index] = 1, 0
            else:
                incoming[index] = max(1, min(available - 1, round(available * incoming[index] / requested)))
                outgoing[index] = available - incoming[index]

    # A dissolve requires both sides. Release a reservation whose partner was dropped.
    for index in range(len(spans) - 1):
        if not outgoing[index] or not incoming[index + 1]:
            outgoing[index] = incoming[index + 1] = 0
    return incoming, outgoing


def _picture_input(
    inputs: list[list[str]], filters: list[str], clip: _PictureClip,
    start: int, end: int, label: str, width: int, height: int, fps: int,
    *, hold_first: int = 0, hold_last: int = 0,
) -> None:
    picture_frames = end - start
    seconds = picture_frames / fps
    if clip.is_image:
        args = ["-framerate", str(fps), "-loop", "1", "-t", str(seconds), "-i", str(clip.path)]
        speed = 1.0
    else:
        trim_in = clip.trim_in + (start - clip.start) / fps * clip.speed
        args = ["-ss", str(trim_in), "-t", str(seconds * clip.speed), "-i", str(clip.path)]
        speed = clip.speed
    input_index = len(inputs)
    inputs.append(args)
    filters.append(
        f"[{input_index}:v:0]setpts=(PTS-STARTPTS)/{speed},fps={fps},"
        f"scale={width}:{height}:force_original_aspect_ratio=decrease,"
        f"pad={width}:{height}:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p,"
        f"tpad=stop_mode=clone:stop={picture_frames},trim=end_frame={picture_frames},"
        f"tpad=start_mode=clone:start={hold_first}:stop_mode=clone:stop={hold_last},"
        f"setpts=PTS-STARTPTS{label}"
    )


def _has_no_audio_stream(path: Path) -> bool:
    """Only skip audio if ffprobe confirms that the media has no audio stream."""
    try:
        result = subprocess.run(
            ["ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries",
             "stream=index", "-of", "csv=p=0", str(path)],
            capture_output=True, check=False, timeout=10,
        )
    except (OSError, subprocess.TimeoutExpired):
        return False
    return result.returncode == 0 and not result.stdout.strip()


def _build_ffmpeg_command(
    clips: List[dict],
    audio_clips: List[dict],
    output_path: str,
    width: int = 1920,
    height: int = 1080,
    fps: int = 24,
) -> List[str]:
    """Export the timeline's placement, gaps, trim points and video speed."""
    cmd = ["ffmpeg", "-y"]
    inputs = []
    filters = []
    picture_clips = []
    video_end = 0
    # Legacy video clips without a start time are still appended in sequence.
    for clip in clips:
        path = _resolve_source_url(clip.get("sourceUrl", ""))
        if not path:
            print(f"[render] WARNING: could not resolve sourceUrl: {clip.get('sourceUrl', '')}")
            continue
        speed = _nonnegative_seconds(clip.get("speed"), 1.0) or 1.0
        start_seconds = _nonnegative_seconds(clip.get("startTime"), video_end / fps)
        start = round(start_seconds * fps)
        end = max(start + 1, round((start_seconds + _get_clip_duration(clip) / speed) * fps))
        picture_clips.append(_PictureClip(
            path, start, end, _nonnegative_seconds(clip.get("trimInSeconds")), speed, _is_image_clip(clip),
            _Transition.from_clip(clip.get("transitionIn")),
            _Transition.from_clip(clip.get("transitionOut")),
        ))
        video_end = max(video_end, end)

    audio_end = 0.0
    audio_labels = []
    silent_shots: dict[Path, bool] = {}
    for clip in audio_clips:
        path = _resolve_source_url(clip.get("sourceUrl", ""))
        if not path:
            print(f"[render] WARNING: could not resolve audio sourceUrl: {clip.get('sourceUrl', '')}")
            continue
        if clip.get("sourceType") == "shot":
            if path not in silent_shots:
                silent_shots[path] = _has_no_audio_stream(path)
            if silent_shots[path]:
                continue
        duration = _get_clip_duration(clip)
        trim_in = _nonnegative_seconds(clip.get("trimInSeconds"))
        start = _nonnegative_seconds(clip.get("startTime"))
        input_index = len(inputs)
        inputs.append(["-ss", str(trim_in), "-t", str(duration), "-i", str(path)])
        label = f"[a{len(audio_labels)}]"
        chain = [
            "aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo",
            "asetpts=PTS-STARTPTS",
        ]
        gain = _volume_gain(clip.get("volume")) * _volume_gain(clip.get("_track_volume"))
        if gain != 1:
            chain.append(f"volume={gain}")
        fade_in = min(duration, _nonnegative_seconds(clip.get("fadeInSeconds")))
        fade_out = min(duration, _nonnegative_seconds(clip.get("fadeOutSeconds")))
        if fade_in:
            chain.append(f"afade=t=in:st=0:d={fade_in}")
        if fade_out:
            chain.append(f"afade=t=out:st={duration - fade_out}:d={fade_out}")
        # Apply clip-relative edits before delaying the clip to its timeline position.
        delay = round(start * 48000)
        chain.append(f"adelay={delay}S:all=1")
        filters.append(f"[{input_index}:a:0]{','.join(chain)}{label}")
        audio_end = max(audio_end, start + duration)
        audio_labels.append(label)

    video_labels = []
    if picture_clips:
        end_frame = max(video_end, math.ceil(audio_end * fps))
        spans = list(_picture_spans(picture_clips, end_frame))
        incoming, outgoing = _dissolve_frames(spans, fps)
        for index, (clip, start, end) in enumerate(spans):
            solo_start = start + incoming[index]
            solo_end = end - outgoing[index]
            if solo_start < solo_end:
                label = f"[picture{index}]"
                if clip is None:
                    filters.append(
                        f"color=c=black:s={width}x{height}:r={fps},"
                        f"trim=end_frame={solo_end - solo_start},setsar=1{label}"
                    )
                else:
                    _picture_input(inputs, filters, clip, solo_start, solo_end, label, width, height, fps)
                    label = _apply_picture_transitions(
                        filters, label, clip, solo_start, solo_end, width, height, fps, index,
                    )
                video_labels.append(label)

            before = outgoing[index]
            if before:
                next_clip, cut, _ = spans[index + 1]
                after = incoming[index + 1]
                left = f"[dissolve_left{index}]"
                right = f"[dissolve_right{index}]"
                output = f"[dissolve{index}]"
                # Hold the boundary frames on the opposite side of the cut. This
                # keeps the next clip's trim point and audio timing intact.
                _picture_input(inputs, filters, clip, end - before, end, left, width, height, fps, hold_last=after)
                _picture_input(inputs, filters, next_clip, cut, cut + after, right, width, height, fps, hold_first=before)
                progress = f"clip(T/{(before + after) / fps},0,1)"
                mix = f"st(0,{progress});st(1,ld(0)*ld(0)*(3-2*ld(0)));A*(1-ld(1))+B*ld(1)"
                filters.append(f"{left}{right}blend=all_expr='{mix}':shortest=1{output}")
                video_labels.append(output)
        filters.append(f"{''.join(video_labels)}concat=n={len(video_labels)}:v=1:a=0[vout]")

    if not video_labels and not audio_labels:
        return []
    if audio_labels:
        filters.append(
            f"{''.join(audio_labels)}amix=inputs={len(audio_labels)}:duration=longest:normalize=0[aout]"
        )

    for input_args in inputs:
        cmd.extend(input_args)
    cmd.extend(["-filter_complex", ";".join(filters)])
    if video_labels:
        cmd.extend(["-map", "[vout]"])
    if audio_labels:
        cmd.extend(["-map", "[aout]"])
    cmd.extend([
        "-c:v", "libx264", "-preset", "medium", "-crf", "18",
        "-c:a", "aac", "-b:a", "192k",
        "-pix_fmt", "yuv420p",
        "-movflags", "+faststart",
        output_path,
    ])
    return cmd


async def _run_render_job(job_id: str, project_id: str, timeline: dict, preset: str = "source"):
    """Background task to render timeline to MP4."""
    job = _render_jobs[job_id]
    try:
        job["status"] = "processing"
        job["updated_at"] = datetime.utcnow().isoformat()

        # Keep track order as the priority when picture clips overlap.
        video_clips = []
        for track in timeline.get("videoTracks", []):
            for clip in track.get("clips", []):
                video_clips.append(clip)

        # Collect audio clips from all audio tracks
        audio_clips = []
        for track in timeline.get("audioTracks", []):
            for clip in track.get("clips", []):
                audio_clips.append({**clip, "_track_volume": track.get("volume")})

        fmt = timeline.get("format", {})
        width = fmt.get("width", 1920)
        height = fmt.get("height", 1080)
        fps = timeline.get("fps", 24)

        # Apply preset resolution overrides
        if preset == "720p":
            width, height = 1280, 720
        elif preset == "1080p":
            width, height = 1920, 1080
        elif preset == "4k":
            width, height = 3840, 2160

        output_dir = VAULT_DIR / project_id / "renders"
        output_dir.mkdir(parents=True, exist_ok=True)
        output_path = output_dir / f"render_{job_id}.mp4"

        cmd = await asyncio.to_thread(
            _build_ffmpeg_command, video_clips, audio_clips, str(output_path), width, height, fps,
        )

        if not cmd:
            job["status"] = "failed"
            job["error_message"] = "No valid video or audio clips found in timeline. Check that clip sourceUrl paths resolve to local files."
            job["updated_at"] = datetime.utcnow().isoformat()
            return

        job["command"] = " ".join(cmd)
        print(f"[render] starting ffmpeg for job {job_id}: {len(video_clips)} video clips, {len(audio_clips)} audio clips, {width}x{height}")
        print(f"[render] command: {' '.join(cmd[:10])}...")

        import subprocess as _subprocess
        def _run_ffmpeg():
            return _subprocess.run(cmd, capture_output=True, text=True, timeout=600)

        result = await asyncio.to_thread(_run_ffmpeg)

        if result.returncode == 0:
            job["status"] = "completed"
            job["video_url"] = f"/assets/{project_id}/renders/render_{job_id}.mp4"
            job["file_size"] = output_path.stat().st_size
            print(f"[render] job {job_id} completed: {output_path}")
        else:
            error_text = result.stderr[-2000:] if result.stderr else "Unknown ffmpeg error"
            job["status"] = "failed"
            job["error_message"] = error_text
            print(f"[render] job {job_id} FAILED (exit {result.returncode}): {error_text[-500:]}")

        job["updated_at"] = datetime.utcnow().isoformat()

    except Exception as e:
        import traceback
        job["status"] = "failed"
        job["error_message"] = f"{type(e).__name__}: {e}"
        job["updated_at"] = datetime.utcnow().isoformat()
        print(f"[render] job {job_id} exception: {type(e).__name__}: {e}")
        traceback.print_exc()


@router.post("/{project_id}/render")
async def render_timeline(project_id: str, background_tasks: BackgroundTasks, preset: str = "source"):
    """Start a background render job to export the timeline as MP4."""
    tl_path = _timeline_path(project_id)
    if not tl_path.exists():
        raise HTTPException(status_code=404, detail="No timeline found. Save the timeline first.")

    with open(tl_path, "r") as f:
        timeline = json.load(f)

    video_clip_count = sum(len(t.get("clips", [])) for t in timeline.get("videoTracks", []))
    if video_clip_count == 0:
        raise HTTPException(status_code=400, detail="Timeline has no video clips to render")

    import uuid
    job_id = f"render_{uuid.uuid4().hex[:12]}"
    now = datetime.utcnow().isoformat()

    _render_jobs[job_id] = {
        "job_id": job_id,
        "project_id": project_id,
        "status": "pending",
        "video_url": None,
        "error_message": None,
        "created_at": now,
        "updated_at": now,
    }

    background_tasks.add_task(_run_render_job, job_id, project_id, timeline, preset)

    return _render_jobs[job_id]


@router.get("/{project_id}/render/{job_id}")
async def get_render_status(project_id: str, job_id: str):
    """Check the status of a timeline render job."""
    job = _render_jobs.get(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Render job not found")
    return job


@router.get("/{project_id}/renders")
async def list_renders(project_id: str):
    """List all completed renders for a project."""
    render_dir = VAULT_DIR / project_id / "renders"
    if not render_dir.exists():
        return {"project_id": project_id, "renders": []}

    renders = []
    for p in sorted(render_dir.iterdir(), key=lambda x: x.stat().st_mtime, reverse=True):
        if p.is_file() and p.suffix == ".mp4":
            renders.append({
                "filename": p.name,
                "video_url": f"/assets/{project_id}/renders/{p.name}",
                "size_bytes": p.stat().st_size,
                "modified_at": datetime.utcfromtimestamp(p.stat().st_mtime).isoformat(),
            })
    return {"project_id": project_id, "renders": renders}
