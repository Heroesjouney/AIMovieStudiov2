"""
Camera Schema - 3D camera parameters for art direction.

Defines camera position, rotation, FOV, and movement presets
used by the 3D Camera Director for multi-angle generation.
"""

from enum import Enum
from typing import Optional, List, Dict, Any
from pydantic import BaseModel, Field


class CameraAnglePreset(str, Enum):
    """Quick angle presets for multi-angle generation."""
    FRONT = "front"
    THREE_QUARTER_LEFT = "three_quarter_left"
    THREE_QUARTER_RIGHT = "three_quarter_right"
    SIDE_LEFT = "side_left"
    SIDE_RIGHT = "side_right"
    OVERHEAD = "overhead"
    LOW_ANGLE = "low_angle"
    HIGH_ANGLE = "high_angle"
    BACK = "back"
    BACK_LEFT = "back_left"
    BACK_RIGHT = "back_right"
    DUTCH_TILT = "dutch_tilt"
    CLOSE_UP = "close_up"
    WIDE_SHOT = "wide_shot"
    MEDIUM_SHOT = "medium_shot"


# Qwen Image 2.1 Multiple-Angles LoRA prompt format: <mva> {azimuth}, {elevation}[ close-up]
# Used with akhaliq/Qwen-Image-2.1-Multiple-Angles-LoRA (v2) chained into the
# qwen_multiangle workflow. The grammar has no low-angle or wide-shot labels;
# those are reinforced with natural-language hints where needed.
QWEN_MULTIANGLE_PROMPTS = {
    CameraAnglePreset.FRONT: "<mva> front view, eye-level shot",
    CameraAnglePreset.THREE_QUARTER_LEFT: "<mva> front-left quarter view, eye-level shot (subject clearly turned away from the camera at a three-quarter angle, asymmetric view)",
    CameraAnglePreset.THREE_QUARTER_RIGHT: "<mva> front-right quarter view, eye-level shot (subject clearly turned away from the camera at a three-quarter angle, asymmetric view)",
    CameraAnglePreset.SIDE_LEFT: "<mva> left side view, eye-level shot (subject seen in clear side profile from the left, facing sideways)",
    CameraAnglePreset.SIDE_RIGHT: "<mva> right side view, eye-level shot (subject seen in clear side profile from the right, facing sideways)",
    CameraAnglePreset.OVERHEAD: "<mva> front view, top-down shot",
    CameraAnglePreset.LOW_ANGLE: "<mva> front view, eye-level shot (camera tilted upward, dramatic low perspective)",
    CameraAnglePreset.HIGH_ANGLE: "<mva> front view, high-angle shot",
    CameraAnglePreset.BACK: "<mva> back view, eye-level shot (subject seen directly from behind, face hidden)",
    CameraAnglePreset.BACK_LEFT: "<mva> back-left quarter view, eye-level shot (subject largely turned away from the camera)",
    CameraAnglePreset.BACK_RIGHT: "<mva> back-right quarter view, eye-level shot (subject largely turned away from the camera)",
    CameraAnglePreset.DUTCH_TILT: "<mva> front-right quarter view, eye-level shot close-up",
    CameraAnglePreset.CLOSE_UP: "<mva> front view, eye-level shot close-up",
    CameraAnglePreset.WIDE_SHOT: "<mva> front view, eye-level shot (wide framing, subject small in frame)",
    CameraAnglePreset.MEDIUM_SHOT: "<mva> front view, eye-level shot",
}


class CameraMovementPreset(str, Enum):
    """Camera movement presets for video generation."""
    STATIC = "static"
    DOLLY_IN = "dolly_in"
    DOLLY_OUT = "dolly_out"
    PAN_LEFT = "pan_left"
    PAN_RIGHT = "pan_right"
    TILT_UP = "tilt_up"
    TILT_DOWN = "tilt_down"
    CRANE_UP = "crane_up"
    CRANE_DOWN = "crane_down"
    ORBIT_LEFT = "orbit_left"
    ORBIT_RIGHT = "orbit_right"
    HANDHELD = "handheld"
    ZOOM_IN = "zoom_in"
    ZOOM_OUT = "zoom_out"
    DOLLY_ZOOM = "dolly_zoom"
    TRUCK_LEFT = "truck_left"
    TRUCK_RIGHT = "truck_right"
    PEDESTAL_UP = "pedestal_up"
    PEDESTAL_DOWN = "pedestal_down"
    ARC_LEFT = "arc_left"
    ARC_RIGHT = "arc_right"
    SHAKE = "shake"
    ROLL = "roll"


class CameraParams(BaseModel):
    """3D camera parameters for a single viewpoint."""
    position_x: float = Field(default=0.0, description="Camera X position")
    position_y: float = Field(default=0.0, description="Camera Y position (height)")
    position_z: float = Field(default=5.0, description="Camera Z position (distance from subject)")
    rotation_x: float = Field(default=0.0, description="Tilt (pitch) in degrees")
    rotation_y: float = Field(default=0.0, description="Pan (yaw) in degrees")
    rotation_z: float = Field(default=0.0, description="Roll in degrees")
    fov: float = Field(default=50.0, ge=10.0, le=170.0, description="Field of view in degrees")
    focal_length: Optional[float] = Field(default=None, description="Focal length in mm (alternative to FOV)")


class CameraMovement(BaseModel):
    """Camera movement definition for video generation."""
    preset: CameraMovementPreset = CameraMovementPreset.STATIC
    start_params: CameraParams = Field(default_factory=CameraParams)
    end_params: Optional[CameraParams] = None
    duration_seconds: float = Field(default=5.0, ge=0.5, le=30.0)
    intensity: float = Field(default=1.0, ge=0.1, le=3.0, description="Movement intensity multiplier")
    amplitude: Optional[str] = Field(default=None, description="small | medium | large")
    speed: Optional[str] = Field(default=None, description="slow | normal | fast")


class MultiAngleRequest(BaseModel):
    """Request to generate multiple camera angles from a reference frame."""
    source_image_path: str
    angles: List[CameraAnglePreset] = Field(
        default_factory=lambda: [
            CameraAnglePreset.THREE_QUARTER_LEFT,
            CameraAnglePreset.THREE_QUARTER_RIGHT,
            CameraAnglePreset.SIDE_LEFT,
            CameraAnglePreset.OVERHEAD,
        ]
    )
    model_id: str = Field(default="qwen_multiangle")
    method: str = Field(default="qwen_multiangle", description="qwen_multiangle or 3d_camera")
    base_prompt: Optional[str] = Field(default=None, description="Base prompt to prepend to angle prompts")
    depth_model: str = Field(default="depth_anything")
    width: int = Field(default=1024)
    height: int = Field(default=1024)
    seed: Optional[int] = None
    reference_image_paths: List[str] = Field(default_factory=list, description="Additional reference images (character, location)")
    extra_params: Dict[str, Any] = Field(default_factory=dict, description="Model-specific extra params (e.g. loras)")


class CameraDirectionResponse(BaseModel):
    """Response containing generated camera angle images."""
    job_id: str
    status: str
    angle_images: List[dict] = Field(default_factory=list)
    error_message: Optional[str] = None


def angles_to_mva_prompt(horizontal_angle: float, vertical_angle: float, zoom: float) -> str:
    """Convert camera angles to the <mva> prompt format expected by the
    Qwen-Image-2.1 Multiple-Angles LoRA (akhaliq v2).

    Single source of truth for angle-to-text mapping. Used by both
    routes_shots.py (shot generation) and routes_generate.py (multi-angle).
    Grammar: <mva> {azimuth}, {elevation}[ close-up] — 12 azimuths at 30°
    steps, 4 elevations (eye-level/elevated/high-angle/top-down). The grammar
    has no low-angle or wide-shot labels, so those are reinforced with
    natural-language hints, which the instruction-following editor still reads.
    """
    azimuths = [
        "front view", "front-right view", "front-right quarter view", "right side view",
        "back-right quarter view", "back-right view", "back view", "back-left view",
        "back-left quarter view", "left side view", "front-left quarter view", "front-left view",
    ]
    h_angle = horizontal_angle % 360
    h_dir = azimuths[int((h_angle + 15) // 30) % 12]

    v = vertical_angle
    if v < 15:
        v_dir = "eye-level shot"
    elif v < 45:
        v_dir = "elevated shot"
    elif v < 75:
        v_dir = "high-angle shot"
    else:
        v_dir = "top-down shot"

    mva_prompt = f"<mva> {h_dir}, {v_dir}"
    if zoom >= 4:
        mva_prompt += " close-up"

    # Auto-supplementary hints for framing the grammar cannot express.
    # Empirically (character turnaround tests, VL-verified): the bare grammar
    # alone does not rotate real-photo subjects off their reference pose —
    # explicit natural-language reinforcement is what moves the camera.
    hints = []
    if h_dir == "back view":
        hints.append("subject seen directly from behind, face hidden")
    elif "back-" in h_dir:
        hints.append("subject largely turned away from the camera")
    elif "side view" in h_dir:
        side = "left" if "left" in h_dir else "right"
        hints.append(f"subject seen in clear side profile from the {side}, facing sideways")
    elif "quarter view" in h_dir:
        hints.append("subject clearly turned away from the camera at a three-quarter angle, asymmetric view")
    elif h_dir in ("front-right view", "front-left view"):
        hints.append("subject turned slightly away from the camera")

    if zoom >= 7:
        hints.append("tight framing on facial features, eyes and mouth detail")
    elif zoom < 1:
        hints.append("figures small in frame, environment dominates")
    elif zoom < 2:
        hints.append("wide framing, subject small in frame")

    if v < -15:
        hints.append("camera tilted upward, dramatic low perspective")

    if hints:
        mva_prompt += f" ({', '.join(hints)})"

    return mva_prompt
