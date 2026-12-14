import { distM, localDate, localOffsetMs, localTime } from '../../core/adapter.ts';
import { CITY } from '../../../../shared/city.ts';
import type { AirDay, Db } from '../../core/db.ts';
import { AIRPORT } from './_runways.ts';

/**
 * Distinct aircraft we tracked near the airport, counted from the saved 15-second frames. These are aircraft the feed let us
 * publish, not flights: military, blocked and unidentified aircraft never reach the frames.
 *
 * Ids: an airline callsign keeps its ICAO address, but a private aircraft's id is a hash salted afresh each time the server starts
 * (_privacy.ts). It is steady while the process runs, so a restart inside an hour or a day counts each private aircraft present on
 * both sides of it twice. An aircraft whose airline callsign comes or goes mid-flight also gets two ids. Both inflate counts a little.
 */
export const RADIUS_NM = 25, NEAR_M = 46300, FRAME_MS = 15000, HUB = AIRPORT ?? CITY.center;
export const NOTE = 'Distinct aircraft we tracked near DC each hour';
export interface Frame { t: number; rows: unknown[][] }

const H = 3600e3, r3 = (x: number) => Math.round(x * 1000) / 1000;
/** Start of the local hour holding t. */
export const hourStart = (t: number) => t - (((t + localOffsetMs(t)) % H) + H) % H;
/** Local hour of the day, 0 to 23. */
export const localHour = (t: number) => new Date(t + localOffsetMs(t)).getUTCHours();
export const nextDay = (day: string) => new Date(Date.parse(day + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10);
/** [start, end) of a local day, ms. */
export const dayBounds = (day: string): [number, number] => [localTime(day)!, localTime(nextDay(day))!];
/** Yesterday, in the city. */
export const yesterday = (now = Date.now()) => localDate(localTime(localDate(now))! - 1000);

/** Distinct aircraft ids in a run of frames: near the airport and anywhere in the feed. */
export class Tally {
  near = new Set<string>(); all = new Set<string>(); frames = 0;
  add(rows: unknown[][]) {
    this.frames++;
    for (const r of rows) {
      if (r[1] !== 'aircraft') continue;
      const id = String(r[0]); this.all.add(id);
      if (distM(+(r[2] as number), +(r[3] as number), HUB.lat, HUB.lon) < NEAR_M) this.near.add(id);
    }
  }
}

/** One local day, fed frames in any order. The server and tools/archive-air-daily.ts both count with this. */
export class DayTally {
  readonly a: number; readonly b: number; day = new Tally(); hours = Array.from({ length: 24 }, () => new Tally());
  constructor(readonly date: string) { [this.a, this.b] = dayBounds(date); }
  add(f: Frame) { if (f.t < this.a || f.t >= this.b) return; this.day.add(f.rows); this.hours[localHour(f.t)].add(f.rows); }
  result(): AirDay {
    const hours = this.hours.map((h) => h.near.size), peakN = Math.max(...hours);
    return { day: this.date, near: this.day.near.size, all: this.day.all.size, peakHour: peakN ? hours.indexOf(peakN) : null, peakN, hours, coverage: coverage(this.day.frames, this.b - this.a) };
  }
}
export const coverage = (frames: number, spanMs: number) => r3(Math.min(1, spanMs > 0 ? frames / (spanMs / FRAME_MS) : 0));

const pause = () => new Promise<void>((r) => setImmediate(r));
/** Frames of [from, to) from the database, an hour at most per call. */
const read = (db: Db, from: number, to: number) => db.frames(from, to - 1000, 400) as Frame[];

/** Each whole local hour in retention, and the hour under way. Finished hours never change, so each is counted once and kept. */
export async function airHours(db: Db, now: number, frameHours: number) {
  const cut = now - frameHours * H, { from } = db.range(), out: { t: number; n: number; coverage: number; partial?: true }[] = [];
  if (!from) return out;
  let h = hourStart(Math.max(from, cut)); if (h < cut) h += H;
  for (; h <= now; h += H) {
    const end = h + H, done = end <= now - 20e3, k = `air:hour:${h}`;
    let v = done ? db.kvGet(k) as { n: number; coverage: number } | undefined : undefined;
    if (!v) {
      const t = new Tally(); for (const f of read(db, h, end)) t.add(f.rows);
      v = { n: t.near.size, coverage: coverage(t.frames, Math.min(end, now) - h) };
      if (done) db.kvSet(k, v, h + (frameHours + 2) * H - now);
      await pause();
    }
    out.push(done ? { t: h, ...v } : { t: h, ...v, partial: true });
  }
  return out;
}

/** Archive each finished local day still in the frames that is not archived yet, or was with fewer frames. Returns the days written. */
export async function archiveDays(db: Db, now: number, frameHours: number): Promise<string[]> {
  const { from } = db.range(), done: string[] = []; if (!from) return done;
  for (let day = localDate(Math.max(from, now - frameHours * H)); ; day = nextDay(day)) {
    const [a, b] = dayBounds(day); if (b > now - 60e3) break;
    const n = db.frameCount(a, b), had = db.airDay(day); if (!n || (had && had.coverage >= coverage(n, b - a))) continue;
    const t = new DayTally(day);
    for (let h = a; h < b; h += H) { for (const f of read(db, h, Math.min(h + H, b))) t.add(f); await pause(); }
    db.saveAirDay({ ...t.result(), at: now }); done.push(day);
  }
  return done;
}
