"""
Prompt Builder - Model-aware prompt compilation.

Builds effective prompts for image and video generation, choosing between
a flat format (for Qwen/LTX/Fal models) and a structured format (for MiniMax H3).

The flat format is a simple string concatenation of scene context, character
names, camera angle tags, and the user's action prompt.

The H3 structured format produces named sections per the MiniMax H3 prompt guide:
  - subject_definitions
  - summary
  - retention_analysis
  - detailed_description
  - overall_soundscape
  - non_diegetic_music
"""

import re
from typing import Optional, List, Dict, Any, Tuple


# Retention detail mapping — what "fully_preserved" means per asset type
RETAINED_DETAIL = {
    "character": "identity, face and clothing",
    "location": "layout, furnishing and lighting",
    "prop": "shape, colour and wear",
    "vehicle": "shape, colour and markings",
    "style": "palette, texture and grade",
    "effect": "shape, colour and behaviour",
}

# Audio retention markers
AUDIO_RETENTION_NOTES = {
    "fully_copy": "{label} is reused as the target video's complete final audio track.",
    "partially_copy": "part of {label} is copied; other sounds are added, removed or replaced.",
    "reference": "the target follows {label} without copying the original signal.",
    "weak_reference": "only a broad similarity to {label} in category and atmosphere is kept.",
}


def retention_note(label: str, marker: str, kind: Optional[str] = None) -> str:
    """Generate a human-readable retention instruction for a reference."""
    if marker == "fully_preserved":
        detail = RETAINED_DETAIL.get(kind or "")
        if detail:
            return f"the {detail} of {label} are retained."
        return f"{label} is retained as defined."
    elif marker == "partially_preserved":
        return f"{label} is still used, with some of its defined characteristics changed."
    elif marker == "attribute_transfer":
        return f"the characteristics of {label} are transferred to a different target subject."
    elif marker == "weak_reference":
        return f"only a broad similarity to {label} in style, category, composition and atmosphere is kept."
    return f"{label} is retained as defined."


def retention_enrichment_flat(name: str, role: str, retention: str) -> str:
    """Generate enrichment text for the flat prompt format based on retention level."""
    if retention == "fully_preserved":
        return f"featuring {name}"
    elif retention == "partially_preserved":
        return f"featuring {name}, with some characteristics changed"
    elif retention == "attribute_transfer":
        return f"transferring {name}'s characteristics to a different subject"
    elif retention == "weak_reference":
        return f"loosely referencing {name}'s style"
    return f"featuring {name}"


def character_name_matches(name: str, prompt: str) -> bool:
    name = name.strip()
    if not name:
        return False
    terms = [name]
    words = name.split()
    # First-word matching only for real short names — when the "name" is a prose
    # description, the first word is usually "The"/"A", which matches every
    # English prompt and false-triggers character focus mode.
    if len(words) <= 4 and len(words[0]) > 3 and words[0].lower() not in ("the", "a", "an"):
        terms.append(words[0])
    return any(re.search(r"(?<!\w)" + re.escape(term) + r"(?!\w)", prompt, re.IGNORECASE) for term in terms)


def build_qwen_reference_prompt(
    prompt: str, shot_assets: List[Dict[str, Any]], asset_map: Dict[str, Dict[str, Any]],
    reference_paths: List[str], scene_frame: Optional[str] = None,
) -> str:
    instructions = []
    char_names: List[str] = []
    env_pictures: List[str] = []
    for index, path in enumerate(reference_paths, 1):
        picture = f"Picture {index}"
        if path == scene_frame:
            instructions.append(f"{picture} shows the environment — the same room, its furniture, lighting and layout; the new shot is a different view of this room, not a copy of this framing.")
            env_pictures.append(picture)
        for asset in shot_assets:
            record = asset_map.get(asset.get("asset_id"), {})
            image = record.get("primary_image") or asset.get("image_path")
            if image != path:
                continue
            name = record.get("name") or asset.get("asset_name") or "subject"
            # The library record's type is authoritative — shot entries have
            # stored incorrect roles for non-character assets.
            role = record.get("type") or asset.get("role") or asset.get("asset_type", "subject")
            retention = asset.get("retention", "fully_preserved")
            if role == "location":
                instructions.append(f"{picture} defines the environment, the location {name}; {retention_note(name, retention, role)}")
                env_pictures.append(picture)
            else:
                instructions.append(f"{picture} defines the {role} {name}; {retention_note(name, retention, role)}")
                if role == "character":
                    char_names.append(name)
            description = record.get("description") or ""
            if description:
                instructions.append(f"{name}: {description[:400]}")
            if role == "character" and retention == "fully_preserved" and path != scene_frame:
                instructions.append(f"When depicting {name}, use their appearance from {picture}, not the appearance of a person in the environment reference.")
    # Without an explicit composite instruction the model renders the subjects
    # in isolation and ignores the environment reference entirely.
    if char_names and env_pictures:
        instructions.append(
            f"The scene takes place inside the environment shown in {' and '.join(env_pictures)} — {', '.join(char_names)} photographed from within the same room. "
            "The room surrounds the subject and fills the frame as it appears from the new camera position, naturally blurred by depth of field in tight framings."
        )
    if not instructions:
        return prompt
    # The header above already carries each character's full prose description, but
    # the flat body repeats it verbatim in "featuring ..." / "focus on ..." enrichments.
    # Strip those exact occurrences so the long prose appears once — repetition dilutes
    # attention away from the environment tokens.
    body = prompt
    for asset in shot_assets:
        record = asset_map.get(asset.get("asset_id"), {})
        role = record.get("type") or asset.get("role") or asset.get("asset_type", "")
        if role != "character":
            continue
        name = record.get("name") or asset.get("asset_name") or ""
        desc = (record.get("description") or "").strip()
        if not desc or len(desc) < 60 or "generated" not in name.lower():
            continue
        for pat in (f"featuring {desc}, ", f"featuring {desc}", f"focus on {desc}, ", f", focus on {desc}", f"focus on {desc}"):
            body = body.replace(pat, "")
    body = re.sub(r",\s*,", ",", body)
    body = re.sub(r"\s{2,}", " ", body)
    # The <mva> camera spec must be the first token of the prompt — the angles
    # LoRA was trained with the trigger at position zero ("every prompt starts
    # with it"). The Picture instructions header would otherwise bury it deep
    # in the text, where it never activates and the run degrades to plain
    # reference blending. Hoist it ahead of the header.
    camera_tag = ""
    mva_match = re.match(
        r"^(<mva>\s+[^,]+,\s*(?:eye-level|elevated|high-angle|top-down) shot(?: close-up)?(?:\s+\([^)]*\))?)[\s,]*",
        body,
    )
    if mva_match:
        camera_tag = mva_match.group(1)
        body = body[mva_match.end():].strip()
    return "\n".join([*([camera_tag] if camera_tag else []), *instructions, body])


def build_flat_prompt(
    scene_context: str,
    prompt_enrichments: List[str],
    action_prefix: str,
    user_prompt: str,
    sks_tag: Optional[str] = None,
    is_pov: bool = False,
) -> str:
    """Build a flat prompt string (for Qwen/LTX/Fal models).

    This is the existing format: <sks> tag + scene context + enrichments + action + user prompt.
    """
    if is_pov:
        context_parts = []
        if scene_context:
            context_parts.append(scene_context)
        if prompt_enrichments:
            context_parts.append(", ".join(prompt_enrichments))
        if action_prefix:
            context_parts.append(action_prefix)
        context_str = ", ".join(context_parts)
        user_str = user_prompt.strip()
        if context_str and user_str:
            return f"{context_str}, {user_str}"
        return context_str or user_str

    parts = []
    if sks_tag:
        parts.append(sks_tag)
    elif not sks_tag:
        parts.append("wide establishing shot")

    context_parts = []
    if scene_context:
        context_parts.append(scene_context)
    if prompt_enrichments:
        context_parts.append(", ".join(prompt_enrichments))
    if action_prefix:
        context_parts.append(action_prefix)
    if context_parts:
        parts.append(", ".join(context_parts))
    if user_prompt.strip():
        parts.append(user_prompt.strip())

    return " ".join(parts)


def build_h3_structured_prompt(
    scene_context: str,
    shot_assets: List[Dict[str, Any]],
    asset_map: Dict[str, Dict[str, Any]],
    action_prefix: str,
    user_prompt: str,
    sks_tag: Optional[str] = None,
    is_pov: bool = False,
    soundscape: Optional[str] = None,
    music: Optional[str] = None,
    prev_character_ids: Optional[List[str]] = None,
) -> str:
    """Build a structured prompt for MiniMax H3.

    Produces named sections per the H3 prompt guide format.
    """
    prev_character_ids = prev_character_ids or []
    sections = []

    # --- Subject Definitions ---
    subject_lines = []
    picture_ordinal = 0
    subject_ordinal = 0
    subject_slots: Dict[str, Tuple[int, int]] = {}  # asset_id -> (subject_num, picture_num)

    for a in shot_assets:
        role = a.get("role", a.get("asset_type", ""))
        name = a.get("asset_name", "")
        asset_id = a.get("asset_id", "")
        img = a.get("image_path")
        retention = a.get("retention", "fully_preserved")
        full_asset = asset_map.get(asset_id, {})
        desc = full_asset.get("description", "")

        if not name:
            continue

        picture_ordinal += 1
        subject_ordinal += 1
        label = f"<Subject {subject_ordinal}>"
        pic_label = f"<Picture {picture_ordinal}>"
        subject_slots[asset_id] = (subject_ordinal, picture_ordinal)

        # Use description if name looks auto-generated
        display_name = name
        if name and "generated" in name.lower():
            display_name = desc if desc else name

        subject_lines.append(f"{label} is {display_name}, shown in {pic_label}.")

    if subject_lines:
        sections.append("subject_definitions:\n" + "\n".join(subject_lines))

    # --- Summary ---
    summary_parts = []
    if scene_context:
        summary_parts.append(scene_context)
    if sks_tag and not is_pov:
        summary_parts.append(sks_tag)
    if action_prefix:
        summary_parts.append(action_prefix)
    summary_parts.append(user_prompt.strip())
    sections.append("summary:\n" + ", ".join(summary_parts))

    # --- Retention Analysis ---
    retention_lines = []
    for a in shot_assets:
        name = a.get("asset_name", "")
        asset_id = a.get("asset_id", "")
        role = a.get("role", a.get("asset_type", ""))
        retention = a.get("retention", "fully_preserved")
        if not name:
            continue
        slot_info = subject_slots.get(asset_id)
        label = f"<Subject {slot_info[0]}>" if slot_info else name
        note = retention_note(label, retention, role)
        retention_lines.append(f"- {note}")
    if retention_lines:
        sections.append("retention_analysis:\n" + "\n".join(retention_lines))

    # --- Detailed Description ---
    desc_parts = []
    if scene_context:
        desc_parts.append(scene_context)
    if action_prefix:
        desc_parts.append(action_prefix)
    if sks_tag and not is_pov:
        desc_parts.append(sks_tag)
    if user_prompt.strip():
        desc_parts.append(user_prompt.strip())
    sections.append("detailed_description:\n" + ", ".join(desc_parts))

    # --- Overall Soundscape ---
    if soundscape:
        sections.append(f"overall_soundscape:\n{soundscape}")

    # --- Non-Diegetic Music ---
    if music:
        sections.append(f"non_diegetic_music:\n{music}")

    return "\n\n".join(sections)


def build_prompt(
    model_id: str,
    scene_context: str,
    shot_assets: List[Dict[str, Any]],
    asset_map: Dict[str, Dict[str, Any]],
    action_prefix: str,
    user_prompt: str,
    sks_tag: Optional[str] = None,
    is_pov: bool = False,
    is_establishing: bool = False,
    prompt_override: Optional[str] = None,
    soundscape: Optional[str] = None,
    music: Optional[str] = None,
    prev_character_ids: Optional[List[str]] = None,
) -> str:
    """Dispatch to the appropriate prompt builder based on model_id.

    If prompt_override is provided, it replaces the auto-compiled prompt entirely.
    """
    if prompt_override and prompt_override.strip():
        return prompt_override

    # Build enrichments from shot assets with retention awareness
    # Detect if the user's prompt focuses on a specific character by name.
    # If so, only include that character in enrichments and add a focus instruction
    # so the model doesn't force other characters into frame.
    user_prompt_lower = user_prompt.lower().strip()
    focused_characters = []
    character_assets = []
    non_character_enrichments = []

    for a in shot_assets:
        role = a.get("role", a.get("asset_type", ""))
        name = a.get("asset_name", "")
        retention = a.get("retention", "fully_preserved")
        if not name:
            continue
        full_asset = asset_map.get(a.get("asset_id", ""), {})
        desc = full_asset.get("description", "")
        display_name = name
        if name and "generated" in name.lower():
            display_name = desc if desc else name
        if role == "character":
            character_assets.append((display_name, retention))
        elif role in ("prop", "vehicle"):
            non_character_enrichments.append(f"with {display_name}")

    # Check if user prompt mentions any character by name
    for display_name, retention in character_assets:
        # Match full name or first word (e.g. "pirate" in "Pirate Captain")
        if character_name_matches(display_name, user_prompt_lower):
            focused_characters.append(display_name)

    prompt_enrichments = []
    if focused_characters and not is_establishing:
        # User is focusing on a specific character — only include that one
        for display_name, retention in character_assets:
            if display_name in focused_characters:
                prompt_enrichments.append(retention_enrichment_flat(display_name, "character", retention))
        prompt_enrichments.append(f"focus on {' and '.join(focused_characters)}")
        prompt_enrichments.extend(non_character_enrichments)
    else:
        # Include all characters as before
        for display_name, retention in character_assets:
            prompt_enrichments.append(retention_enrichment_flat(display_name, "character", retention))
        prompt_enrichments.extend(non_character_enrichments)

    # H3 structured format
    if model_id == "minimax_h3":
        return build_h3_structured_prompt(
            scene_context=scene_context,
            shot_assets=shot_assets,
            asset_map=asset_map,
            action_prefix=action_prefix,
            user_prompt=user_prompt,
            sks_tag=sks_tag,
            is_pov=is_pov,
            soundscape=soundscape,
            music=music,
            prev_character_ids=prev_character_ids,
        )

    # Default: flat format
    return build_flat_prompt(
        scene_context=scene_context,
        prompt_enrichments=prompt_enrichments,
        action_prefix=action_prefix,
        user_prompt=user_prompt,
        sks_tag=sks_tag,
        is_pov=is_pov,
    )


# --- Dialogue Tag Parsing (for H3) ---

_DIALOGUE_TAG_RE = re.compile(r"@(\w[\w\s]*?)\s+says:\s*(.+?)(?=@\w[\w\s]*?\s+says:|$)", re.DOTALL)


def parse_dialogue_tags(prompt: str, shot_assets: List[Dict[str, Any]]) -> str:
    """Convert @character says: ... tags to H3 <Subject N> (SN) says, <d>[English] ...</d> format.

    Only applies when the model is MiniMax H3. Characters are matched by name
    to subject slots based on their order in shot_assets.
    """
    if not prompt or "@" not in prompt:
        return prompt

    # Build name -> subject slot mapping
    name_to_slot: Dict[str, int] = {}
    subject_ordinal = 0
    for a in shot_assets:
        role = a.get("role", a.get("asset_type", ""))
        name = a.get("asset_name", "")
        if not name or role != "character":
            continue
        subject_ordinal += 1
        name_to_slot[name.lower()] = subject_ordinal

    def replace_dialogue(match):
        name = match.group(1).strip()
        dialogue = match.group(2).strip()
        slot = name_to_slot.get(name.lower())
        if slot:
            s_label = f"S{slot}"
            return f"<Subject {slot}> ({s_label}) says, <d>[English] {dialogue}</d>"
        return match.group(0)

    return _DIALOGUE_TAG_RE.sub(replace_dialogue, prompt)
