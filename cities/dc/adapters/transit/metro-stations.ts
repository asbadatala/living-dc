import { defineAdapter } from '../../../../server/src/core/adapter.ts';
import { inBounds, type Entity } from '../../../../shared/model.ts';

const QUERY = 'https://maps2.dcgis.dc.gov/dcgis/rest/services/DCGIS_DATA/Transportation_Rail_Bus_WebMercator/MapServer/51/query';
const COLOR: Record<string, string> = {
  red: '#E31837', orange: '#F98C1D', blue: '#009CDE', green: '#00B140', yellow: '#FFD100', silver: '#A2A9AD',
};

interface Row { id: string; name: string; lines: string[]; lat: number; lon: number }

/** Station points from the DC GIS rail layer. No WMATA key. */
export function stationRows(features: { attributes?: Record<string, unknown>; geometry?: { x?: number; y?: number } }[]): Row[] {
  const out: Row[] = [];
  for (const f of features) {
    const name = String(f.attributes?.NAME ?? '').trim();
    const lat = Number(f.geometry?.y), lon = Number(f.geometry?.x);
    if (!name || !Number.isFinite(lat) || !Number.isFinite(lon) || !inBounds(lat, lon)) continue;
    const lines = String(f.attributes?.LINE ?? '').split(/[,;/]/).map((s) => s.trim().toLowerCase()).filter((s) => COLOR[s]);
    out.push({ id: String(f.attributes?.GIS_ID ?? name), name, lines, lat, lon });
  }
  out.sort((a, b) => a.name.localeCompare(b.name));
  return out;
}

/** Metrorail station locations published by DC GIS. Train positions are a separate feed. */
export default defineAdapter({
  id: 'dc-metro-stations',
  intervalMs: 12 * 3600e3, heavy: true,
  async poll(ctx) {
    let feats = ctx.cacheGet<any[]>('dc-metro-stations-v1');
    if (!feats?.length) {
      feats = [];
      for (let page = 0; page < 4; page++) {
        const q = new URLSearchParams({
          where: '1=1', outFields: 'NAME,LINE,GIS_ID', returnGeometry: 'true', outSR: '4326', f: 'json',
          resultRecordCount: '2000', resultOffset: String(page * 2000), orderByFields: 'GIS_ID',
        });
        const d = await ctx.json<{ error?: { message?: string }; features?: any[] }>(QUERY + '?' + q, { timeoutMs: 60000 });
        if (d.error) throw new Error(String(d.error.message ?? 'metro station query failed'));
        const batch = d.features ?? [];
        feats.push(...batch);
        if (batch.length < 2000) break;
      }
      if (!feats.length) throw new Error('no metro stations');
      ctx.cacheSet('dc-metro-stations-v1', feats, 7 * 86400e3);
    }
    const rows = stationRows(feats);
    if (rows.length < 20) throw new Error(`only ${rows.length} metro stations inside the map`);
    const t = Date.now();
    const out: Entity[] = rows.map((r) => ({
      id: 'dc-metro-stations:' + r.id, kind: 'station', source: 'dc-metro-stations', label: r.name, lat: r.lat, lon: r.lon, t, basis: 'observed',
      props: { lines: r.lines, line: r.lines.map((s) => s[0].toUpperCase() + s.slice(1)).join(', '), color: COLOR[r.lines[0]] ?? '#3a3f45' },
    }));
    ctx.setEntities(out);
  },
});
