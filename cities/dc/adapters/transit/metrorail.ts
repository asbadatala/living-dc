import { defineAdapter, HttpError } from '../../../../server/src/core/adapter.ts';
import { transitHeaders } from '../../../../server/src/adapters/transit/gtfs-rt.ts';
import { chargeWmata, wmataBudget, wmataCallLog } from '../../../../server/src/adapters/transit/_wmata-budget.ts';
import metro from '../../static/metrorail.json' with { type: 'json' };
import { metroLines, trainsFromFeeds } from './_rail.ts';

const POSITIONS = 'https://api.wmata.com/TrainPositions/TrainPositions?contentType=json';
const ROUTES = 'https://api.wmata.com/TrainPositions/StandardRoutes?contentType=json';
const CIRCUITS = 'https://api.wmata.com/TrainPositions/TrackCircuits?contentType=json';
const STATIONS = 'https://api.wmata.com/Rail.svc/json/jStations';
const LINES = metroLines(metro);
const STATIC_MS = 6 * 3600e3;

type Net = { at: number; routes: unknown; circuits: unknown; stations: unknown };
let mem: Net | undefined;
let skipped = false;

async function getJson(ctx: { json: (url: string, opts?: { headers?: Record<string, string>; timeoutMs?: number }) => Promise<unknown>; log: (m: string) => void }, url: string, headers: Record<string, string>): Promise<unknown> {
  chargeWmata(1, url);
  try {
    return await ctx.json(url, { headers, timeoutMs: 12_000 });
  } catch (e) {
    if (e instanceof HttpError && (e.status === 429 || e.status === 503)) {
      const w = wmataBudget.backoff(e.retryAfterMs ?? 30_000);
      ctx.log(`WMATA backing off ${Math.round(w / 1000)}s after ${e.status}; ${wmataCallLog(wmataBudget.day)}`);
      throw new HttpError(e.status, url, w);
    }
    throw e;
  }
}

/** Live Metrorail trains. Positions are not stored. A missing key skips the feed before any request. */
export default defineAdapter({
  id: 'wmata-rail',
  intervalMs: 12_000,
  staleAfterMs: 60_000,
  optional: ['WMATA_API_KEY'],
  async poll(ctx) {
    const auth = transitHeaders({ keyEnv: 'WMATA_API_KEY', keyHeader: 'api_key' });
    if (auth.skip) {
      if (!skipped) { ctx.log(auth.skip); skipped = true; }
      ctx.setEntities([]);
      return;
    }
    skipped = false;
    const headers = auth.headers ?? {}, now = Date.now();
    if (!mem || now - mem.at > STATIC_MS) {
      const cached = ctx.cacheGet<Net>('net');
      if (cached?.routes && cached.circuits && cached.stations && now - cached.at < STATIC_MS) mem = cached;
      else {
        const [routes, circuits, stations] = await Promise.all([
          getJson(ctx, ROUTES, headers),
          getJson(ctx, CIRCUITS, headers),
          getJson(ctx, STATIONS, headers),
        ]);
        mem = { at: now, routes, circuits, stations };
        ctx.cacheSet('net', mem, STATIC_MS);
        ctx.log(wmataCallLog(wmataBudget.day, 'routes, circuits, stations'));
      }
    }
    const positions = await getJson(ctx, POSITIONS, headers);
    if (wmataBudget.day % 60 === 0) ctx.log(wmataCallLog(wmataBudget.day));
    ctx.setEntities(trainsFromFeeds({ positions, routes: mem.routes, circuits: mem.circuits, stations: mem.stations }, LINES, now));
  },
});
