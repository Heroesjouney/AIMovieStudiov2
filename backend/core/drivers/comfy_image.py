"""
ComfyUI Image Driver - Qwen Image + Qwen Image Edit

Connects to a local ComfyUI instance for image generation using
Qwen Image (text-to-image) and Qwen Image Edit (image-to-image / inpainting).

Requires:
    - ComfyUI running locally (default: http://127.0.0.1:8188)
    - Qwen Image models installed in ComfyUI/models/
"""

import asyncio
import hashlib
import json
import uuid
import os
import tempfile
import time
from pathlib import Path
from typing import List, Optional, Dict, Any

import aiohttp
from PIL import Image as PILImage

from .base import (
    ImageDriver, ImageGenerationRequest, ImageGenerationResponse,
    GenerationStatus, DriverCategory, DriverInfo, prune_job_store, SharedSessionContext,
)
from .lora_utils import inject_loras


class ComfyImageDriver(ImageDriver):
    """
    Local ComfyUI image generation driver.
    
    Supports multiple models: Qwen Image, Z-Image, Krea 2.
    Workflow JSON templates are loaded from core/workflows/.
    """

    MODEL_INFO = {
        "z_image": {
            "name": "Z-Image (ComfyUI)",
            "workflow_t2i": "z_image",
            "workflow_i2i": "z_image",
        },
        "krea2": {
            "name": "Krea 2 (ComfyUI)",
            "workflow_t2i": "krea2",
            "workflow_i2i": "krea2",
        },
        "flux2": {
            "name": "Flux 2 (ComfyUI)",
            "workflow_t2i": "flux2",
            "workflow_i2i": "flux2",
        },
        "qwen_image_edit": {
            "name": "Qwen Image Edit 2.1 (ComfyUI)",
            "workflow_t2i": "qwen_image_edit",
            "workflow_i2i": "qwen_image_edit",
        },
        "qwen_multiangle": {
            "name": "Qwen Multiangle 2.1 (ComfyUI)",
            "workflow_t2i": "qwen_multiangle",
            "workflow_i2i": "qwen_multiangle",
        },
        "qwen_punchin": {
            "name": "Qwen Punch-In 2.1 (ComfyUI)",
            "workflow_t2i": "qwen_punchin",
            "workflow_i2i": "qwen_punchin",
        },
        "flux2_kontext": {
            "name": "Flux 2 Kontext (ComfyUI)",
            "workflow_t2i": "flux2_kontext",
            "workflow_i2i": "flux2_kontext",
        },
    }

    def __init__(
        self,
        model_id: str = "qwen_image_edit",
        comfy_url: Optional[str] = None,
        output_dir: Optional[str] = None,
    ):
        self._model_id = model_id
        info = self.MODEL_INFO.get(model_id, self.MODEL_INFO["qwen_image_edit"])
        self._model_name = info["name"]
        self._workflow_t2i = info["workflow_t2i"]
        self._workflow_i2i = info["workflow_i2i"]
        self.comfy_url = comfy_url or os.getenv("COMFY_URL", "http://127.0.0.1:8188")
        self._auth_token = os.getenv("COMFY_AUTH_TOKEN", "")
        self.output_dir = output_dir or os.getenv("COMFY_OUTPUT_DIR", "")
        self._jobs: Dict[str, dict] = {}
        self._restore_jobs()
        self._workflows: Dict[str, dict] = {}
        self._workflow_mtimes: Dict[str, float] = {}
        self._session: Optional[aiohttp.ClientSession] = None

    def _get_session(self) -> SharedSessionContext:
        """Yield the shared aiohttp session (created once, reused across requests)."""
        if self._session is None or self._session.closed:
            headers = {}
            if self._auth_token:
                headers["Authorization"] = f"Bearer {self._auth_token}"
            self._session = aiohttp.ClientSession(headers=headers)
        return SharedSessionContext(self._session)

    async def close(self) -> None:
        """Close the shared HTTP session. Called on app shutdown."""
        if self._session is not None and not self._session.closed:
            await self._session.close()
        self._session = None

    # --- Job persistence: survive backend restarts -------------------------
    # Jobs live in ComfyUI, not in this process — a restart kills tracking,
    # not rendering. Persisting prompt_ids lets a fresh backend resume polling
    # renders that are still alive in ComfyUI's history.
    def _jobs_file(self) -> Path:
        d = Path(__file__).parent.parent.parent / "assets" / "generated"
        d.mkdir(parents=True, exist_ok=True)
        return d / "_image_jobs.json"

    def _persist_jobs(self):
        try:
            data = {}
            fp = self._jobs_file()
            if fp.exists():
                try:
                    data = json.loads(fp.read_text(encoding="utf-8"))
                except Exception:
                    data = {}
            live = {}
            for jid, job in self._jobs.items():
                if job.get("prompt_id") and job.get("status") not in (GenerationStatus.COMPLETED, GenerationStatus.FAILED):
                    live[jid] = {
                        "prompt_id": job["prompt_id"],
                        "created_at": job.get("created_at", time.time()),
                        "type": job.get("type"),
                        "status": str(job.get("status")),
                    }
            data[self._model_id] = live
            fp.write_text(json.dumps(data, indent=2), encoding="utf-8")
        except Exception as e:
            print(f"[ComfyImageDriver] job persist failed: {e}")

    def _restore_jobs(self):
        try:
            fp = self._jobs_file()
            if not fp.exists():
                return
            data = json.loads(fp.read_text(encoding="utf-8"))
            saved = data.get(self._model_id) or {}
            restored = 0
            for jid, meta in saved.items():
                if jid in self._jobs:
                    continue
                # Render older than 2h is certainly dead even if tracking was lost
                if time.time() - meta.get("created_at", 0) > 7200:
                    continue
                self._jobs[jid] = {
                    "status": GenerationStatus.PROCESSING,
                    "prompt_id": meta["prompt_id"],
                    "created_at": meta.get("created_at", time.time()),
                    "output_images": [],
                }
                if meta.get("type"):
                    self._jobs[jid]["type"] = meta["type"]
                restored += 1
            if restored:
                print(f"[ComfyImageDriver] restored {restored} in-flight job(s) for {self._model_id}")
        except Exception as e:
            print(f"[ComfyImageDriver] job restore failed: {e}")

    def _load_workflow(self, name: str) -> dict:
        """Load a workflow JSON template from the workflows directory.

        Cached in memory, but invalidated when the file changes on disk so
        workflow edits take effect without restarting the backend.
        """
        workflow_path = Path(__file__).parent.parent / "workflows" / f"{name}.json"
        if workflow_path.exists():
            mtime = workflow_path.stat().st_mtime
            cached = self._workflows.get(name)
            if cached is not None and self._workflow_mtimes.get(name) == mtime:
                return cached
            with open(workflow_path, "r", encoding="utf-8") as f:
                wf = json.load(f)
                self._workflows[name] = wf
                self._workflow_mtimes[name] = mtime
                return wf
        return {}

    def _resolve_local_path(self, image_url: str) -> Optional[str]:
        """Convert a /assets/ URL or absolute path to a local filesystem path."""
        if image_url.startswith("/assets/"):
            vault_dir = Path(__file__).parent.parent.parent / "assets"
            local = vault_dir / image_url[len("/assets/"):]
            if local.exists():
                return str(local)
        elif Path(image_url).exists():
            return image_url
        return None

    @staticmethod
    def _downscale_reference(image_path: str, max_edge: int = 640) -> str:
        """Resize a reference image so its longest edge is at most max_edge,
        writing a temp copy. Returns the original path when already small enough."""
        try:
            with PILImage.open(image_path) as img:
                w, h = img.size
                if max(w, h) <= max_edge:
                    return image_path
                scale = max_edge / max(w, h)
                resized = img.convert("RGB").resize((max(1, round(w * scale)), max(1, round(h * scale))), PILImage.LANCZOS)
                tmp = tempfile.NamedTemporaryFile(suffix=".png", delete=False)
                resized.save(tmp.name, "PNG")
                tmp.close()
                return tmp.name
        except OSError:
            return image_path

    async def _upload_to_comfy(self, session: aiohttp.ClientSession, image_path: str) -> str:
        """Upload an image to ComfyUI's /upload endpoint so LoadImage can access it."""
        filename = Path(image_path).name
        with open(image_path, "rb") as f:
            data = aiohttp.FormData()
            data.add_field("image", f, filename=filename)
            async with session.post(f"{self.comfy_url}/upload/image", data=data) as resp:
                if resp.status != 200:
                    raise ValueError(f"Reference image upload failed (HTTP {resp.status}): {filename}")
                result = await resp.json()
                name = result.get("name")
                if not isinstance(name, str) or not name:
                    raise ValueError(f"Reference image upload returned no filename: {filename}")
                subfolder = result.get("subfolder", "")
                return f"{subfolder}/{name}" if subfolder else name

    def _inject_params(self, workflow: dict, prompt: str, negative: str, width: int, height: int, seed: Optional[int], reference_path: Optional[str] = None, denoise: Optional[float] = None, reference_image_paths: Optional[List[str]] = None, user_cfg: Optional[float] = None, user_steps: Optional[int] = None, user_megapixels: Optional[float] = None) -> dict:
        """Inject generation parameters into a ComfyUI workflow template."""
        wf = json.loads(json.dumps(workflow))  # Deep copy
        actual_seed = seed if seed is not None else int(time.time()) % (2**32)
        ref_paths = reference_image_paths or ([reference_path] if reference_path else [])
        load_image_nodes = []  # Track LoadImage nodes for multi-reference injection

        for node_id, node in wf.items():
            ct = node.get("class_type", "")
            inputs = node.get("inputs", {})

            # Prompt injection — handle CLIPTextEncode nodes
            if ct == "CLIPTextEncode":
                text = inputs.get("text", "")
                if "NEGATIVE_PROMPT_PLACEHOLDER" in text or "{negative_prompt}" in text or "__NEGATIVE__" in text:
                    inputs["text"] = negative or ""
                elif "PROMPT_PLACEHOLDER" in text or "{prompt}" in text or "__PROMPT__" in text:
                    inputs["text"] = prompt

            # Prompt injection — handle Qwen edit encoders (2511) and Qwen Image 2.1
            elif ct in ("TextEncodeQwenImageEdit", "TextEncodeQwenImageEditPlus", "TextEncodeQwenImage21"):
                p = inputs.get("prompt", "")
                if "{prompt}" in p or "__PROMPT__" in p:
                    inputs["prompt"] = prompt
                elif "{negative_prompt}" in p or "__NEGATIVE__" in p:
                    inputs["prompt"] = negative or ""
                # Qwen Image 2.1 carries the negative prompt as its own input on
                # the same encode node (single node emits positive + negative).
                np = inputs.get("negative_prompt")
                if isinstance(np, str) and ("{negative_prompt}" in np or "__NEGATIVE__" in np):
                    inputs["negative_prompt"] = negative or ""

            # Width/height — handle all latent image node types
            elif ct in ("EmptyLatentImage", "EmptySD3LatentImage", "EmptyFlux2LatentImage"):
                inputs["width"] = width
                inputs["height"] = height

            # Seed — handle KSampler and RandomNoise
            elif ct == "KSampler":
                inputs["seed"] = actual_seed
                if "denoise" in inputs:
                    dv = inputs["denoise"]
                    if isinstance(dv, str) and ("{denoise}" in dv or "__DENOISE__" in dv):
                        # qwen_image_edit uses references as visual context via the Qwen
                        # VL encoder, not as a base latent to edit. denoise must stay 1.0:
                        # partial denoise starts sampling mid-trajectory, which the turbo
                        # distilled LoRA cannot handle — the output collapses into dense
                        # noise textures regardless of the reference.
                        if self._model_id in ("qwen_image_edit", "qwen_multiangle"):
                            inputs["denoise"] = 1.0
                        else:
                            inputs["denoise"] = denoise if denoise is not None else (0.55 if ref_paths else 1.0)
                    elif denoise is not None:
                        inputs["denoise"] = 1.0 if self._model_id in ("qwen_image_edit", "qwen_multiangle") else denoise
                # qwen_image_edit: use workflow defaults (cfg=1, steps=4) which
                # are tuned for the Lightning + multi-angles LoRA combo.
                # Only override if user explicitly provides values.
                if self._model_id == "qwen_image_edit":
                    pass  # defaults are fine, user overrides applied below
                # Apply user step/cfg overrides to ALL models
                if user_cfg is not None and "cfg" in inputs:
                    inputs["cfg"] = user_cfg
                    print(f"[ComfyImageDriver]   user override: cfg={user_cfg}")
                if user_steps is not None and "steps" in inputs:
                    inputs["steps"] = user_steps
                    print(f"[ComfyImageDriver]   user override: steps={user_steps}")
            elif ct == "LoraLoaderModelOnly" and "multiple_angles" in str(inputs.get("lora_name", "")).lower():
                if not ref_paths:
                    inputs["strength_model"] = 0.0
                    print("[ComfyImageDriver]   multiangle LoRA neutralized (txt2img — no reference to orbit, compass-overlay bleed prevention)")
            elif ct == "LoraLoaderModelOnly" and "turbo" in str(inputs.get("lora_name", "")).lower():
                effective_steps = user_steps if user_steps is not None else 8
                if effective_steps >= 16:
                    inputs["strength_model"] = 0.0
                    print(f"[ComfyImageDriver]   turbo LoRA neutralized (steps={effective_steps} >= 16 — distilled overshoot avoidance)")
            elif ct == "RandomNoise":
                if "noise_seed" in inputs:
                    inputs["noise_seed"] = actual_seed
                elif "seed" in inputs:
                    inputs["seed"] = actual_seed

            # Denoise for Flux2Scheduler
            elif ct == "Flux2Scheduler":
                if "width" in inputs:
                    inputs["width"] = width
                if "height" in inputs:
                    inputs["height"] = height
                if "denoise" in inputs:
                    dv = inputs["denoise"]
                    if isinstance(dv, str) and ("{denoise}" in dv or "__DENOISE__" in dv):
                        if self._model_id == "qwen_image_edit":
                            inputs["denoise"] = denoise if denoise is not None else 1.0
                        else:
                            inputs["denoise"] = denoise if denoise is not None else (0.55 if ref_paths else 1.0)
                    elif denoise is not None:
                        inputs["denoise"] = denoise

            # Reference image for img2img — collect LoadImage nodes
            elif ct == "LoadImage":
                img_val = str(inputs.get("image", ""))
                is_placeholder = any(ph in img_val for ph in [
                    "{reference_image_path}", "__IMAGE__", "{input_image}",
                    "{input_image2}", "{input_image3}",
                    "{reference_image_1}", "{reference_image_2}",
                    "{reference_image_3}", "{reference_image_4}",
                ])
                if is_placeholder:
                    load_image_nodes.append((node_id, img_val))

            # Depth-of-field node: crop-relative focus + strength flow with crop_rect
            elif ct == "DepthOfFieldPro":
                crop = getattr(self, "_pending_crop_rect", None) or {}
                for key, ph, default in (("focus_x", "{focus_x}", 0.5), ("focus_y", "{focus_y}", 0.5), ("max_blur", "{dof_max_blur}", 0.0)):
                    if isinstance(inputs.get(key), str) and ph in inputs[key]:
                        inputs[key] = float(crop.get(key.replace("focus_", "focus_out_") if key.startswith("focus_") else "dof_max_blur", default))
                # fully disable when strength is zero: bypass cost + any artifacts
                if inputs.get("max_blur") == 0.0:
                    inputs["max_blur"] = 0.0

            # Crop region for punch-in — values arrive via extra_params crop_rect
            elif ct == "ImageCrop":
                crop = getattr(self, "_pending_crop_rect", None)
                for key, ph in (("x", "{crop_x}"), ("y", "{crop_y}"), ("width", "{crop_w}"), ("height", "{crop_h}")):
                    if isinstance(inputs.get(key), str) and ph in inputs[key]:
                        inputs[key] = int(crop[key]) if crop and key in crop else 0 if key in ("x", "y") else 512

            # Resize first image to target aspect ratio — it determines the VAE latent size
            elif ct == "ImageScale" and inputs.get("width") == "{width}":
                inputs["width"] = width // 8 * 8
                inputs["height"] = height // 8 * 8

            # Image scale for Z-Image
            elif ct == "ImageScaleToTotalPixels":
                if "megapixels" in inputs:
                    if user_megapixels is not None:
                        inputs["megapixels"] = user_megapixels
                        print(f"[ComfyImageDriver]   user override: megapixels={user_megapixels}")
                    elif isinstance(inputs["megapixels"], str):
                        inputs["megapixels"] = 1.0

        # Inject reference images into LoadImage nodes
        if ref_paths:
            import re as _re_inj
            for node_id, img_val in load_image_nodes:
                # Generic slot mapping: {input_image}=1, {input_imageN}=N,
                # {reference_image_N}=N — the workflow declares how many slots
                # exist; refs fill them in priority order.
                slot_idx = None
                if "__IMAGE__" in img_val or "{reference_image_path}" in img_val:
                    slot_idx = 0
                else:
                    m = _re_inj.search(r"\{input_image(\d*)\}", img_val)
                    if m is not None:
                        slot_idx = int(m.group(1)) - 1 if m.group(1) else 0
                    else:
                        m = _re_inj.search(r"\{reference_image_(\d+)\}", img_val)
                        if m is not None:
                            slot_idx = int(m.group(1)) - 1
                if slot_idx is not None and len(ref_paths) > slot_idx:
                    wf[node_id]["inputs"]["image"] = ref_paths[slot_idx]

            # When only 1 ref available, disconnect image2/image3 from the
            # TextEncodeQwenImageEditPlus / TextEncodeQwenImage21 nodes so the
            # VL encoder doesn't see the same image 3 times (over-constrains
            # generation). Also remove LoadImage nodes with unresolved
            # placeholders to prevent ComfyUI errors from invalid filenames.
            nodes_to_remove = []
            for nid, node in wf.items():
                if node.get("class_type") in ("TextEncodeQwenImageEdit", "TextEncodeQwenImageEditPlus", "TextEncodeQwenImage21"):
                    inputs = node.get("inputs", {})
                    # Disconnect every reference slot beyond the refs actually
                    # supplied — empty slots would error or worse, duplicate the
                    # same image into multiple vision slots (over-constraining).
                    for _slot in range(2, 17):
                        if len(ref_paths) < _slot:
                            inputs.pop(f"image{_slot}", None)
                            inputs.pop(f"images.image_{_slot}", None)
                elif node.get("class_type") == "LoadImage":
                    img_val = str(node.get("inputs", {}).get("image", ""))
                    # Check if it still has an unresolved placeholder
                    if img_val.startswith("{") and img_val.endswith("}"):
                        nodes_to_remove.append(nid)
            for nid in nodes_to_remove:
                del wf[nid]
            while True:
                node_count = len(wf)
                for nid, node in list(wf.items()):
                    inputs = node.get("inputs", {})
                    if node.get("class_type") == "FluxKontextImageScale":
                        image = inputs.get("image")
                        if isinstance(image, list) and image[0] not in wf:
                            del wf[nid]
                    elif node.get("class_type") == "ImageStitch":
                        for key in ("image1", "image2"):
                            image = inputs.get(key)
                            if isinstance(image, list) and image[0] not in wf:
                                del inputs[key]
                        if "image1" not in inputs:
                            if "image2" in inputs:
                                inputs["image1"] = inputs.pop("image2")
                            else:
                                del wf[nid]
                if len(wf) == node_count:
                    break
        else:
            # No references — strip every reference input so no unresolved
            # placeholders reach ComfyUI.
            for nid, node in wf.items():
                if node.get("class_type") in ("TextEncodeQwenImageEdit", "TextEncodeQwenImageEditPlus", "TextEncodeQwenImage21"):
                    inputs = node.get("inputs", {})
                    for key in list(inputs):
                        if key.startswith("images.image_") or key in ("image2", "image3"):
                            inputs.pop(key, None)
            nodes_to_remove = [
                nid for nid, node in wf.items()
                if node.get("class_type") == "LoadImage"
                and str(node.get("inputs", {}).get("image", "")).startswith("{")
            ]
            for nid in nodes_to_remove:
                del wf[nid]

            # TextEncodeQwenImage21 sizes its latent output from the first
            # reference image (square fallback when there are none). For
            # text-to-image, drop the dead reference chain and feed the
            # sampler a driver-sized latent from EmptyImage + VAEEncode
            # instead. At denoise=1.0 the sampler fully noises the latent,
            # so the encoded blank content is irrelevant — only the shape
            # matters, and the real VAE guarantees the correct format.
            if any(node.get("class_type") == "TextEncodeQwenImage21" for node in wf.values()):
                output_types = ("SaveImage", "PreviewImage")
                while True:
                    consumed = set()
                    for node in wf.values():
                        for v in node.get("inputs", {}).values():
                            if isinstance(v, list) and len(v) == 2 and isinstance(v[0], str):
                                consumed.add(v[0])
                    dead = [nid for nid, node in wf.items()
                            if nid not in consumed and node.get("class_type") not in output_types]
                    if not dead:
                        break
                    for nid in dead:
                        del wf[nid]
                sampler_nids = [nid for nid, node in wf.items() if node.get("class_type") == "KSampler"]
                vae_nids = [nid for nid, node in wf.items() if node.get("class_type") == "VAELoader"]
                if sampler_nids and vae_nids:
                    w32 = max(32, round(width / 32) * 32)
                    h32 = max(32, round(height / 32) * 32)
                    base = max((int(n) for n in wf if str(n).isdigit()), default=0) + 1
                    empty_id, encode_id = str(base), str(base + 1)
                    wf[empty_id] = {
                        "inputs": {"width": w32, "height": h32, "batch_size": 1, "color": 0},
                        "class_type": "EmptyImage",
                        "_meta": {"title": "T2I Canvas"},
                    }
                    wf[encode_id] = {
                        "inputs": {"pixels": [empty_id, 0], "vae": [vae_nids[0], 0]},
                        "class_type": "VAEEncode",
                        "_meta": {"title": "T2I Latent"},
                    }
                    wf[sampler_nids[0]]["inputs"]["latent_image"] = [encode_id, 0]

        return wf

    @property
    def driver_id(self) -> str:
        return self._model_id

    @property
    def driver_name(self) -> str:
        return self._model_name

    @property
    def category(self) -> DriverCategory:
        return DriverCategory.LOCAL

    def _reference_slots(self, workflow: dict) -> set[int]:
        pending = [nid for nid, node in workflow.items() if node.get("class_type") in ("SaveImage", "PreviewImage")]
        reachable = set()
        while pending:
            nid = pending.pop()
            if nid in reachable or nid not in workflow:
                continue
            reachable.add(nid)
            pending.extend(value[0] for value in workflow[nid].get("inputs", {}).values()
                           if isinstance(value, list) and len(value) == 2 and isinstance(value[0], str))
        placeholders = {
            "{input_image}": 0, "{reference_image_path}": 0, "__IMAGE__": 0,
            **{f"{{input_image{i}}}": i - 1 for i in range(2, 17)},
            **{f"{{reference_image_{i + 1}}}": i for i in range(16)},
        }
        return {index for nid in reachable if workflow[nid].get("class_type") == "LoadImage"
                for marker, index in placeholders.items()
                if marker in str(workflow[nid].get("inputs", {}).get("image", ""))}

    @property
    def supported_features(self) -> List[str]:
        features = ["text_to_image"] if self._model_id in ("z_image", "krea2", "flux2", "qwen_image_edit", "qwen_multiangle") else []
        slots = self._reference_slots(self._load_workflow(self._workflow_i2i))
        if slots:
            features.append("image_to_image")
            if len(slots) > 1:
                features.append("multi_reference")
            if self._model_id in ("qwen_image_edit", "qwen_multiangle", "flux2_kontext"):
                features.extend(["multi_angle", "storyboard"])
        return features

    async def _comfyui_reachable(self) -> bool:
        """Cheap pre-flight: a dead ComfyUI must fail fast, not spin for 15 minutes."""
        try:
            async with self._get_session() as session:
                async with session.get(f"{self.comfy_url}/system_stats", timeout=aiohttp.ClientTimeout(total=4)) as resp:
                    return resp.status == 200
        except Exception:
            return False

    async def generate(self, request: ImageGenerationRequest) -> ImageGenerationResponse:
        prune_job_store(self._jobs)
        job_id = str(uuid.uuid4())
        is_img2img = bool(request.reference_image_paths)

        if not await self._comfyui_reachable():
            print(f"[ComfyImageDriver] PRE-FLIGHT FAIL: ComfyUI unreachable at {self.comfy_url}")
            return ImageGenerationResponse(
                job_id=job_id,
                status=GenerationStatus.FAILED,
                error_message="ComfyUI is unreachable — is it running? Start ComfyUI and try again.",
            )

        print(f"[ComfyImageDriver] generate: model={self._model_id}, prompt={request.prompt[:80]}..., refs={request.reference_image_paths}")

        if self._model_id == "qwen_image_edit":
            shot_type = request.extra_params.get("shot_type")
            if shot_type == "establishing":
                workflow_name = "qwen_image_edit_establishing"
            else:
                workflow_name = "qwen_image_edit"
        else:
            workflow_name = self._workflow_i2i if is_img2img else self._workflow_t2i
        workflow = self._load_workflow(workflow_name)

        if not workflow:
            return ImageGenerationResponse(
                job_id=job_id,
                status=GenerationStatus.FAILED,
                error_message=f"Workflow template '{workflow_name}' not found",
            )

        # Resolve and upload each reference image separately (up to 3 for multi-reference workflows)
        uploaded_refs: List[str] = []
        slots = self._reference_slots(workflow)
        # TextEncodeQwenImage21 workflows run text-to-image with zero references
        # (the injection step strips the reference chain and sizes the latent
        # from width/height instead). Other workflows still hard-require refs.
        supports_t2i = any(node.get("class_type") == "TextEncodeQwenImage21" for node in workflow.values())
        if slots and not request.reference_image_paths and not supports_t2i:
            return ImageGenerationResponse(
                job_id=job_id, status=GenerationStatus.FAILED,
                error_message=f"Workflow '{workflow_name}' requires a reference image. "
                              "Add an image or explicitly select a text-to-image model.",
            )
        if any(i not in slots for i in range(len(request.reference_image_paths))):
            return ImageGenerationResponse(
                job_id=job_id, status=GenerationStatus.FAILED,
                error_message=f"Workflow '{workflow_name}' cannot consume {len(request.reference_image_paths)} reference images "
                f"({len(slots)} connected image inputs). Choose a compatible image-edit workflow or reduce the references.",
            )
        try:
            local_paths = []
            for ref_url in request.reference_image_paths:
                local_path = self._resolve_local_path(ref_url)
                if not local_path:
                    raise ValueError(f"Required reference image not found locally: {ref_url}")
                local_paths.append(local_path)
            if local_paths:
                async with self._get_session() as session:
                    for ref_index, local_path in enumerate(local_paths):
                        # References after the first go into the encoder unscaled —
                        # full-resolution sheets multiply the token count (and VRAM
                        # pressure) of every diffusion step. The first reference is
                        # exempt: the workflow already scales it to output dimensions,
                        # so its token cost is fixed regardless of source size.
                        # 640px carries ample identity detail for a character sheet.
                        if ref_index >= 1:
                            local_path = self._downscale_reference(local_path)
                        uploaded_refs.append(await self._upload_to_comfy(session, local_path))
        except (OSError, ValueError, aiohttp.ClientError) as exc:
            return ImageGenerationResponse(job_id=job_id, status=GenerationStatus.FAILED, error_message=str(exc))
        print(f"[ComfyImageDriver]   workflow={workflow_name}, uploaded_refs={uploaded_refs}")

        self._pending_crop_rect = request.extra_params.get("crop_rect")
        wf = self._inject_params(
            workflow,
            prompt=request.prompt,
            negative=request.negative_prompt or "",
            width=request.width,
            height=request.height,
            seed=request.seed,
            denoise=request.denoise_strength,
            reference_image_paths=uploaded_refs if uploaded_refs else None,
            user_cfg=request.extra_params.get("cfg"),
            user_steps=request.extra_params.get("steps"),
            user_megapixels=request.extra_params.get("megapixels"),
        )

        # Inject LoRAs if provided — but never double-apply one already baked
        # into the workflow graph (e.g. the multiple-angles LoRA in qwen_multiangle).
        # Stacking it would double the effective strength.
        loras = request.extra_params.get("loras", [])
        if loras:
            baked = {
                node.get("inputs", {}).get("lora_name")
                for node in wf.values()
                if node.get("class_type") in ("LoraLoader", "LoraLoaderModelOnly")
            }
            skip = [l for l in loras if l.get("name") in baked]
            loras = [l for l in loras if l.get("name") not in baked]
            for skipped in skip:
                print(f"[ComfyImageDriver]   skipping LoRA '{skipped.get('name')}' — already loaded by the workflow")
        if loras:
            wf = inject_loras(wf, loras)

        # Checkpoint override — swap the model file in any loader node
        checkpoint_override = request.extra_params.get("checkpoint_override")
        if checkpoint_override:
            for nid, nd in wf.items():
                if not isinstance(nd, dict):
                    continue
                ct = nd.get("class_type", "")
                if ct in ("CheckpointLoaderSimple", "CheckpointLoader") and "ckpt_name" in nd.get("inputs", {}):
                    old = nd["inputs"]["ckpt_name"]
                    nd["inputs"]["ckpt_name"] = checkpoint_override
                    print(f"[ComfyImageDriver]   checkpoint override: {old} → {checkpoint_override}")
                elif ct in ("UNETLoader", "UnetLoaderGGUF") and "unet_name" in nd.get("inputs", {}):
                    old = nd["inputs"]["unet_name"]
                    nd["inputs"]["unet_name"] = checkpoint_override
                    print(f"[ComfyImageDriver]   unet override: {old} → {checkpoint_override}")

        # Debug: log injected LoadImage values and denoise
        for nid, nd in wf.items():
            if nd.get("class_type") == "LoadImage":
                print(f"[ComfyImageDriver]   LoadImage node {nid}: image={nd['inputs'].get('image')}")
            if nd.get("class_type") == "KSampler":
                print(f"[ComfyImageDriver]   KSampler denoise={nd['inputs'].get('denoise')}, steps={nd['inputs'].get('steps')}, cfg={nd['inputs'].get('cfg')}")

        self._jobs[job_id] = {
            "workflow": wf,
            "status": GenerationStatus.PENDING,
            "prompt_id": None,
            "created_at": time.time(),
            "output_images": [],
        }

        try:
            async with self._get_session() as session:
                async with session.post(
                    f"{self.comfy_url}/prompt",
                    json={"prompt": wf},
                ) as resp:
                    if resp.status != 200:
                        error_text = await resp.text()
                        self._jobs[job_id]["status"] = GenerationStatus.FAILED
                        return ImageGenerationResponse(
                            job_id=job_id,
                            status=GenerationStatus.FAILED,
                            error_message=f"ComfyUI error: {error_text}",
                        )
                    result = await resp.json()
                    prompt_id = result.get("prompt_id")
                    self._jobs[job_id]["prompt_id"] = prompt_id
                    self._jobs[job_id]["status"] = GenerationStatus.PROCESSING
                    self._persist_jobs()
        except Exception as e:
            self._jobs[job_id]["status"] = GenerationStatus.FAILED
            return ImageGenerationResponse(
                job_id=job_id,
                status=GenerationStatus.FAILED,
                error_message=f"Failed to connect to ComfyUI: {str(e)}",
            )

        return ImageGenerationResponse(
            job_id=job_id,
            status=GenerationStatus.PROCESSING,
            metadata={
                "prompt_id": prompt_id, "workflow": workflow_name,
                "workflow_hash": hashlib.sha256(json.dumps(wf, sort_keys=True).encode()).hexdigest(),
                "samplers": [{key: node["inputs"][key] for key in ("seed", "steps", "cfg", "denoise", "sampler_name", "scheduler")
                              if key in node["inputs"]} for node in wf.values() if node.get("class_type") == "KSampler"],
                "canvas": [{key: node["inputs"][key] for key in ("width", "height")}
                           for node in wf.values() if node.get("class_type") == "ImageScale"
                           and all(isinstance(node.get("inputs", {}).get(key), int) for key in ("width", "height"))],
                "loras": [node["inputs"] for node in wf.values() if node.get("class_type") in ("LoraLoader", "LoraLoaderModelOnly")],
            },
        )

    ASSET_SHEET_PROMPTS = {
        "character": (
            "full body character turnaround sheet, front view, side view, back view, "
            "three-quarter view, face close-up portrait, multiple views of the same character, "
            "consistent design, pure white background, isolated on white, no background, "
            "clean design sheet, professional character reference"
        ),
        "prop": (
            "prop design sheet, multiple angles, front view, side view, top view, "
            "detail close-ups, different orientations, pure white background, isolated on white, "
            "no background, clean design sheet, professional prop reference"
        ),
        "vehicle": (
            "vehicle design sheet, multiple angles, front view, side view, rear view, "
            "three-quarter view, pure white background, isolated on white, no background, "
            "clean design sheet, professional vehicle reference"
        ),
        "location": (
            "location design sheet, wide establishing shot, different camera angles, "
            "aerial view, ground level view, clean design sheet, professional location reference"
        ),
    }

    async def generate_asset_sheet(
        self,
        asset_image_path: str,
        asset_type: str,
        prompt: str,
        negative_prompt: str = "",
        seed: Optional[int] = None,
    ) -> ImageGenerationResponse:
        """Generate a multi-view design sheet from an existing asset image."""
        job_id = str(uuid.uuid4())
        workflow = self._load_workflow("character_sheet")

        if not workflow:
            return ImageGenerationResponse(
                job_id=job_id,
                status=GenerationStatus.FAILED,
                error_message="Workflow template 'character_sheet' not found",
            )

        sheet_prompt = prompt or self.ASSET_SHEET_PROMPTS.get(
            asset_type, self.ASSET_SHEET_PROMPTS["character"]
        )
        sheet_negative = negative_prompt or (
            "deformed, blurry, low quality, distorted, watermark, text, "
            "background, scenery, environment, landscape, gradient background, "
            "colored background, shadow on background"
        )

        # Resolve the asset image to a local path
        local_path = self._resolve_local_path(asset_image_path)
        if not local_path:
            return ImageGenerationResponse(
                job_id=job_id,
                status=GenerationStatus.FAILED,
                error_message=f"Asset image not found: {asset_image_path}",
            )

        try:
            async with self._get_session() as session:
                # Upload image to ComfyUI so LoadImage can access it
                comfy_filename = await self._upload_to_comfy(session, local_path)

                wf = self._inject_params(
                    workflow,
                    prompt=sheet_prompt,
                    negative=sheet_negative,
                    width=1024,
                    height=1024,
                    seed=seed,
                    reference_image_paths=[comfy_filename],
                )

                self._jobs[job_id] = {
                    "workflow": wf,
                    "status": GenerationStatus.PENDING,
                    "prompt_id": None,
                    "created_at": time.time(),
                    "output_images": [],
                }

                async with session.post(
                    f"{self.comfy_url}/prompt",
                    json={"prompt": wf},
                ) as resp:
                    if resp.status != 200:
                        error_text = await resp.text()
                        self._jobs[job_id]["status"] = GenerationStatus.FAILED
                        return ImageGenerationResponse(
                            job_id=job_id,
                            status=GenerationStatus.FAILED,
                            error_message=f"ComfyUI error: {error_text}",
                        )
                    result = await resp.json()
                    prompt_id = result.get("prompt_id")
                    self._jobs[job_id]["prompt_id"] = prompt_id
                    self._jobs[job_id]["status"] = GenerationStatus.PROCESSING
        except Exception as e:
            self._jobs[job_id]["status"] = GenerationStatus.FAILED
            return ImageGenerationResponse(
                job_id=job_id,
                status=GenerationStatus.FAILED,
                error_message=f"Failed to connect to ComfyUI: {str(e)}",
            )

        return ImageGenerationResponse(
            job_id=job_id,
            status=GenerationStatus.PROCESSING,
            metadata={"prompt_id": prompt_id, "workflow": "character_sheet"},
        )

    # Camera-control grammar for the Multiple-Angles LoRA chained into the
    # character_turnaround_view workflow. The trigger must lead each prompt;
    # identity constraints follow. close-up attaches directly to the
    # elevation term per the grammar (<mva> {azimuth}, {elevation}[ close-up]).
    # Verified empirically: the bare grammar alone does not rotate real-photo
    # characters off their reference pose — the explicit natural-language
    # reinforcement after the description is what actually moves the camera
    # (measured via VL angle estimates: front ~0, 3/4 ~30, side ~90, back ~175).
    _TA_FRAME = "full body standing pose, head to toe visible, same outfit and art style, pure white background"
    TURNAROUND_VIEWS = [
        ("front", "<mva> front view, eye-level shot of the same character as the reference image, {desc}. The person faces the camera directly in a full frontal pose. " + _TA_FRAME),
        ("side", "<mva> left side view, eye-level shot of the same character as the reference image, {desc}. The person is seen exactly from their left side in perfect profile, facing toward the left edge of the frame, only the left half of their face visible. " + _TA_FRAME),
        ("back", "<mva> back view, eye-level shot of the same character as the reference image, {desc}. The person is seen directly from behind, back of the head and back fully visible, face completely hidden. " + _TA_FRAME),
        ("three_quarter", "<mva> front-right view, eye-level shot of the same character as the reference image, {desc}. The person is clearly turned away from the camera at a forty-five degree angle, their nose pointing toward the right edge of the frame, one ear partially visible, strongly asymmetric three-quarter pose. " + _TA_FRAME),
        ("face_closeup", "<mva> front view, eye-level shot close-up of the same character as the reference image, {desc}. The person faces the camera directly, face and shoulders only, detailed facial features, neutral expression. same art style, pure white background"),
    ]

    async def generate_turnaround_sheet(
        self,
        asset_image_path: str,
        character_description: str = "",
        prompt: str = "",
        negative_prompt: str = "",
        seed: Optional[int] = None,
        asset_name: str = "",
    ) -> ImageGenerationResponse:
        """Generate a 4-view turnaround sheet by submitting 4 separate view generations and compositing them."""
        job_id = str(uuid.uuid4())
        workflow = self._load_workflow("character_turnaround_view")

        if not workflow:
            return ImageGenerationResponse(
                job_id=job_id,
                status=GenerationStatus.FAILED,
                error_message="Workflow template 'character_turnaround_view' not found",
            )

        actual_seed = seed if seed is not None else int(time.time()) % (2**32)
        desc = character_description or "the character"
        sheet_negative = negative_prompt or "deformed, blurry, low quality, distorted, watermark, text, inconsistent design, inconsistent clothing, inconsistent hair, different character, cropped body, partial body, cut off, background, scenery, environment, landscape, gradient background, colored background, shadow on background"

        local_path = self._resolve_local_path(asset_image_path)
        if not local_path:
            return ImageGenerationResponse(
                job_id=job_id,
                status=GenerationStatus.FAILED,
                error_message=f"Asset image not found: {asset_image_path}",
            )

        child_prompt_ids: List[str] = []
        view_labels: List[str] = []

        try:
            async with self._get_session() as session:
                comfy_filename = await self._upload_to_comfy(session, local_path)

                for view_name, view_prompt_template in self.TURNAROUND_VIEWS:
                    view_prompt = view_prompt_template.format(desc=desc)
                    if prompt:
                        view_prompt = f"{prompt}. {view_prompt}"

                    wf = self._inject_params(
                        workflow,
                        prompt=view_prompt,
                        negative=sheet_negative,
                        width=1024,
                        height=1024,
                        seed=actual_seed,
                        reference_image_paths=[comfy_filename],
                    )

                    async with session.post(
                        f"{self.comfy_url}/prompt",
                        json={"prompt": wf},
                    ) as resp:
                        if resp.status != 200:
                            error_text = await resp.text()
                            return ImageGenerationResponse(
                                job_id=job_id,
                                status=GenerationStatus.FAILED,
                                error_message=f"ComfyUI error submitting {view_name} view: {error_text}",
                            )
                        result = await resp.json()
                        pid = result.get("prompt_id")
                        child_prompt_ids.append(pid)
                        view_labels.append(view_name)
                        print(f"[ComfyImageDriver] turnaround view '{view_name}' submitted as prompt_id={pid}")
        except Exception as e:
            return ImageGenerationResponse(
                job_id=job_id,
                status=GenerationStatus.FAILED,
                error_message=f"Failed to connect to ComfyUI: {str(e)}",
            )

        self._jobs[job_id] = {
            "type": "turnaround",
            "status": GenerationStatus.PROCESSING,
            "child_prompt_ids": child_prompt_ids,
            "view_labels": view_labels,
            "child_results": {pid: None for pid in child_prompt_ids},
            "created_at": time.time(),
            "output_images": [],
            "view_images": [],
            "seed": actual_seed,
            "asset_name": asset_name,
        }

        return ImageGenerationResponse(
            job_id=job_id,
            status=GenerationStatus.PROCESSING,
            metadata={
                "workflow": "character_turnaround_view",
                "views": view_labels,
                "seed": actual_seed,
                "child_count": len(child_prompt_ids),
            },
        )

    def _composite_turnaround_views(self, image_paths: List[str], labels: List[str], title: str = "") -> str:
        """Composite individual view images into a clean studio-style sheet.

        Light background, views in a single horizontal strip with small
        captions underneath, asset name as the title — the generations
        already have white backgrounds, so they blend seamlessly.
        """
        images = [PILImage.open(p).convert("RGB") for p in image_paths]
        n = len(images)

        view = 880          # square cell per view
        gap = 56            # space between views
        margin = 64         # outer margin
        title_h = 150        # title band
        caption_h = 80       # caption band under each view

        total_w = margin * 2 + n * view + (n - 1) * gap
        total_h = margin + title_h + view + caption_h + margin

        # Warm near-white, like a printed design sheet
        canvas = PILImage.new("RGB", (total_w, total_h), (247, 247, 245))

        from PIL import ImageDraw, ImageFont
        draw = ImageDraw.Draw(canvas)

        try:
            title_font = ImageFont.truetype("arialbd.ttf", 58)
            caption_font = ImageFont.truetype("arial.ttf", 30)
        except Exception:
            try:
                title_font = ImageFont.truetype("arial.ttf", 58)
                caption_font = ImageFont.truetype("arial.ttf", 30)
            except Exception:
                title_font = ImageFont.load_default()
                caption_font = ImageFont.load_default()

        # Title — asset name, letter-spaced caps, with a hairline rule below
        title_text = (title.upper() if title else "CHARACTER TURNAROUND SHEET")
        title_bbox = draw.textbbox((0, 0), title_text, font=title_font)
        title_w = title_bbox[2] - title_bbox[0]
        draw.text(((total_w - title_w) // 2, margin), title_text, fill=(27, 29, 28), font=title_font)
        rule_y = margin + title_h - 46
        draw.line([(margin, rule_y), (total_w - margin, rule_y)], fill=(210, 210, 208), width=2)

        # Views in one horizontal strip
        for i, (img, label) in enumerate(zip(images, labels)):
            x = margin + i * (view + gap)
            y = margin + title_h
            img_resized = img.resize((view, view), PILImage.LANCZOS)
            canvas.paste(img_resized, (x, y))

            # Small caption centered under each view
            caption = label.replace("_", " ").upper()
            cap_bbox = draw.textbbox((0, 0), caption, font=caption_font)
            cap_w = cap_bbox[2] - cap_bbox[0]
            draw.text(
                (x + (view - cap_w) // 2, y + view + 18),
                caption,
                fill=(130, 130, 128),
                font=caption_font,
            )

        vault_dir = Path(__file__).parent.parent.parent / "assets" / "generated"
        vault_dir.mkdir(parents=True, exist_ok=True)
        out_path = str(vault_dir / f"turnaround_composite_{int(time.time())}.png")
        canvas.save(out_path)
        print(f"[ComfyImageDriver] composited {n} views into {out_path} ({total_w}x{total_h})")
        return out_path

    async def check_status(self, job_id: str) -> ImageGenerationResponse:
        try:
            return await self._check_status_impl(job_id)
        finally:
            self._persist_jobs()

    async def _check_status_impl(self, job_id: str) -> ImageGenerationResponse:
        prune_job_store(self._jobs)
        job = self._jobs.get(job_id)
        if not job:
            return ImageGenerationResponse(
                job_id=job_id,
                status=GenerationStatus.FAILED,
                error_message="Job not found",
            )

        if job["status"] in (GenerationStatus.COMPLETED, GenerationStatus.FAILED):
            self._persist_jobs()
            return ImageGenerationResponse(
                job_id=job_id,
                status=job["status"],
                image_urls=job.get("output_images", []),
                image_paths=job.get("output_images", []),
                error_message=job.get("error_message"),
            )

        # --- Turnaround multi-job handling ---
        if job.get("type") == "turnaround":
            child_prompt_ids = job["child_prompt_ids"]
            child_results = job["child_results"]
            view_labels = job["view_labels"]
            job_created_at = job.get("created_at", time.time())

            try:
                async with self._get_session() as session:
                    for pid in child_prompt_ids:
                        if child_results[pid] is not None:
                            continue
                        async with session.get(
                            f"{self.comfy_url}/history/{pid}"
                        ) as resp:
                            if resp.status == 200:
                                history = await resp.json()
                                if pid in history:
                                    outputs = history[pid].get("outputs", {})
                                    found_image = False
                                    for node_id, node_output in outputs.items():
                                        if "images" in node_output:
                                            for img in node_output["images"]:
                                                filename = img["filename"]
                                                subfolder = img.get("subfolder", "")
                                                img_type = img.get("type", "output")
                                                view_url = f"{self.comfy_url}/view?filename={filename}&subfolder={subfolder}&type={img_type}"
                                                vault_dir = Path(__file__).parent.parent.parent / "assets" / "generated"
                                                vault_dir.mkdir(parents=True, exist_ok=True)
                                                local_filename = f"{job_id}_{pid}_{filename}"
                                                local_path = vault_dir / local_filename
                                                async with session.get(view_url) as img_resp:
                                                    if img_resp.status == 200:
                                                        img_data = await img_resp.read()
                                                        await asyncio.to_thread(local_path.write_bytes, img_data)
                                                        backend_url = f"/assets/generated/{local_filename}"
                                                        child_results[pid] = str(local_path)
                                                        job["view_images"].append(backend_url)
                                                        found_image = True
                                                        print(f"[ComfyImageDriver] turnaround view completed: pid={pid}")
                                    # Prompt is in history but produced no images = failed
                                    if not found_image:
                                        status_info = history[pid].get("status", {})
                                        status_str = status_info.get("status_str", "")
                                        if status_str == "error" or status_info.get("completed"):
                                            print(f"[ComfyImageDriver] turnaround view FAILED: pid={pid}, status={status_str}")
                                            child_results[pid] = "FAILED"
                    
                    # Check for timeout (30 minutes — 5 views at 2-5 min each, sequential)
                    elapsed = time.time() - job_created_at
                    if elapsed > 1800:
                        for pid in child_prompt_ids:
                            if child_results[pid] is None:
                                print(f"[ComfyImageDriver] turnaround view TIMEOUT: pid={pid}")
                                child_results[pid] = "FAILED"

                    # Collect successful results
                    successful_pids = [pid for pid in child_prompt_ids if child_results[pid] not in (None, "FAILED")]
                    failed_count = sum(1 for v in child_results.values() if v == "FAILED")
                    pending_count = sum(1 for v in child_results.values() if v is None)
                    completed_count = len(successful_pids)
                    print(f"[ComfyImageDriver] turnaround status: {completed_count} done, {pending_count} pending, {failed_count} failed")

                    if completed_count > 0 and (completed_count + failed_count == len(child_prompt_ids)):
                        # All views done (some may have failed) — composite the successful ones
                        local_image_paths = [child_results[pid] for pid in child_prompt_ids if child_results[pid] not in (None, "FAILED")]
                        successful_labels = [view_labels[i] for i, pid in enumerate(child_prompt_ids) if child_results[pid] not in (None, "FAILED")]
                        # PIL compositing is CPU-bound — run off the event loop
                        composite_path = await asyncio.to_thread(
                            self._composite_turnaround_views, local_image_paths, successful_labels, job.get("asset_name", "")
                        )
                        composite_filename = Path(composite_path).name
                        composite_url = f"/assets/generated/{composite_filename}"
                        job["status"] = GenerationStatus.COMPLETED
                        job["output_images"] = [composite_url]
                        result_status = GenerationStatus.COMPLETED
                        error_msg = f"{failed_count} view(s) failed" if failed_count > 0 else None
                        return ImageGenerationResponse(
                            job_id=job_id,
                            status=result_status,
                            image_urls=[composite_url],
                            image_paths=[composite_url],
                            metadata={"views": successful_labels, "completed_views": completed_count, "total_views": len(child_prompt_ids), "failed_views": failed_count},
                            error_message=error_msg,
                        )
                    elif pending_count == 0:
                        job["status"] = GenerationStatus.FAILED
                        job["error_message"] = "All turnaround views failed or timed out. No sheet was generated."
                        return ImageGenerationResponse(
                            job_id=job_id, status=GenerationStatus.FAILED,
                            error_message=job["error_message"],
                            metadata={"completed_views": 0, "total_views": len(child_prompt_ids), "failed_views": failed_count},
                        )
                    else:
                        return ImageGenerationResponse(
                            job_id=job_id,
                            status=GenerationStatus.PROCESSING,
                            metadata={
                                "views": view_labels,
                                "completed_views": completed_count,
                                "total_views": len(child_prompt_ids),
                                "failed_views": failed_count,
                                # Finished view previews, in completion order —
                                # the UI shows these while the rest render.
                                "view_images": list(job.get("view_images", [])),
                            },
                        )
            except Exception as e:
                job["status"] = GenerationStatus.FAILED
                job["error_message"] = str(e)
                return ImageGenerationResponse(
                    job_id=job_id,
                    status=GenerationStatus.FAILED,
                    error_message=str(e),
                )

        # --- Single-job handling (existing) ---
        prompt_id = job.get("prompt_id")
        if not prompt_id:
            return ImageGenerationResponse(
                job_id=job_id,
                status=GenerationStatus.PENDING,
            )

        try:
            async with self._get_session() as session:
                async with session.get(
                    f"{self.comfy_url}/history/{prompt_id}"
                ) as resp:
                    if resp.status == 200:
                        history = await resp.json()
                        if prompt_id in history:
                            record = history[prompt_id]
                            execution_status = record.get("status", {})
                            if execution_status.get("status_str") == "error":
                                messages = execution_status.get("messages", [])
                                failure = next((data for event, data in reversed(messages)
                                                if event in ("execution_error", "execution_interrupted")), {})
                                job["status"] = GenerationStatus.FAILED
                                job["error_message"] = failure.get("exception_message") or "ComfyUI generation failed or was interrupted"
                                return ImageGenerationResponse(job_id=job_id, status=GenerationStatus.FAILED,
                                                               error_message=job["error_message"])
                            outputs = record.get("outputs", {})
                            image_paths = []
                            for node_id, node_output in outputs.items():
                                if "images" in node_output:
                                    for img in node_output["images"]:
                                        filename = img["filename"]
                                        subfolder = img.get("subfolder", "")
                                        img_type = img.get("type", "output")

                                        # Download from ComfyUI and save to Vault
                                        view_url = f"{self.comfy_url}/view?filename={filename}&subfolder={subfolder}&type={img_type}"
                                        vault_dir = Path(__file__).parent.parent.parent / "assets" / "generated"
                                        vault_dir.mkdir(parents=True, exist_ok=True)
                                        local_filename = f"{job_id}_{filename}"
                                        local_path = vault_dir / local_filename

                                        async with session.get(view_url) as img_resp:
                                            if img_resp.status == 200:
                                                img_data = await img_resp.read()
                                                await asyncio.to_thread(local_path.write_bytes, img_data)
                                                # Return backend-served URL
                                                backend_url = f"/assets/generated/{local_filename}"
                                                image_paths.append(backend_url)
                                            else:
                                                # Fallback to direct ComfyUI URL
                                                image_paths.append(view_url)
                            if image_paths:
                                job["status"] = GenerationStatus.COMPLETED
                                job["output_images"] = image_paths
                                return ImageGenerationResponse(
                                    job_id=job_id,
                                    status=GenerationStatus.COMPLETED,
                                    image_urls=image_paths,
                                    image_paths=image_paths,
                                )
                            if execution_status.get("completed"):
                                job["status"] = GenerationStatus.FAILED
                                job["error_message"] = "ComfyUI completed without producing an image"
                                return ImageGenerationResponse(job_id=job_id, status=GenerationStatus.FAILED,
                                                               error_message=job["error_message"])
                    else:
                        resp.raise_for_status()
        except Exception as e:
            job["status"] = GenerationStatus.FAILED
            job["error_message"] = str(e)
            return ImageGenerationResponse(
                job_id=job_id,
                status=GenerationStatus.FAILED,
                error_message=str(e),
            )

        return ImageGenerationResponse(
            job_id=job_id,
            status=GenerationStatus.PROCESSING,
        )

    async def analyze_character(self, image_path: str) -> ImageGenerationResponse:
        """Analyze a character image using Qwen2.5-VL and return a text description.

        Submits a ComfyUI workflow with a Qwen2_5_VLChat node that generates
        a detailed character description from the image.
        """
        job_id = str(uuid.uuid4())
        workflow = self._load_workflow("qwen_vl_caption")

        if not workflow:
            return ImageGenerationResponse(
                job_id=job_id,
                status=GenerationStatus.FAILED,
                error_message="Workflow template 'qwen_vl_caption' not found. Requires ComfyUI-Qwen2-VL custom node.",
            )

        local_path = self._resolve_local_path(image_path)
        if not local_path:
            return ImageGenerationResponse(
                job_id=job_id,
                status=GenerationStatus.FAILED,
                error_message=f"Image not found: {image_path}",
            )

        # Use job_id as filename prefix for SaveStringKJ so we can find the output file
        filename_prefix = f"qwen_vl_{job_id[:8]}"

        self._jobs[job_id] = {
            "type": "vl_caption",
            "workflow": None,
            "status": GenerationStatus.PENDING,
            "prompt_id": None,
            "created_at": time.time(),
            "output_text": None,
            "filename_prefix": filename_prefix,
        }

        try:
            async with self._get_session() as session:
                comfy_filename = await self._upload_to_comfy(session, local_path)

                # Inject the image into the LoadImage node and filename_prefix into SaveStringKJ
                wf = json.loads(json.dumps(workflow))
                for node_id, node in wf.items():
                    if node.get("class_type") == "LoadImage":
                        img_val = str(node["inputs"].get("image", ""))
                        if any(ph in img_val for ph in ["{input_image}", "__IMAGE__", "{reference_image_path}"]):
                            wf[node_id]["inputs"]["image"] = comfy_filename
                    if node.get("class_type") == "SaveStringKJ":
                        fp = str(node["inputs"].get("filename_prefix", ""))
                        if "{filename_prefix}" in fp:
                            wf[node_id]["inputs"]["filename_prefix"] = filename_prefix

                self._jobs[job_id]["workflow"] = wf

                async with session.post(
                    f"{self.comfy_url}/prompt",
                    json={"prompt": wf},
                ) as resp:
                    if resp.status != 200:
                        error_text = await resp.text()
                        self._jobs[job_id]["status"] = GenerationStatus.FAILED
                        return ImageGenerationResponse(
                            job_id=job_id,
                            status=GenerationStatus.FAILED,
                            error_message=f"ComfyUI error: {error_text}. Ensure ComfyUI-QwenVL custom node is installed.",
                        )
                    result = await resp.json()
                    prompt_id = result.get("prompt_id")
                    self._jobs[job_id]["prompt_id"] = prompt_id
                    self._jobs[job_id]["status"] = GenerationStatus.PROCESSING
        except Exception as e:
            self._jobs[job_id]["status"] = GenerationStatus.FAILED
            return ImageGenerationResponse(
                job_id=job_id,
                status=GenerationStatus.FAILED,
                error_message=f"Failed to connect to ComfyUI: {str(e)}",
            )

        return ImageGenerationResponse(
            job_id=job_id,
            status=GenerationStatus.PROCESSING,
            metadata={"prompt_id": prompt_id, "workflow": "qwen_vl_caption"},
        )

    async def check_analysis_status(self, job_id: str) -> ImageGenerationResponse:
        """Check status of a VLM captioning job. Returns text in metadata.description when complete."""
        prune_job_store(self._jobs)
        job = self._jobs.get(job_id)
        if not job:
            return ImageGenerationResponse(
                job_id=job_id,
                status=GenerationStatus.FAILED,
                error_message="Job not found",
            )

        if job["status"] in (GenerationStatus.COMPLETED, GenerationStatus.FAILED):
            return ImageGenerationResponse(
                job_id=job_id,
                status=job["status"],
                error_message=job.get("error_message"),
                metadata={"description": job.get("output_text", "")},
            )

        prompt_id = job.get("prompt_id")
        if not prompt_id:
            return ImageGenerationResponse(
                job_id=job_id,
                status=GenerationStatus.PENDING,
            )

        filename_prefix = job.get("filename_prefix", "")

        try:
            async with self._get_session() as session:
                async with session.get(
                    f"{self.comfy_url}/history/{prompt_id}"
                ) as resp:
                    if resp.status == 200:
                        history = await resp.json()
                        if prompt_id in history:
                            status_info = history[prompt_id].get("status", {})
                            completed = status_info.get("completed", False)
                            status_str = status_info.get("status_str", "")

                            if completed and status_str == "success":
                                # SaveStringKJ writes to a file; find it in the output dir
                                text_content = self._read_saved_string(filename_prefix)
                                if text_content:
                                    job["output_text"] = text_content
                                    job["status"] = GenerationStatus.COMPLETED
                                    return ImageGenerationResponse(
                                        job_id=job_id,
                                        status=GenerationStatus.COMPLETED,
                                        metadata={"description": text_content},
                                    )
                                else:
                                    # File not found yet — maybe still being written
                                    pass
                            elif status_str == "error":
                                job["status"] = GenerationStatus.FAILED
                                job["error_message"] = "ComfyUI execution error"
                                return ImageGenerationResponse(
                                    job_id=job_id,
                                    status=GenerationStatus.FAILED,
                                    error_message="ComfyUI execution error",
                                )
        except Exception as e:
            job["status"] = GenerationStatus.FAILED
            job["error_message"] = str(e)
            return ImageGenerationResponse(
                job_id=job_id,
                status=GenerationStatus.FAILED,
                error_message=str(e),
            )

        return ImageGenerationResponse(
            job_id=job_id,
            status=GenerationStatus.PROCESSING,
        )

    def _read_saved_string(self, filename_prefix: str) -> Optional[str]:
        """Find and read a text file saved by SaveStringKJ in the ComfyUI output directory."""
        output_dir = self.output_dir or os.getenv("COMFY_OUTPUT_DIR", "")
        if not output_dir:
            # Try to find ComfyUI output relative to common locations
            candidates = [
                Path("D:/AI_Master/ComfyUI-Easy-Install/ComfyUI-Easy-Install/ComfyUI/output"),
                Path("./ComfyUI/output"),
                Path("../ComfyUI/output"),
            ]
            for c in candidates:
                if c.exists():
                    output_dir = str(c)
                    break
        if not output_dir or not Path(output_dir).exists():
            return None

        # SaveStringKJ names files as: {prefix}_{counter:05}_.txt
        for p in Path(output_dir).glob(f"{filename_prefix}_*.txt"):
            try:
                with open(p, "r", encoding="utf-8") as f:
                    return f.read().strip()
            except Exception:
                continue
        return None

    def get_info(self) -> DriverInfo:
        workflow = self._load_workflow(self._workflow_i2i)
        reference_count = len(self._reference_slots(workflow))
        return DriverInfo(
            driver_id=self.driver_id,
            display_name=self.driver_name,
            category=self.category,
            supported_features=self.supported_features,
            requires_api_key=False,
            max_reference_images=reference_count,
            max_reference_videos=0,
            max_reference_audio=0,
            max_total_references=reference_count,
            supports_loras=True,
            supports_megapixels=any(node.get("class_type") == "ImageScaleToTotalPixels" for node in workflow.values()),
        )
