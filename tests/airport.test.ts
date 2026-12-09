import { describe, expect, it } from 'vitest';
import { RUNWAY_HALF_WIDTH, runwayEnds, runwayLights } from '../web/src/engine/airport.ts';
import { CITY } from '../shared/city.ts';
import type { RunwayPair } from '../shared/city.ts';

// one runway, 2 km due north from the city centre
const lat0 = CITY.center.lat, lon0 = CITY.center.lon, dLat = 2000 / 111132;
const NS: RunwayPair[] = [['01', lat0, lon0, '19', lat0 + dLat, lon0]];
const near = (a: number, b: number, m = 1) => Math.abs(a - b) <= m;

describe('airfield lights', () => {
  it('measures runway ends in the scene frame', () => {
    const [e] = runwayEnds(NS);
    expect(near(e.ax, 0) && near(e.az, 0)).toBe(true);
    expect(near(e.bz, -2000, 5)).toBe(true); // north is -z
  });

  it('puts green at the landing end and red at the far end, facing the runway', () => {
    const L = runwayLights(NS), [e] = runwayEnds(NS);
    const at = (z: number) => L.filter((l) => near(l.z, z, 0.2) && Math.abs(l.x) <= RUNWAY_HALF_WIDTH + 0.1);
    // 1.5 m outside each threshold is green, 1.5 m inside is red
    expect(at(e.az + 1.5).every((l) => l.g > l.r)).toBe(true);
    expect(at(e.az - 1.5).every((l) => l.r > l.g)).toBe(true);
    expect(at(e.bz - 1.5).every((l) => l.g > l.r)).toBe(true);
    expect(at(e.bz + 1.5).every((l) => l.r > l.g)).toBe(true);
  });

  it('runs approach lights 720 m out with a strobe toward the threshold', () => {
    const L = runwayLights(NS), out = L.filter((l) => l.z > 1);
    expect(Math.max(...out.map((l) => l.z))).toBeCloseTo(720, 0);
    const strobe = out.filter((l) => l.strobe >= 0).sort((a, b) => b.z - a.z);
    expect(strobe.length).toBe(15);
    expect(strobe[0].strobe).toBeLessThan(strobe.at(-1)!.strobe); // the farthest flashes first
  });

  it('turns edge lights amber in the last 600 m', () => {
    const edge = runwayLights(NS).filter((l) => near(Math.abs(l.x), RUNWAY_HALF_WIDTH, 0.01) && l.z < -1 && l.z > -1999);
    const mid = edge.filter((l) => l.z < -700 && l.z > -1300), end = edge.filter((l) => l.z > -500);
    expect(mid.every((l) => l.b > 0.5)).toBe(true);
    expect(end.every((l) => l.b < 0.3)).toBe(true);
  });

  it('draws nothing without runways, and DC lists its three', () => {
    expect(runwayLights([])).toEqual([]);
    expect(CITY.id === 'dc' ? runwayEnds(CITY.airport?.runways ?? []).length : 3).toBe(3);
  });
});
