import { defineAdapter } from '../../../../server/src/core/adapter.ts';
import type { CityEvent } from '../../../../shared/model.ts';
import { add, arcgisAll, blur, easternDay, MPD_LAST_30, shortDay, top, WARD } from './_util.ts';

const DROP = /HOMICIDE|ASSAULT|SEX|RAPE|KIDNAP|ABUSE|MISSING|DRUG|NARCOTIC|WEAPON|INTIMATE|DOMESTIC|JUVENILE|HUMAN TRAFFIC/i;
const GROUPS: [RegExp, string][] = [
  [/THEFT\/OTHER|THEFT FROM|THEFT\b/i, 'theft'], [/MOTOR VEHICLE THEFT|AUTO THEFT|STOLEN AUTO/i, 'vehicle theft'],
  [/BURGLARY/i, 'break-ins'], [/ROBBERY/i, 'robbery'], [/VANDALISM|DESTRUCTION/i, 'vandalism'],
  [/MOTOR VEHICLE|TRAFFIC|CRASH|ACCIDENT|HIT AND RUN/i, 'traffic collisions'],
];
const group = (s: string) => (DROP.test(s) ? undefined : GROUPS.find(([re]) => re.test(s))?.[1]);

/** MPD crime incidents: property and traffic counts by ward over seven days, at least one day old. */
export default defineAdapter({
  id: 'dc-crime-reports',
  intervalMs: 6 * 3600e3,
  async poll(ctx) {
    const from = easternDay(-8), to = easternDay(-1);
    let cent = ctx.cacheGet<Record<string, [number, number]>>('ward-centroids');
    const feats = await arcgisAll(ctx, MPD_LAST_30, 'WARD,OFFENSE,START_DATE,LATITUDE,LONGITUDE', 10);
    if (!cent) {
      cent = {};
      const sum = new Map<string, { la: number; lo: number; n: number }>();
      for (const f of feats) {
        const a = f.attributes; const w = String(a.WARD ?? '').trim(); const la = +a.LATITUDE, lo = +a.LONGITUDE;
        if (!w || !Number.isFinite(la) || !Number.isFinite(lo)) continue;
        const x = sum.get(w) ?? { la: 0, lo: 0, n: 0 }; x.la += la; x.lo += lo; x.n++; sum.set(w, x);
      }
      for (const [w, x] of sum) if (x.n > 5) cent[w] = [blur(x.la / x.n), blur(x.lo / x.n)];
      ctx.cacheSet('ward-centroids', cent, 30 * 86400e3);
    }
    const by = new Map<string, { c: Map<string, number>; m: number }>();
    for (const f of feats) {
      const a = f.attributes, t = +a.START_DATE, w = String(a.WARD ?? '').trim();
      if (!w || !t || t < from || t >= to) continue;
      const g = group(String(a.OFFENSE ?? '').toUpperCase()); if (!g || !WARD[w]) continue;
      const x = by.get(w) ?? { c: new Map(), m: 0 }; by.set(w, x);
      add(x.c, g); x.m = Math.max(x.m, t);
    }
    const out: CityEvent[] = [];
    for (const [w, { c, m }] of by) {
      const n = [...c.values()].reduce((a, b) => a + b, 0), at = cent[w];
      out.push({
        id: 'dc-crime-reports:' + w, kind: 'crime-report', source: 'dc-crime-reports', basis: 'historical', severity: 0, t: m,
        title: `${WARD[w]}: ${n} property and traffic reports in the week to ${shortDay(m)}`,
        detail: top(c, 6), place: WARD[w], lat: at?.[0], lon: at?.[1], props: { count: n, ward: w, approx: true },
      });
    }
    ctx.setEvents(out);
  },
});