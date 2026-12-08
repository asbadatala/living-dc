import { createHash } from 'node:crypto';
import { defineAdapter, plain, ts } from '../../../../server/src/core/adapter.ts';
import { inBounds, type CityEvent } from '../../../../shared/model.ts';
import { HOUR, type P } from './_util.ts';

// TomTom and HERE traffic now live with the engine (server/src/adapters/roads/traffic.ts): they work anywhere.
const thin = (p: P[], max = 60): P[] => { const k = Math.ceil(p.length / max); return p.filter((_, i) => i % k === 0 || i === p.length - 1).map(([a, b]): P => [+a.toFixed(5), +b.toFixed(5)]); };
const middle = (p: P[]) => p[Math.floor(p.length / 2)];
const hash = (s: string) => createHash('sha1').update(s).digest('hex').slice(0, 12);

/** MassDOT Connected Work Zones (CWZ 1.0, a WZDx profile). Free account at api-app.massdot-swzm.com. */
const DIR: Record<string, string> = { northbound: ' northbound', southbound: ' southbound', eastbound: ' eastbound', westbound: ' westbound' };
const IMPACT: Record<string, string> = { 'all-lanes-closed': 'all lanes closed', 'some-lanes-closed': 'lanes closed', 'all-lanes-open': 'lanes open', 'alternating-one-way': 'alternating one-way', 'some-lanes-closed-merge-left': 'merge left', 'some-lanes-closed-merge-right': 'merge right', 'flagging': 'flaggers' };
const cwz = defineAdapter({
  id: 'massdot-work-zones',
  intervalMs: 5 * 60e3,
  requires: ['MASSDOT_CWZ_API_KEY'],
  async poll(ctx) {
    const d = await ctx.json('https://api.massdot-swzm.com/api/v1/cwz/work-zone-feed', { headers: { authorization: 'Bearer ' + ctx.secret('MASSDOT_CWZ_API_KEY') }, timeoutMs: 40e3 });
    if (!Array.isArray(d.features)) throw new Error('unexpected CWZ response');
    const now = Date.now(), out: CityEvent[] = [], upd = ts(d.feed_info?.update_date) ?? now;
    for (const f of d.features) {
      const p = f.properties ?? {}, c = p.core_details ?? {}, g = f.geometry; if (c.event_type && c.event_type !== 'work-zone' && c.event_type !== 'detour') continue;
      const pts = (g?.type === 'LineString' || g?.type === 'MultiPoint' ? g.coordinates : g?.type === 'Point' ? [g.coordinates] : g?.type === 'MultiLineString' ? g.coordinates.flat() : []) as [number, number][]; if (!pts.length) continue;
      const path = pts.map(([lo, la]): P => [la, lo]), [lat, lon] = middle(path), start = ts(p.start_date), end = ts(p.end_date); if (!inBounds(lat, lon) || end && end < now || start && start > now + 3 * 864e5) continue;
      const live = !start || start <= now, impact = IMPACT[p.vehicle_impact] ?? '', closed = p.vehicle_impact === 'all-lanes-closed';
      out.push({ id: 'massdot-work-zones:' + (f.id ?? hash(JSON.stringify([c.road_names, p.start_date, pts[0]]))), kind: closed ? 'road-closure' : 'construction', source: 'massdot-work-zones', basis: p.start_date_verified || p.is_start_date_verified ? 'observed' : 'scheduled', title: plain(`${(c.road_names ?? ['Road']).join('/')}${DIR[c.direction] ?? ''}: ${c.event_type === 'detour' ? 'detour' : 'work zone'}${impact ? ', ' + impact : ''}`, 110), detail: plain(c.description, 300) || undefined, lat, lon, t: ts(c.update_date) ?? upd, start, end, severity: closed && live ? 2 : /some-lanes|alternating/.test(p.vehicle_impact ?? '') && live ? 1 : 0, expires: now + HOUR, props: { status: live ? 'Active' : 'Upcoming', path: path.length > 1 ? thin(path) : undefined } });
    }
    ctx.setEvents(out.slice(0, 500));
  },
});

export default cwz;
