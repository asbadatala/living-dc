import { defineAdapter, ts } from '../../../../server/src/core/adapter.ts';
import type { CityEvent } from '../../../../shared/model.ts';

// Probes, outages, data centres, radio and edits are engine feeds: server/src/adapters/science/network.ts

/** Campus backbones: are MIT, Harvard, BU and Northeastern still visible to the world's route collectors? */
const bgp = defineAdapter({
  id: 'ripestat-bgp',
  intervalMs: 60 * 60e3,
  async poll(ctx) {
    const AS: Record<string, string> = { AS3: 'MIT', AS1742: 'Harvard', AS111: 'Boston University', AS156: 'Northeastern' }, out: object[] = [], ev: CityEvent[] = []; let t = 0;
    for (const [as, name] of Object.entries(AS)) {
      const d = (await ctx.json(`https://stat.ripe.net/data/routing-status/data.json?resource=${as}`, { timeoutMs: 45000 })).data, v = d.visibility?.v4, q = ts(d.query_time + 'Z') ?? Date.now(); t = Math.max(t, q);
      const share = v?.total_ris_peers ? v.ris_peers_seeing / v.total_ris_peers : undefined;
      out.push({ as, name, visible: share === undefined ? undefined : Math.round(share * 1000) / 1000, prefixes4: d.announced_space?.v4?.prefixes, neighbours: d.observed_neighbours });
      if (share !== undefined && v.total_ris_peers > 50 && share < 0.5) ev.push({ id: `ripestat-bgp:${as}-${Math.floor(q / 36e5)}`, kind: 'internet-outage', source: 'ripestat-bgp', title: `${name} network has partly vanished from the global internet`, detail: `Only ${Math.round(share * 100)}% of RIPE route collectors can see ${as}.`, t: q, severity: 2, basis: 'observed', url: `https://stat.ripe.net/${as}`, expires: q + 3 * 36e5, props: {} });
    }
    ctx.env('routing', { networks: out }, t); ctx.setEvents(ev);
  },
});

export default bgp;
