import { distM } from '../../server/src/core/adapter.ts';
import type { Ctx, Rule } from '../../server/src/intel/engine.ts';

const DCA = { lat: 38.8512, lon: -77.0402 };
const MALL = { lat: 38.8895, lon: -77.0352 };
const ORDINARY = /^(A31|A32|A20N|A21N|A19N|B73|B738|B739|B3[79]M|E17|E75|E90|CRJ|C402|E35|B38|A21N|A320|A321|B752|B753)/;
const F = (c: number) => Math.round(c * 1.8 + 32);

export const RULES: Rule[] = [
  { id: 'aircraft', run(c) {
    for (const a of c.entities('aircraft')) {
      const ty = String(a.props.type ?? ''), d = distM(a.lat, a.lon, DCA.lat, DCA.lon), vr = Number(a.props.vr ?? 0);
      if (!ty || d > 45000 || a.props.onGround === true || Number(a.alt) > 3500) continue;
      const big = /^(A38|B74|A34|MD11|A225|A124|B77)/.test(ty), odd = !big && !ORDINARY.test(ty);
      if (!(big || odd) || vr > 1.5) continue;
      c.emit({ id: 'rare:' + a.id, kind: 'air', text: `${/^[AEIOU]/.test(String(a.props.typeName ?? ty)) ? 'An' : 'A'} ${a.props.typeName ?? ty}${a.props.from ? ` from ${a.props.from}` : ''} is low near Reagan National.`, certainty: 'observed', lat: a.lat, lon: a.lon, weight: big ? 0.75 : 0.5, evidence: [a] });
    }
    const air = c.entities('aircraft').filter((a) => distM(a.lat, a.lon, DCA.lat, DCA.lon) < 45000), r = c.env('runways');
    if (r?.arrivals?.length) c.emit({ id: 'rwy:' + (r.arrivals ?? []).join('/'), kind: 'air', text: `National Airport traffic favors runway ${r.arrivals.join(' and ')}${r.departures?.length ? ` for departures on ${r.departures.join(' and ')}` : ''}.`, certainty: 'inferred', ...DCA, weight: 0.4, evidence: air.slice(0, 3) });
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