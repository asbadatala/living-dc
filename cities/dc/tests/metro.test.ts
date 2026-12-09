import { describe, expect, it } from 'vitest';
import metro from '../static/metrorail.json';
import { toX, toZ } from '../../../shared/geo.ts';
import { wardShade } from '../../../web/src/live/world.ts';

function nearest(lines: number[][][], lat: number, lon: number) {
  const x = toX(lon), z = toZ(lat);
  let best = Infinity;
  for (const line of lines) for (let i = 0; i < line.length - 1; i++) {
    const a = line[i], b = line[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2));
    best = Math.min(best, Math.hypot(x - (a[0] + dx * t), z - (a[1] + dz * t)));
  }
  return best;
}

describe('Metrorail geometry', () => {
  const by = Object.fromEntries(metro.routes.map((r) => [r.id, r]));

  it('draws six colored lines through downtown', () => {
    expect(Object.keys(by).sort()).toEqual(['B', 'G', 'O', 'R', 'S', 'Y']);
    for (const id of ['R', 'O', 'B', 'S']) expect(nearest(by[id].lines, 38.898314, -77.028077)).toBeLessThan(40);
    for (const id of ['G', 'Y']) expect(nearest(by[id].lines, 38.89834, -77.021851)).toBeLessThan(40);
    expect(by.R.color.toLowerCase()).toBe('#c80f2d');
    expect(by.Y.color.toLowerCase()).toBe('#ffd100');
    expect(by.S.color.toLowerCase()).not.toBe('#ffffff');
    expect(nearest(by.B.lines, 38.900583, -76.844528)).toBeLessThan(30);
  });
});

describe('ward shading', () => {
  it('uses a different color for a quiet ward and a busy one', () => {
    expect(wardShade('311', 0)).not.toBe(wardShade('311', 1));
    expect(wardShade('safety', 0)).not.toBe(wardShade('safety', 1));
    expect(wardShade('311', 1)).not.toBe(wardShade('safety', 1));
  });
});
