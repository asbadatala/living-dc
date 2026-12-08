import { defineAdapter } from '../../../../server/src/core/adapter.ts';
import { readings } from '../../../../server/src/adapters/env/_readings.ts';

/** Washington waterfront tide gauge NOAA 8594900 */
const STATION = 8594900, AT = { lat: 38.873333, lon: -77.02167 };
const COOPS = 'https://api.tidesandcurrents.noaa.gov/api/prod/datagetter';
const coops = (p: Record<string, string | number>) => COOPS + '?' + new URLSearchParams({ time_zone: 'gmt', units: 'metric', format: 'json', ...(p as Record<string, string>) });
const utc = (s: string) => Date.parse(s.replace(' ', 'T') + 'Z');
const r = (v: number, n = 2) => Math.round(v * 10 ** n) / 10 ** n;

export default defineAdapter({
  id: 'tide-dc',
  intervalMs: 6 * 60e3,
  staleAfterMs: 45 * 60e3,
  async poll(ctx) {
    const now = Date.now();
    const pred = await ctx.json(coops({ station: STATION, product: 'predictions', datum: 'MLLW', interval: 6, range: 48 }));
    const six: [number, number][] = (pred.predictions ?? []).map((p: { t: string; v: string }) => [utc(p.t), +p.v]).filter((x: [number, number]) => Number.isFinite(x[1]));
    const at = (t: number) => {
      const i = six.findIndex((p: [number, number]) => p[0] > t); if (i < 1) return undefined;
      const [t0, v0] = six[i - 1], [t1, v1] = six[i]; return v0 + ((v1 - v0) * (t - t0)) / (t1 - t0);
    };
    const o = await ctx.json(coops({ station: STATION, product: 'water_level', datum: 'MLLW', range: 2 }));
    const last = (o.data ?? []).filter((x: any) => x.v !== '').at(-1);
    if (!last) throw new Error('CO-OPS water level: ' + (o.error?.message ?? 'no observations'));
    const t = utc(last.t), level = +last.v, p = at(t);
    const nextHi = six.filter(([ts]: [number, number]) => ts > now).sort((a: [number, number], b: [number, number]) => a[0] - b[0]).slice(0, 3);
    const trend = nextHi.length && nextHi[0][1] > level ? 'rising' : 'falling';
    ctx.env('tide', { levelM: r(level, 3), predictedM: p === undefined ? undefined : r(p, 3), surgeM: p === undefined ? undefined : r(level - p, 3), trend, datum: 'MLLW', station: `NOAA ${STATION} Washington` }, t);
    ctx.setEntities([{
      id: `tide-dc:${STATION}`, kind: 'gauge', source: 'tide-dc', basis: 'observed', label: 'Washington tide gauge', ...AT, t,
      props: {
        readings: readings([['Water level', level, 'm above mean lower low water'], ['Predicted', p, 'm above mean lower low water'], ['Surge', p === undefined ? undefined : level - p, 'm']]),
        status: trend,
        url: `https://tidesandcurrents.noaa.gov/stationhome.html?id=${STATION}`,
      },
    }]);
  },
});