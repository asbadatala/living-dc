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


class PentagonTest(unittest.TestCase):
    """The Pentagon is one multipolygon (an outer ring, 42 inner rings) under 20 roof-ridge parts."""

    @classmethod
    def setUpClass(cls):
        cls.target = select_targets(["pentagon"])[0]
        cls.features = load_xml(FIXTURES / "pentagon.osm", [cls.target])
        cls.mesh = mesh_landmark(cls.features, cls.target)
        cls.stats = summarise(cls.mesh)

    def test_contract(self):
        _expect_contract(self, self.mesh)

    def test_body_is_kept_under_the_ridges(self):
        chosen, _ = choose_features(self.features, self.target, keep_anchor=True)
        rel = [f for f, _ in chosen if f.osm_type == "relation" and f.osm_id == 89605]
        self.assertEqual(len(rel), 1)
        self.assertEqual(len(chosen), 21)
        bare, _ = choose_features(self.features, self.target)
        self.assertFalse(any(f.osm_type == "relation" for f, _ in bare))

    def test_five_sides_and_courtyard(self):
        from landmarks_osm.build import _local_polys

        rel = [f for f in self.features if f.osm_type == "relation"][0]
        poly = _local_polys(rel)[0]
        holes = sorted((type(poly)(h).area for h in poly.interiors), reverse=True)
        self.assertEqual(len(holes), 42)
        # The courtyard is about five acres (20,234 m²).
        self.assertAlmostEqual(holes[0], 20234, delta=1500)
        # Five sides of about 921 ft (281 m). The ring starts partway along one side, so join edges that run the same way.
        c = np.asarray(poly.convex_hull.simplify(15).exterior.coords)
        d = np.diff(c, axis=0)
        ang = np.degrees(np.arctan2(d[:, 1], d[:, 0]))
        sides = {}
        for a, ln in zip(ang, np.hypot(d[:, 0], d[:, 1])):
            k = next((k for k in sides if abs((a - k + 180) % 360 - 180) < 10), a)
            sides[k] = sides.get(k, 0.0) + ln
        self.assertEqual(len(sides), 5)
        for ln in sides.values():
            self.assertAlmostEqual(ln, 281, delta=8)

    def test_size_and_height(self):
        # About 921 ft (281 m) a side, so the bbox is about 450 m; 23 m walls, ridges to 25 m.
        self.assertAlmostEqual(self.stats["dx_m"], 451, delta=6)
        self.assertAlmostEqual(self.stats["dy_m"], 449, delta=6)
        self.assertAlmostEqual(self.stats["max_z"], 25.0, places=2)
        self.assertEqual(self.stats["min_z"], 0.0)
        self.assertEqual(set(self.mesh.face_mats), {"stone"})

    def test_pbf_window_reaches_the_outer_ring(self):
        """The fixture is read whole. A region PBF keeps a way only when a node
        sits in target_boxes. The outer ring is 196 m from the centre, past
        radius 10 plus the 80 m pad, so the target has to name its own reach.
        Widening radius_m instead would pull in every building within that
        distance of the wall."""
        import xml.etree.ElementTree as ET

        from landmarks_osm.osmio import _bbox_contains, target_boxes

        self.assertEqual(self.target.radius_m, 10)
        self.assertGreaterEqual(self.target.reach_m, 280)
        boxes = target_boxes([self.target])
        root = ET.parse(FIXTURES / "pentagon.osm").getroot()
        nodes = {
            el.attrib["id"]: (float(el.attrib["lon"]), float(el.attrib["lat"]))
            for el in root
            if el.tag.split("}")[-1] == "node"
        }
        outer = []
        for el in root:
            if el.tag.split("}")[-1] != "relation" or el.attrib.get("id") != "89605":
                continue
            for child in el:
                if child.tag.split("}")[-1] == "member" and child.attrib.get("role") == "outer":
                    outer.append(child.attrib["ref"])
        self.assertEqual(outer, ["8821713"])
        coords = []
        for el in root:
            if el.tag.split("}")[-1] == "way" and el.attrib.get("id") == "8821713":
                coords = [nodes[n.attrib["ref"]] for n in el if n.tag.split("}")[-1] == "nd"]
        self.assertGreater(len(coords), 4)
        for lon, lat in coords:
            self.assertTrue(_bbox_contains(boxes, lon, lat), (lon, lat))
