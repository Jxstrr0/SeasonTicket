"""Install what people_lib.py (and so players-body.py) needs, once per machine:

    .venv/bin/pip install bpy pillow numpy
    .venv/bin/python people-setup.py

- MPFB 2.0.18, MakeHuman's add-on for Blender (GPL 3). A build tool only:
  none of its code goes into the game.
- MakeHuman's system assets (base mesh, skins, eyes, hair, brows, lashes), CC0.

Every download is pinned and checked against its SHA-256, then kept in the
cache folder (PEOPLE_CACHE, default /tmp/pew-people-cache).

// Adapted from Prairie Engine Works tools/blender/people-setup.py (8 Dec 2026), itself from
// On the Record art/people/setup_makehuman.py
"""

from __future__ import annotations

import hashlib
import os
import urllib.request
import zipfile
from pathlib import Path

import bpy  # first: it puts Blender's own modules on the path
import addon_utils  # noqa: E402

CACHE = Path(os.environ.get("PEOPLE_CACHE", "/tmp/pew-people-cache")) / "setup"
ADDON = (
    "https://extensions.blender.org/download/sha256:c075b3e9b94b8e5556a5f03f4653602d02ea306de08126e8f55ed6dee28a2dad/add-on-mpfb-v2.0.18.zip",
    "c075b3e9b94b8e5556a5f03f4653602d02ea306de08126e8f55ed6dee28a2dad",
)
PACKS = [
    ("https://files2.makehumancommunity.org/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip",
     "b542127a8e25547c7c29c19f2d1d2adb9a664c80396ecd694095dbc8028a0107"),
]
MPFB = "bl_ext.user_default.mpfb"


def fetch(url: str, sha: str) -> Path:
    local = CACHE / url.rsplit("/", 1)[1]
    if not local.exists():
        local.parent.mkdir(parents=True, exist_ok=True)
        print("[people] downloading", local.name, flush=True)
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (compatible; build script)"})
        with urllib.request.urlopen(req, timeout=300) as r:
            local.write_bytes(r.read())
    got = hashlib.sha256(local.read_bytes()).hexdigest()
    if got != sha:
        local.unlink()
        raise SystemExit(f"{local.name}: checksum {got} isn't the pinned {sha}")
    return local


def main() -> None:
    if not addon_utils.enable(MPFB, default_set=True):
        bpy.ops.extensions.package_install_files(filepath=str(fetch(*ADDON)), repo="user_default", enable_on_install=True)
        bpy.ops.wm.save_userpref()
        addon_utils.enable(MPFB, default_set=True)
    from bl_ext.user_default.mpfb.services.locationservice import LocationService

    data = Path(LocationService.get_user_data())
    data.mkdir(parents=True, exist_ok=True)
    for url, sha in PACKS:
        with zipfile.ZipFile(fetch(url, sha)) as z:
            z.extractall(data)
    print("[people] MPFB and MakeHuman assets ready in", data, flush=True)


if __name__ == "__main__":
    main()
