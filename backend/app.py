"""
AI Movie Studio 2 - FastAPI Application

Main web server for the AI Movie Studio 2 backend.
Provides REST API endpoints for asset management, generation, rendering, and export.

Usage:
    uvicorn app:app --reload --port 8001

    Or via main.py:
    python main.py serve
"""

from contextlib import asynccontextmanager
from datetime import datetime
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from dotenv import load_dotenv

load_dotenv()

VAULT_DIR = Path(__file__).parent / "assets"
VAULT_DIR.mkdir(parents=True, exist_ok=True)


@asynccontextmanager
async def lifespan(app: FastAPI):
    print("[*] AI Movie Studio 2 - Starting up...")
    print(f"    Time: {datetime.utcnow().isoformat()}")
    print(f"    Vault: {VAULT_DIR}")
    # Sweep orphaned asset ring builds: async build tasks die with the process,
    # so any asset still marked "building" at boot belongs to a dead chain.
    try:
        import json as _json2
        rings_swept = 0
        for assets_file in VAULT_DIR.glob("*/assets.json"):
            try:
                assets = _json2.loads(assets_file.read_text(encoding="utf-8"))
                if not isinstance(assets, list):
                    continue
                dirty = False
                for a in assets:
                    if isinstance(a, dict) and a.get("ring_status") == "building":
                        a["ring_status"] = "failed"
                        a["ring_error"] = "build interrupted by server restart — rebuild when ready"
                        dirty = True
                        rings_swept += 1
                if dirty:
                    assets_file.write_text(_json2.dumps(assets, indent=2), encoding="utf-8")
            except Exception:
                pass
        if rings_swept:
            print(f"    Swept {rings_swept} orphaned asset ring build(s)")
    except Exception:
        pass
    # Sweep stale pending_composition markers: a restart kills every render job,
    # so any crop intent still pending at boot belongs to a dead render — leaving
    # it would fire on an unrelated frame assigned manually later.
    try:
        import json as _json
        swept = 0
        for shots_file in VAULT_DIR.glob("*/shots.json"):
            try:
                shots = _json.loads(shots_file.read_text(encoding="utf-8"))
                if not isinstance(shots, list):
                    continue
                dirty = False
                for s in shots:
                    if isinstance(s, dict) and "pending_composition" in s:
                        # Jobs live in ComfyUI, not this process — a restart does
                        # not kill renders, so fresh markers are legitimate work
                        # in flight. Sweep only the genuinely stale: older than an
                        # hour, or legacy untimestamped.
                        pc = s["pending_composition"] or {}
                        stamp = pc.get("created_at")
                        stale = True
                        if stamp:
                            try:
                                age = (datetime.utcnow() - datetime.fromisoformat(stamp)).total_seconds()
                                stale = age > 3600
                            except Exception:
                                stale = True
                        if stale:
                            s.pop("pending_composition", None)
                            dirty = True
                            swept += 1
                if dirty:
                    shots_file.write_text(_json.dumps(shots, indent=2), encoding="utf-8")
            except Exception:
                pass
        if swept:
            print(f"    Swept {swept} stale pending_composition marker(s)")
    except Exception as e:
        print(f"    pending_composition sweep skipped: {e}")
    # Orphaned ring builds: a reload mid-build kills the background task
    # silently — reset stuck "building" markers so they can be rebuilt.
    try:
        import json as _json2
        for proj_dir in VAULT_DIR.iterdir():
            scenes_file = proj_dir / "scenes.json"
            if not (proj_dir.is_dir() and scenes_file.exists()):
                continue
            try:
                scenes = _json2.loads(scenes_file.read_text(encoding="utf-8"))
                items = scenes if isinstance(scenes, list) else list(scenes.values())
                dirty = False
                for s in items:
                    ring = (s or {}).get("angle_ring") or {}
                    if ring.get("status") == "building":
                        ring["status"] = "failed"
                        ring["error"] = "build interrupted by server restart — rebuild when ready"
                        dirty = True
                if dirty:
                    scenes_file.write_text(_json2.dumps(scenes, indent=2), encoding="utf-8")
                    print(f"    Reset interrupted ring build(s) in {proj_dir.name}")
            except Exception:
                pass
    except Exception:
        pass
    yield
    print("[*] AI Movie Studio 2 - Shutting down...")
    # Close shared driver HTTP sessions so pooled connections don't leak warnings
    from core.drivers import close_cached_drivers
    await close_cached_drivers()


app = FastAPI(
    title="AI Movie Studio 2",
    description="Professional AI Filmmaking Workstation API",
    version="2.0.0",
    lifespan=lifespan,
    docs_url="/docs",
    redoc_url="/redoc",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["*"],
)

# Serve static asset files (images, videos, audio)
app.mount("/assets", StaticFiles(directory=str(VAULT_DIR)), name="assets")


@app.get("/health", tags=["System"])
async def health_check():
    return {
        "status": "healthy",
        "service": "AI Movie Studio 2",
        "version": "2.0.0",
        "timestamp": datetime.utcnow().isoformat(),
    }


@app.get("/", tags=["System"])
async def root():
    return {
        "message": "Welcome to AI Movie Studio 2 API",
        "docs": "/docs",
        "health": "/health",
    }


# API Routers
from api.routes_assets import router as assets_router
from api.routes_scenes import router as scenes_router
from api.routes_shots import router as shots_router
from api.routes_generate import router as generate_router
from api.routes_render import router as render_router
from api.routes_audio import router as audio_router
from api.routes_timeline import router as timeline_router
from api.routes_export import router as export_router
from api.routes_projects import router as projects_router
from api.routes_settings import router as settings_router, load_api_keys_into_env
from api.routes_screenplay import router as screenplay_router
from api.routes_previs import router as previs_router

# Load saved API keys into env before drivers are initialized
load_api_keys_into_env()

app.include_router(projects_router, prefix="/api/projects", tags=["Projects"])
app.include_router(assets_router, prefix="/api/assets", tags=["Assets"])
app.include_router(scenes_router, prefix="/api/scenes", tags=["Scenes"])
app.include_router(shots_router, prefix="/api/shots", tags=["Shots"])
app.include_router(generate_router, prefix="/api/generate", tags=["Generate"])
app.include_router(render_router, prefix="/api/render", tags=["Render"])
app.include_router(audio_router, prefix="/api/audio", tags=["Audio"])
app.include_router(timeline_router, prefix="/api/timeline", tags=["Timeline"])
app.include_router(export_router, prefix="/api/export", tags=["Export"])
app.include_router(settings_router, prefix="/api/settings", tags=["Settings"])
app.include_router(screenplay_router, prefix="/api/screenplay", tags=["Screenplay"])
app.include_router(previs_router, prefix="/api/previs", tags=["Previs"])
