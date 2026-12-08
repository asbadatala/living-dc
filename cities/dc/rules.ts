import { bearing, distM } from '../../server/src/core/adapter.ts';
import type { Entity } from '../../shared/model.ts';
import type { Ctx, Rule } from '../../server/src/intel/engine.ts';

const DCA = { lat: 38.8512, lon: -77.0402, name: 'Reagan National' };
const IAD = { lat: 38.9531, lon: -77.4565, name: 'Dulles' };
/** Close enough to the field to call a plane "near" it. 25–40 km is not near. */
const NEAR_M = 10000;
const MALL = { lat: 38.8895, lon: -77.0352 };
const COMPASS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'] as const;
const ORDINARY = /^(A31|A32|A20N|A21N|A19N|B73|B738|B739|B3[79]M|E17|E75|E90|CRJ|C402|E35|B38|A21N|A320|A321|B752|B753)/;
const F = (c: number) => Math.round(c * 1.8 + 32);

const compass = (deg: number) => COMPASS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
const craft = (a: Entity) => {
  const name = String(a.props.typeName ?? a.props.type ?? 'aircraft');
  return `${/^[AEIOU]/.test(name) ? 'An' : 'A'} ${name}${a.props.from ? ` from ${a.props.from}` : ''}`;
};

export const RULES: Rule[] = [
  { id: 'aircraft', run(c) {
    const hits: { a: Entity; dca: number; iad: number; big: boolean }[] = [];
    for (const a of c.entities('aircraft')) {
      const ty = String(a.props.type ?? ''), dca = distM(a.lat, a.lon, DCA.lat, DCA.lon), iad = distM(a.lat, a.lon, IAD.lat, IAD.lon), vr = Number(a.props.vr ?? 0);
      if (!ty || (dca > 45000 && iad > 45000) || a.props.onGround === true || Number(a.alt) > 3500) continue;
      const big = /^(A38|B74|A34|MD11|A225|A124|B77)/.test(ty), odd = !big && !ORDINARY.test(ty);
      if (!(big || odd) || vr > 1.5) continue;
      hits.push({ a, dca, iad, big });
    }
    const nearOf = (h: (typeof hits)[number]) => (h.dca <= NEAR_M && h.dca <= h.iad ? DCA : h.iad <= NEAR_M ? IAD : null);
    const near = hits.filter((h) => nearOf(h)).sort((a, b) => Math.min(a.dca, a.iad) - Math.min(b.dca, b.iad));
    const shown = near.slice(0, 2), extra = [...near.slice(2), ...hits.filter((h) => !nearOf(h))];
    for (const h of shown) {
      const place = nearOf(h)!;
      c.emit({ id: 'rare:' + h.a.id, kind: 'air', text: `${craft(h.a)} is low near ${place.name}.`, certainty: 'observed', lat: h.a.lat, lon: h.a.lon, weight: h.big ? 0.75 : 0.5, evidence: [h.a] });
    }
    if (extra.length === 1) {
      const h = extra[0], useIad = h.iad < h.dca, at = useIad ? IAD : DCA, km = Math.max(1, Math.round((useIad ? h.iad : h.dca) / 1000));
      c.emit({ id: 'rare:' + h.a.id, kind: 'air', text: `${craft(h.a)} is low ${km} km ${compass(bearing(at.lat, at.lon, h.a.lat, h.a.lon))} of ${at.name}.`, certainty: 'observed', lat: h.a.lat, lon: h.a.lon, weight: 0.4, evidence: [h.a] });
    } else if (extra.length > 1) {
      const closest = extra.reduce((p, h) => (Math.min(h.dca, h.iad) < Math.min(p.dca, p.iad) ? h : p));
      const useIad = closest.iad < closest.dca, at = useIad ? IAD : DCA, km = Math.max(1, Math.round((useIad ? closest.iad : closest.dca) / 1000));
      const dir = compass(bearing(at.lat, at.lon, closest.a.lat, closest.a.lon));
      c.emit({ id: 'air-out', kind: 'air', text: `${extra.length} aircraft are low around Washington, the closest ${km} km ${dir} of ${at.name}.`, certainty: 'observed', ...MALL, weight: 0.33, evidence: extra.slice(0, 5).map((h) => h.a) });
    }
    const air = c.entities('aircraft').filter((a) => distM(a.lat, a.lon, DCA.lat, DCA.lon) < 45000), r = c.env('runways');
    if (r?.arrivals?.length) c.emit({ id: 'rwy:' + (r.arrivals ?? []).join('/'), kind: 'air', text: `National Airport traffic favors runway ${r.arrivals.join(' and ')}${r.departures?.length ? ` for departures on ${r.departures.join(' and ')}` : ''}.`, certainty: 'inferred', lat: DCA.lat, lon: DCA.lon, weight: 0.4, evidence: air.slice(0, 3) });
  } },
  { id: 'weather', run(c) {
    const w = c.env('weather'); if (!w) return;
    if ((w.gustMps ?? 0) > 13.4) c.emit({ id: 'wind', kind: 'weather', text: `Gusts to ${Math.round(w.gustMps! * 2.237)} mph over the District.`, certainty: 'observed', ...MALL, weight: 0.55, sources: ['weather-now'] });
    if (w.tempC != null && w.tempC > 35) c.emit({ id: 'heat', kind: 'weather', text: `${F(w.tempC)}° and humid over the Mall.`, certainty: 'observed', ...MALL, weight: 0.45, sources: ['weather-now'] });
  } },
  { id: 'tide', run(c) {
    const t = c.env('tide'); if (!t?.levelM) return;
    const g = c.entities('gauge').find((e) => e.source === 'tide-dc'), p = { lat: 38.873333, lon: -77.02167 };
    if (Math.abs(t.surgeM ?? 0) > 0.25) c.emit({ id: 'surge', kind: 'harbor', text: `The Potomac at Washington is running ${Math.abs(t.surgeM!).toFixed(2)} m ${t.surgeM > 0 ? 'above' : 'below'} the predicted tide.`, certainty: 'observed', ...p, weight: 0.5, evidence: g ? [g] : [] });
    else if (t.trend) c.emit({ id: 'tide-trend', kind: 'harbor', text: `Tide is ${t.trend} at the Washington gauge (${t.levelM} m above mean lower low water).`, certainty: 'observed', ...p, weight: 0.35, evidence: g ? [g] : [] });
  } },
  { id: 'river', run(c) {
    const r = c.env('river'); if (!r?.flowM3s) return;
    const g = c.entities('gauge').find((e) => e.source === 'usgs-dc-river');
    c.emit({ id: 'river-flow', kind: 'harbor', text: `Potomac flow at Little Falls is about ${Math.round(r.flowM3s)} m³/s.`, certainty: 'observed', lat: 38.9498, lon: -77.1272, weight: 0.35, evidence: g ? [g] : [], sources: ['usgs-dc-river'] });
  } },
  { id: 'bikes', run(c) {
    const b = c.entities('bikeshare'); if (b.length < 40) return;
    const empty = b.filter((e) => e.props.bikes === 0 && Number(e.props.capacity) > 8);
    if (empty.length >= 8) c.emit({ id: 'bikes-empty', kind: 'streets', text: `${empty.length} Capital Bikeshare stations have no bikes available right now.`, certainty: 'observed', lat: empty[0].lat, lon: empty[0].lon, weight: 0.4, evidence: empty.slice(0, 5), sources: ['capital-bikeshare'] });
  } },
];