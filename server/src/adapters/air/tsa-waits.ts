import { defineAdapter, ts } from '../../core/adapter.ts';
import { AIRPORT } from './_runways.ts';

/** TSA's typical checkpoint waits at the city's airport by weekday and hour. A pattern from past weeks, not a live queue. */
export default defineAdapter({
  id: 'tsa-waits',
  intervalMs: 12 * 3600e3,
  async poll(ctx) {
    if (!AIRPORT?.iata) return;
    const d = await ctx.json<any>(`https://www.tsa.gov/api/checkpoint_waittime/v1/${AIRPORT.iata}`), days: Record<string, number[]> = {};
    for (const r of d.data ?? []) (days[r.day] ??= Array(24).fill(0))[+r.hour] = +r.max_standard_wait;
    if (Object.keys(days).length !== 7) throw new Error('unexpected TSA wait data');
    ctx.env('tsaWaits', { airport: AIRPORT.iata, unit: 'minutes', note: 'Typical longest standard-lane wait', days }, ts(+d.data[0].updated), 'historical');
  },
});
