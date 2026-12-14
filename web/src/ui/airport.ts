import { CITY } from '../../../shared/city.ts';
import { toX, toZ } from '../../../shared/geo.ts';
import type { Pose } from '../engine/camera.ts';
import type { Live } from '../live/store.ts';
import { fTime, h } from './dom.ts';

/** The airport panel: FAA status, weather on the field, how busy it is, the busiest hours we saw, and TSA's usual wait. Pure helpers first, so tests need no page. */
const TZ = CITY.tz, AP = CITY.airport;
/** "DC" from "Living DC": how the panel names the place around the airport. */
const NEAR = CITY.title.replace(/^Living\s+/i, '') || CITY.name;
const NA = 'Not available right now.';
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

// ------------------------------------------------------------ story links (#dca)
/** Named views a link can open on: a place, the layers that tell the story, and a drawer. Only the airport ships. */
export const PRESETS: Record<string, { place: string; layers: string[]; drawer: string }> = {
  dca: { place: 'Reagan National', layers: ['air', 'roads', 'weatheralerts'], drawer: 'airport' },
};
/** The preset a hash names ("#dca", any case), or null. A camera hash is never a preset. */
export function presetOf(hash: string): string | null { const k = /^#([a-z][\w-]*)$/i.exec(hash.trim())?.[1]?.toLowerCase(); return k && Object.prototype.hasOwnProperty.call(PRESETS, k) ? k : null; }
/** Where a preset opens: the city's named place, or a view over the airport worked out from its position. */
export function presetPose(k: string, places: [string, Partial<Pose>][] = CITY.places ?? [], ap = AP): Pose | null {
  const p = PRESETS[k]; if (!p) return null; const v = places.find(([n]) => n === p.place)?.[1];
  if (v && num(v.x) && num(v.z)) return { x: v.x, z: v.z, dist: v.dist ?? 2600, az: v.az ?? 70, tilt: v.tilt ?? 34 };
  return ap ? { x: toX(ap.lon), z: toZ(ap.lat), dist: 2600, az: 70, tilt: 34 } : null;
}

// ------------------------------------------------------------ words
export const planesText = (n: unknown) => (num(n) && n >= 0 ? `${Math.round(n).toLocaleString('en-US')} ${Math.round(n) === 1 ? 'plane' : 'planes'} in the air` : null);
export function windText(dir: unknown, kt: unknown, gust: unknown): string | null {
  if (!num(kt)) return null; if (kt <= 0) return 'Calm'; const g = num(gust) && gust > kt ? `, gusting ${Math.round(gust)}` : '';
  if (dir === 'VRB') return `Variable at ${Math.round(kt)} kt${g}`;
  return num(dir) ? `From ${String(Math.round(dir) % 360 || 360).padStart(3, '0')}° at ${Math.round(kt)} kt${g}` : `${Math.round(kt)} kt${g}`;
}
export const visText = (mi: unknown) => (num(mi) ? `${mi >= 10 ? '10+' : +mi.toFixed(mi < 1 ? 2 : 1)} ${mi === 1 ? 'mile' : 'miles'}` : null);
export const ceilingText = (ft: unknown) => (ft === null ? 'No ceiling' : num(ft) ? `${Math.round(ft).toLocaleString('en-US')} ft` : undefined);
export const CATEGORY: Record<string, string> = { VFR: 'Visual flying conditions', MVFR: 'Marginal', IFR: 'Instrument conditions', LIFR: 'Low instrument conditions' };
export const STATUS: Record<string, string> = { normal: 'Normal operations', delays: 'Delays', 'ground-delay': 'Ground delay', 'ground-stop': 'Ground stop', closed: 'Closed' };
export const busyPhrase = (p: unknown) => (num(p) ? `Busier than ${Math.round(Math.min(100, Math.max(0, p)))}% of the past week.` : null);
export const movementsText = (n: unknown) => (num(n) && n >= 0 ? `About ${Math.round(n)} ${Math.round(n) === 1 ? 'takeoff or landing' : 'takeoffs and landings'} an hour.` : null);
export const BUSY_NOTE = 'Activity, not delays.';
export const CHART_TITLE = `Distinct aircraft we tracked near ${NEAR} each hour`;
export const TSA_TITLE = 'Typical security wait at this hour';
export const TSA_NOTE = 'A pattern from past weeks, not the live line.';

// ------------------------------------------------------------ time in the city
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
/** Weekday (0 Sunday) and hour (0..23) in the city's time zone. */
export function localDayHour(t: number, tz = TZ): { day: number; hour: number } {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'long', hour: 'numeric', hourCycle: 'h23' }).formatToParts(new Date(t)), g = (k: string) => p.find((x) => x.type === k)?.value ?? '';
  return { day: Math.max(0, DAYS.indexOf(g('weekday').toLowerCase())), hour: +g('hour') % 24 };
}
/** "6 PM", "Noon", "Midnight"; with the day, "6 PM Sunday". */
export function hourName(t: number, withDay = false, tz = TZ): string {
  const { day, hour } = localDayHour(t, tz), w = hour === 0 ? 'Midnight' : hour === 12 ? 'Noon' : `${hour % 12} ${hour < 12 ? 'AM' : 'PM'}`;
  return withDay ? `${w} ${DAYS[day][0].toUpperCase()}${DAYS[day].slice(1)}` : w;
}
/** The day key TSA's table uses for a weekday: a full name ("Sunday"), a short one ("Sun"), or a number (0 or 7 Sunday, 1 Monday). */
export function tsaDayKey(days: Record<string, unknown>, day: number): string | null {
  for (const k of Object.keys(days)) { const s = k.trim().toLowerCase(); if (/^\d+$/.test(s) ? +s % 7 === day : s.length >= 3 && DAYS[day].startsWith(s)) return k; }
  return null;
}
/** TSA's usual wait, in minutes, for this weekday and hour in the city; null when there is none. A zero is a missing hour (the feed fills gaps with 0). */
export function tsaWaitAt(tsa: any, t: number, tz = TZ): number | null {
  const days = tsa?.days; if (!days || typeof days !== 'object') return null; const { day, hour } = localDayHour(t, tz), k = tsaDayKey(days, day), v = k ? days[k]?.[hour] : null;
  return num(v) && v > 0 ? v : null;
}

// ------------------------------------------------------------ the hourly chart
export interface Hour { t: number; n: number; coverage: number; partial?: boolean }
export interface Bar extends Hour { x: number; y: number; w: number; h: number; low: boolean; top: boolean }
/** A clean top for the axis and its ticks: at most three steps of 1, 2 or 5 times a power of ten. */
export function niceTicks(max: number): number[] {
  if (!(max > 0)) return [0, 1]; const raw = max / 3, m = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 5, 10].map((k) => k * m).find((s) => s >= raw)!, top = Math.ceil(max / step) * step;
  return Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
}
/** Lays the hours out in a plot `w` wide and `ht` tall: one slot per hour by time, bars capped at 24 px with a 2 px gap, the busiest full hour marked. */
export function chartBars(hours: Hour[], w: number, ht: number): { bars: Bar[]; ticks: { v: number; y: number }[]; busiest: Bar | null; t0: number; slot: number } {
  const hs = hours.filter((x) => num(x?.t) && num(x?.n) && x.n >= 0).sort((a, b) => a.t - b.t); if (!hs.length) return { bars: [], ticks: [], busiest: null, t0: 0, slot: 0 };
  const t0 = hs[0].t, span = Math.round((hs[hs.length - 1].t - t0) / 3600e3) + 1, slot = w / span, bw = Math.max(1, Math.min(24, slot - 2)), ticks = niceTicks(Math.max(...hs.map((x) => x.n))), top = ticks[ticks.length - 1];
  const full = hs.filter((x) => !x.partial), best = (full.length ? full : hs).reduce((a, b) => (b.n > a.n ? b : a));
  const bars = hs.map((x) => { const bh = (x.n / top) * ht; return { ...x, x: Math.round((x.t - t0) / 3600e3) * slot + (slot - bw) / 2, w: bw, y: ht - bh, h: bh, low: num(x.coverage) && x.coverage < 0.8, top: x === best }; });
  return { bars, ticks: ticks.map((v) => ({ v, y: ht - (v / top) * ht })), busiest: bars.find((b) => b.top) ?? null, t0, slot };
}
/** "Busiest hour: 6 PM Sunday, 214 aircraft" */
export const busiestText = (b: { t: number; n: number } | null, tz = TZ) => (b ? `Busiest hour: ${hourName(b.t, true, tz)}, ${b.n.toLocaleString('en-US')} aircraft` : null);
/** A column whose top corners are rounded by up to 4 px and whose foot is square on the baseline. */
const colPath = (x: number, y: number, w: number, hh: number) => { const r = Math.min(4, w / 2, hh); return `M${x},${y + hh}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + hh}Z`; };

// ------------------------------------------------------------ the panel
const NS = 'http://www.w3.org/2000/svg';
const s = (tag: string, at: Record<string, string | number> = {}, ...kids: (Node | string)[]) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(at)) e.setAttribute(k, String(v)); e.append(...kids); return e; };
const a = (t: string, u: string) => h('a', { href: u, target: '_blank', rel: 'noopener noreferrer' }, t);
const row = (k: string, v: Node | string | null | undefined) => h('div', { class: 'row' }, h('dt', {}, k), h('dd', {}, v ?? NA));
const HOURS_EVERY = 5 * 60e3;

/** One drawer. Each section redraws only when its own words change, so focus and scroll stay where the reader left them. */
export class AirportPanel {
  private secs = new Map<string, HTMLElement>(); private seen = new Map<string, string>(); private hours: { hours: Hour[]; note?: string; radiusNm?: number } | null = null; private hoursAt = 0; private hoursFailed = false; private timer: ReturnType<typeof setInterval> | null = null; private on = false;
  static readonly KEYS = new Set(['airportStatus', 'airportWeather', 'airTraffic', 'tsaWaits']);
  constructor(private live: Live) {}
  title() { return AP ? `${AP.name} (${AP.iata})` : 'Airport'; }
  mount(drawer: HTMLElement) {
    this.on = true; this.seen.clear(); this.secs.clear(); for (const k of ['faa', 'wx', 'ground', 'busy', 'hours', 'tsa', 'fine']) this.secs.set(k, h('section', { class: 'ap-sec' }));
    drawer.replaceChildren(h('div', { class: 'dh' }, h('h2', {}, this.title())), ...this.secs.values()); this.update(); void this.fetchHours();
    if (!this.timer) this.timer = setInterval(() => { if (this.on) { void this.fetchHours(); this.update(); } }, 60e3);
  }
  unmount() { this.on = false; if (this.timer) clearInterval(this.timer); this.timer = null; }
  private async fetchHours() {
    if (Date.now() - this.hoursAt < HOURS_EVERY) return; this.hoursAt = Date.now();
    try { const r = await fetch('/api/air/hours'); if (!r.ok) throw new Error(String(r.status)); const d = await r.json(); this.hours = Array.isArray(d?.hours) ? d : null; this.hoursFailed = !this.hours; } catch { this.hoursFailed = true; }
    if (this.on) this.update();
  }
  update() {
    if (!this.on) return; const iata = AP?.iata ?? 'the airport';
    this.put('faa', this.faa()); this.put('wx', this.weather(iata)); this.put('ground', this.ground(iata)); this.put('busy', this.busy(iata)); this.put('hours', this.chart()); this.put('tsa', this.tsa()); this.put('fine', this.fine());
  }
  private put(k: string, nodes: Node[] | null) {
    const el = this.secs.get(k)!; if (!nodes) { el.hidden = true; el.replaceChildren(); this.seen.delete(k); return; }
    const key = nodes.map((n) => (n instanceof Element ? n.outerHTML : n.textContent)).join('¦'); el.hidden = false; if (this.seen.get(k) === key) return; this.seen.set(k, key); el.replaceChildren(...nodes);
  }
  private faa(): Node[] {
    const st = this.live.get<any>('airportStatus'), out: Node[] = [h('h3', {}, 'FAA status')];
    const list: { iata: string; name?: string; status?: string; items?: { title?: string; detail?: string }[] }[] = Array.isArray(st?.airports) && st.airports.length ? st.airports : st ? [{ iata: st.airport ?? AP?.iata ?? '', status: (st.delays ?? []).length ? 'delays' : 'normal', items: [...(st.delays ?? []).map((t: string) => ({ title: String(t) })), ...(st.possible ?? []).map((t: string) => ({ title: `Possible: ${t}` }))] }] : [];
    if (!list.length) out.push(h('p', { class: 'quiet' }, NA));
    for (const ap of list) {
      const items = (ap.items ?? []).filter((i) => i?.title), word = STATUS[ap.status ?? ''] ?? (items.length ? 'Delays' : STATUS.normal);
      out.push(h('div', { class: 'row ap-faa' + (ap.status && ap.status !== 'normal' ? ' bad' : '') }, h('dt', { title: ap.name ?? '' }, String(ap.iata ?? '')), h('dd', {}, h('b', {}, word), ...items.map((i) => h('span', {}, i.detail ? `${i.title}: ${i.detail}` : String(i.title))))));
    }
    // the planners' list of programs possible later today, which the per-airport rows don't carry
    const later = list === st?.airports ? (st.possible ?? []).map(String).filter(Boolean) : [];
    if (later.length) out.push(h('p', { class: 'quiet' }, `FAA planners list as possible later today: ${later.join('; ')}.`));
    out.push(h('p', { class: 'prov' }, 'Source: ', a('FAA National Airspace System status', 'https://nasstatus.faa.gov/'))); return out;
  }
  private weather(iata: string): Node[] {
    const w = this.live.get<any>('airportWeather'), out: Node[] = [h('h3', {}, `${iata} weather now`)]; if (!w) return [...out, h('p', { class: 'quiet' }, NA)];
    const cat = typeof w.category === 'string' ? w.category : null, obs = num(w.obsTime) ? (w.obsTime < 1e12 ? w.obsTime * 1000 : w.obsTime) : null;
    out.push(h('dl', {}, row('Wind', windText(w.windDir, w.windKt, w.gustKt)), row('Visibility', visText(w.visibilityMi)), row('Ceiling', ceilingText(w.ceilingFt)), row('Conditions', cat ? `${cat}: ${CATEGORY[cat] ?? cat}` : null)));
    if (obs) out.push(h('p', { class: 'note' }, `Observed at ${fTime(obs)}${w.station ? ` (${w.station})` : ''}.`)); return out;
  }
  private ground(iata: string): Node[] { const t = this.live.get<any>('airTraffic'), n = t?.onGroundAirport; return [h('h3', {}, `On the ground at ${iata}`), num(n) ? h('p', { class: 'ap-big' }, `${n.toLocaleString('en-US')} aircraft`) : h('p', { class: 'quiet' }, NA)]; }
  private busy(iata: string): Node[] {
    const t = this.live.get<any>('airTraffic'), b = t?.busy, out: Node[] = [h('h3', {}, `How busy is ${iata}`)]; if (!b || !num(b.level)) return [...out, h('p', { class: 'quiet' }, NA), h('p', { class: 'note' }, BUSY_NOTE)];
    const lv = Math.max(0, Math.min(4, Math.round(b.level))), label = typeof b.label === 'string' ? b.label : ['Quiet', 'Light', 'Moderate', 'Busy', 'Very busy'][lv];
    out.push(h('div', { class: 'ap-meter', role: 'meter', 'aria-valuemin': '0', 'aria-valuemax': '4', 'aria-valuenow': String(lv), 'aria-valuetext': `${label}, step ${lv + 1} of 5. Air activity, not delays.`, 'aria-label': `How busy ${iata} is` }, ...[0, 1, 2, 3, 4].map((i) => h('i', { class: i <= lv ? 'on' : '' }))),
      h('p', { class: 'ap-lv' }, h('b', {}, label), ' ', h('span', {}, BUSY_NOTE)));
    for (const l of [busyPhrase(b.percentile), movementsText(t.movementsPerHour), typeof b.basis === 'string' ? b.basis : null]) if (l) out.push(h('p', { class: 'note' }, l)); return out;
  }
  private chart(): Node[] | null {
    const d = this.hours; if (this.hoursFailed || !d || d.hours.length < 3) return null; const W = 278, H = 92, L = 26, B = 16, T = 12, pw = W - L, c = chartBars(d.hours, pw, H), best = busiestText(c.busiest); if (c.bars.length < 3) return null;
    const lows = c.bars.some((b) => b.low), part = c.bars.some((b) => b.partial), alt = `Bar chart: ${CHART_TITLE.toLowerCase()}, ${c.bars.length} hours. ${best ?? ''}.`;
    const g = s('svg', { viewBox: `0 0 ${W} ${H + T + B}`, class: 'ap-chart', role: 'img', 'aria-label': alt },
      s('defs', {}, s('pattern', { id: 'ap-hatch', width: 4, height: 4, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, s('rect', { width: 4, height: 4, class: 'hb' }), s('line', { x1: 0, y1: 0, x2: 0, y2: 4, class: 'hl' }))));
    const plot = s('g', { transform: `translate(${L},${T})` }); g.append(plot);
    for (const k of c.ticks) plot.append(s('line', { x1: 0, x2: pw, y1: k.y, y2: k.y, class: 'grid' }), s('text', { x: -5, y: k.y + 3, class: 'tick', 'text-anchor': 'end' }, k.v.toLocaleString('en-US')));
    for (const b of c.bars) { const cls = 'bar' + (b.top ? ' top' : '') + (b.partial ? ' part' : '') + (b.low ? ' low' : ''), tip = `${hourName(b.t, true)}: ${b.n.toLocaleString('en-US')} aircraft${b.partial ? ' (hour in progress)' : ''}${b.low ? ' (feed partly down)' : ''}`; plot.append(s('g', { class: 'hit' }, s('title', {}, tip), s('rect', { x: b.x - (c.slot - b.w) / 2, y: 0, width: c.slot, height: H, class: 'tgt' }), s('path', { d: colPath(b.x, b.y, b.w, Math.max(b.h, b.n > 0 ? 1 : 0)), class: cls }))); }
    if (c.busiest) plot.append(s('text', { x: Math.min(pw - 2, Math.max(2, c.busiest.x + c.busiest.w / 2)), y: Math.max(-2, c.busiest.y - 4), class: 'val', 'text-anchor': 'middle' }, c.busiest.n.toLocaleString('en-US')));
    for (const b of c.bars) { const { hour } = localDayHour(b.t); if (hour % 6) continue; const x = b.x + b.w / 2; plot.append(s('line', { x1: x, x2: x, y1: H, y2: H + 3, class: 'grid' }), s('text', { x, y: H + 13, class: 'tick', 'text-anchor': x < 10 ? 'start' : x > pw - 14 ? 'end' : 'middle' }, hour === 0 ? hourName(b.t, true).split(' ').pop()!.slice(0, 3) : hourName(b.t))); }
    const notes = [part ? 'The faint last bar is the hour still under way.' : '', lows ? 'Hatched hours had gaps in our feed, so their counts run low.' : ''].filter(Boolean).join(' ');
    return [h('h3', {}, CHART_TITLE), h('p', { class: 'note ap-sub' }, `Within ${num(d.radiusNm) ? d.radiusNm : 25} nautical miles, ${NEAR} time.`), g, best ? h('p', { class: 'ap-best' }, best) : null, notes ? h('p', { class: 'note' }, notes) : null, typeof d.note === 'string' && d.note ? h('p', { class: 'note' }, d.note) : null].filter(Boolean) as Node[];
  }
  private tsa(): Node[] | null {
    const w = this.live.get<any>('tsaWaits'), m = tsaWaitAt(w, Date.now()); if (m == null) return null; const now = Date.now();
    return [h('h3', {}, TSA_TITLE), h('p', { class: 'ap-big' }, `About ${Math.round(m)} ${Math.round(m) === 1 ? 'minute' : 'minutes'}`), h('p', { class: 'note' }, `${hourName(now, true)}, ${typeof w.note === 'string' ? w.note.toLowerCase() : 'standard lane'}. ${TSA_NOTE} Source: `, a('TSA', 'https://www.tsa.gov/travel/security-screening'), '.')];
  }
  private fine(): Node[] { const via = this.live.get<any>('airTraffic')?.via; return [h('p', { class: 'note ap-fine' }, 'Counts include only aircraft the live feed publishes; some private and privacy-blocked aircraft are not shown. ', via === 'adsb.lol' ? ['Live aircraft: ', a('adsb.lol', 'https://adsb.lol/'), ' (adsb.fi was unavailable).'] : ['Live aircraft: ', a('adsb.fi', 'https://adsb.fi/'), '.'])]; }
}
