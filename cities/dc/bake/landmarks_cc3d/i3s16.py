"""I3S 1.6 geometry buffer decoder.

Both of DC's older building layers publish this layout in ``geometries/0``:

* Buildings_SLP is an I3S 1.6 scene (no Draco).
* The CC BY 4.0 Blended scene is I3S 1.10 and publishes the same uncompressed
  buffer beside a Draco buffer. This module reads the uncompressed one.

Layout (little-endian), matching the services' ``defaultGeometrySchema``:

* header: ``vertexCount`` UInt32, ``featureCount`` UInt32
* per vertex, in order: position Float32x3, normal Float32x3, uv0 Float32x2, color UInt8x4
* per feature, in order: id UInt64, faceRange UInt32x2

``faceRange`` is an inclusive triangle index ``[start, end]``. Triangle ``t``
uses vertices ``3t, 3t+1, 3t+2`` (a non-indexed triangle list).
"""
from __future__ import annotations

import gzip
import struct

import numpy as np

_POS, _NRM, _UV, _COL = 12, 12, 8, 4
_VERT_STRIDE = _POS + _NRM + _UV + _COL  # 36
_FEAT_STRIDE = 8 + 8  # id + faceRange


class I3SError(ValueError):
    pass


class I3SGeometry:
    def __init__(self, positions: np.ndarray, feature_ids: np.ndarray, face_ranges: np.ndarray):
        self.positions = positions
        self.feature_ids = feature_ids
        self.face_ranges = face_ranges

    def __len__(self) -> int:
        return int(len(self.feature_ids))


def _unwrap(buf: bytes) -> bytes:
    if len(buf) >= 2 and buf[:2] == b"\x1f\x8b":
        try:
            return gzip.decompress(buf)
        except OSError as exc:
            raise I3SError("geometry gzip payload is truncated") from exc
    return buf


def decode_geometry(buf: bytes) -> I3SGeometry:
    """Decode one I3S 1.6 geometry buffer, gzip-wrapped or raw."""
    raw = _unwrap(buf)
    if len(raw) < 8:
        raise I3SError("geometry buffer shorter than the 8-byte header")
    vertex_count, feature_count = struct.unpack_from("<II", raw, 0)
    expected = 8 + _VERT_STRIDE * vertex_count + _FEAT_STRIDE * feature_count
    if len(raw) != expected:
        raise I3SError(
            f"geometry size {len(raw)} != {expected} "
            f"(vertices={vertex_count}, features={feature_count})"
        )
    if vertex_count % 3 != 0:
        raise I3SError(f"vertexCount {vertex_count} is not a triangle list")
    pos = np.frombuffer(raw[8 : 8 + _POS * vertex_count], dtype="<f4").reshape(-1, 3).astype(np.float64, copy=True)
    feat_at = 8 + _VERT_STRIDE * vertex_count
    ids = np.frombuffer(raw[feat_at : feat_at + 8 * feature_count], dtype="<u8").astype(np.uint64, copy=True)
    ranges = np.frombuffer(
        raw[feat_at + 8 * feature_count : feat_at + _FEAT_STRIDE * feature_count],
        dtype="<u4",
    ).reshape(-1, 2).astype(np.int64, copy=True)
    ntri = vertex_count // 3
    if feature_count and (np.any(ranges[:, 0] < 0) or np.any(ranges[:, 1] < ranges[:, 0]) or np.any(ranges[:, 1] >= ntri)):
        raise I3SError("faceRange does not lie inside the triangle list")
    return I3SGeometry(pos, ids, ranges)


def feature_arrays(geom: I3SGeometry, index: int) -> tuple[np.ndarray, np.ndarray]:
    """Positions and soup triangles for one feature. Triangles index the slice."""
    if index < 0 or index >= len(geom):
        raise I3SError(f"feature index {index} out of range")
    start, end = (int(geom.face_ranges[index, 0]), int(geom.face_ranges[index, 1]))
    v0 = 3 * start
    v1 = 3 * (end + 1)
    pos = geom.positions[v0:v1]
    ntri = (v1 - v0) // 3
    triangles = np.arange(ntri * 3, dtype=np.int32).reshape(-1, 3)
    return pos, triangles


def carve_feature(buf: bytes, feature_index: int) -> bytes:
    """Standalone geometry buffer containing a single feature (uncompressed)."""
    raw = _unwrap(buf)
    geom = decode_geometry(raw)
    if feature_index < 0 or feature_index >= len(geom):
        raise I3SError(f"feature index {feature_index} out of range")
    vertex_count = struct.unpack_from("<I", raw, 0)[0]
    start, end = (int(geom.face_ranges[feature_index, 0]), int(geom.face_ranges[feature_index, 1]))
    v0 = 3 * start
    v1 = 3 * (end + 1)
    count = v1 - v0

    def plane(offset: int, stride: int) -> bytes:
        base = offset
        return raw[base + v0 * stride : base + v1 * stride]

    pos = plane(8, _POS)
    normal = plane(8 + _POS * vertex_count, _NRM)
    uv = plane(8 + (_POS + _NRM) * vertex_count, _UV)
    color = plane(8 + (_POS + _NRM + _UV) * vertex_count, _COL)
    ntri = count // 3
    header = struct.pack("<II", count, 1)
    feat = struct.pack("<QII", int(geom.feature_ids[feature_index]), 0, ntri - 1)
    return header + pos + normal + uv + color + feat
