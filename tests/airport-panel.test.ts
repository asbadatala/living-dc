import { describe, expect, it } from 'vitest';
import { busiestText, busyPhrase, ceilingText, chartBars, hourName, localDayHour, movementsText, niceTicks, planesText, presetOf, presetPose, tsaDayKey, tsaWaitAt, visText, windText } from '../web/src/ui/airport.ts';

const NY = 'America/New_York';
// Sunday 14 December 2025, 6 PM in Washington (EST, UTC-5)
const SUN6PM = Date.UTC(2025, 11, 14, 23);

describe('airport panel words', () => {
  it('counts planes, singular and plural', () => {
    expect(planesText(312)).toBe('312 planes in the air');
    expect(planesText(1)).toBe('1 plane in the air');
    expect(planesText(1204)).toBe('1,204 planes in the air');
    expect(planesText(undefined)).toBeNull();
    expect(planesText(NaN)).toBeNull();
  });
  it('says the wind as a pilot would read it, in plain words', () => {
    expect(windText(340, 12, 22)).toBe('From 340° at 12 kt, gusting 22');
    expect(windText(40, 8, null)).toBe('From 040° at 8 kt');
    expect(windText(0, 0, null)).toBe('Calm');
    expect(windText('VRB', 3, null)).toBe('Variable at 3 kt');
    expect(windText(null, null, null)).toBeNull();
  });
  it('gives ceiling and visibility', () => {
    expect(ceilingText(null)).toBe('No ceiling');
    expect(ceilingText(1200)).toBe('1,200 ft');
    expect(ceilingText(undefined)).toBeUndefined();
    expect(visText(10)).toBe('10+ miles');
    expect(visText(1)).toBe('1 mile');
    expect(visText(0.25)).toBe('0.25 miles');
  });
  it('describes activity, never delays', () => {
    expect(busyPhrase(72)).toBe('Busier than 72% of the past week.');
    expect(busyPhrase(null)).toBeNull();
    expect(movementsText(38)).toBe('About 38 takeoffs and landings an hour.');
    expect(movementsText(null)).toBeNull();
  });
});

describe('time in the city', () => {
  it('reads weekday and hour in the city', () => {
    expect(localDayHour(SUN6PM, NY)).toEqual({ day: 0, hour: 18 });
    expect(hourName(SUN6PM, true, NY)).toBe('6 PM Sunday');
    expect(hourName(SUN6PM - 18 * 3600e3, false, NY)).toBe('Midnight');
    expect(hourName(SUN6PM - 6 * 3600e3, false, NY)).toBe('Noon');
  });
  it('finds TSA day keys by full name, short name or number', () => {
    expect(tsaDayKey({ Sunday: [], Monday: [] }, 0)).toBe('Sunday');
    expect(tsaDayKey({ sun: [], mon: [] }, 1)).toBe('mon');
    expect(tsaDayKey({ '7': [], '1': [] }, 0)).toBe('7');
    expect(tsaDayKey({ '0': [] }, 0)).toBe('0');
    expect(tsaDayKey({ Monday: [] }, 0)).toBeNull();
  });
  it('looks up the usual wait for this weekday and hour, treating 0 as missing', () => {
    const row = Array(24).fill(0); row[18] = 14; const tsa = { days: { Sunday: row } };
    expect(tsaWaitAt(tsa, SUN6PM, NY)).toBe(14);
    expect(tsaWaitAt(tsa, SUN6PM + 3600e3, NY)).toBeNull();
    expect(tsaWaitAt(undefined, SUN6PM, NY)).toBeNull();
  });
});

describe('story links', () => {
  it('knows #dca in any case and nothing else', () => {
    expect(presetOf('#dca')).toBe('dca');
    expect(presetOf('#DCA')).toBe('dca');
    expect(presetOf('#-640,4060,2600,70,34')).toBeNull();
    expect(presetOf('#constructor')).toBeNull();
    expect(presetOf('')).toBeNull();
  });
  it('opens on the named place, or over the airport', () => {
    expect(presetPose('dca', [['Reagan National', { x: -640, z: 4060, dist: 2600, az: 70, tilt: 34 }]])).toEqual({ x: -640, z: 4060, dist: 2600, az: 70, tilt: 34 });
    const p = presetPose('dca', [], { icao: 'KDCA', iata: 'DCA', name: 'Reagan National', lat: 38.8512, lon: -77.0402 });
    expect(p && Number.isFinite(p.x) && Number.isFinite(p.z) && p.dist > 0).toBe(true);
    expect(presetPose('nope')).toBeNull();
  });
});

describe('hourly chart', () => {
  it('picks clean ticks', () => {
    expect(niceTicks(214)).toEqual([0, 100, 200, 300]);
    expect(niceTicks(38)).toEqual([0, 20, 40]);
    expect(niceTicks(0)).toEqual([0, 1]);
  });
  it('lays bars by time, caps their width, and marks the busiest full hour', () => {
    const t0 = SUN6PM - 3 * 3600e3, hrs = [{ t: t0, n: 100, coverage: 1 }, { t: t0 + 3600e3, n: 214, coverage: 1 }, { t: t0 + 3 * 3600e3, n: 50, coverage: 0.5 }, { t: t0 + 4 * 3600e3, n: 300, coverage: 1, partial: true }];
    const c = chartBars(hrs, 250, 100);
    expect(c.bars).toHaveLength(4);
    expect(c.slot).toBe(50);
    expect(c.bars.every((b) => b.w <= 24)).toBe(true);
    expect(c.bars[2].x - c.bars[1].x).toBe(100); // a missing hour leaves a gap
    expect(c.busiest?.n).toBe(214); // the hour in progress is not the busiest
    expect(c.bars[2].low).toBe(true);
    const top = c.ticks[c.ticks.length - 1].v; expect(c.bars[3].h).toBeCloseTo((300 / top) * 100);
    expect(c.bars.every((b) => b.y + b.h === 100 || Math.abs(b.y + b.h - 100) < 1e-9)).toBe(true);
    expect(busiestText(c.busiest, NY)).toBe('Busiest hour: 4 PM Sunday, 214 aircraft');
  });
  it('draws nothing from nothing', () => {
    expect(chartBars([], 250, 100).bars).toHaveLength(0);
    expect(busiestText(null)).toBeNull();
  });
});
