import { defineAdapter } from '../../../../server/src/core/adapter.ts';
import { readings } from '../../../../server/src/adapters/env/_readings.ts';

/** USGS Potomac River at Little Falls pump station (01646500) */
const SITE = '01646500', AT = { lat: 38.94977778, lon: -77.1272222 };
const CFS_TO_M3S = 0.0283168, FT = 0.3048;

export default defineAdapter({
  id: 'usgs-dc-river',
  intervalMs: 15 * 60e3,
  staleAfterMs: 2 * 3600e3,
  async poll(ctx) {
    const d = await ctx.json(`https://waterservices.usgs.gov/nwis/iv/?format=json&sites=${SITE}&parameterCd=00060,00065&siteStatus=all`);
    const rows: [string, number, string][] = [];
    let t = 0;
    for (const s of d.value?.timeSeries ?? []) {
      const code = s.variable?.variableCode?.[0]?.value;
      const v = s.values?.[0]?.value?.at(-1);
      if (!v) continue;
      const ts = Date.parse(v.dateTime);
      t = Math.max(t, ts);
      const n = +v.value;
      if (!Number.isFinite(n)) continue;
      if (code === '00060') rows.push(['Flow', n * CFS_TO_M3S, 'm³/s']);
      if (code === '00065') rows.push(['Gauge height', n * FT, 'm']);
    }
    if (!rows.length || !t) throw new Error('no USGS river readings');
    ctx.env('river', { site: SITE, flowM3s: rows.find((x) => x[0] === 'Flow')?.[1], stageM: rows.find((x) => x[0] === 'Gauge height')?.[1] }, t);
    ctx.setEntities([{
      id: 'usgs-dc-river:' + SITE, kind: 'gauge', source: 'usgs-dc-river', basis: 'observed', label: 'Potomac River at Little Falls', ...AT, t,
      props: { readings: readings(rows), status: 'USGS continuous', url: `https://waterdata.usgs.gov/monitoring-location/USGS-${SITE}/` },
    }]);
  },
});