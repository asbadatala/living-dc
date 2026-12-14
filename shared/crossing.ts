/**
 * Line the Tour up with a real Metro train crossing the river. The film records every live update first and replays
 * them on its own clock (tools/dev/tour-film.mjs), so before rendering it already knows where each train will be at each moment. This finds the
 * moments a train of the right line is on or near the bridge, then picks when the replay should start so the ride step
 * begins as that train gets there. Nothing is moved or invented: the train in the shot is the real one, where it was.
 */

/** One recorded update: seconds since capture began, and the delta's moving entities. */
export type Recorded = [ms: number, delta: { up?: any[]; patch?: any[]; del?: string[] }];
/** A train near the bridge: when it came within range and left (seconds into the capture), how close it got and when. */
export interface Crossing { id: string; label: string; from: number; to: number; closest: number; at: number; toward: string }

import { toX, toZ } from './geo.ts';

const segDist = (x: number, z: number, a: number[], b: number[]) => {
  const dx = b[0] - a[0], dz = b[1] - a[1], L = dx * dx + dz * dz || 1; let f = ((x - a[0]) * dx + (z - a[1]) * dz) / L; f = Math.max(0, Math.min(1, f));
  return Math.hypot(x - a[0] - f * dx, z - a[1] - f * dz);
};

/**
 * Every stretch of time a train is within `near` metres of the bridge segment [a, b], from the recorded updates.
 * Positions are kept per train as they arrive (a full entity, or a patch of lat/lon), so the result follows the data.
 */
export function crossings(q: Recorded[], bridge: [number[], number[]], o: { source: string; label?: RegExp; near: number; start?: any[] }): Crossing[] {
  const pos = new Map<string, { lat: number; lon: number; label: string; to: string }>(), open = new Map<string, Crossing>(), out: Crossing[] = [];
  // trains already on the map when the capture began arrive only as patches, so seed them first
  for (const e of o.start ?? []) if (e?.source === o.source) pos.set(e.id, { lat: e.lat, lon: e.lon, label: e.label ?? '', to: String(e.props?.to ?? '') });
  const close = (id: string, t: number) => { const c = open.get(id); if (c) { c.to = t; if (c.to - c.from >= 1) out.push(c); open.delete(id); } };
  for (const [t, d] of q) {
    const s = t / 1000;
    for (const e of d.up ?? []) if (e?.source === o.source) pos.set(e.id, { lat: e.lat, lon: e.lon, label: e.label ?? '', to: String(e.props?.to ?? '') });
    for (const p of d.patch ?? []) { const e = pos.get(p.id); if (e) { if (p.lat != null) e.lat = p.lat; if (p.lon != null) e.lon = p.lon; if (p.props?.to) e.to = String(p.props.to); } }
    for (const id of d.del ?? []) { pos.delete(id); close(id, s); }
    for (const [id, e] of pos) {
      if (o.label && !o.label.test(e.label)) continue;
      const dist = segDist(toX(e.lon), toZ(e.lat), bridge[0], bridge[1]);
      const c = open.get(id);
      if (dist <= o.near) { if (!c) open.set(id, { id, label: e.label, from: s, to: s, closest: dist, at: s, toward: e.to }); else if (dist < c.closest) { c.closest = dist; c.at = s; } }
      else close(id, s);
    }
  }
  const end = q.length ? q[q.length - 1][0] / 1000 : 0; for (const id of [...open.keys()]) close(id, end);
  return out.sort((a, b) => a.closest - b.closest || a.from - b.from);
}

/**
 * When the replay should start (seconds into the capture) so the ride step, which begins `stepAt` seconds into the tour and
 * lasts `stepLen`, has the train near the bridge for most of it. The ideal start puts the train at its closest a little
 * after the camera arrives (`arrive` seconds in); a train near either end of the capture moves the start as far as the
 * capture allows. Null when the train would be near the bridge for less than `minNear` seconds of the step.
 */
export function startFor(c: Crossing, stepAt: number, tourLen: number, captured: number, stepLen = 14, arrive = 5, minNear = 5): number | null {
  const hi = captured - tourLen; if (hi < 0) return null;
  const start = Math.min(hi, Math.max(0, c.at - stepAt - arrive));
  // the part of the step after the camera has arrived, against the time the train is near
  const a = start + stepAt + arrive * 0.6, b = start + stepAt + stepLen, near = Math.min(b, c.to) - Math.max(a, c.from);
  return near >= minNear ? start : null;
}
