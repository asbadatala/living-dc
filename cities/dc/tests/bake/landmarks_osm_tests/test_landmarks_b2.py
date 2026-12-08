"""Numeric proof for the Capitol dome, the Washington Monument and the Supreme Court.

Golden counts come from the committed Geofabrik fixtures. Heights are checked
against the figures the meshes are supposed to hit: 288 ft to the Statue of
Freedom, 555 ft to the Monument apex, and the Supreme Court's own foundation
plan.
"""
import importlib
import math
import subprocess
import sys
import unittest
from pathlib import Path

for _mod, _pkg in (("numpy", "numpy"), ("shapely", "shapely>=2.0")):
    try:
        importlib.import_module(_mod)
    except ImportError:
        subprocess.check_call([sys.executable, "-m", "pip", "install", "-q", _pkg])

import numpy as np

BAKE = Path(__file__).resolve().parents[3] / "bake"
FIXTURES = Path(__file__).resolve().parents[2] / "fixtures" / "osm"
if str(BAKE) not in sys.path:
    sys.path.insert(0, str(BAKE))

from landmarks_osm import ATTRIBUTION  # noqa: E402
from landmarks_osm.build import choose_features, mesh_landmark, summarise  # noqa: E402
from landmarks_osm.osmio import load_xml, part_heights  # noqa: E402
from landmarks_osm.targets import select_targets  # noqa: E402

FT = 0.3048


def _expect_contract(test, mesh):
    test.assertEqual(mesh.source, "osm")
    test.assertEqual(mesh.attribution, ATTRIBUTION)
    test.assertEqual(len(mesh.face_mats), len(mesh.triangles))
    test.assertTrue(np.isfinite(mesh.vertices).all())


def _build(landmark_id):
    target = select_targets([landmark_id])[0]
    features = load_xml(FIXTURES / f"{landmark_id}.osm", [target])
    mesh = mesh_landmark(features, target)
    return target, features, mesh, summarise(mesh)


class CapitolProofTest(unittest.TestCase):
    def test_dome_reaches_288_ft_and_wings_stay(self):
        target, features, mesh, stats = _build("us-capitol")
        # Architect of the Capitol: 288 ft to the top of the Statue of Freedom.
        self.assertAlmostEqual(stats["max_z"], 288 * FT, places=3)
        self.assertAlmostEqual(stats["height_ft"], 288.0, delta=0.02)
        v = np.asarray(mesh.vertices, dtype=np.float64)
        tip = v[v[:, 2] > 87.7]
        self.assertEqual(len(tip), 1)
        # Everything above the drum is the revolve, gathered on the dome axis.
        crown = v[v[:, 2] > 80.0]
        spread = np.linalg.norm(crown[:, :2] - tip[0, :2], axis=1)
        self.assertLess(float(spread.max()), 2.0)
        # A sampled ring of the outer dome (profile radius 12.481 m at 59.711 m).
        band = v[np.abs(v[:, 2] - 59.7107) < 0.05]
        self.assertEqual(len(band), 64)
        radius = np.linalg.norm(band[:, :2] - tip[0, :2], axis=1)
        self.assertTrue(np.allclose(radius, 12.481, atol=0.02))
        # The tholos meets that dome: radius 5.35 m, just under the lantern.
        tholos = v[np.abs(v[:, 2] - 66.3052) < 0.05]
        self.assertEqual(len(tholos), 64)
        tholos_r = np.linalg.norm(tholos[:, :2] - tip[0, :2], axis=1)
        self.assertTrue(np.allclose(tholos_r, 5.35, atol=0.02))
        chosen, _zone = choose_features(features, target)
        wings = {f.osm_id: (part_heights(f.tags)[0], sum(p.area for p in polys)) for f, polys in chosen}
        self.assertAlmostEqual(wings[311181726][0], 24.2, places=2)
        self.assertAlmostEqual(wings[311181726][1], 3660.1, delta=1.0)
        self.assertAlmostEqual(wings[311181727][0], 24.2, places=2)
        self.assertAlmostEqual(wings[311181727][1], 3666.3, delta=1.0)
        self.assertGreater(int(np.sum(np.abs(v[:, 2] - 24.2) < 0.05)), 10)
        # Drum courses kept from OSM, under the revolve.
        self.assertGreater(int(np.sum(np.abs(v[:, 2] - 39.3) < 0.05)), 10)
        self.assertGreater(int(np.sum(np.abs(v[:, 2] - 49.4) < 0.05)), 10)
        self.assertNotIn("copper", set(mesh.face_mats.tolist()))
        self.assertIn("metal", set(mesh.face_mats.tolist()))
        self.assertIn("stone", set(mesh.face_mats.tolist()))
        self.assertEqual(stats["vertices"], 4178)
        self.assertEqual(stats["triangles"], 4803)
        self.assertAlmostEqual(stats["footprint_m2"], 26766.3, delta=2.0)
        _expect_contract(self, mesh)


class MonumentProofTest(unittest.TestCase):
    def test_taper_is_555_ft(self):
        _target, _features, mesh, stats = _build("washington-monument")
        self.assertAlmostEqual(stats["max_z"], 555 * FT, places=3)
        self.assertAlmostEqual(stats["height_ft"], 555.0, delta=0.02)
        v = np.asarray(mesh.vertices, dtype=np.float64)
        apex = v[v[:, 2] > 160.0]
        self.assertEqual(len(apex), 1)
        center = apex[0, :2]
        top = v[np.abs(v[:, 2] - 500 * FT) < 0.02]
        self.assertEqual(len(top), 4)
        top_diag = (10.503 / 2.0) * math.sqrt(2.0)
        self.assertTrue(np.allclose(np.linalg.norm(top[:, :2] - center, axis=1), top_diag, atol=0.02))
        base_diag = (16.802 / 2.0) * math.sqrt(2.0)
        dist = np.linalg.norm(v[:, :2] - center, axis=1)
        base = v[(v[:, 2] < 0.02) & (np.abs(dist - base_diag) < 0.03)]
        self.assertEqual(len(base), 4)
        angles = np.arctan2(base[:, 1] - center[1], base[:, 0] - center[0])
        ordered = base[np.argsort(angles)]
        sides = [float(np.linalg.norm(ordered[i, :2] - ordered[(i + 1) % 4, :2])) for i in range(4)]
        self.assertTrue(np.allclose(sides, 16.802, atol=0.02))
        # The top of the shaft is narrower than the base: it is a taper, not a box.
        self.assertLess(float(np.linalg.norm(top[0, :2] - center)), float(np.linalg.norm(base[0, :2] - center)))
        self.assertIn("stone", set(mesh.face_mats.tolist()))
        self.assertIn("glass", set(mesh.face_mats.tolist()))
        self.assertEqual(stats["vertices"], 39)
        self.assertEqual(stats["triangles"], 28)
        # 55 ft 1.5 in square (282.3 m²) plus the glass entrance pavilion (~98 m²).
        self.assertAlmostEqual(stats["footprint_m2"], 380.1, delta=1.0)
        _expect_contract(self, mesh)


class SupremeCourtProofTest(unittest.TestCase):
    def test_marble_block_with_four_courtyards(self):
        target, features, mesh, stats = _build("supreme-court")
        # Surveyed height is 28 m, 91.9 ft. The Court calls the exterior white marble.
        self.assertAlmostEqual(stats["max_z"], 28.0, places=2)
        self.assertAlmostEqual(stats["height_ft"], 28.0 / FT, delta=0.05)
        # Foundation, from the Court's own history: 385 ft east-west, 304 ft north-south.
        self.assertAlmostEqual(stats["dx_m"], 385 * FT, delta=0.03 * 385 * FT)
        self.assertAlmostEqual(stats["dy_m"], 304 * FT, delta=0.03 * 304 * FT)
        self.assertAlmostEqual(stats["dx_m"], 119.50, delta=0.2)
        self.assertAlmostEqual(stats["dy_m"], 93.76, delta=0.2)
        relation = next(f for f in features if f.osm_type == "relation" and f.osm_id == 286501)
        self.assertEqual(len(relation.polygons), 1)
        self.assertEqual(len(relation.polygons[0].interiors), 4)
        # Outer rectangle is ~9389 m². Four courts cut it down to the mapped 8139 m².
        self.assertAlmostEqual(stats["footprint_m2"], 8138.9, delta=1.0)
        self.assertEqual(set(mesh.face_mats.tolist()), {"marble"})
        chosen, _zone = choose_features(features, target)
        self.assertEqual(len(chosen), 1)
        self.assertEqual(stats["vertices"], 180)
        self.assertEqual(stats["triangles"], 114)
        _expect_contract(self, mesh)


if __name__ == "__main__":
    unittest.main()
