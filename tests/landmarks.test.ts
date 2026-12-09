import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'fs';
import { gunzipSync } from 'zlib';
import { join } from 'path';
import { decodeTile } from '../web/src/engine/codec.ts';
import {
  MONUMENT, STONE, WHITE,
  keepFootprints, landmarkGround, landmarkHeight, landmarkKind, landmarkModelAt, landmarkSearchAliases, obeliskMesh, raiseReflectingPool, repairLandmarkTile, routeLandmarkPick, suppressLandmarkOverlaps, tilesKeptNear,
  type Built,
} from '../web/src/engine/landmarks.ts';
import { landmarkScore } from '../web/src/ui/search.ts';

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
  function vert(east: number, north: number, up: number): number[] {
    return [Math.round(east * 16), Math.round(up * 16), Math.round(-north * 16), Math.round(up * 8)];
  }
  it('keeps the surveyed mesh, seats it on the lawn, and paints it white', () => {
    // Eaves at 18 m, a ridge at 21 m, a chimney at 23 m. Wider than the old flat block.
    const all = [vert(-45, -25, 0), vert(45, -25, 0), vert(45, 25, 18), vert(-45, 25, 18), vert(0, 0, 21), vert(12, 8, 23)];
    const s = {
      p: Int16Array.from(all.flat()),
      a: new Uint8Array(all.length * 4),
      i: Uint16Array.from([0, 1, 4, 2, 3, 5]),
      info: Int16Array.from([
        Math.round(-45 * 4), Math.round(-25 * 4), Math.round(45 * 4), Math.round(25 * 4), 0, Math.round(23 * 4), 1,
      ]),
    };
    expect(repairLandmarkTile({ names: ['', 'white-house'] }, s, 0, 0, () => 17)).toBe(true);
    expect(s.p.length / 4).toBe(all.length);
    const ups = [...Array(s.p.length / 4)].map((_, i) => s.p[i * 4 + 1] / 16);
    expect(Math.min(...ups)).toBeCloseTo(17, 0);
    expect(Math.max(...ups)).toBeCloseTo(40, 0);
    const ridge = ups.filter((z) => Math.abs(z - 38) < 0.2);
    expect(ridge.length).toBe(1);
    expect(s.a[4 * 4 + 3]).toBe(WHITE);
    expect(s.a[0]).toBe(3);
    const east = [...Array(s.p.length / 4)].map((_, i) => s.p[i * 4] / 16);
    expect(Math.max(...east) - Math.min(...east)).toBeCloseTo(90, 0);
    expect(s.info[4] / 4).toBeCloseTo(17, 0);
    expect(s.info[5] / 4).toBeCloseTo(40, 0);
  });
});

describe('seating landmarks modelled from zero', () => {
  function vert(east: number, north: number, up: number): number[] {
    return [Math.round(east * 16), Math.round(up * 16), Math.round(-north * 16), Math.round(up * 8)];
  }
  function tile(base: number, top: number, name: string) {
    const all = [vert(-60, -30, base), vert(60, -30, base), vert(60, 30, base), vert(-60, 30, base), vert(0, 0, top)];
    return {
      head: { names: ['', name] },
      s: {
        p: Int16Array.from(all.flat()),
        a: new Uint8Array(all.length * 4),
        i: Uint16Array.from([0, 1, 4, 2, 3, 4]),
        info: Int16Array.from([-60 * 4, -30 * 4, 60 * 4, 30 * 4, base * 4, top * 4, 1]),
      },
    };
  }
  // Capitol Hill: about 15 m on the west front and 27 m on the east plaza.
  const hill = (east: number) => (east < 500 ? 15 : 27); // tile 0_0 is centred on 500 m east
  it('stands the Capitol on the lowest ground under it, so its wings are not buried', () => {
    const { head, s } = tile(0, 88, 'us-capitol');
    expect(repairLandmarkTile(head, s, 0, 0, hill)).toBe(true);
    const ups = [...Array(s.p.length / 4)].map((_, i) => s.p[i * 4 + 1] / 16);
    expect(Math.min(...ups)).toBeCloseTo(15, 1);
    expect(Math.max(...ups)).toBeCloseTo(103, 1);
    expect(s.info[4] / 4).toBeCloseTo(15, 1);
    expect(s.info[5] / 4).toBeCloseTo(103, 1);
    expect(s.a[4 * 4 + 3]).toBe(STONE);
  });
  it('leaves a mesh that already carries its elevation where it is', () => {
    const { head, s } = tile(25, 84, 'loc-jefferson');
    repairLandmarkTile(head, s, 0, 0, () => 25.3);
    const ups = [...Array(s.p.length / 4)].map((_, i) => s.p[i * 4 + 1] / 16);
    expect(Math.min(...ups)).toBeCloseTo(25, 1);
    expect(s.info[4] / 4).toBeCloseTo(25, 1);
  });
  it('never sinks a mesh into the ground', () => {
    const { head, s } = tile(30, 60, 'lincoln-memorial');
    repairLandmarkTile(head, s, 0, 0, () => 10);
    expect(s.info[4] / 4).toBeCloseTo(30, 1);
  });
});

function isInjected(name: string): boolean {
  return name.includes('©') || landmarkKind(name) !== null;
}

describe('pinned DC pack', () => {
  const dir = join(process.cwd(), 'web/public/city/b');
  const pack = existsSync(dir);
  (pack ? it : it.skip)('has no generic pick box overlapping an injected landmark after client repair', () => {
    for (const f of readdirSync(dir)) {
      if (!f.endsWith('.bin.gz')) continue;
      const u = gunzipSync(readFileSync(join(dir, f)));
      const { head, s } = decodeTile(u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength));
      if (!s.info) continue;
      const [tx, ty] = f.replace('.bin.gz', '').split('_').map(Number);
      const state = { p: s.p!.slice(), a: s.a!.slice(), i: s.i!.slice(), info: s.info!.slice() };
      repairLandmarkTile(head, state, tx, ty);
      suppressLandmarkOverlaps(head, state, tx, ty);
      const names = head.names ?? [], info = state.info;
      const cx = tx * 1000 + 500, cz = -(ty * 1000 + 500);
      const boxes: { nm: string; inj: boolean; box: { x0: number; x1: number; z0: number; z1: number } }[] = [];
      for (let r = 0; r < info.length / 7; r++) {
        const nm = names[info[r * 7 + 6]] ?? '';
        boxes.push({
          nm, inj: isInjected(nm),
          box: {
            x0: cx + info[r * 7] / 4, x1: cx + info[r * 7 + 2] / 4,
            z0: cz - info[r * 7 + 3] / 4, z1: cz - info[r * 7 + 1] / 4,
          },
        });
      }
      for (const lm of boxes.filter((b) => b.inj)) {
        for (const sh of boxes.filter((b) => !b.inj)) {
          const x0 = Math.max(lm.box.x0, sh.box.x0), x1 = Math.min(lm.box.x1, sh.box.x1);
          const z0 = Math.max(lm.box.z0, sh.box.z0), z1 = Math.min(lm.box.z1, sh.box.z1);
          expect(x1 <= x0 || z1 <= z0, `${f}: ${lm.nm} still overlaps ${sh.nm}`).toBe(true);
        }
      }
    }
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
  it('drops a generic shell that shares a landmark footprint', () => {
    const credited = [vert(0, 0, 0), vert(18, 0, 0), vert(18, 14, 169), vert(0, 14, 169)];
    const shell = [vert(1, 1, 0), vert(22, 1, 0), vert(22, 16, 169), vert(1, 16, 169)];
    const all = [...credited, ...shell];
    const p = Int16Array.from(all.flat());
    const a = new Uint8Array(all.length * 4);
    const faces = [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7];
    const info = Int16Array.from([
      Math.round(0 * 4), Math.round(0 * 4), Math.round(18 * 4), Math.round(14 * 4), 0, Math.round(169 * 4), 1,
      Math.round(1 * 4), Math.round(1 * 4), Math.round(22 * 4), Math.round(16 * 4), 0, Math.round(169 * 4), 2,
    ]);
    const s = { p, a, i: Uint16Array.from(faces), info };
    const head = { names: ['', 'Washington Monument · © OpenStreetMap contributors', 'i3s-530-0'] };
    expect(suppressLandmarkOverlaps(head, s, 0, 0)).toBe(true);
    expect(s.info.length / 7).toBe(1);
    expect(s.i.length).toBe(6);
  });

  it('reads the Cathedral and the Castle above sea level', () => {
    expect(landmarkGround(110.5, true, 0)).toBe(110.5);
    expect(Math.round(110.5 * 3.281)).toBe(363);
    expect(landmarkGround(7.3, true, 0)).toBeCloseTo(7.3, 5);
    expect(Math.round(7.3 * 3.281)).toBe(24);
    expect(landmarkGround(0, true, 12.4)).toBe(12.4);
    expect(landmarkGround(0, false, 114.75)).toBe(114.75);
    expect(landmarkGround(null, false, 9.3)).toBe(9.3);
  });
  it('uses the obelisk apex for the Monument, so both cards say 555 ft', () => {
    expect(Math.round(landmarkHeight('Washington Monument', 4, 173.25, 169) * 3.281)).toBe(555);
    expect(Math.round(landmarkHeight('Washington Monument', 0, MONUMENT.apex, 169) * 3.281)).toBe(555);
    expect(Math.round(169 * 3.281)).toBe(554);
  });

  const genericName = (n: string) => !n || n.startsWith('i3s-') || /^[a-z0-9]+(-[a-z0-9]+)*$/.test(n);
  const models = [
    { name: 'Washington Monument', x: -7, z: -1, r: 40, h: 169.164, credit: 'OpenStreetMap contributors' },
    { name: 'Jefferson Memorial', x: -111, z: 896, r: 80, h: 39, credit: 'OpenStreetMap contributors' },
    { name: 'Smithsonian Castle', x: 792, z: 146, r: 90, h: 44, credit: 'CyberCity3D' },
  ];

  it('routes slug and credited picks to the Landmark card metadata', () => {
    const credited = routeLandmarkPick(
      { name: 'Washington Monument · © OpenStreetMap contributors', x: 0, z: 0, base: 0, top: 169, id: 'a' },
      null,
      models,
      genericName,
    );
    expect(credited?.title).toBe('Washington Monument');
    const slug = routeLandmarkPick({ name: 'washington-monument', x: 30, z: 5, base: 0, top: 169, id: 'b' }, null, models, genericName);
    expect(slug?.title).toBe('Washington Monument');
    expect(slug?.credit).toContain('OpenStreetMap');
  });

  it('prefers the ground anchor when a named shell sits on the landmark edge', () => {
    const ground = { x: -111, z: 896 };
    const edge = routeLandmarkPick(
      { name: 'Some Federal Annex', x: 980, z: 812, base: 0, top: 28 },
      ground,
      models,
      genericName,
    );
    expect(edge?.title).toBe('Jefferson Memorial');
    expect(edge?.x).toBe(-111);
  });

  it('drops an uncredited slug pick box under a credited landmark', () => {
    const credited = [vert(0, 0, 0), vert(18, 0, 0), vert(18, 14, 169), vert(0, 14, 169)];
    const slug = [vert(0, 0, 0), vert(20, 0, 0), vert(20, 15, 169), vert(0, 15, 169)];
    const all = [...credited, ...slug];
    const info = Int16Array.from([
      Math.round(0 * 4), Math.round(0 * 4), Math.round(18 * 4), Math.round(14 * 4), 0, Math.round(169 * 4), 1,
      Math.round(0 * 4), Math.round(0 * 4), Math.round(20 * 4), Math.round(15 * 4), 0, Math.round(169 * 4), 2,
    ]);
    const s = { p: Int16Array.from(all.flat()), a: new Uint8Array(all.length * 4), i: Uint16Array.from([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]), info };
    const head = { names: ['', 'Washington Monument · © OpenStreetMap contributors', 'washington-monument'] };
    expect(suppressLandmarkOverlaps(head, s, 0, 0)).toBe(true);
    expect(s.info.length / 7).toBe(1);
  });

  it('indexes Smithsonian Castle in search aliases', () => {
    expect(landmarkSearchAliases('Smithsonian Castle')).toContain('smithsonian castle');
    expect(landmarkScore('smithsonian castle', 'Smithsonian Castle', landmarkSearchAliases('Smithsonian Castle'))).toBe(5);
    expect(landmarkModelAt(models, 792, 146)?.name).toBe('Smithsonian Castle');
  });
});
