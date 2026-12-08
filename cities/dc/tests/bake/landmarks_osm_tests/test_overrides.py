"""Numeric checks for the obelisk taper and the dome revolve, without OSM fixtures."""
import importlib
import math
import subprocess
import sys
import unittest

for _mod, _pkg in (("numpy", "numpy"), ("shapely", "shapely>=2.0")):
    try:
        importlib.import_module(_mod)
    except ImportError:
        subprocess.check_call([sys.executable, "-m", "pip", "install", "-q", _pkg])

import numpy as np

from pathlib import Path

BAKE = Path(__file__).resolve().parents[3] / "bake"
if str(BAKE) not in sys.path:
    sys.path.insert(0, str(BAKE))

from landmarks_osm.overrides import obelisk_mesh, revolve_mesh  # noqa: E402

FT = 0.3048


def _normals(mesh):
    v = mesh.vertices
    out = []
    for tri in mesh.triangles:
        pa, pb, pc = v[tri[0]], v[tri[1]], v[tri[2]]
        out.append(np.cross(pb - pa, pc - pa))
    return np.asarray(out)


class ObeliskTest(unittest.TestCase):
    def test_official_555_ft_taper(self):
        mesh = obelisk_mesh(
            center=(0.0, 0.0),
            axis_x=np.array([1.0, 0.0]),
            axis_y=np.array([0.0, 1.0]),
            base_m=16.802,
            top_m=10.503,
            shaft_m=500 * FT,
            apex_m=555 * FT,
        )
        self.assertEqual(len(mesh.vertices), 9)
        self.assertEqual(len(mesh.triangles), 12)
        v = mesh.vertices
        self.assertAlmostEqual(float(v[:, 2].max()) / FT, 555.0, places=3)
        self.assertAlmostEqual(float(v[4, 2]) / FT, 500.0, places=3)
        base = v[:4, :2]
        top = v[4:8, :2]
        for corners, side in ((base, 16.802), (top, 10.503)):
            for i in range(4):
                self.assertAlmostEqual(float(np.linalg.norm(corners[i] - corners[(i + 1) % 4])), side, places=3)
        # The shaft narrows. The pyramidion points up. Walls face outward.
        self.assertLess(float(np.linalg.norm(top[0])), float(np.linalg.norm(base[0])))
        normals = _normals(mesh)
        self.assertTrue(np.all(normals[8:, 2] > 0))
        for normal, tri in zip(normals[:8], mesh.triangles[:8]):
            mid = v[list(tri)].mean(axis=0)
            self.assertGreater(float(np.dot(normal[:2], mid[:2])), 0.0)


class RevolveTest(unittest.TestCase):
    def test_cylinder_radius_and_outward_walls(self):
        mesh = revolve_mesh([[5.0, 0.0], [5.0, 12.0], [0.0, 12.0]], origin=(10.0, -3.0), segments=16)
        v = mesh.vertices
        self.assertAlmostEqual(float(v[:, 2].max()), 12.0, places=5)
        ring = v[np.abs(v[:, 2]) < 1e-6]
        self.assertEqual(len(ring), 16)
        radius = np.linalg.norm(ring[:, :2] - np.array([10.0, -3.0]), axis=1)
        self.assertTrue(np.allclose(radius, 5.0, atol=1e-6))
        # Vertical quads are the first 32 triangles (16 segments, 2 each).
        normals = _normals(mesh)[:32]
        for normal, tri in zip(normals, mesh.triangles[:32]):
            mid = v[list(tri)].mean(axis=0)[:2] - np.array([10.0, -3.0])
            self.assertGreater(float(np.dot(normal[:2], mid)), 0.0)


if __name__ == "__main__":
    unittest.main()
