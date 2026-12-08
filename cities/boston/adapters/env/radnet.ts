import { defineAdapter, csv } from '../../../../server/src/core/adapter.ts';

// Weather stations, rain gauges and air sensors are engine feeds: server/src/adapters/env/sensors.ts

const radnet = defineAdapter({
  id: 'epa-radnet',
  intervalMs: 60 * 60e3,
  async poll(ctx) {
    const y = new Date().getUTCFullYear(), rows = csv(await ctx.text(`https://radnet.epa.gov/cdx-radnet-rest/api/rest/csv/${y}/fixed/MA/BOSTON`, { timeoutMs: 45000 }));
    const x = rows.filter((q) => q['DOSE EQUIVALENT RATE (nSv/h)']).at(-1); if (!x) throw new Error('RadNet has no dose rate');
    const m = /(\d+)\/(\d+)\/(\d+) (\d+):(\d+)/.exec(x['SAMPLE COLLECTION TIME'])!, t = Date.UTC(+m[3], +m[1] - 1, +m[2], +m[4], +m[5]), dose = +x['DOSE EQUIVALENT RATE (nSv/h)'];
    const month = rows.slice(-720).map((q) => +q['DOSE EQUIVALENT RATE (nSv/h)']).filter((v) => v > 0).sort((a, b) => a - b), med = month[Math.floor(month.length / 2)];
    // EPA publishes the monitor as "Boston" without street coordinates, so this is city-wide rather than a pin.
    ctx.env('radiation', { doseNsvH: dose, medianNsvH: med, station: 'EPA RadNet Boston', status: x.STATUS }, t);
  },
});

export default radnet;
