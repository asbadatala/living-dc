import { defineAdapter } from '../../../../server/src/core/adapter.ts';
import type { CityEvent } from '../../../../shared/model.ts';
import { add, arcgisAll, easternDay, shortDay, SR_LAST_90, top } from './_util.ts';

/** Topics safe to count; no free-text complaints are ever shown. */
const SKIP = /needle|syringe|encamp|homeless|overdose|drug|medical|health|police|tenant|bedbug|noise complaint against|animal complaint/i;
const BUCKET: [RegExp, string][] = [
  [/pothole|road|pavement|alley/i, 'streets'], [/tree|limb|branch/i, 'trees'], [/trash|litter|sanitation|bulk/i, 'sanitation'],
  [/graffiti|vandal/i, 'graffiti'], [/water|sewer|hydrant|flood|drain/i, 'water'], [/streetlight|lighting/i, 'lighting'],
  [/sign|signal/i, 'signs'], [/snow|ice/i, 'snow'], [/parking|permit/i, 'parking'],
];
const wardNum = (w: string) => ((/^Ward\s*(\d)/i.exec(w)?.[1] ?? w.replace(/\D/g, '')) || '').trim();
const topic = (s: string) => {
  if (!s || SKIP.test(s)) return 'other';
  return BUCKET.find(([re]) => re.test(s))?.[1] ?? 'other';
};

/** DC 311: ward-level counts of service requests from the prior day only. */
export default defineAdapter({
  id: 'dc-311-counts',
  intervalMs: 6 * 3600e3,
  async poll(ctx) {
    const dayStart = easternDay(-1), dayEnd = easternDay(0);
    const feats = await arcgisAll(ctx, SR_LAST_90, 'WARD,SERVICECODEDESCRIPTION,ADDDATE', 6);
    const by = new Map<string, { c: Map<string, number>; n: number; m: number }>();
    for (const f of feats) {
      const a = f.attributes, t = +a.ADDDATE, ward = String(a.WARD ?? 'Unknown').trim();
      if (!t || t < dayStart || t >= dayEnd) continue;
      const w = wardNum(ward) || ward;
      const x = by.get(w) ?? { c: new Map(), n: 0, m: 0 }; by.set(w, x);
      const tp = topic(String(a.SERVICECODEDESCRIPTION ?? ''));
      if (tp !== 'other') add(x.c, tp);
      x.n++; x.m = Math.max(x.m, t);
    }
    const out: CityEvent[] = [];
    for (const [w, x] of by) {
      if (!x.n) continue;
      const label = /^\d$/.test(w) ? `Ward ${w}` : w;
      out.push({
        id: `dc-311-counts:${w}:${dayStart}`, kind: '311', source: 'dc-311-counts', basis: 'historical', severity: 0, t: x.m,
        title: `${label}: ${x.n} service requests on ${shortDay(dayStart)}`,
        detail: top(x.c, 5) || 'Counts by service type only; no request text is published.',
        place: label, props: { count: x.n, ward: w, approx: true },
      });
    }
    ctx.setEvents(out);
  },
});