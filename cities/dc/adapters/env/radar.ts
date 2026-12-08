import { defineAdapter, ts } from '../../../../server/src/core/adapter.ts';

/** National NEXRAD composite, cropped to a box around the District. Not the Boston harbor frame. */
const BBOX = { west: -77.35, south: 38.65, east: -76.75, north: 39.15 };

export default defineAdapter({
  id: 'radar',
  intervalMs: 4 * 60e3,
  staleAfterMs: 25 * 60e3,
  async poll(ctx) {
    const d = await ctx.json('https://mesonet.agron.iastate.edu/data/gis/images/4326/USCOMP/n0q_0.json', { timeoutMs: 30000 });
    const t = ts(d.meta?.valid);
    if (!t) throw new Error('no radar valid time');
    if (Date.now() - t > 45 * 60e3) throw new Error('radar composite is ' + Math.round((Date.now() - t) / 60e3) + ' minutes old');
    const image = (x: number) => `https://mesonet.agron.iastate.edu/cgi-bin/wms/nexrad/n0q-t.cgi?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&LAYERS=nexrad-n0q-wmst&STYLES=&SRS=EPSG:4326&BBOX=${BBOX.west},${BBOX.south},${BBOX.east},${BBOX.north}&WIDTH=480&HEIGHT=400&FORMAT=image/png&TRANSPARENT=TRUE&TIME=${new Date(x).toISOString().slice(0, 19)}Z`;
    ctx.env('radar', {
      provider: 'IEM NEXRAD composite (base reflectivity n0q)', url: image(t),
      bounds: BBOX, width: 480, height: 400, cors: { url: false },
      units: 'dBZ color table n0q',
      attribution: 'NEXRAD: NOAA/NWS, composite by Iowa Environmental Mesonet',
    }, t);
  },
});
