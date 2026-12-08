"""Download DC 2024 I3S node pages and the Draco leaves that meet the clip box.

Cache lives under the directory passed on the command line (usually $G/i3s). Nothing
here is committed. CC BY 4.0, DCGIS Buildings 3D Scene 2024.
"""
from __future__ import annotations

import gzip
import json
import os
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor

import requests

from i3s import DOWNTOWN, LAYER, intersects_box, leaves

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from common.geo import BOUNDS  # noqa: E402


def _get(session: requests.Session, url: str) -> bytes | None:
    for k in range(5):
        try:
            r = session.get(url, timeout=90)
            if r.status_code == 200:
                raw = r.content
                return gzip.decompress(raw) if raw[:2] == b"\x1f\x8b" else raw
            if r.status_code == 404:
                return None
        except requests.RequestException:
            pass
        time.sleep(1 + 2 * k)
    raise SystemExit("failed " + url)


def clip_box(mode: str) -> dict | None:
    if mode == "all":
        return None
    if mode == "city":
        return {"south": float(BOUNDS["south"]), "west": float(BOUNDS["west"]), "north": float(BOUNDS["north"]), "east": float(BOUNDS["east"])}
    if mode == "downtown":
        return dict(DOWNTOWN)
    raise SystemExit(f"unknown clip {mode!r} (downtown, city, all)")


def main() -> None:
    out = sys.argv[1]
    mode = sys.argv[2] if len(sys.argv) > 2 else os.environ.get("DC_I3S_CLIP", "downtown")
    os.makedirs(out, exist_ok=True)
    box = clip_box(mode)
    s = requests.Session()
    nodes_path = os.path.join(out, "nodes.json")
    if os.path.exists(nodes_path) and os.path.getsize(nodes_path) > 1000:
        nodes = json.load(open(nodes_path, encoding="utf8"))
        print(f"nodes cached {len(nodes)}", flush=True)
    else:
        nodes = []
        i = 0
        while True:
            raw = _get(s, f"{LAYER}/nodepages/{i}")
            if not raw:
                break
            page = json.loads(raw).get("nodes") or []
            if not page:
                break
            nodes.extend(page)
            print(f"nodepage {i} +{len(page)} = {len(nodes)}", flush=True)
            i += 1
            if len(page) < 64:
                break
        json.dump(nodes, open(nodes_path, "w", encoding="utf8"))
    leaf = leaves(nodes)
    chosen = leaf if box is None else [n for n in leaf if intersects_box(n, box)]
    print(f"clip {mode}: {len(chosen)} of {len(leaf)} leaves", flush=True)
    ids = [n["mesh"]["geometry"]["resource"] for n in chosen]
    local = threading.local()

    def session() -> requests.Session:
        got = getattr(local, "s", None)
        if got is None:
            got = requests.Session()
            local.s = got
        return got

    def one(gid: int) -> None:
        dest = os.path.join(out, f"{gid}.drc")
        if os.path.exists(dest) and os.path.getsize(dest) > 32:
            return
        raw = _get(session(), f"{LAYER}/nodes/{gid}/geometries/1")
        if raw is None:
            print("missing geometry", gid, flush=True)
            return
        tmp = dest + ".part"
        with open(tmp, "wb") as f:
            f.write(raw)
        os.replace(tmp, dest)

    workers = min(8, max(1, len(ids)))
    with ThreadPoolExecutor(max_workers=workers) as pool:
        list(pool.map(one, ids))
    payload = json.dumps({"clip": mode, "layer": LAYER, "leaves": ids}, indent=1)
    clip_path = os.path.join(out, "clip.json")
    previous = ""
    if os.path.exists(clip_path):
        with open(clip_path, encoding="utf8") as f:
            previous = f.read()
    if previous != payload:
        with open(clip_path, "w", encoding="utf8") as f:
            f.write(payload)
    print("fetched", len(ids), "geometries", flush=True)


if __name__ == "__main__":
    main()
