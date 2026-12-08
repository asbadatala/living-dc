"""Offline checks for the I3S 1.6 decoder and the landmark geometry gates.

Run from the repo root: python3 -m unittest cities.dc.tests.bake.test_cc3d_landmarks
The vitest city test discovers this file. It must not call ArcGIS.
"""
from __future__ import annotations

import gzip
import json
import struct
import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[4]
sys.path.insert(0, str(ROOT / "cities" / "dc" / "bake" / "landmarks_cc3d"))
sys.path.insert(0, str(ROOT / "cities" / "dc" / "bake" / "common"))

from i3s16 import I3SError, carve_feature, decode_geometry, feature_arrays  # noqa: E402
from landmark_types import load_npz, save_npz  # noqa: E402
from mesh import (  # noqa: E402
    MeshStats,
    apply_anchor,
    candidate_from_feature,
    passes,
    prefer,
    to_landmark,
)
from fetch import mercator  # noqa: E402
from sources import targets  # noqa: E402

FIX = ROOT / "cities" / "dc" / "tests" / "fixtures" / "cc3d"
MANIFEST = json.loads((FIX / "manifest.json").read_text(encoding="utf8"))
BY_ID = {row["id"]: row for row in MANIFEST["features"]}


def _load(landmark_id: str):
    row = BY_ID[landmark_id]
    raw = gzip.decompress((FIX / row["file"]).read_bytes())
    geom = decode_geometry(raw)
    cand = candidate_from_feature(
        geom,
        0,
        np.asarray(row["anchor"], dtype=np.float64),
        kind=row["kind"],
        layer="slp",
        node_id=row["node"],
        attribution="District of Columbia Office of Planning. CyberCity3D test fixture.",
    )
    return geom, cand


def _synth(features: list[tuple[np.ndarray, int]]) -> bytes:
    """Build an uncompressed I3S 1.6 buffer from per-feature triangle soups."""
    planes = [np.asarray(pos, dtype=np.float32).reshape(-1, 3) for pos, _ in features]
    for pos in planes:
        if len(pos) % 3 != 0:
            raise AssertionError("synthetic feature is not a triangle list")
    vc = sum(len(pos) for pos in planes)
    body_pos = b"".join(pos.tobytes() for pos in planes)
    body_nrm = np.zeros(vc * 3, dtype=np.float32).tobytes()
    body_uv = np.zeros(vc * 2, dtype=np.float32).tobytes()
    body_col = np.zeros(vc * 4, dtype=np.uint8).tobytes()
    ids = b""
    ranges = b""
    tri_at = 0
    for pos, fid in zip(planes, (fid for _, fid in features)):
        ntri = len(pos) // 3
        ids += struct.pack("<Q", fid)
        ranges += struct.pack("<II", tri_at, tri_at + ntri - 1)
        tri_at += ntri
    return struct.pack("<II", vc, len(features)) + body_pos + body_nrm + body_uv + body_col + ids + ranges


class DecoderTest(unittest.TestCase):
    def test_rejects_a_truncated_buffer(self):
        with self.assertRaises(I3SError):
            decode_geometry(b"\x00\x00\x00")

    def test_one_triangle_and_gzip_roundtrip(self):
        pos = np.array([[0, 0, 0], [1, 0, 0], [0, 1, 2]], dtype=np.float32)
        raw = _synth([(pos, 7)])
        # vertexCount 3 makes the feature-id field unaligned; the decoder must still read it.
        geom = decode_geometry(gzip.compress(raw))
        self.assertEqual(int(geom.feature_ids[0]), 7)
        got, tri = feature_arrays(geom, 0)
        self.assertEqual(len(tri), 1)
        self.assertTrue(np.allclose(got, pos))

    def test_carve_keeps_the_second_feature(self):
        a = np.array([[0, 0, 0], [1, 0, 0], [0, 1, 0]], dtype=np.float32)
        b = np.array([[5, 5, 1], [6, 5, 1], [5, 6, 2]], dtype=np.float32)
        raw = _synth([(a, 1), (b, 2)])
        carved = carve_feature(raw, 1)
        geom = decode_geometry(carved)
        self.assertEqual(len(geom), 1)
        self.assertEqual(int(geom.feature_ids[0]), 2)
        got, _ = feature_arrays(geom, 0)
        self.assertTrue(np.allclose(got, b))

    def test_web_mercator_of_the_monument(self):
        x, y = mercator(-77.035279, 38.889484)
        self.assertAlmostEqual(x, -8575528.03, delta=1)
        self.assertAlmostEqual(y, 4705853.44, delta=1)

    def test_anchor_is_added_for_offsets_only(self):
        offset = np.array([[10.0, -4.0, 1.0]])
        anchored = apply_anchor(offset, np.array([100.0, 50.0, 3.0]))
        self.assertTrue(np.allclose(anchored, [[110.0, 46.0, 4.0]]))
        absolute = np.array([[-8_570_000.0, 4_700_000.0, 12.0]])
        self.assertTrue(np.allclose(apply_anchor(absolute, np.array([1.0, 2.0, 3.0])), absolute))


class FixtureMeshTest(unittest.TestCase):
    def test_monument_taper(self):
        geom, cand = _load("washington-monument")
        self.assertEqual(len(geom.positions), 96)
        self.assertEqual(int(geom.feature_ids[0]), 79392)
        s = cand.stats
        self.assertEqual(s.vertices, 21)
        self.assertEqual(s.triangles, 32)
        self.assertAlmostEqual(s.height, 168.90, places=2)
        self.assertAlmostEqual(s.zmin, 12.13, places=2)
        self.assertAlmostEqual(s.zmax, 181.03, places=2)
        self.assertAlmostEqual(s.dx, 26.42, places=1)
        self.assertAlmostEqual(s.dy, 17.53, places=1)
        self.assertAlmostEqual(s.crown, 10.6, places=1)
        self.assertLess(s.tip, 0.05)
        self.assertLess(abs(s.centroid_x), 15)
        self.assertLess(abs(s.centroid_y), 15)
        self.assertTrue(passes("obelisk", s))
        self.assertEqual(set(cand.mats.tolist()), {"stone"})
        mesh = to_landmark("washington-monument", "Washington Monument", cand)
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "washington-monument.npz"
            save_npz(mesh, path)
            again = load_npz(path, mesh)
            self.assertEqual(again.vertices.shape, (21, 3))
            self.assertEqual(again.triangles.shape, (32, 3))

    def test_castle_towers(self):
        _, cand = _load("smithsonian-castle")
        s = cand.stats
        self.assertEqual(s.vertices, 373)
        self.assertEqual(s.triangles, 552)
        self.assertAlmostEqual(s.height, 44.49, places=2)
        self.assertAlmostEqual(s.dx, 134.28, places=1)
        self.assertAlmostEqual(s.dy, 43.17, places=1)
        self.assertGreater(s.zmax, 50)
        self.assertTrue(passes("castle", s))
        self.assertEqual(set(cand.mats.tolist()), {"stone"})

    def test_loc_dome(self):
        _, cand = _load("loc-jefferson")
        s = cand.stats
        self.assertEqual(s.vertices, 1612)
        self.assertEqual(s.triangles, 2560)
        self.assertAlmostEqual(s.height, 59.01, places=2)
        self.assertAlmostEqual(s.dx, 160.82, places=1)
        self.assertAlmostEqual(s.dy, 145.58, places=1)
        self.assertAlmostEqual(s.crown, 16.9, places=1)
        self.assertLess(s.crown, 0.25 * s.long)
        self.assertTrue(passes("dome", s))
        self.assertIn("copper", set(cand.mats.tolist()))
        self.assertGreater(int((cand.mats == "copper").sum()), 100)

    def test_white_house_block(self):
        _, cand = _load("white-house")
        s = cand.stats
        self.assertEqual(s.vertices, 202)
        self.assertEqual(s.triangles, 296)
        self.assertAlmostEqual(s.height, 27.78, places=2)
        self.assertAlmostEqual(s.dx, 202.82, places=1)
        self.assertAlmostEqual(s.dy, 65.00, places=1)
        self.assertTrue(passes("house", s))

    def test_capitol_dome(self):
        _, cand = _load("us-capitol")
        s = cand.stats
        self.assertEqual(s.vertices, 334)
        self.assertEqual(s.triangles, 505)
        self.assertAlmostEqual(s.height, 72.79, places=2)
        self.assertAlmostEqual(s.dx, 88.07, places=1)
        self.assertAlmostEqual(s.dy, 227.56, places=1)
        self.assertAlmostEqual(s.crown, 27.7, places=1)
        self.assertAlmostEqual(s.tip, 15.6, places=1)
        self.assertTrue(passes("capitol", s))
        self.assertGreater(int((cand.mats == "metal").sum()), 100)
        self.assertNotIn("copper", set(cand.mats.tolist()))
        # A flat roof this long would keep a wide tip.
        slab = MeshStats(334, 505, 72.8, 18, 91, 88, 228, 228, 228, 0, 0)
        self.assertFalse(passes("capitol", slab))

    def test_cathedral(self):
        _, cand = _load("national-cathedral")
        s = cand.stats
        self.assertEqual(s.vertices, 279)
        self.assertEqual(s.triangles, 422)
        self.assertAlmostEqual(s.height, 82.95, places=2)
        self.assertAlmostEqual(s.dx, 147.70, places=1)
        self.assertAlmostEqual(s.dy, 140.92, places=1)
        self.assertAlmostEqual(s.tip, 22.2, places=1)
        self.assertGreater(s.zmax, 180.0)
        self.assertTrue(passes("cathedral", s))
        self.assertEqual(set(cand.mats.tolist()), {"stone"})
        slab = MeshStats(279, 422, 83, 110, 193, 148, 141, 148, 141, 0, 0)
        self.assertFalse(passes("cathedral", slab))


class GateTest(unittest.TestCase):
    def test_blended_spike_fails_the_gates(self):
        # Numbers measured on the CC BY Blended layer at these sites.
        castle_pad = MeshStats(126, 42, 0.4, 9.0, 9.4, 6, 6, 6, 6, 0, 0)
        castle_fragment = MeshStats(396, 132, 11.2, 9.5, 20.7, 14, 15, 14, 14, 0, 0)
        loc_flat = MeshStats(2484, 828, 3.6, 25.1, 28.7, 134, 143, 134, 134, 0, 0)
        self.assertFalse(passes("castle", castle_pad))
        self.assertFalse(passes("castle", castle_fragment))
        self.assertFalse(passes("dome", loc_flat))
        self.assertFalse(passes("obelisk", MeshStats(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0)))
        self.assertFalse(passes("house", MeshStats(78, 26, 0.4, 17.3, 17.7, 8, 7, 8, 7, 0, 0)))

    def test_prefers_blended_only_when_that_candidate_exists(self):
        _, slp = _load("washington-monument")
        blended = candidate_from_feature(
            decode_geometry(gzip.decompress((FIX / BY_ID["washington-monument"]["file"]).read_bytes())),
            0,
            np.asarray(BY_ID["washington-monument"]["anchor"], dtype=np.float64),
            kind="obelisk",
            layer="blended",
            node_id="fixture",
            attribution="fixture",
        )
        self.assertEqual(prefer(blended, slp).layer, "blended")
        self.assertEqual(prefer(None, slp).layer, "slp")
        self.assertIsNone(prefer(None, None))

    def test_redaction_fill_is_off_unless_asked(self):
        default = [item.id for item in targets(False)]
        self.assertEqual(
            default,
            [
                "smithsonian-castle",
                "loc-jefferson",
                "washington-monument",
                "us-capitol",
                "national-cathedral",
            ],
        )
        filled = [item.id for item in targets(True)]
        self.assertEqual(
            filled,
            default + ["white-house", "treasury", "eisenhower-eob"],
        )

    def test_license_section_credits_both_layers(self):
        text = (ROOT / "cities" / "dc" / "DATA_LICENSES.md").read_text(encoding="utf8")
        start = text.index("## DC 2010 layer")
        end = text.index("## Live feeds")
        section = text[start:end]
        self.assertIn("CC BY 4.0", section)
        self.assertIn("CyberCity3D", section)
        self.assertIn("Office of Planning", section)
        self.assertIn("CC3D_REDACTION_FILL", section)
        self.assertIn("off", section.lower())


if __name__ == "__main__":
    unittest.main()
