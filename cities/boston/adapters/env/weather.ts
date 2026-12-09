import { defineAdapter, ts, localTime, localDate, MPS_PER_KNOT } from '../../../../server/src/core/adapter.ts';
import { CENTER } from '../../../../shared/model.ts';

const OM = 'https://api.open-meteo.com/v1/forecast?latitude=42.3554&longitude=-71.0605&wind_speed_unit=ms&timeformat=unixtime&timezone=America%2FNew_York';
const NWS = 'https://api.weather.gov/stations/KBOS/observations/latest';
const AWC = 'https://aviationweather.gov/api/data/metar?ids=KBOS&format=json';
type Wx = 'clear' | 'cloudy' | 'fog' | 'rain' | 'snow' | 'sleet' | 'thunder';

/** WMO weather code (Open-Meteo) → our condition. */
export function wmo(code: number, cloud: number): Wx {
  if (code >= 95) return 'thunder';
  if ([56, 57, 66, 67].includes(code)) return 'sleet';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  if ((code >= 51 && code <= 65) || (code >= 80 && code <= 82)) return 'rain';
  if (code === 45 || code === 48) return 'fog';
  return cloud >= 0.5 ? 'cloudy' : 'clear';
}

const OKTA: Record<string, number> = { CLR: 0, SKC: 0, NSC: 0, CAVOK: 0, FEW: 0.19, SCT: 0.44, BKN: 0.75, OVC: 1, VV: 1 };
interface Obs {
  t: number; from: 'nws' | 'awc'; tempC?: number; dewC?: number; humidity?: number; windMps?: number; windDir?: number; gustMps?: number;
  pressureHpa?: number; visibilityM?: number; feelsC?: number; text?: string; wx?: Wx; layers: { amount: number; baseM?: number }[];
}
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

function fromNws(j: any): Obs | undefined {
  const p = j?.properties, t = ts(p?.timestamp); if (!t) return undefined;
  const val = (k: string, scale: Record<string, (x: number) => number>) => {
    const q = p[k]; const v = num(q?.value); if (v === undefined) return undefined;
    const f = scale[String(q.unitCode).replace('wmoUnit:', '')]; return f ? f(v) : undefined;
  };
  const id = (x: number) => x, speed = { 'km_h-1': (x: number) => x / 3.6, 'm_s-1': id }, pa = { Pa: (x: number) => x / 100 };
  const phenomena: any[] = p.presentWeather ?? []; const has = (re: RegExp) => phenomena.some((w) => re.test(String(w.weather)) && w.modifier !== 'vicinity');
  const wx: Wx | undefined = has(/thunder/) ? 'thunder' : has(/ice_pellets|freezing|sleet|hail|snow_pellets/) || phenomena.some((w) => w.modifier === 'freezing' && /rain|drizzle/.test(String(w.weather))) || (has(/rain/) && has(/snow/)) ? 'sleet'
    : has(/snow/) ? 'snow' : has(/rain|drizzle/) ? 'rain' : has(/fog/) ? 'fog' : undefined;
  return {
    t, from: 'nws', tempC: val('temperature', { degC: id }), dewC: val('dewpoint', { degC: id }), humidity: val('relativeHumidity', { percent: id }),
    windMps: val('windSpeed', speed), windDir: val('windDirection', { 'degree_(angle)': id }), gustMps: val('windGust', speed),
    pressureHpa: val('seaLevelPressure', pa) ?? val('barometricPressure', pa), visibilityM: val('visibility', { m: id }),
    feelsC: val('windChill', { degC: id }) ?? val('heatIndex', { degC: id }), text: p.textDescription || undefined, wx,
    layers: (p.cloudLayers ?? []).map((l: any) => ({ amount: OKTA[l.amount] ?? 0, baseM: num(l.base?.value) })),
  };
}

function fromMetar(m: any): Obs | undefined {
  const t = ts(m?.obsTime); if (!t) return undefined;
  const w = String(m.wxString ?? '').split(/\s+/).filter((x) => x && !x.startsWith('VC')), has = (re: RegExp) => w.some((x) => re.test(x));
  const wx: Wx | undefined = has(/TS/) ? 'thunder' : has(/PL|FZRA|FZDZ|GS|GR/) || (has(/RA/) && has(/SN/)) ? 'sleet' : has(/SN|SG/) ? 'snow' : has(/RA|DZ|UP/) ? 'rain' : has(/FG/) ? 'fog' : undefined;
  const vis = /^([\d.]+)/.exec(String(m.visib ?? ''));
  return {
    t, from: 'awc', tempC: num(m.temp), dewC: num(m.dewp), windMps: num(m.wspd) !== undefined ? m.wspd * MPS_PER_KNOT : undefined,
    windDir: num(m.wdir), gustMps: num(m.wgst) !== undefined ? m.wgst * MPS_PER_KNOT : undefined,
    pressureHpa: num(m.slp) ?? num(m.altim), visibilityM: vis ? Math.round(+vis[1] * 1609.344) : undefined, wx,
    layers: (m.clouds ?? []).map((l: any) => ({ amount: OKTA[l.cover] ?? 0, baseM: num(l.base) !== undefined ? l.base * 0.3048 : undefined })),
  };
}
/** Magnus formula. */
const rh = (t?: number, d?: number) => (t === undefined || d === undefined ? undefined
  : Math.min(100, 100 * Math.exp((17.625 * d) / (243.04 + d) - (17.625 * t) / (243.04 + t))));
/** NWS feels-like: wind chill when cold, heat index only where the NWS reports it, otherwise the air temperature. */
const feels = (o: Obs) => {
  const t = o.tempC, kmh = (o.windMps ?? 0) * 3.6; if (t === undefined) return undefined;
  if (t <= 10 && kmh > 4.8) return 13.12 + 0.6215 * t - 11.37 * kmh ** 0.16 + 0.3965 * t * kmh ** 0.16;
  return o.feelsC ?? (t < 26.7 ? t : undefined);
};
const r = (v: number | undefined, n = 1) => (v === undefined ? undefined : Math.round(v * 10 ** n) / 10 ** n);
const clean = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null)) as T;

const weather = defineAdapter({
  id: 'weather-now',
  intervalMs: 5 * 60e3,
  staleAfterMs: 40 * 60e3,
  async poll(ctx) {
    const [a, b, c] = await Promise.allSettled([
      ctx.json(NWS, { headers: { accept: 'application/geo+json' } }), ctx.json(AWC),
      ctx.json(OM + '&current=temperature_2m,apparent_temperature,dew_point_2m,relative_humidity_2m,wind_speed_10m,wind_direction_10m,wind_gusts_10m,pressure_msl,visibility,cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,precipitation,rain,snowfall,snow_depth,weather_code,is_day'),
    ]);
    const obsList = [a.status === 'fulfilled' ? fromNws(a.value) : undefined, b.status === 'fulfilled' ? fromMetar(b.value?.[0]) : undefined]
      .filter((o): o is Obs => !!o && Date.now() - o.t < 100 * 60e3).sort((x, y) => y.t - x.t);
    const o = obsList[0], om = c.status === 'fulfilled' ? c.value?.current : undefined;
    if (!o && !om) throw (c as PromiseRejectedResult).reason ?? new Error('no current weather from any source');
    const per = om ? 3600 / (om.interval || 900) : 0, pct = (v: any) => (num(v) !== undefined ? v / 100 : undefined);
    // Ceilometers see only the lowest ~3.7 km: above that, trust the model.
    const band = (lo: number, hi: number) => {
      const l = o?.layers.filter((x) => x.baseM !== undefined && x.baseM >= lo && x.baseM < hi); return l?.length ? Math.max(...l.map((x) => x.amount)) : undefined;
    };
    const sky = !!o?.layers.length, low = band(0, 2000) ?? (sky ? 0 : pct(om?.cloud_cover_low)), mid = band(2000, 6000) ?? pct(om?.cloud_cover_mid), high = band(6000, 2e4) ?? pct(om?.cloud_cover_high);
    const cloud = sky ? Math.max(...o!.layers.map((l) => l.amount), mid ?? 0, high ?? 0) : pct(om?.cloud_cover);
    const sn = num(om?.snowfall), depth = num(om?.snow_depth);
    ctx.env('weather', clean({
      tempC: r(o?.tempC ?? om?.temperature_2m), feelsC: r((o && feels(o)) ?? om?.apparent_temperature), dewC: r(o?.dewC ?? om?.dew_point_2m),
      humidity: r(o?.humidity ?? rh(o?.tempC, o?.dewC) ?? om?.relative_humidity_2m, 0),
      windMps: r(o?.windMps ?? om?.wind_speed_10m), windDir: r(o?.windDir ?? om?.wind_direction_10m, 0),
      gustMps: r(o ? o.gustMps : om?.wind_gusts_10m), pressureHpa: r(o?.pressureHpa ?? om?.pressure_msl), visibilityM: r(o?.visibilityM ?? om?.visibility, 0),
      cloud: r(cloud, 2), cloudLow: r(low, 2), cloudMid: r(mid, 2), cloudHigh: r(high, 2),
      precipMmH: r(num(om?.precipitation) !== undefined ? om.precipitation * per : undefined, 2),
      rainMmH: r(num(om?.rain) !== undefined ? om.rain * per : undefined, 2),
      snowMmH: r(sn !== undefined ? sn * 10 * per : undefined, 2), // depth of new snow, mm/h
      snowDepthM: r(depth, 3),
      text: o?.text ?? obsList.find((x) => x.text)?.text, isDay: om ? om.is_day === 1 : undefined,
      wx: o?.wx ?? (om ? wmo(om.weather_code, cloud ?? 0) : cloud !== undefined && cloud >= 0.5 ? 'cloudy' : 'clear'),
      sources: [o ? (o.from === 'nws' ? 'NWS KBOS observation' : 'KBOS METAR via aviationweather.gov') : undefined, om ? 'Open-Meteo current' + (o ? ' (upper cloud, precipitation, snow depth, gaps)' : '') : undefined].filter(Boolean),
    }), o?.t ?? ts(om.time)!, o ? 'observed' : 'estimated');
  },
});

// The forecast, climate normals and air quality are engine feeds: server/src/adapters/env/forecast.ts

const BBOX = { west: -72.4, south: 41.4, east: -69.6, north: 43.4 };
/** Radar frames as tiles (CORS *) plus single WMS-T images (no CORS header: draw server-side or via proxy). */
const radar = defineAdapter({
  id: 'radar',
  intervalMs: 4 * 60e3,
  staleAfterMs: 25 * 60e3,
  async poll(ctx) {
    const d = await ctx.json('https://mesonet.agron.iastate.edu/data/gis/images/4326/USCOMP/n0q_0.json', { timeoutMs: 30000 });
    const t = ts(d.meta?.valid); if (!t) throw new Error('no radar valid time');
    if (Date.now() - t > 45 * 60e3) throw new Error('radar composite is ' + Math.round((Date.now() - t) / 60e3) + ' minutes old');
    const stamp = (x: number) => new Date(x).toISOString().replace(/\D/g, '').slice(0, 12);
    const tiles = (x: number) => `https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/ridge::USCOMP-N0Q-${stamp(x)}/{z}/{x}/{y}.png`;
    const image = (x: number) => `https://mesonet.agron.iastate.edu/cgi-bin/wms/nexrad/n0q-t.cgi?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&LAYERS=nexrad-n0q-wmst&STYLES=&SRS=EPSG:4326&BBOX=${BBOX.west},${BBOX.south},${BBOX.east},${BBOX.north}&WIDTH=560&HEIGHT=400&FORMAT=image/png&TRANSPARENT=TRUE&TIME=${new Date(x).toISOString().slice(0, 19)}Z`;
    const frames = Array.from({ length: 13 }, (_, i) => t - (12 - i) * 5 * 60e3).map((x) => ({ t: x, url: image(x), tiles: tiles(x) }));
    ctx.env('radar', {
      provider: 'IEM NEXRAD composite (base reflectivity n0q)', url: image(t), tiles: tiles(t), tileScheme: 'xyz', tileZoom: [1, 10],
      bounds: BBOX, width: 560, height: 400, cors: { tiles: true, url: false }, frames, units: 'dBZ color table n0q',
      attribution: 'NEXRAD: NOAA/NWS, composite by Iowa Environmental Mesonet',
    }, t);
  },
});

export default [weather, radar];
