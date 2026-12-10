import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../server/src/core/load.ts';
import { venueList } from '../server/src/adapters/culture/_venues.ts';
import { distM } from '../server/src/core/adapter.ts';
import { check } from '../shared/city.ts';

const file = (id: string) => JSON.parse(readFileSync(join(ROOT, 'cities', id, 'venues.json'), 'utf8'));
const city = (id: string) => JSON.parse(readFileSync(join(ROOT, 'cities', id, 'city.json'), 'utf8'));

describe('venues', () => {
  it('match DC listings by name and address', () => {
    const { matchVenue } = venueList(file('dc'));
    expect(matchVenue('Capital One Arena, Washington, DC')?.key).toBe('capital-one-arena');
    expect(matchVenue('9:30 Club')?.key).toBe('930-club');
    expect(matchVenue('The Anthem')?.key).toBe('the-anthem');
    expect(matchVenue('Eisenhower Theater at the Kennedy Center')?.key).toBe('kennedy-center');
    expect(matchVenue('815 V Street NW', 'Washington')?.key).toBe('930-club');
    expect(matchVenue('somewhere in Ohio')).toBeUndefined();
  });

  it('pin the Hill and the courts by their full names, and leave look-alikes alone', () => {
    const { matchVenue, venue } = venueList(file('dc'));
    expect(matchVenue('Rayburn House Office Building')?.key).toBe('rayburn-hob');
    expect(matchVenue('Dirksen Senate Office Building')?.key).toBe('dirksen-sob');
    expect(matchVenue('United States Capitol')?.key).toBe('us-capitol');
    expect(matchVenue('Capitol Visitor Center')?.key).toBe('capitol-visitor-center');
    expect(matchVenue('Supreme Court of the United States')?.key).toBe('supreme-court');
    expect(matchVenue('E. Barrett Prettyman U.S. Courthouse')?.key).toBe('prettyman-courthouse');
    // a single word is not enough: these are other places
    expect(matchVenue('Capitol Hill Books')).toBeUndefined();
    expect(matchVenue('Cannon Station Post Office')).toBeUndefined();
    expect(matchVenue('Capital One Arena')?.key).toBe('capital-one-arena');
    // the buildings stand where they are, a few hundred metres apart on the Hill
    expect(distM(venue('rayburn-hob')!.lat, venue('rayburn-hob')!.lon, venue('hart-sob')!.lat, venue('hart-sob')!.lon)).toBeGreaterThan(500);
    expect(distM(venue('supreme-court')!.lat, venue('supreme-court')!.lon, venue('us-capitol')!.lat, venue('us-capitol')!.lon)).toBeLessThan(600);
  });

  it('keep a building ahead of the area around it', () => {
    const { matchVenue } = venueList(file('dc'));
    expect(matchVenue('The Anthem at The Wharf')?.key).toBe('the-anthem');
  });

  it('put every DC venue inside the frame, except the few kept only for matching', () => {
    const b = city('dc').bounds, out = file('dc').venues.filter(([, , , , la, lo]: number[]) => la < b.south || la > b.north || lo < b.west || lo > b.east).map((r: string[]) => r[0]);
    expect(out.sort()).toEqual(['eaglebank-arena', 'strathmore']);
  });

  it('give Boston the same matcher it had', () => {
    const { matchVenue, VENUES } = venueList(file('boston'));
    expect(VENUES.length).toBe(136);
    expect(matchVenue('Symphony Hall')?.key).toBe('symphony-hall');
    expect(matchVenue('The Sinclair, Harvard Square')?.key).toBe('sinclair');
    expect(matchVenue('100 Legends Way, Boston')?.key).toBe('td-garden');
    // "mass ave" is Boston's own abbreviation, from its venues.json
    const v = VENUES.find((x) => x.address === '301 massachusetts ave');
    expect(v && matchVenue('301 Mass Ave', v.city)?.key).toBe(v?.key);
  });

  it('leave a city with no venues.json without venues', () => {
    const { matchVenue, VENUES } = venueList({});
    expect(VENUES).toEqual([]);
    expect(matchVenue('Capital One Arena')).toBeUndefined();
  });

  it('check the events settings', () => {
    const dc = check(city('dc'), 'dc');
    expect(dc.events?.npsParks).toContain('nama');
    expect(() => check({ ...city('dc'), events: { radiusMi: 0 } }, 'dc')).toThrow(/events.radiusMi/);
    expect(() => check({ ...city('dc'), events: { npsParks: ['NAMA'] } }, 'dc')).toThrow(/events.npsParks/);
  });
});

describe('event placement', () => {
  it('does not snap a far listing to a DC venue of the same name', async () => {
    const { emit } = await import('../server/src/adapters/culture/_events.ts');
    const { VENUES } = await import('../server/src/adapters/culture/_venues.ts');
    let got: any[] = [];
    const ctx = { setEvents: (l: any[]) => (got = l) } as any;
    const start = Date.now() + 3 * 3600e3, dc = VENUES.find((v) => v.key === 'capital-one-arena');
    emit(ctx, 'test', [
      { id: 1, title: 'A game in Texas', start, where: 'Capital One Arena', lat: 32.75, lon: -97.08 },
      { id: 2, title: 'A game downtown', start, where: 'Capital One Arena', lat: 38.8982, lon: -77.0208 },
      { id: 3, title: 'A show with no point', start, where: 'The Anthem' },
    ], { kind: 'concert' });
    const by = Object.fromEntries(got.map((e) => [e.title, e]));
    expect(by['A game in Texas']).toBeUndefined(); // outside the bounds once it keeps its own point
    if (dc) {
      expect(by['A game downtown'].props.venue).toBe('capital-one-arena');
      expect(distM(by['A game downtown'].lat, by['A game downtown'].lon, dc.lat, dc.lon)).toBeLessThan(1);
      expect(by['A show with no point'].props.venue).toBe('the-anthem');
    }
  });
});
