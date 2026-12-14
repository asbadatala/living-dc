import { distM } from '../../core/adapter.ts';

/** How busy the airport looks from the aircraft we may publish. Counts only what the feed shows: never a count of flights. */
export interface Seen { kind: string; lat: number; lon: number; alt?: number; props?: { onGround?: unknown } }
export const NM = 1852, NEAR_M = 25 * NM, GROUND_M = 4000, ZONE_M = 15000, LOW_M = 1500;

export function countTraffic(list: Seen[], apt: { lat: number; lon: number }) {
  let inAir = 0, onGroundAirport = 0, near = 0, low = 0;
  for (const e of list) {
    if (e.kind !== 'aircraft') continue; // helicopters are mostly not airport traffic
    const ground = !!e.props?.onGround, d = distM(e.lat, e.lon, apt.lat, apt.lon);
    if (!ground) inAir++;
    if (ground && d < GROUND_M) onGroundAirport++;
    if (d < NEAR_M) near++;
    // airborne, close and low: on approach, climbing out or in the pattern (a height we do not know is not counted)
    if (!ground && d < ZONE_M && e.alt != null && e.alt < LOW_M) low++;
  }
  return { inAir, onGroundAirport, near, activity: low + onGroundAirport };
}

export const LABELS = ['Quiet', 'Light', 'Moderate', 'Busy', 'Very busy'] as const;
export type BusyLevel = 0 | 1 | 2 | 3 | 4;
/** Percentile bands for the five levels. */
export const levelOfPercentile = (p: number): BusyLevel => (p < 20 ? 0 : p < 45 ? 1 : p < 70 ? 2 : p < 90 ? 3 : 4);
/**
 * Until a day of samples exists, fixed activity bands for DCA. About 800 movements a day and 40 to 45 in a peak hour put two to four
 * aircraft at a time in the low zone. Parked aircraft that leave their transponders on count as on the field: seven at 1 a.m. on a
 * December night, so that is the floor, and the morning and evening banks add taxiing aircraft on top. First guesses, replaced by the
 * week's own percentiles after a day.
 */
export const FIXED = [8, 12, 16, 22];
export const levelOfActivity = (n: number): BusyLevel => FIXED.filter((x) => n >= x).length as BusyLevel;

/**
 * One activity sample a minute for a week, kept as a run of small integers from a starting minute (-1 where we were not running),
 * so it persists in a few tens of kilobytes.
 */
export class ActivitySamples {
  m0 = 0; v: number[] = [];
  constructor(readonly keepMin = 7 * 1440) {}
  static from(x: unknown, keepMin?: number) {
    const s = new ActivitySamples(keepMin), o = x as { m0?: unknown; v?: unknown } | undefined;
    if (o && typeof o.m0 === 'number' && Array.isArray(o.v)) { s.m0 = o.m0; s.v = o.v.map((n) => (typeof n === 'number' ? n : -1)); }
    return s;
  }
  toJSON() { return { m0: this.m0, v: this.v }; }
  /** Record the value for the minute of t; false when that minute already has one. */
  add(t: number, n: number): boolean {
    const m = Math.floor(t / 60e3);
    if (!this.v.length || m - this.m0 >= this.keepMin * 2) { this.m0 = m; this.v = []; }
    const i = m - this.m0; if (i < 0 || (i < this.v.length && this.v[i] >= 0)) return false;
    while (this.v.length < i) this.v.push(-1);
    this.v[i] = Math.max(0, Math.round(n));
    const drop = this.v.length - this.keepMin; if (drop > 0) { this.v.splice(0, drop); this.m0 += drop; }
    return true;
  }
  get count() { let k = 0; for (const n of this.v) if (n >= 0) k++; return k; }
  /** Share of past samples below n, counting ties as half: 0 to 100. */
  percentile(n: number): number | null {
    let below = 0, same = 0, all = 0;
    for (const x of this.v) { if (x < 0) continue; all++; if (x < n) below++; else if (x === n) same++; }
    return all ? (below + same / 2) / all * 100 : null;
  }
}

/** The meter: against the past week once there is a day of it, against fixed bands before that. */
export function busy(activity: number, s: ActivitySamples, minSamples = 1440) {
  const p = s.count >= minSamples ? s.percentile(activity) : null, level = p == null ? levelOfActivity(activity) : levelOfPercentile(p);
  return {
    level, label: LABELS[level], percentile: p == null ? null : Math.round(p),
    basis: p == null ? 'Aircraft moving at and near the airport, against fixed bands until a day of history builds up. Not a measure of delays.'
      : 'Aircraft moving at and near the airport, compared with the past week. Not a measure of delays.',
  };
}

/** Runway movements in the runway log's window, scaled to an hour; null without runway data. */
export function movementsPerHour(s: { arrivalCounts: Record<string, number>; departureCounts: Record<string, number>; windowMin: number; last: number }): number | null {
  if (!s.last) return null;
  const n = [...Object.values(s.arrivalCounts), ...Object.values(s.departureCounts)].reduce((a, b) => a + b, 0);
  return Math.round(n * 60 / s.windowMin);
}
