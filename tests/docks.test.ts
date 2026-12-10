import { describe, expect, it } from 'vitest';
import { dockLayout, dockSlots, dockState, DOT_COLOURS } from '../web/src/live/docks.ts';
import { rentUri } from '../cities/dc/adapters/transit/capital-bikeshare.ts';

describe('bike share docks: one post per dock, filled from the feed', () => {
  it('puts e-bikes first, then classic bikes, broken bikes, closed docks and open docks', () => {
    // Union Station on Dec 10: 34 bikes (7 electric), 6 out of service, 15 open, capacity 55
    const s = dockSlots({ bikes: 34, ebikes: 7, disabled: 6, docks: 15, docksOff: 0, capacity: 55 });
    expect(s.length).toBe(55);
    expect(s.filter((x) => x === 2).length).toBe(7);
    expect(s.filter((x) => x === 1).length).toBe(27);
    expect(s.filter((x) => x === 3).length).toBe(6);
    expect(s.filter((x) => x === 0).length).toBe(15);
    expect(s.slice(0, 7).every((x) => x === 2)).toBe(true);
  });
  it('counts e-bikes inside the bike total, as the feed does, and never more e-bikes than bikes', () => {
    const s = dockSlots({ bikes: 3, ebikes: 9, docks: 2, capacity: 5 });
    expect(s.filter((x) => x === 2).length).toBe(3);
    expect(s.filter((x) => x === 1).length).toBe(0);
  });
  it('keeps every reported bike when the counts run past the listed capacity', () => {
    expect(dockSlots({ bikes: 10, docks: 4, disabled: 1, capacity: 12 }).length).toBe(15);
    expect(dockSlots({ bikes: 2, docks: 3, capacity: 11 }).length).toBe(11);
  });
  it('shows a station with no status yet as empty docks, not bikes', () => {
    expect(new Set(dockSlots({ capacity: 8 }))).toEqual(new Set([0]));
  });
});

describe('bike share colour when zoomed out', () => {
  it('is green with plenty, amber with a few, red when empty, gray when not renting', () => {
    expect(dockState({ bikes: 12, capacity: 19 })).toBe(0);
    expect(dockState({ bikes: 2, capacity: 19 })).toBe(1);
    expect(dockState({ bikes: 3, capacity: 31 })).toBe(1);
    expect(dockState({ bikes: 0, capacity: 19 })).toBe(2);
    expect(dockState({ bikes: 5, capacity: 19, status: 'Out of service' })).toBe(3);
    expect(dockState({ bikes: 5, capacity: 19, status: 'Returns only' })).toBe(3);
    expect(DOT_COLOURS.length).toBe(4);
  });
});

describe('dock layout', () => {
  it('runs along the street, one row to 20 docks and two rows past that', () => {
    const one = dockLayout(15, 0), two = dockLayout(55, 0);
    expect(new Set(one.map((p) => p.z)).size).toBe(1);
    expect(new Set(two.map((p) => p.z.toFixed(2))).size).toBe(2);
    // two rows of 28 instead of one of 55: a big hub is about half as long
    const span = (l: { x: number }[]) => Math.max(...l.map((p) => p.x)) - Math.min(...l.map((p) => p.x));
    expect(span(two)).toBeCloseTo(27 * 0.95, 5);
  });
  it('turns with the street', () => {
    const p = dockLayout(4, Math.PI / 2);
    expect(Math.abs(p[0].x)).toBeLessThan(1e-9);
    expect(Math.abs(p[0].z)).toBeGreaterThan(1);
  });
});

describe('rent link', () => {
  it('takes the feed link when it is https', () => {
    expect(rentUri({ android: 'https://dc.lft.to/lastmile_qr_scan', ios: 'https://dc.lft.to/lastmile_qr_scan' })).toBe('https://dc.lft.to/lastmile_qr_scan');
  });
  it('refuses anything else', () => {
    expect(rentUri({ ios: 'javascript:alert(1)' })).toBeUndefined();
    expect(rentUri({ android: 'http://dc.lft.to/x' })).toBeUndefined();
    expect(rentUri(undefined)).toBeUndefined();
  });
});
