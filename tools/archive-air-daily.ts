/**
 * Off-box backup of one day's aircraft counts:  npx tsx tools/archive-air-daily.ts <base-url> [YYYY-MM-DD] [csv]
 *
 * The server archives each day itself (air_daily), but the public history endpoint keeps only 48 hours of frames: a day missed by
 * both is lost for good. This pulls the day's five-minute blocks from /api/history/block, counts them with the server's own
 * counting (DayTally), and appends one line to a CSV (data/air-daily.csv unless given). The day defaults to yesterday in the city.
 */
import { appendFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DayTally, dayBounds, RADIUS_NM, yesterday, type Frame } from '../server/src/adapters/air/_hours.ts';
import { userAgent } from '../server/src/core/http.ts';

const [base0, day = yesterday(), out = 'data/air-daily.csv'] = process.argv.slice(2);
if (!base0 || !/^https?:\/\//.test(base0) || !/^\d{4}-\d{2}-\d{2}$/.test(day)) { console.error('usage: archive-air-daily.ts <base-url> [YYYY-MM-DD] [csv]'); process.exit(2); }
const base = base0.replace(/\/+$/, ''), [a, b] = dayBounds(day), sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** One block, retried after a 429 or a failure; undefined when the server no longer has it. */
async function block(n: number): Promise<Frame[] | undefined> {
  for (let i = 0; i < 6; i++) {
    try {
      const r = await fetch(`${base}/api/history/block?b=${n}`, { headers: { 'user-agent': userAgent() }, signal: AbortSignal.timeout(30000) });
      if (r.status === 429) { await sleep(Math.max(1, +(r.headers.get('retry-after') ?? 10)) * 1000); continue; }
      if (r.status === 400 || r.status === 404) return undefined;
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return (await r.json()) as Frame[];
    } catch (e) { if (i === 5) throw e; await sleep(2000 * (i + 1)); }
  }
}

const t = new DayTally(day), first = Math.floor(a / 300e3), last = Math.ceil(b / 300e3) - 1;
let got = 0;
// the history class allows 2 a second with a burst of 30: one every 600 ms stays well inside it
for (let n = first; n <= last; n++) {
  const f = await block(n); if (f) { got++; for (const x of f) t.add(x); }
  if (n < last) await sleep(600);
}
const d = t.result();
if (!existsSync(out)) { mkdirSync(dirname(out), { recursive: true }); appendFileSync(out, ['day', 'near', 'all', 'peak_hour', 'peak_n', 'coverage', 'radius_nm', ...d.hours.map((_, i) => 'h' + String(i).padStart(2, '0')), 'blocks', 'source', 'at'].join(',') + '\n'); }
appendFileSync(out, [d.day, d.near, d.all, d.peakHour ?? '', d.peakN, d.coverage, RADIUS_NM, ...d.hours, got, base, new Date().toISOString()].join(',') + '\n');
console.log(`${day}: ${d.near} aircraft near the airport, ${d.all} in all, peak ${d.peakN} at ${d.peakHour ?? '-'}:00, coverage ${d.coverage} (${got}/${last - first + 1} blocks) → ${out}`);
