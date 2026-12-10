import { defineAdapter } from '../../../../server/src/core/adapter.ts';
import type { CityEvent } from '../../../../shared/model.ts';
import { dayStr, WARD } from './_util.ts';
import { wards } from './_wards.ts';

const QUERY = 'https://maps2.dcgis.dc.gov/dcgis/rest/services/DDOT/VisionZero/FeatureServer/1/query';

/** Crash injury counts by ward for 30 days ending yesterday. No address, no narrative. */
export default defineAdapter({
  id: 'dc-crash-counts',
  intervalMs: 12 * 3600e3, heavy: true,
  async poll(ctx) {
    const from = dayStr(-31), to = dayStr(-1);
    const where = `ReportDate >= DATE '${from}' AND ReportDate < DATE '${to}'`;
    const q = new URLSearchParams({
      where,
      groupByFieldsForStatistics: 'WARD_ID',
      outStatistics: JSON.stringify([{ statisticType: 'count', onStatisticField: 'OBJECTID', outStatisticFieldName: 'n' }]),
      f: 'json',
    });
    const d = await ctx.json<{ error?: { message?: string }; features?: { attributes?: { WARD_ID?: string; n?: number } }[] }>(QUERY + '?' + q, { timeoutMs: 60000 });
    if (d.error) throw new Error(String(d.error.message ?? 'crash statistics failed'));
    const ws = await wards(ctx);
    const at = new Map(ws.map((w) => [w.id, w]));
    const out: CityEvent[] = [];
    for (const f of d.features ?? []) {
      const id = String(f.attributes?.WARD_ID ?? '').trim();
      const n = Number(f.attributes?.n ?? 0);
      const w = at.get(id);
      if (!WARD[id] || !n || !w) continue;
      out.push({
        id: `dc-crash-counts:${id}`, kind: 'crash', source: 'dc-crash-counts', basis: 'historical', severity: 0, t: Date.now() - 86400e3,
        title: `${WARD[id]}: ${n} injury crashes in the 30 days to ${to}`,
        detail: 'Ward totals only. No street, no person, no narrative.',
        place: WARD[id], lat: w.lat, lon: w.lon,
        props: { count: n, ward: id, approx: true, rings: w.ring },
      });
    }
    if (!out.length) throw new Error('no crash ward counts');
    ctx.setEvents(out);
  },
});
