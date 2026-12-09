import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { buildRibbon, speedColor } from '../web/src/live/ribbon.ts';

describe('road speed ribbons', () => {
  const c = new THREE.Color('#ff0000');
  it('makes two vertices a point and two triangles a segment', () => {
    const r = buildRibbon([{ pts: [[0, 0, 0], [100, 0, 0], [200, 0, 0]], color: c, flow: 0.3 }]);
    expect(r.position.length / 3).toBe(6);
    expect(r.index.length).toBe(12);
    // the sides are -1 and +1; the direction is along x
    expect(Array.from(r.dir.slice(0, 6))).toEqual([1, 0, -1, 1, 0, 1]);
    // distance along the path grows, for the flow dashes
    expect(r.flow[4]).toBeCloseTo(100); expect(r.flow[8]).toBeCloseTo(200); expect(r.flow[1]).toBeCloseTo(0.3);
  });

  it('keeps paths apart and skips a single point', () => {
    const r = buildRibbon([{ pts: [[0, 0, 0], [10, 0, 0]], color: c, flow: 0 }, { pts: [[5, 0, 5]], color: c, flow: 0 }, { pts: [[0, 0, 0], [0, 0, 10]], color: c, flow: 0 }]);
    expect(r.position.length / 3).toBe(8);
    expect(Array.from(r.index.slice(6))).toEqual([4, 5, 6, 5, 7, 6]);
  });

  it('colours by speed against free flow', () => {
    expect(speedColor(0.95)).toBe('#4fbf6a');
    expect(speedColor(0.7)).toBe('#e8b72e');
    expect(speedColor(0.5)).toBe('#ee7a2b');
    expect(speedColor(0.1)).toBe('#d8362c');
  });
});
