import { defineAdapter } from '../../../../server/src/core/adapter.ts';
import type { CityEvent } from '../../../../shared/model.ts';
import { add, arcgisAll, easternDay, MPD_LAST_30, shortDay, top, WARD } from './_util.ts';
import { wards } from './_wards.ts';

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
  intervalMs: 6 * 3600e3, heavy: true,
  async poll(ctx) {
    const from = easternDay(-8), to = easternDay(-1);
    const ws = await wards(ctx);
    const at = new Map(ws.map((g) => [g.id, g]));
    const feats = await arcgisAll(ctx, MPD_LAST_30, 'WARD,OFFENSE,START_DATE', 10);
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
      const n = [...c.values()].reduce((a, b) => a + b, 0), g = at.get(w);
      out.push({
        id: 'dc-crime-reports:' + w, kind: 'crime-report', source: 'dc-crime-reports', basis: 'historical', severity: 0, t: m,
        title: `${WARD[w]}: ${n} property and traffic reports in the week to ${shortDay(m)}`,
        detail: top(c, 6), place: WARD[w], lat: g?.lat, lon: g?.lon, props: { count: n, ward: w, approx: true, rings: g?.ring },
      });
    }
    ctx.setEvents(out);
  },
});