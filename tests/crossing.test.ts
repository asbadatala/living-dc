import { describe, expect, it } from 'vitest';
import { crossings, startFor, type Recorded } from '../shared/crossing.ts';
import { toLat, toLon } from '../shared/geo.ts';

// a bridge from (0, 0) to (1000, 0) in scene metres; trains move along z = 0 or stay far off
const B: [number[], number[]] = [[0, 0], [1000, 0]];
const at = (x: number, z: number) => ({ lat: toLat(z), lon: toLon(x) });
const train = (id: string, x: number, z: number, label = 'Yellow Line', to = 'Huntington') => ({ id, source: 'wmata-rail', label, ...at(x, z), props: { to } });

describe('lining the tour up with a train on the bridge', () => {
  it('finds when a train comes near the bridge, how close it gets, and when', () => {
    const q: Recorded[] = [];
    for (let s = 0; s <= 60; s += 2) q.push([s * 1000, { patch: [{ id: 'wmata-rail:1', ...at(-2000 + s * 60, 40) }] }]);
    const c = crossings(q, B, { source: 'wmata-rail', label: /Yellow/, near: 300, start: [train('wmata-rail:1', -2000, 40)] });
    expect(c).toHaveLength(1);
    expect(c[0].id).toBe('wmata-rail:1'); expect(c[0].closest).toBeCloseTo(40, 0); expect(c[0].toward).toBe('Huntington');
    // it reaches 300 m before the bridge at -300 m, so (-300 + 2000) / 60 ≈ 28 s; it stays on until 1300 m, about 54 s
    expect(c[0].from).toBeGreaterThanOrEqual(28); expect(c[0].from).toBeLessThan(31); expect(c[0].to).toBeGreaterThan(53);
  });
  it('ignores other lines and trains that stay away', () => {
    const q: Recorded[] = [[0, { up: [train('wmata-rail:2', 500, 10, 'Red Line'), train('wmata-rail:3', 500, 3000)] }], [5000, {}]];
    expect(crossings(q, B, { source: 'wmata-rail', label: /Yellow/, near: 300 })).toEqual([]);
  });
  it('drops a train that leaves the map', () => {
    const q: Recorded[] = [[0, { up: [train('wmata-rail:4', 100, 0)] }], [3000, { del: ['wmata-rail:4'] }], [9000, {}]];
    const c = crossings(q, B, { source: 'wmata-rail', label: /Yellow/, near: 300 });
    expect(c).toHaveLength(1); expect(c[0].to).toBe(3);
  });
  it('starts the replay so the ride step meets the train, or says it cannot', () => {
    const c = { id: 'x', label: 'Yellow Line', from: 80, to: 110, closest: 20, at: 95, toward: '' };
    // the step starts 50 s into a 119 s tour; the camera arrives about 5 s in, so the replay starts at 95 - 50 - 5
    expect(startFor(c, 50, 119, 300)).toBe(40);
    expect(startFor(c, 50, 119, 100)).toBeNull(); // the capture is shorter than the tour
    // a train early in the capture: the start goes to 0, and it still fills the step if it is near long enough
    expect(startFor({ ...c, from: 48, to: 70, at: 58 }, 50, 119, 300)).toBe(3);
    expect(startFor({ ...c, from: 10, to: 30, at: 20 }, 50, 119, 300)).toBeNull(); // gone before the step could start
  });
});
