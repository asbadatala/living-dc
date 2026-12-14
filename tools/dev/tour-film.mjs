// Records the Tour as a demo video, from its first step (no click on the Tour button). Real data is captured live first (about 2.5 minutes), then the tour is
// rendered frame by frame on a virtual clock, so it plays smoothly and no tile pops in mid-shot. About 10 minutes on a Mac.
//
// How to run it:
//   1. Start the app in one terminal:          npm run dev
//   2. Record in another, from the repo root:  node tools/dev/tour-film.mjs
//
// By default this writes only the smaller shareable copy, sped up 1.4x: demo/living-dc-tour-1.4x-1080p60.mp4
// Names say the speed, the size and the frame rate: living-dc-tour-<speed>x-1080p<fps>.mp4
//
// Flags:
//   --speed <n>    playback speed of the shareable copy (default 1.4; 1 is real time)
//   --full         also write the full-quality master at real time: demo/living-dc-tour-master-1080p60.mp4 (about 950 MB)
//   --readme       also write a copy under 10 MB for the README, which GitHub accepts by drag and drop:
//                  demo/living-dc-tour-1.4x-540p30-readme.mp4 (540p, 30 fps, two-pass to fit)
//   --readme-only <file>  make only the README copy, from a video already recorded (no new recording)
//   --out <dir>    folder for the videos (default demo/, which git ignores)
//   --steps <a-b>  film only steps a to b (1-based), e.g. 1-2 for a clip of the first move; starts on step a's view
//   --capture <s>  seconds of live data to record before rendering (default: the tour's length plus 25 s). Only a
//                  Metro step that rides a real train needs more, to have trains to choose from
//   --fps <n>      frame rate (default 60)
//   --url <url>    the running app (default http://localhost:5173/)
//   --ffmpeg <p>   ffmpeg to use (default ffmpeg on the PATH; on a Mac: brew install ffmpeg)
//
// Examples:
//   node tools/dev/tour-film.mjs                     # shareable copy at 1.4x
//   node tools/dev/tour-film.mjs --speed 1           # shareable copy at real time
//   node tools/dev/tour-film.mjs --full              # shareable copy at 1.4x and the full-quality master
//   node tools/dev/tour-film.mjs --readme            # shareable copy at 1.4x and the README copy
//   node tools/dev/tour-film.mjs --readme-only demo/living-dc-tour-1.4x-1080p60.mp4
//
// The tour is the "showcase" section of cities/<city>/city.json: edit its steps, text or timing and run this again.
// Each run films whatever is live then. A ride step with no real vehicle that fits is skipped, never faked.
//
// The Metro step rides a demo train across the Potomac bridge ("demo" in its step), so nothing waits for a real one.
// A Metro step without one is lined up with a real Yellow Line train instead: after the capture, the recorded updates
// say when each train was on the bridge, and the replay starts at the moment that meets the best of them.
import { launch } from './browser.mjs'; import { spawn } from 'node:child_process'; import { mkdirSync } from 'node:fs'; import { join } from 'node:path';
import { parseArgs } from 'node:util';
const { values: A } = parseArgs({ options: { speed: { type: 'string', default: '1.4' }, full: { type: 'boolean', default: false }, readme: { type: 'boolean', default: false }, 'readme-only': { type: 'string' }, out: { type: 'string', default: 'demo' }, fps: { type: 'string', default: '60' }, url: { type: 'string', default: 'http://localhost:5173/' }, ffmpeg: { type: 'string', default: 'ffmpeg' }, steps: { type: 'string' }, capture: { type: 'string', default: '0' }, help: { type: 'boolean', short: 'h', default: false } } });
if (A.help) { const { readFileSync } = await import('node:fs'); console.log(readFileSync(new URL(import.meta.url), 'utf8').split('\nimport ')[0].replace(/^\/\/ ?/gm, '')); process.exit(0); }
const speed = +A.speed, fps = +A.fps, url = A.url, ff = A.ffmpeg, W = 1536, H = 864, DPR = 1.25;
if (!(speed >= 0.25 && speed <= 4)) { console.error('--speed must be between 0.25 and 4'); process.exit(1); }
if (!(fps >= 10 && fps <= 120)) { console.error('--fps must be between 10 and 120'); process.exit(1); }
const [S0, S1] = A.steps ? A.steps.split('-').map((n) => +n) : [1, Infinity];
if (!(S0 >= 1 && (S1 ?? S0) >= S0)) { console.error('--steps is a range like 2-3'); process.exit(1); }
const CLIP = A.steps ? `-steps${A.steps}` : '';
const SHARE = join(A.out, `living-dc-tour-${speed}x-1080p${fps}${CLIP}.mp4`), FULL = join(A.out, `living-dc-tour-master-1080p${fps}.mp4`);
// fail before the 2.5-minute capture, not after it
{ const ok = await new Promise((r) => { const t = spawn(ff, ['-hide_banner', '-encoders'], { stdio: ['ignore', 'pipe', 'ignore'] }); let o = ''; t.stdout.on('data', (d) => (o += d)); t.on('error', () => r(false)); t.on('close', () => r(/libx264/.test(o))); }); if (!ok) { console.error(`${ff} is missing or has no libx264 (on a Mac: brew install ffmpeg, or brew reinstall ffmpeg)`); process.exit(1); } }
// The README copy: 960x540, 30 fps, two-pass at a bitrate that lands under GitHub's 10 MB drag-and-drop limit.
const README_MB = 9.3;
// standard (limited) range and BT.709, so every player shows the colours as rendered; the frames are full-range JPEGs
const TV = ['-pix_fmt', 'yuv420p', '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709'];
const run = (args) => new Promise((r, j) => { const t = spawn(ff, args, { stdio: ['ignore', 'inherit', 'inherit'] }); t.on('error', j); t.on('close', (c) => (c ? j(new Error(`${ff} exited ${c}`)) : r())); });
async function readmeCopy(src, dst) {
  const { statSync, rmSync } = await import('node:fs'); const { tmpdir } = await import('node:os');
  const secs = await new Promise((r) => { const t = spawn(ff.replace(/ffmpeg$/, 'ffprobe'), ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', src], { stdio: ['ignore', 'pipe', 'ignore'] }); let o = ''; t.stdout.on('data', (d) => (o += d)); t.on('close', () => r(+o || 0)); });
  if (!secs) throw new Error(`cannot read ${src}`);
  const kbps = Math.floor((README_MB * 8 * 1024) / secs * 0.97), log = join(tmpdir(), `tour-readme-${process.pid}`), vf = 'fps=30,scale=960:540:flags=lanczos:in_range=full:out_range=tv,format=yuv420p';
  await run(['-y', '-loglevel', 'error', '-i', src, '-vf', vf, '-an', '-c:v', 'libx264', '-preset', 'veryslow', '-b:v', `${kbps}k`, '-pass', '1', '-passlogfile', log, '-f', 'mp4', '/dev/null']);
  await run(['-y', '-loglevel', 'error', '-i', src, '-vf', vf, '-an', '-c:v', 'libx264', '-preset', 'veryslow', '-b:v', `${kbps}k`, '-pass', '2', '-passlogfile', log, ...TV, '-movflags', '+faststart', dst]);
  for (const f of [`${log}-0.log`, `${log}-0.log.mbtree`]) rmSync(f, { force: true });
  const mb = statSync(dst).size / 1048576; console.log('wrote', dst, mb.toFixed(1) + ' MB'); if (mb >= 10) console.log('  over 10 MB: GitHub will refuse it');
}
const README = (speedTag) => join(A.out, `living-dc-tour-${speedTag}x-540p30-readme.mp4`);
if (A['readme-only']) { mkdirSync(A.out, { recursive: true }); const m = A['readme-only'].match(/-(\d+(?:\.\d+)?)x-/); await readmeCopy(A['readme-only'], README(m ? m[1] : speed)); process.exit(0); }
{ const up = await fetch(url).then((r) => r.ok, () => false); if (!up) { console.error(`the app is not running at ${url}: start it with npm run dev`); process.exit(1); } }
console.log(`writing ${SHARE}${A.full ? ` and ${FULL}` : ''}${A.readme ? ` and ${README(speed)}` : ''}`);
const b = await launch(W, H);
const ctx = await b.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: DPR }), p = await ctx.newPage(); p.on('pageerror', (e) => console.log('PAGE', e.message));
await p.addInitScript(() => {
  localStorage.setItem('lb.met', 'true'); localStorage.setItem('lb.quality', '"high"'); localStorage.removeItem('lb.layers');
  const pn = performance.now.bind(performance), dn = Date.now.bind(Date), st = window.setTimeout.bind(window), ct = window.clearTimeout.bind(window);
  window.__v = null; performance.now = () => (window.__v ? window.__v.p : pn()); Date.now = () => (window.__v ? window.__v.d : dn()); window.__pn = pn; window.__dn = dn;
  window.__tq = []; let id = 1e9;
  window.setTimeout = (f, ms = 0, ...a) => { if (!window.__vt || typeof f !== 'function') return st(f, ms, ...a); window.__tq.push({ id: ++id, at: window.__v.p + ms, f: () => f(...a) }); return id; };
  window.clearTimeout = (i) => { if (i > 1e9) window.__tq = window.__tq.filter((x) => x.id !== i); else ct(i); };
});
await p.goto(url, { waitUntil: 'commit' }); await p.waitForFunction(() => window.lb?.showcase && !document.querySelector('.boot'), null, { timeout: 90000 }); await p.waitForTimeout(20000);
const len = await p.evaluate(() => lb.showcase.length), CAP = Math.max(len + 25, +A.capture);
console.log(`tour ${len}s; capturing ${CAP}s of live data`);
await p.evaluate(() => { const L = lb.live; window.__q = []; window.__skew = L.skew; const t0 = __pn(); L.__d = L.delta.bind(L); L.delta = (d) => __q.push([__pn() - t0, d]); lb.e.manual = true; lb.e.city.budget = 900e6; window.__v = { p: __pn(), d: __dn() }; window.__t0 = __v.p; lb.e.rig.drift = 0; lb.e.rig.follow = null; lb.live.state = () => {}; });
await p.waitForTimeout(CAP * 1000);
await p.evaluate(() => { const L = lb.live; L.es?.close(); L.es = null; clearInterval(L.dog); L.start = () => {}; L.skew = __skew; });
console.log('captured', await p.evaluate(() => __q.length), 'messages');
// line the Metro step up with a real train near the Yellow Line's Potomac bridge (scene metres, from the rail file)
// the straight middle of the span: the bridge piece of the rail file, less 150 m at each end where the line turns.
// A train on a turn is drawn car by car along the bend and looks broken, so only a train out on the straight counts.
const BRIDGE = [[-148.6, 1346.8], [-532.1, 1873.5]], NEAR = 60;
const plan = await p.evaluate(([B, near, cap, s0]) => {
  // a Metro step with its own demo train needs no lining up
  const s = lb.showcase, i = s.steps.findIndex((x) => x.ride && !x.demo && (x.kinds ?? []).includes('subway')); if (i < 0) return { i: -1 };
  // seconds from the first filmed step to the Metro step (a clip starting later meets the train sooner)
  const stepAt = s.steps.slice(Math.min(s0 - 1, i), i).reduce((t, x) => t + x.seconds, 0), start = [...lb.live.entities.values()];
  const list = lb.film.crossings(__q, B, { source: 'wmata-rail', label: /^Yellow/, near, start });
  for (const c of list) { const t = lb.film.startFor(c, stepAt, s.length, cap, s.steps[i].seconds); if (t != null) return { i, stepAt, start: t, train: c, found: list.length }; }
  return { i, stepAt, start: null, found: list.length, near: list.map((c) => `${c.id} ${c.from.toFixed(0)}-${c.to.toFixed(0)}s`) };
}, [BRIDGE, NEAR, CAP, S0]);
if (plan.i >= 0 && S0 <= plan.i + 1 && (S1 ?? S0) >= plan.i + 1) {
  if (plan.start == null) { console.error(`no Yellow Line train came within ${NEAR} m of the bridge at a time the tour could meet (${plan.found} near it in ${CAP}s: ${(plan.near ?? []).join(', ')}). Run it again, or give --capture more seconds.`); await b.close(); process.exit(3); }
  const c = plan.train; console.log(`Metro step: ${c.label} ${c.id} toward ${c.toward || '?'}, ${Math.round(c.closest)} m from the bridge at ${c.at.toFixed(0)}s; replay starts ${plan.start.toFixed(1)}s into the capture`);
}
const SKIP = plan.start ?? 0;

await p.evaluate(() => {
  window.__step = (dt) => { __v.p += dt; __v.d += dt; if (window.__vt) { const due = __tq.filter((x) => x.at <= __v.p); __tq = __tq.filter((x) => x.at > __v.p); for (const x of due) x.f(); } const el = __v.p - __t0; while (__q.length && __q[0][0] <= el) lb.live.__d(__q.shift()[1], false); lb.e.frame(dt / 1000, __v.p); };
  window.__anim = (dt) => { for (const a of document.getAnimations()) { if (a.__t === undefined) { a.pause(); a.__t = 0; } a.__t += dt; const end = a.effect?.getComputedTiming().endTime ?? 0; try { if (a.__t >= end) a.finish(); else a.currentTime = a.__t; } catch { /* gone */ } } };
  window.__busy = () => lb.e.city.pending + lb.e.city.stats().queue;
  window.__vt = true; lb.e.rig.snap(window.CITY_OPEN ?? lb.e.rig.goal);
});
// begin the replay at SKIP seconds into the capture: the updates before it are applied at once, so the map is as it was then
if (SKIP > 0) await p.evaluate((ms) => { const want = __t0 + ms; while (__q.length && __q[0][0] <= ms) lb.live.__d(__q.shift()[1], false); __v.d += want - __v.p; __v.p = want; }, SKIP * 1000);
// the opening view is the Tour's first step, already in its season and light, so the film starts on "Welcome" itself:
// no map start screen and no click on the Tour button. Snow, wet streets and cloud ease toward a preview over seconds,
// so they are settled here, before the first frame, instead of showing today's weather through the welcome.
await p.evaluate(([s0]) => {
  window.__S0 = s0; const first = s0 - 1, sc = lb.showcase.steps[Math.max(0, first - 1)] ?? {}, cfg = lb.showcase.config ?? {}; lb.e.rig.snap({ ...lb.e.rig.goal, ...(sc.pose ?? {}), ...(first > 0 && sc.pose ? { az: (sc.pose.az ?? 0) + (sc.spin ?? 0), dist: (sc.pose.dist ?? lb.e.rig.goal.dist) * (sc.push ?? 1) } : {}) });
  lb.clock.preview = sc.preview ?? cfg.preview ?? null; lb.clock.lightOffset = sc.light ?? cfg.light ?? null; lb.clock.fire();
}, [S0]);
for (let i = 0; i < 200; i++) { await p.evaluate(() => lb.e.frame(0.05, __v.p)); await p.waitForTimeout(50); if (i > 80 && !(await p.evaluate(() => __busy()))) break; }

mkdirSync(A.out, { recursive: true });
// the shareable copy: sped up and smaller; the master: real time, near-lossless
const encoder = (file, vf, crf) => { const e = spawn(ff, ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-', '-vf', vf, '-an', '-c:v', 'libx264', '-preset', 'slow', '-crf', String(crf), ...TV, '-movflags', '+faststart', file], { stdio: ['pipe', 'inherit', 'inherit'] }); e.done = new Promise((r) => e.on('close', r)); return e; };
const encs = [encoder(SHARE, `scale=1920:1080:flags=lanczos:in_range=full:out_range=tv${speed === 1 ? '' : `,setpts=PTS/${speed},fps=${fps}`}`, 22), ...(A.full ? [encoder(FULL, 'scale=1920:1080:flags=lanczos:in_range=full:out_range=tv', 16)] : [])];
const put = async (buf) => { for (const e of encs) if (!e.stdin.write(buf)) await new Promise((r) => e.stdin.once('drain', r)); };
const dt = 1000 / fps;
const shot = async () => { for (let k = 0; k < 40; k++) { if (!(await p.evaluate(() => __busy()))) break; await p.waitForTimeout(25); await p.evaluate(() => lb.e.frame(0, __v.p)); } await put(await p.screenshot({ type: 'jpeg', quality: 92 })); };
// the tour from its first step, until it ends
await p.evaluate(([a, i, id]) => { if (id) lb.showcase.prefer.set(i, id); lb.app.onTour(); if (a > 1) { const s = lb.showcase; for (let k = 1; k < a; k++) s.next(); } }, [S0, plan.i, plan.train?.id ?? null]);
let n = 0, lastI = -1; const t0 = Date.now();
while (true) {
  const st = await p.evaluate((dt) => { __step(dt); __anim(dt); const s = lb.showcase; return { on: s.on, i: s.i, title: s.steps[s.i]?.title, sel: lb.app.sel?.name ?? lb.app.sel?.id ?? null }; }, dt);
  if (!st.on || st.i + 1 > (S1 ?? S0)) break;
  if (st.i !== lastI) { lastI = st.i; console.log(`  ${(n / fps).toFixed(1)}s step ${st.i + 1}: ${st.title}`, st.sel ?? ''); }
  await shot(); n++;
  if (n % (fps * 15) === 0) console.log(`  rendered ${(n / fps).toFixed(0)}s in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
}
for (const e of encs) e.stdin.end(); await Promise.all(encs.map((e) => e.done)); await b.close();
const real = n / fps;
console.log('wrote', SHARE, (real / speed).toFixed(1) + 's' + (speed === 1 ? '' : ` (${speed}x)`)); if (A.full) console.log('wrote', FULL, real.toFixed(1) + 's');
if (A.readme) await readmeCopy(SHARE, README(speed));
