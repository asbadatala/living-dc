import { bearing } from '../../../../server/src/core/adapter.ts';
import { transitLabel } from '../../../../server/src/adapters/transit/_gtfs.ts';
import { inBounds, type Entity } from '../../../../shared/model.ts';
import { toLat, toLon, toX, toZ } from '../../../../shared/geo.ts';

/** WMATA line code to the baked route id, the card name, and the line color in metrorail.json. */
export const LINES: Record<string, { id: string; name: string; color: string }> = {
  RD: { id: 'R', name: 'Red Line', color: '#C80F2D' },
  OR: { id: 'O', name: 'Orange Line', color: '#ED8B00' },
  BL: { id: 'B', name: 'Blue Line', color: '#009CDE' },
  SV: { id: 'S', name: 'Silver Line', color: '#919D9D' },
  GR: { id: 'G', name: 'Green Line', color: '#00B140' },
  YL: { id: 'Y', name: 'Yellow Line', color: '#FFD100' },
};

const HIDE = new Set(['', 'NO', 'N/A', 'NULL', 'NONE', 'NA']);

/** A revenue line. Null, blank, and NO are non-revenue and are not drawn. */
export function lineOf(code: unknown): { id: string; name: string; color: string } | null {
  if (code == null) return null;
  const c = String(code).trim().toUpperCase();
  if (HIDE.has(c)) return null;
  return LINES[c] ?? null;
}

/** Station name in title case. A code with no name is omitted, never shown. */
export function namedStation(code: unknown, names: Record<string, string>): string | undefined {
  if (code == null) return undefined;
  const c = String(code).trim().toUpperCase();
  if (!c || HIDE.has(c)) return undefined;
  const raw = names[c] ?? names[String(code).trim()];
  if (!raw) return undefined;
  const name = transitLabel(raw);
  if (!name || name.toUpperCase().replace(/[^A-Z0-9]/g, '') === c.replace(/[^A-Z0-9]/g, '')) return undefined;
  return name;
}

export interface LineGeom { id: string; pts: [number, number][] }

export function metroLines(metro: { routes: { id: string; lines: number[][][] }[] }): LineGeom[] {
  return metro.routes.map((r) => ({ id: r.id, pts: (r.lines[0] ?? []).map((p) => [p[0], p[1]] as [number, number]) }));
}

export interface Chain { id: string; x: number[]; z: number[]; s: number[]; len: number }

function chainOf(line: LineGeom): Chain | null {
  const pts = line.pts.filter((p) => p.length >= 2);
  if (pts.length < 2) return null;
  const x = pts.map((p) => p[0]), z = pts.map((p) => p[1]), s = [0];
  for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + Math.hypot(x[i] - x[i - 1], z[i] - z[i - 1]));
  const len = s[s.length - 1];
  return len > 1 ? { id: line.id, x, z, s, len } : null;
}

function project(c: Chain, x: number, z: number): { s: number; d: number } {
  let bd = Infinity, bs = 0;
  for (let i = 0; i < c.x.length - 1; i++) {
    const dx = c.x[i + 1] - c.x[i], dz = c.z[i + 1] - c.z[i], l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - c.x[i]) * dx + (z - c.z[i]) * dz) / l2));
    const d = Math.hypot(x - (c.x[i] + dx * t), z - (c.z[i] + dz * t));
    if (d < bd) { bd = d; bs = c.s[i] + Math.hypot(dx, dz) * t; }
  }
  return { s: bs, d: bd };
}

function at(c: Chain, s: number): { x: number; z: number } {
  const u = Math.max(0, Math.min(c.len, s));
  let i = 1;
  while (i < c.s.length - 1 && c.s[i] < u) i++;
  const a = i - 1, span = c.s[i] - c.s[a] || 1, t = (u - c.s[a]) / span;
  return { x: c.x[a] + (c.x[i] - c.x[a]) * t, z: c.z[a] + (c.z[i] - c.z[a]) * t };
}

function spotAt(c: Chain, s: number): { lat: number; lon: number; s: number; lineId: string } | null {
  const p = at(c, s), lat = toLat(p.z), lon = toLon(p.x);
  if (!inBounds(lat, lon)) return null;
  return { lat, lon, s, lineId: c.id };
}

export interface RouteCircuit { seq: number; id: number; station?: string }
export interface StdRoute { line: string; track: number; circuits: RouteCircuit[] }
export interface CircuitNode { id: number; neighbors: number[] }

export interface Spot { lat: number; lon: number; s: number; lineId: string }
export interface LineOrder { lineId: string; circuits: { id: number; seq: number; s: number; station?: string }[] }
export interface Placement { byLine: Map<string, Spot>; byId: Map<number, Spot>; orders: LineOrder[]; chains: Map<string, Chain> }

const STATION_SNAP_M = 350;

function median(xs: number[]): number {
  if (!xs.length) return 80;
  const a = [...xs].sort((x, y) => x - y);
  return a[Math.floor(a.length / 2)] ?? 80;
}

/** Place standard-route circuits on the baked line, then circuits that only the neighbor graph knows. */
export function placeCircuits(
  routes: StdRoute[],
  nodes: CircuitNode[],
  stations: Record<string, { lat: number; lon: number }>,
  lines: LineGeom[],
): Placement {
  const chains = new Map<string, Chain>();
  for (const line of lines) { const c = chainOf(line); if (c) chains.set(c.id, c); }
  const byLine = new Map<string, Spot>(), byId = new Map<number, Spot>(), orders: LineOrder[] = [], spacing = new Map<string, number>();

  for (const route of routes) {
    const info = LINES[route.line];
    const chain = info ? chains.get(info.id) : undefined;
    if (!info || !chain) continue;
    const ordered = [...route.circuits].filter((c) => Number.isFinite(c.seq) && Number.isFinite(c.id)).sort((a, b) => a.seq - b.seq);
    const anchors: { seq: number; s: number }[] = [];
    for (const c of ordered) {
      if (!c.station) continue;
      const st = stations[c.station];
      if (!st) continue;
      const p = project(chain, toX(st.lon), toZ(st.lat));
      if (p.d > STATION_SNAP_M) continue;
      if (anchors.at(-1)?.seq === c.seq) continue;
      anchors.push({ seq: c.seq, s: p.s });
    }
    if (!anchors.length) continue;
    const steps: number[] = [];
    for (let i = 0; i < anchors.length - 1; i++) {
      const dq = anchors[i + 1].seq - anchors[i].seq;
      if (dq) steps.push((anchors[i + 1].s - anchors[i].s) / dq);
    }
    const step = Math.abs(median(steps)) || 80;
    spacing.set(info.id, step);

    const chainage = (seq: number): number | null => {
      if (anchors.length >= 2) {
        for (let i = 0; i < anchors.length - 1; i++) {
          const a = anchors[i], b = anchors[i + 1];
          if (seq >= Math.min(a.seq, b.seq) && seq <= Math.max(a.seq, b.seq) && a.seq !== b.seq) {
            return a.s + ((seq - a.seq) / (b.seq - a.seq)) * (b.s - a.s);
          }
        }
      }
      const edge = seq <= anchors[0].seq ? anchors[0] : anchors[anchors.length - 1];
      const other = anchors.length > 1 ? (seq <= anchors[0].seq ? anchors[1] : anchors[anchors.length - 2]) : undefined;
      const ds = other && other.seq !== edge.seq ? (edge.s - other.s) / (edge.seq - other.seq) : step;
      if (anchors.length === 1 && Math.abs(seq - edge.seq) > 3) return null;
      const s = edge.s + (seq - edge.seq) * ds;
      if (s < 0 || s > chain.len) return null;
      return s;
    };

    const row: LineOrder = { lineId: info.id, circuits: [] };
    for (const c of ordered) {
      const s = chainage(c.seq);
      if (s == null) continue;
      const spot = spotAt(chain, s);
      if (!spot) continue;
      byLine.set(`${info.id}:${c.id}`, spot);
      if (!byId.has(c.id)) byId.set(c.id, spot);
      row.circuits.push({ id: c.id, seq: c.seq, s, station: c.station });
    }
    if (row.circuits.length) orders.push(row);
  }

  const graph = new Map<number, number[]>();
  for (const n of nodes) graph.set(n.id, n.neighbors.filter((id) => id !== n.id && Number.isFinite(id)));
  // A circuit the standard route did not place is filled per line. The anchor has to be on that same line,
  // so a Blue train never inherits a Silver or Orange spot from a shared neighbor.
  for (const [lineId, chain] of chains) {
    const onLine = (id: number) => byLine.get(`${lineId}:${id}`);
    for (const n of nodes) {
      if (!Number.isFinite(n.id) || onLine(n.id)) continue;
      const q: { id: number; depth: number }[] = [{ id: n.id, depth: 0 }];
      const seen = new Set<number>([n.id]);
      let found: { id: number; depth: number } | null = null;
      while (q.length) {
        const cur = q.shift()!;
        if (cur.depth > 0 && onLine(cur.id)) { found = cur; break; }
        if (cur.depth >= 4) continue;
        for (const nb of graph.get(cur.id) ?? []) {
          if (seen.has(nb)) continue;
          seen.add(nb);
          q.push({ id: nb, depth: cur.depth + 1 });
        }
      }
      if (!found) continue;
      const anchor = onLine(found.id)!;
      const hop = (spacing.get(lineId) ?? 80) * found.depth;
      let s: number | null = null;
      for (const cand of [anchor.s + hop, anchor.s - hop]) {
        if (cand >= 0 && cand <= chain.len) { s = cand; break; }
      }
      if (s == null) { if (found.depth === 1) s = anchor.s; else continue; }
      const spot = spotAt(chain, s);
      if (!spot) continue;
      byLine.set(`${lineId}:${n.id}`, spot);
      if (!byId.has(n.id)) byId.set(n.id, spot);
    }
  }
  return { byLine, byId, orders, chains };
}

function northEast(chain: Chain, s0: number, s1: number): boolean {
  if (Math.abs(s1 - s0) < 1) return true;
  const a = at(chain, s0), b = at(chain, s1);
  const north = toLat(b.z) - toLat(a.z), east = toLon(b.x) - toLon(a.x);
  return Math.abs(north) >= Math.abs(east) ? north >= 0 : east >= 0;
}

function nextName(order: LineOrder, circuit: number, dest: string | undefined, direction: number, names: Record<string, string>, chain: Chain | undefined): string | undefined {
  const i = order.circuits.findIndex((c) => c.id === circuit);
  if (i < 0) return undefined;
  let step = 0;
  if (dest) {
    const j = order.circuits.findIndex((c) => c.station === dest);
    if (j >= 0 && j !== i) step = j > i ? 1 : -1;
  }
  if (!step && chain && (direction === 1 || direction === 2) && order.circuits.length > 1) {
    const sample = i < order.circuits.length - 1 ? order.circuits[i + 1] : order.circuits[i - 1];
    const plus = i < order.circuits.length - 1;
    const ne = northEast(chain, order.circuits[i].s, sample.s);
    const plusIsNE = plus ? ne : !ne;
    step = (direction === 1) === plusIsNE ? 1 : -1;
  }
  if (!step) return undefined;
  for (let k = i + step; k >= 0 && k < order.circuits.length; k += step) {
    const name = namedStation(order.circuits[k].station, names);
    if (name) return name;
  }
  return undefined;
}

export interface TrainIn {
  id: string;
  cars?: number;
  direction?: number;
  circuit: number;
  dest?: string | null;
  line?: string | null;
}

function num(v: unknown): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return n;
}

function code(v: unknown): string | undefined {
  if (v == null) return undefined;
  const s = String(v).trim().toUpperCase();
  return s && !HIDE.has(s) ? s : undefined;
}

export function parseStations(body: unknown): { coords: Record<string, { lat: number; lon: number }>; names: Record<string, string> } {
  const rows = body && typeof body === 'object' && Array.isArray((body as { Stations?: unknown }).Stations) ? (body as { Stations: unknown[] }).Stations : [];
  const coords: Record<string, { lat: number; lon: number }> = {}, names: Record<string, string> = {};
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const r = row as Record<string, unknown>;
    const id = code(r.Code);
    const name = typeof r.Name === 'string' ? r.Name.trim() : '';
    const lat = num(r.Lat), lon = num(r.Lon);
    if (!id || !name) continue;
    names[id] = name;
    if (Number.isFinite(lat) && Number.isFinite(lon)) coords[id] = { lat, lon };
  }
  return { coords, names };
}

export function parseRoutes(body: unknown): StdRoute[] {
  const rows = body && typeof body === 'object' && Array.isArray((body as { StandardRoutes?: unknown }).StandardRoutes)
    ? (body as { StandardRoutes: unknown[] }).StandardRoutes : [];
  const out: StdRoute[] = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const r = row as Record<string, unknown>;
    const line = code(r.LineCode);
    const list = Array.isArray(r.TrackCircuits) ? r.TrackCircuits : [];
    const circuits: RouteCircuit[] = [];
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const c = item as Record<string, unknown>;
      const seq = num(c.SeqNum), id = num(c.CircuitId);
      if (!Number.isFinite(seq) || !Number.isFinite(id)) continue;
      circuits.push({ seq, id, station: code(c.StationCode) });
    }
    if (line && circuits.length) out.push({ line, track: num(r.TrackNum) || 0, circuits });
  }
  return out;
}

export function parseCircuits(body: unknown): CircuitNode[] {
  const rows = body && typeof body === 'object' && Array.isArray((body as { TrackCircuits?: unknown }).TrackCircuits)
    ? (body as { TrackCircuits: unknown[] }).TrackCircuits : [];
  const out: CircuitNode[] = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const r = row as Record<string, unknown>;
    const id = num(r.CircuitId);
    if (!Number.isFinite(id)) continue;
    const neighbors: number[] = [];
    for (const group of Array.isArray(r.Neighbors) ? r.Neighbors : []) {
      if (!group || typeof group !== 'object') continue;
      for (const n of Array.isArray((group as { CircuitIds?: unknown }).CircuitIds) ? (group as { CircuitIds: unknown[] }).CircuitIds : []) {
        const v = num(n);
        if (Number.isFinite(v)) neighbors.push(v);
      }
    }
    out.push({ id, neighbors });
  }
  return out;
}

export function parseTrains(body: unknown): TrainIn[] {
  const rows = body && typeof body === 'object' && Array.isArray((body as { TrainPositions?: unknown }).TrainPositions)
    ? (body as { TrainPositions: unknown[] }).TrainPositions : [];
  const out: TrainIn[] = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const r = row as Record<string, unknown>;
    const id = String(r.TrainId ?? '').trim();
    const circuit = num(r.CircuitId);
    if (!id || !Number.isFinite(circuit)) continue;
    const cars = num(r.CarCount);
    const direction = num(r.DirectionNum);
    out.push({
      id, circuit, cars: Number.isFinite(cars) ? cars : 0, direction: Number.isFinite(direction) ? direction : 0,
      dest: r.DestinationStationCode == null ? null : String(r.DestinationStationCode),
      line: r.LineCode == null ? null : String(r.LineCode),
    });
  }
  return out;
}

/** Real-feed-shaped payloads to train entities on the baked lines. Non-revenue trains are left out. */
export function trainsFromFeeds(raw: { positions: unknown; routes: unknown; circuits: unknown; stations: unknown }, lines: LineGeom[], now: number): Entity[] {
  const { coords, names } = parseStations(raw.stations);
  const placed = placeCircuits(parseRoutes(raw.routes), parseCircuits(raw.circuits), coords, lines);
  const out: Entity[] = [];
  for (const train of parseTrains(raw.positions)) {
    const line = lineOf(train.line);
    if (!line) continue;
    const spot = placed.byLine.get(`${line.id}:${train.circuit}`);
    if (!spot || !inBounds(spot.lat, spot.lon)) continue;
    const order = placed.orders.find((o) => o.lineId === line.id && o.circuits.some((c) => c.id === train.circuit));
    const dest = code(train.dest);
    const chain = placed.chains.get(line.id);
    const toward = namedStation(dest, names);
    const next = order && chain ? nextName(order, train.circuit, dest, train.direction ?? 0, names, chain) : undefined;
    let heading: number | undefined;
    if (order && chain) {
      const here = order.circuits.find((c) => c.id === train.circuit);
      const destIdx = dest ? order.circuits.findIndex((c) => c.station === dest) : -1;
      const hereIdx = order.circuits.findIndex((c) => c.id === train.circuit);
      const target = destIdx >= 0 && hereIdx >= 0 ? order.circuits[destIdx] : undefined;
      const sign = here && target && target.s !== here.s ? Math.sign(target.s - here.s) : 1;
      if (here) {
        const ahead = at(chain, Math.max(0, Math.min(chain.len, here.s + sign * 30)));
        heading = bearing(spot.lat, spot.lon, toLat(ahead.z), toLon(ahead.x));
      }
    }
    const cars = train.cars && train.cars > 0 && train.cars <= 16 ? Math.round(train.cars) : undefined;
    const props: Record<string, unknown> = {
      metro: 'rail', route: line.id, line: line.name, color: line.color, agency: 'WMATA', url: 'https://www.wmata.com/',
    };
    if (toward) props.to = toward;
    if (next) props.stop = next;
    if (cars) props.cars = cars;
    if (train.direction === 1 || train.direction === 2) props.dir = train.direction;
    out.push({
      id: `wmata-rail:${train.id}`, kind: 'subway', source: 'wmata-rail', basis: 'observed', label: line.name,
      lat: spot.lat, lon: spot.lon, heading, t: now, expires: now + 40_000, props,
    });
  }
  return out;
}
