/** Flight rules from a METAR, worked out here with the FAA's thresholds rather than taken from the provider. */
export type FlightCategory = 'VFR' | 'MVFR' | 'IFR' | 'LIFR';

/** Statute miles from aviationweather.gov's visib: 10, "10+", "1/2", "1 1/2", "M1/4" (less than a quarter). */
export function visMiles(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const m = /^\s*[MP]?\s*(?:(\d+(?:\.\d+)?)(?:\s+(\d+)\/(\d+))?|(\d+)\/(\d+))\+?\s*$/.exec(String(v ?? ''));
  if (!m) return null;
  if (m[4]) return +m[4] / +m[5];
  return +m[1] + (m[2] ? +m[2] / +m[3] : 0);
}

/** Lowest broken, overcast or obscured layer, in feet; null when there is no ceiling. */
export function ceilingFt(clouds: { cover?: string; base?: number | null }[] | undefined): number | null {
  const b = (clouds ?? []).filter((c) => /^(BKN|OVC|OVX|VV)/.test(c.cover ?? '') && c.base != null).map((c) => c.base as number);
  return b.length ? Math.min(...b) : null;
}

/** LIFR under 500 ft or 1 mi; IFR under 1,000 ft or 3 mi; MVFR 1,000 to 3,000 ft or 3 to 5 mi; otherwise VFR. Unknown counts as fine. */
export function flightCategory(ceil: number | null, vis: number | null): FlightCategory {
  const c = ceil ?? Infinity, v = vis ?? Infinity;
  if (c < 500 || v < 1) return 'LIFR';
  if (c < 1000 || v < 3) return 'IFR';
  if (c <= 3000 || v <= 5) return 'MVFR';
  return 'VFR';
}
