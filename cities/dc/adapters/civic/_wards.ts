import type { AdapterContext } from '../../../../server/src/core/adapter.ts';

const WARDS = 'https://maps2.dcgis.dc.gov/dcgis/rest/services/DCGIS_DATA/Administrative_Other_Boundaries_WebMercator/MapServer/53/query?where=1%3D1&outFields=WARD,NAME&returnGeometry=true&outSR=4326&f=geojson';

/** One ward: a simplified outer ring as [lat, lon], and the polygon centroid. */
export interface Ward { id: string; name: string; lat: number; lon: number; ring: [number, number][] }

function dist2(a: [number, number], b: [number, number], p: [number, number]) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1e-18;
  let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2;
  t = Math.max(0, Math.min(1, t));
  const x = a[0] + t * dx - p[0], y = a[1] + t * dy - p[1];
  return x * x + y * y;
}

/** Douglas–Peucker. `eps` is in degrees. */
export function simplify(pts: [number, number][], eps: number): [number, number][] {
  if (pts.length < 4) return pts.slice();
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  const e2 = eps * eps;
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let md = 0, mi = -1;
    for (let i = a + 1; i < b; i++) {
      const d = dist2(pts[a], pts[b], pts[i]);
      if (d > md) { md = d; mi = i; }
    }
    if (mi >= 0 && md > e2) { keep[mi] = 1; stack.push([a, mi], [mi, b]); }
  }
  const out = pts.filter((_, i) => keep[i]);
  return out.length >= 4 ? out : pts.slice();
}

function centroid(ring: [number, number][]): [number, number] {
  let a = 0, lat = 0, lon = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const c = ring[j][1] * ring[i][0] - ring[i][1] * ring[j][0];
    a += c; lon += (ring[j][1] + ring[i][1]) * c; lat += (ring[j][0] + ring[i][0]) * c;
  }
  if (!a) {
    const n = ring.length || 1;
    return [ring.reduce((s, p) => s + p[0], 0) / n, ring.reduce((s, p) => s + p[1], 0) / n];
  }
  return [lat / (3 * a), lon / (3 * a)];
}

function outer(g: { type?: string; coordinates?: number[][][] | number[][][][] }): [number, number][] {
  const polys: number[][][][] = g?.type === 'Polygon' ? [g.coordinates as number[][][]] : g?.type === 'MultiPolygon' ? (g.coordinates as number[][][][]) : [];
  let best: [number, number][] = [];
  for (const p of polys) {
    const ring = (p?.[0] ?? []).map(([lon, lat]) => [lat, lon] as [number, number]);
    if (ring.length > best.length) best = ring;
  }
  if (best.length > 1) {
    const a = best[0], b = best[best.length - 1];
    if (a[0] === b[0] && a[1] === b[1]) best = best.slice(0, -1);
  }
  return best;
}

/** Ward polygons from DC GIS, simplified and cached in sqlite. Not a file in the repo. */
export async function wards(ctx: AdapterContext): Promise<Ward[]> {
  const hit = ctx.cacheGet<Ward[]>('dc-wards-v1');
  if (hit?.length === 8 && hit.every((w) => w.ring?.length >= 4)) return hit;
  const d = await ctx.json<{ features?: { properties?: Record<string, unknown>; geometry?: { type?: string; coordinates?: number[][][] } }[] }>(WARDS, { timeoutMs: 60000 });
  const out: Ward[] = [];
  for (const f of d.features ?? []) {
    const raw = String(f.properties?.WARD ?? f.properties?.NAME ?? '');
    const id = raw.match(/[1-8]/)?.[0] ?? '';
    if (!id) continue;
    let ring = outer(f.geometry ?? {});
    if (ring.length < 4) continue;
    for (const eps of [0.0012, 0.0022, 0.004]) {
      const s = simplify(ring, eps);
      ring = s;
      if (s.length <= 80) break;
    }
    const [lat, lon] = centroid(ring);
    out.push({ id, name: `Ward ${id}`, lat, lon, ring });
  }
  if (out.length < 8) throw new Error(`ward boundaries incomplete (${out.length})`);
  ctx.cacheSet('dc-wards-v1', out, 30 * 86400e3);
  return out;
}
