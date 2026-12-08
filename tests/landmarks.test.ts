import { describe, expect, it } from 'vitest';
import {
  MONUMENT, PORTICO, RESIDENCE, STONE, WHITE, WINGS,
  keepFootprints, landmarkGround, landmarkKind, obeliskMesh, raiseReflectingPool, repairLandmarkTile, tilesKeptNear, whiteHouseMesh,
  type Built,
} from '../web/src/engine/landmarks.ts';

function widthAt(mesh: Built, z: number): number | null {
  const xs: number[] = [], ys: number[] = [];
  const v = mesh.east.map((e, i) => [e, mesh.north[i], mesh.up[i]]);
  for (let t = 0; t + 2 < mesh.idx.length; t += 3) {
    const p = [v[mesh.idx[t]], v[mesh.idx[t + 1]], v[mesh.idx[t + 2]]];
    for (let i = 0; i < 3; i++) {
      const a = p[i], b = p[(i + 1) % 3];
      if ((a[2] - z) * (b[2] - z) <= 0 && Math.abs(a[2] - b[2]) > 1e-6) {
        const u = (z - a[2]) / (b[2] - a[2]);
        xs.push(a[0] + (b[0] - a[0]) * u); ys.push(a[1] + (b[1] - a[1]) * u);
      }
    }
  }
  if (xs.length < 2) return null;
  return Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
}

describe('obelisk', () => {
  const mesh = obeliskMesh(0, 0);
  it('is a square shaft of the published height, tapering to an aluminium tip', () => {
    expect(Math.max(...mesh.up)).toBeCloseTo(MONUMENT.apex, 3);
    expect(widthAt(mesh, 1)).toBeCloseTo(MONUMENT.base, 1);
    expect(widthAt(mesh, 80)).toBeLessThan(MONUMENT.base - 2);
    expect(widthAt(mesh, 80)).toBeGreaterThan(MONUMENT.top);
    expect(widthAt(mesh, MONUMENT.shaft)).toBeCloseTo(MONUMENT.top, 1);
    expect(widthAt(mesh, MONUMENT.apex - 0.4)!).toBeLessThan(2);
    const dx = Math.max(...mesh.east) - Math.min(...mesh.east);
    const dy = Math.max(...mesh.north) - Math.min(...mesh.north);
    expect(dx).toBeCloseTo(dy, 5);
    expect(dx).toBeCloseTo(MONUMENT.base, 3);
  });
  it('paints the shaft as stone and only the tip as metal', () => {
    const stone = mesh.tint.filter((t, i) => mesh.up[i] < MONUMENT.apex - MONUMENT.tip - 0.01);
    const metal = mesh.tint.filter((t, i) => mesh.up[i] > MONUMENT.apex - 0.01);
    expect(new Set(stone)).toEqual(new Set([STONE]));
    expect(metal.length).toBeGreaterThan(0);
    expect(new Set(metal)).toEqual(new Set([WHITE]));
  });
});

describe('white house', () => {
  const mesh = whiteHouseMesh(0, 0);
  const south = -RESIDENCE.width / 2;
  it('stands the residence above the wings', () => {
    const roof = Math.max(...mesh.up);
    expect(roof).toBeGreaterThan(RESIDENCE.height);
    expect(roof).toBeLessThan(RESIDENCE.height + RESIDENCE.parapet + 0.2);
    const west = mesh.up.filter((_, i) => mesh.east[i] < -RESIDENCE.length / 2 - 2);
    const east = mesh.up.filter((_, i) => mesh.east[i] > RESIDENCE.length / 2 + 2);
    expect(west.length).toBeGreaterThan(0);
    expect(east.length).toBeGreaterThan(0);
    expect(Math.max(...west)).toBeCloseTo(WINGS.height, 2);
    expect(Math.max(...east)).toBeCloseTo(WINGS.height, 2);
    expect(Math.max(...west)).toBeLessThan(RESIDENCE.height - 5);
  });
  it('puts six columns on a south portico', () => {
    const xs: number[] = [];
    for (let i = 0; i < mesh.east.length; i++) {
      if (Math.abs(mesh.up[i] - PORTICO.columnTop) > 0.05) continue;
      if (mesh.north[i] > south - 1) continue;
      if (Math.abs(mesh.east[i]) > PORTICO.width / 2 + 0.2) continue;
      xs.push(mesh.east[i]);
    }
    xs.sort((a, b) => a - b);
    let groups = 0, prev = -1e9;
    for (const x of xs) { if (x - prev > 1.2) groups++; prev = x; }
    expect(groups).toBe(PORTICO.columns);
  });
});

describe('tile repair', () => {
  function vert(east: number, north: number, up: number, base = 0): number[] {
    return [Math.round(east * 16), Math.round(up * 16), Math.round(-north * 16), Math.round((up - base) * 8)];
  }
  it('replaces the monument hull, and paints the Capitol as stone', () => {
    const mono = [vert(0, 0, 0), vert(20, 0, 0), vert(20, 12, 0), vert(0, 12, 169), vert(10, 6, 169)];
    const cap = [vert(100, 100, 0), vert(140, 100, 0), vert(140, 160, 40), vert(100, 160, 40)];
    const other = [vert(400, 400, 0), vert(410, 400, 8), vert(410, 410, 8), vert(400, 410, 8)];
    const all = [...mono, ...cap, ...other];
    const p = Int16Array.from(all.flat());
    const a = new Uint8Array(all.length * 4);
    for (let i = 0; i < all.length; i++) { a[i * 4] = 4; a[i * 4 + 3] = 0; }
    const faces = [0, 1, 2, 0, 2, 3, 5, 6, 7, 5, 7, 8, 9, 10, 11, 9, 11, 12];
    const info = Int16Array.from([
      Math.round(0 * 4), Math.round(0 * 4), Math.round(20 * 4), Math.round(12 * 4), 0, Math.round(169 * 4), 1,
      Math.round(100 * 4), Math.round(100 * 4), Math.round(140 * 4), Math.round(160 * 4), 0, Math.round(40 * 4), 2,
      Math.round(400 * 4), Math.round(400 * 4), Math.round(410 * 4), Math.round(410 * 4), 0, Math.round(8 * 4), 3,
    ]);
    const s = { p, a, i: Uint16Array.from(faces), info };
    const head = { names: ['', 'washington-monument', 'us-capitol', 'some-office'] };
    expect(repairLandmarkTile(head, s, 0, 0)).toBe(true);
    expect(s.a[5 * 4 + 3]).toBe(STONE);
    expect(s.a[9 * 4 + 3]).toBe(0);
    const fresh = (z0: number, z1: number) => {
      const xs: number[] = [];
      for (let i = all.length; i < s.p.length / 4; i++) {
        const z = s.p[i * 4 + 1] / 16;
        if (z >= z0 && z <= z1) xs.push(s.p[i * 4] / 16);
      }
      return xs.length ? Math.max(...xs) - Math.min(...xs) : null;
    };
    expect(Math.max(...[...Array(s.p.length / 4)].map((_, i) => s.p[i * 4 + 1] / 16))).toBeGreaterThan(169);
    expect(fresh(0, 0.2)).toBeCloseTo(MONUMENT.base, 0);
    expect(fresh(MONUMENT.shaft - 0.2, MONUMENT.shaft + 0.2)).toBeCloseTo(MONUMENT.top, 0);
    expect(fresh(MONUMENT.apex - 0.2, MONUMENT.apex + 0.2)).toBe(0);
    const lifted = { p: Int16Array.from(all.flat()), a: new Uint8Array(all.length * 4), i: Uint16Array.from(faces), info: Int16Array.from(info) };
    repairLandmarkTile(head, lifted, 0, 0, () => 17);
    const ups: number[] = [];
    for (let i = all.length; i < lifted.p.length / 4; i++) ups.push(lifted.p[i * 4 + 1] / 16);
    expect(Math.min(...ups)).toBeCloseTo(17, 0);
    expect(Math.max(...ups)).toBeCloseTo(17 + MONUMENT.apex, 0);
  });
  it('paints a cornice vertex that shares a face, and leaves the next building', () => {
    const inside = [vert(0, 0, 10), vert(4, 0, 10)];
    const cornice = vert(8, 0, 12);
    const other = [vert(40, 40, 0), vert(48, 40, 8), vert(48, 48, 8)];
    const all = [...inside, cornice, ...other];
    const s = {
      p: Int16Array.from(all.flat()),
      a: new Uint8Array(all.length * 4),
      i: Uint16Array.from([0, 1, 2, 3, 4, 5]),
      info: Int16Array.from([0, 0, Math.round(5 * 4), Math.round(2 * 4), 0, Math.round(12 * 4), 1]),
    };
    repairLandmarkTile({ names: ['', 'us-capitol'] }, s, 0, 0);
    expect(s.a[2 * 4 + 3]).toBe(STONE);
    expect(s.a[3 * 4 + 3]).toBe(0);
  });
  it('recognises a credited label and the model tiles', () => {
    expect(landmarkKind('Washington Monument · © OpenStreetMap contributors')).toBe('obelisk');
    expect(landmarkKind('white-house')).toBe('white-house');
    expect(landmarkKind('i3s-624-11')).toBeNull();
    const tiles = tilesKeptNear([{ x: -7, z: -1, r: 40 }]);
    expect(tiles.has('0_-1')).toBe(true);
    expect(tiles.has('-1_0')).toBe(true);
    const feet = keepFootprints([{ x: -7, z: -1, r: 40 }, { x: -117, z: -910, r: 70 }]);
    const inside = (x: number, z: number, b: [number, number, number, number]) => Math.abs(x - b[0]) < b[2] && Math.abs(z - b[1]) < b[3];
    expect(inside(-4, 0, feet[0])).toBe(true);
    expect(inside(-182, -911, feet[1])).toBe(true);
  });
  it('lifts only the Reflecting Pool onto the terrain', () => {
    const ox = -500, on = -500;
    const put = (e: number, n: number, u: number) => [Math.round((e - ox) * 16), Math.round(u * 16), Math.round(-(n - on) * 16), 0];
    const pool = put(-800, -22, 1.625), other = put(100, -22, 1.625);
    const p = Int16Array.from([...pool, ...other]);
    expect(raiseReflectingPool(p, ox, on, () => 2.5)).toBe(1);
    expect(p[1] / 16).toBeGreaterThan(2.5);
    expect(p[5] / 16).toBeCloseTo(1.625, 5);
  });
  it('reads the Cathedral and the Castle above sea level', () => {
    expect(landmarkGround(110.5, true, 0)).toBe(110.5);
    expect(Math.round(110.5 * 3.281)).toBe(363);
    expect(landmarkGround(7.3, true, 0)).toBeCloseTo(7.3, 5);
    expect(Math.round(7.3 * 3.281)).toBe(24);
    expect(landmarkGround(0, false, 114.75)).toBe(114.75);
    expect(landmarkGround(null, false, 9.3)).toBe(9.3);
  });
});
