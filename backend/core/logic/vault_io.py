"""
Vault IO helpers — write-protection utilities for the JSON vault.

The vault stores project state (assets, scenes, shots) as plain JSON files
read and written with the platform default encoding. A single corrupted or
truncated write destroys project data, so every save should go through
backup_before_write first.
"""

import shutil
from datetime import datetime
from pathlib import Path


def backup_before_write(path, keep: int = 10) -> None:
    """Copy the current file into a rotating .bak directory before overwrite.

    Keeps the newest `keep` copies per file. Never raises — a failed backup
    must not block a save.
    """
    src = Path(path)
    if not src.exists() or src.stat().st_size == 0:
        return
    try:
        bak_dir = src.parent / ".bak"
        bak_dir.mkdir(exist_ok=True)
        stamp = datetime.now().strftime("%Y%m%d_%H%M%S_%f")
        shutil.copy2(src, bak_dir / f"{src.name}.{stamp}.bak")
        copies = sorted(bak_dir.glob(f"{src.name}.*.bak"))
        for old in copies[:-keep]:
            old.unlink()
    except OSError:
        pass
