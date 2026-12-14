import { describe, expect, it } from 'vitest';
import { gzipSync } from 'node:zlib';
import { Db } from '../server/src/core/db.ts';
import { Store } from '../server/src/core/store.ts';
import { localTime } from '../server/src/core/adapter.ts';
import { historyExcluded } from '../shared/city.ts';
import { airHours, archiveDays, DayTally, hourStart, HUB, yesterday } from '../server/src/adapters/air/_hours.ts';

const N = 1 / 111132;
// a frame row dy metres north of the airport
const row = (id: string, dy: number, kind = 'aircraft') => [id, kind, HUB.lat + dy * N, HUB.lon, 500, 0, 100, 'x', ''];
const put = (d: Db, t: number, rows: unknown[][]) => d.db.prepare('insert or replace into frames values(?,?,?)').run(Math.round(t / 1000), rows.length, gzipSync(JSON.stringify(rows)));
/** a frame every 15 s over [from, to) */
const fill = (d: Db, from: number, to: number, rows: (t: number) => unknown[][]) => { for (let t = from; t < to; t += 15000) put(d, t, rows(t)); };

describe('hourly distinct aircraft near the airport', () => {
  it('counts each aircraft once an hour, keeps finished hours and redoes the current one', async () => {
    const d = new Db(':memory:'), h1 = localTime('2026-12-20 13:00')!, now = localTime('2026-12-20 14:30')!;
    expect(hourStart(h1 + 1234567)).toBe(h1);
    // two near aircraft seen in every frame, one that changes position, one 60 km out, a helicopter near
    fill(d, h1, h1 + 3600e3, (t) => [row('aircraft:a', 1000), row('aircraft:b', 30000), row('aircraft:far', 60000), row('aircraft:h', 500, 'helicopter'), ...(t < h1 + 600e3 ? [row('aircraft:c', 2000)] : [])]);
    fill(d, h1 + 3600e3, now, () => [row('aircraft:a', 1000)]);
    const a = await airHours(d, now, 48);
    expect(a).toEqual([{ t: h1, n: 3, coverage: 1 }, { t: h1 + 3600e3, n: 1, coverage: 1, partial: true }]);
    // a finished hour is not read again; the current one is
    d.db.prepare('update frames set body = ? where t < ?').run(gzipSync('[]'), (h1 + 3600e3) / 1000);
    fill(d, now, now + 15000, () => [row('aircraft:a', 1000), row('aircraft:z', 100)]);
    const b = await airHours(d, now + 15000, 48);
    expect(b[0]).toEqual({ t: h1, n: 3, coverage: 1 }); expect(b[1]).toMatchObject({ n: 2, partial: true });
  });
  it('leaves an hour cut by retention out, and reports gaps as coverage', async () => {
    const d = new Db(':memory:'), h = localTime('2026-12-20 10:00')!;
    fill(d, h - 1800e3, h + 1800e3, () => [row('aircraft:a', 0)]);
    const a = await airHours(d, h + 3700e3, 1 + 200 / 3600); // retention starts at 09:58:20
    expect(a.map((x) => [x.t, x.coverage])).toEqual([[h, 0.5], [h + 3600e3, 0]]);
  });
  it('keeps aircraft in history frames', () => {
    expect(historyExcluded('aircraft')).toBe(false);
    const s = new Store(), d = new Db(':memory:'), t = Date.now();
    s.setEntities('aircraft', '', [{ id: 'aircraft:a', kind: 'aircraft', source: 'aircraft', basis: 'observed', label: 'x', lat: HUB.lat, lon: HUB.lon, t, props: {} }]);
    expect(d.writeFrame(s, t)).toBe(1);
  });
});

describe('daily archive', () => {
  it('archives each finished day once, again only with more frames, and never prunes it', async () => {
    const d = new Db(':memory:'), day = '2026-12-20', a = localTime(day)!, now = localTime('2026-12-21 10:00')!;
    fill(d, a + 8 * 3600e3, a + 9 * 3600e3, () => [row('aircraft:a', 1000), row('aircraft:b', 2000), row('aircraft:far', 60000)]);
    fill(d, a + 17 * 3600e3, a + 18 * 3600e3, () => [row('aircraft:a', 1000)]);
    fill(d, now - 3600e3, now, () => [row('aircraft:a', 1000)]); // today, not finished
    expect(await archiveDays(d, now, 48)).toEqual([day]);
    const x = d.airDay(day)!;
    expect(x).toMatchObject({ day, near: 2, all: 3, peakHour: 8, peakN: 2, coverage: 0.083 });
    expect(x.hours[8]).toBe(2); expect(x.hours[17]).toBe(1); expect(x.hours).toHaveLength(24);
    expect(await archiveDays(d, now + 1800e3, 48)).toEqual([]);
    fill(d, a + 20 * 3600e3, a + 21 * 3600e3, () => [row('aircraft:c', 500)]);
    expect(await archiveDays(d, now + 3600e3, 48)).toEqual([day]);
    expect(d.airDay(day)).toMatchObject({ near: 3, coverage: 0.125 });
    d.prune(0, 0);
    expect(d.airDays().map((r) => r.day)).toEqual([day]);
  });
  it('counts blocks the way the server counts frames', () => {
    const day = '2026-12-20', a = localTime(day)!, t = new DayTally(day);
    for (const f of [{ t: a - 15000, rows: [row('aircraft:x', 0)] }, { t: a, rows: [row('aircraft:a', 0)] }, { t: a + 86400e3, rows: [row('aircraft:y', 0)] }]) t.add(f);
    expect(t.result()).toMatchObject({ near: 1, all: 1, peakHour: 0 });
    expect(yesterday(localTime('2026-12-21 00:30')!)).toBe('2026-12-20');
  });
});
