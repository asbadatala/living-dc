import { describe, expect, it } from 'vitest';
import { ActivitySamples, busy, countTraffic, levelOfActivity, levelOfPercentile, movementsPerHour, type Seen } from '../server/src/adapters/air/_traffic.ts';

const APT = { lat: 38.8512, lon: -77.0402 }, N = 1 / 111132;
// an aircraft dy metres north of the airport
const at = (dy: number, alt?: number, ground = false, kind = 'aircraft'): Seen => ({ kind, lat: APT.lat + dy * N, lon: APT.lon, alt, props: { onGround: ground || undefined } });

describe('airport traffic counts', () => {
  it('counts in the air, on the field, near and active', () => {
    const c = countTraffic([
      at(500, 5, true), at(3000, 5, true), // on the field
      at(6000, undefined, true), // on the ground elsewhere
      at(8000, 600), at(14000, 1400), // low and close: approach and climb-out
      at(9000, 3000), // close but high
      at(14000), // close, height unknown
      at(40000, 900), // low but 40 km out, still within 25 nm
      at(60000, 10000), // far
      at(2000, 300, false, 'helicopter'), // not counted
    ], APT);
    expect(c).toEqual({ inAir: 6, onGroundAirport: 2, near: 8, activity: 4 });
  });
});

describe('busy meter', () => {
  it('uses fixed bands before a day of samples', () => {
    expect([0, 7, 8, 11, 12, 15, 16, 21, 22, 40].map(levelOfActivity)).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 4, 4]);
    const b = busy(16, new ActivitySamples());
    expect(b).toMatchObject({ level: 3, label: 'Busy', percentile: null }); expect(b.basis).toMatch(/Not a measure of delays/);
  });
  it('bands percentiles', () => {
    expect([0, 19.9, 20, 44, 45, 69, 70, 89, 90, 100].map(levelOfPercentile)).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 4, 4]);
  });
  it('ranks against the past week once a day is in', () => {
    const s = new ActivitySamples(), t0 = Date.UTC(2026, 11, 17);
    for (let i = 0; i < 1440; i++) s.add(t0 + i * 60e3, i % 20); // 0..19 evenly
    expect(s.count).toBe(1440);
    expect(busy(10, s)).toMatchObject({ percentile: 53, level: 2, label: 'Moderate' });
    expect(busy(0, s)).toMatchObject({ percentile: 3, level: 0, label: 'Quiet' });
    expect(busy(25, s)).toMatchObject({ percentile: 100, level: 4, label: 'Very busy' });
    expect(busy(10, s, 2000).percentile).toBeNull();
  });
  it('keeps one sample a minute for the window, with gaps, and survives a round trip', () => {
    const s = new ActivitySamples(60), t0 = Date.UTC(2026, 11, 17);
    expect(s.add(t0, 4)).toBe(true); expect(s.add(t0 + 20e3, 9)).toBe(false); // same minute
    s.add(t0 + 10 * 60e3, 6); expect(s.v.length).toBe(11); expect(s.count).toBe(2);
    s.add(t0 + 100 * 60e3, 1); expect(s.v.length).toBeLessThanOrEqual(60); expect(s.count).toBe(1);
    const r = ActivitySamples.from(JSON.parse(JSON.stringify(s)), 60); expect(r.toJSON()).toEqual(s.toJSON());
    expect(ActivitySamples.from(undefined).count).toBe(0);
  });
});

describe('runway movements per hour', () => {
  it('scales the 45-minute window to an hour, or says nothing', () => {
    expect(movementsPerHour({ arrivalCounts: { '1': 12 }, departureCounts: { '1': 10, '33': 2 }, windowMin: 45, last: 1 })).toBe(32);
    expect(movementsPerHour({ arrivalCounts: {}, departureCounts: {}, windowMin: 45, last: 0 })).toBeNull();
  });
});
