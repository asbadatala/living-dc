"""Shells whose footprint covers an injected landmark must be removed.

A circle cut misses a box that is wider than the cut: every corner and the
centroid can sit outside the radius while the box still covers the building.
That is the generic Capitol block.
"""
from __future__ import annotations

import importlib
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

for _mod, _pkg in (("numpy", "numpy"), ("shapely", "shapely>=2.0")):
    try:
        importlib.import_module(_mod)
    except ImportError:
        subprocess.check_call([sys.executable, "-m", "pip", "install", "-q", "--break-system-packages", _pkg])

import numpy as np

ROOT = Path(__file__).resolve().parents[4]
BAKE = ROOT / "cities" / "dc" / "bake"
if str(BAKE) not in sys.path:
    sys.path.insert(0, str(BAKE))

from common.landmark_types import LandmarkMesh, save_npz  # noqa: E402
from merge_landmarks import footprints_overlap, merge  # noqa: E402


def _box(x0, y0, x1, y1, z1, z0=0.0):
    v = np.array(
        [
            [x0, y0, z0],
            [x1, y0, z0],
            [x1, y1, z0],
            [x0, y1, z0],
            [x0, y0, z1],
            [x1, y0, z1],
            [x1, y1, z1],
            [x0, y1, z1],
        ],
        dtype=np.float32,
    )
    faces = []
    for a, b, c, d in (
        (0, 1, 2, 3),
        (4, 5, 6, 7),
        (0, 1, 5, 4),
        (1, 2, 6, 5),
        (2, 3, 7, 6),
        (3, 0, 4, 7),
    ):
        faces.append([a, b, c])
        faces.append([a, c, d])
    return v, np.array(faces, dtype=np.int32)


def _mesh(name, source, v, f):
    return LandmarkMesh(
        id="us-capitol",
        name=name,
        source=source,
        attribution="Test fixture",
        vertices=v,
        triangles=f,
        face_mats=np.array(["stone"] * len(f), dtype=object),
    )


class MergeFootprints(unittest.TestCase):
    def test_overlapping_shell_outside_the_cut_circle_is_removed(self):
        # Landmark sits on the monument origin. Cut radius 12 m does not contain
        # any corner of the shell, and the shell's centroid is far to the east.
        landmark_v, landmark_f = _box(-10, -10, 10, 10, 40)
        shell_v, shell_f = _box(8, -80, 500, 80, 120)
        far_v, far_f = _box(2000, 2000, 2020, 2020, 12)
        self.assertFalse(
            any(
                (x * x + y * y) <= 12 * 12
                for x, y in ((8, -80), (500, -80), (500, 80), (8, 80))
            )
        )
        self.assertTrue(footprints_overlap(shell_v, __import__("shapely").geometry.MultiPoint(landmark_v[:, :2]).convex_hull))

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            mesh_dir = root / "osm"
            mesh_dir.mkdir()
            save_npz(_mesh("U.S. Capitol", "osm", landmark_v, landmark_f), mesh_dir / "us-capitol.npz")
            manifest = {
                "v": 1,
                "landmarks": [
                    {
                        "id": "us-capitol",
                        "name": "U.S. Capitol",
                        "lat": 38.88947692,
                        "lon": -77.03519469,
                        "source": "osm",
                        "cutRadiusM": 12,
                    }
                ],
            }
            man_path = root / "landmarks.json"
            man_path.write_text(json.dumps(manifest), encoding="utf8")
            shell = {
                (0, 0): [
                    ("i3s-huge", "i3s2024", shell_v, shell_f),
                    ("i3s-far", "i3s2024", far_v, far_f),
                ]
            }
            merged, dropped, missing = merge(shell, str(man_path), str(root))
            self.assertEqual(missing, [])
            self.assertGreaterEqual(dropped, 1)
            kept_shells = [
                b
                for items in merged.values()
                for b in items
                if b[1] not in ("osm", "cc3d")
            ]
            injected = [b for items in merged.values() for b in items if b[1] == "osm"]
            self.assertEqual(len(injected), 1)
            self.assertEqual(injected[0][0], "U.S. Capitol · © OpenStreetMap contributors")
            self.assertNotIn("us-capitol", injected[0][0])
            landmark_foot = __import__("shapely").geometry.MultiPoint(injected[0][2][:, :2]).convex_hull
            for b in kept_shells:
                self.assertFalse(footprints_overlap(b[2], landmark_foot))
            names = {b[0] for b in kept_shells}
            self.assertNotIn("i3s-huge", names)
            self.assertIn("i3s-far", names)

    def test_ground_cap_is_not_injected(self):
        # A flat pad on z=0 plus a wall. The pad is the dark disc.
        v = np.array(
            [
                [-6, -6, 0],
                [6, -6, 0],
                [6, 6, 0],
                [-6, 6, 0],
                [-6, -6, 20],
                [6, -6, 20],
            ],
            dtype=np.float32,
        )
        f = np.array([[0, 1, 2], [0, 2, 3], [0, 1, 4], [1, 5, 4]], dtype=np.int32)
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            mesh_dir = root / "osm"
            mesh_dir.mkdir()
            save_npz(_mesh("Jefferson Memorial", "osm", v, f), mesh_dir / "jefferson-memorial.npz")
            manifest = {
                "v": 1,
                "landmarks": [
                    {
                        "id": "jefferson-memorial",
                        "name": "Jefferson Memorial",
                        "lat": 38.88947692,
                        "lon": -77.03519469,
                        "source": "osm",
                        "cutRadiusM": 20,
                    }
                ],
            }
            (root / "landmarks.json").write_text(json.dumps(manifest), encoding="utf8")
            merged, _, _ = merge({}, str(root / "landmarks.json"), str(root))
            injected = [b for items in merged.values() for b in items][0]
            faces = injected[2][injected[3]]
            self.assertTrue(np.any(faces[:, :, 2].max(axis=1) > 1.0))
            self.assertFalse(np.any(faces[:, :, 2].max(axis=1) < 1.0))


if __name__ == "__main__":
    unittest.main()
