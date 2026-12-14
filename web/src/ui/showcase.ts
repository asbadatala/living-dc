/**
 * The Tour button: one continuous, narrated flight through the city, set in `city.json` "showcase".
 *
 * Steps are a camera move plus a card. A "landmark" step flies to a model and opens its card as a click would. A
 * "ride" step picks a real vehicle of a kind (the one that best fits the rule) and follows it; when none fits, the
 * step is skipped rather than faked. "Orbit" circles a spot (moored boats at a pier). "Light" and "season" run the
 * lighting and season previews inside the step, smoothly, and the tour puts them back when it ends.
 *
 * The motion is a pure function of the step's elapsed time, so the media recorder can step it frame by frame
 * (`tick(dt)`), and the live page runs it from the render loop.
 */
import type { Pose } from '../engine/camera.ts';
import type { Track } from '../live/fleet.ts';
import { CITY, type ShowcaseStep } from '../../../shared/city.ts';
import { h } from './dom.ts';

export interface ShowcaseHost {
  rig: { pose: Pose; goal: Pose; snap(p: Partial<Pose>): void; follow: (() => { x: number; y: number; z: number } | null) | null; drift: number };
  tracks(): Iterable<Track>;
  pos(id: string): { x: number; y: number; z: number } | null;
  /** the middle of a train, for framing all of it (falls back to pos) */
  centre?(id: string): { x: number; y: number; z: number } | null;
  height(x: number, z: number): number;
  selectLandmark(name: string): void;
  selectEntity(id: string): void;
  clearSelection(): void;
  /** lighting hour (null: the real sun) and season/weather preview */
  light(h: number | null): void;
  preview(p: string | null): void;
  /** a demo-only train for a step: shown at (x, z) heading toward the end, or removed when null */
  demo?(d: { id: string; route: string; label: string; to: string; stop?: string; cars: number; x: number; z: number; clear: number } | null): void;
  /** for "season" steps: blend toward the preview's season (0..1) */
  seasonBlend(k: number | null): void;
  root: HTMLElement;
  onEnd?: () => void;
}

/** the demo-only train's id; it never comes from a feed */
export const DEMO_ID = 'demo:train';
const S = (t: number) => { const c = Math.min(1, Math.max(0, t)); return c * c * (3 - 2 * c); };
const L = (a: number, b: number, t: number) => a + (b - a) * t;
const wrap = (d: number) => ((((d % 360) + 540) % 360) - 180);
/** pose blend: log distance, the short way round in azimuth, and a lift on long hops so a move reads as a flight */
export function mixPose(a: Pose, b: Pose, k: number, hop = true): Pose {
  const d = Math.hypot(b.x - a.x, b.z - a.z), lift = hop ? Math.max(0, d * 0.9 - Math.max(a.dist, b.dist)) * 0.55 * Math.sin(k * Math.PI) ** 2 : 0;
  return { x: L(a.x, b.x, k), z: L(a.z, b.z, k), dist: Math.exp(L(Math.log(a.dist), Math.log(b.dist), k)) + lift, az: a.az + wrap(b.az - a.az) * k, tilt: L(a.tilt, b.tilt, k) };
}

/**
 * A flight from a to b that passes through v (a landmark seen on the way), as one smooth curve: each channel follows the
 * quadratic through its three values, so there is no stop or kink at v. k runs 0..1 over the whole flight, eased once
 * by the caller; v is reached at k = at. Azimuth is unwrapped first, so the turn is one way, the short way round.
 */
export function viaPose(a: Pose, v: Pose, b: Pose, k: number, at = 0.5): Pose {
  const q = (y0: number, y1: number, y2: number) => {
    // Lagrange through (0, y0), (at, y1), (1, y2)
    const l0 = ((k - at) * (k - 1)) / at, l1 = (k * (k - 1)) / (at * (at - 1)), l2 = (k * (k - at)) / (1 - at);
    return y0 * l0 + y1 * l1 + y2 * l2;
  };
  const va = a.az + wrap(v.az - a.az), vb = va + wrap(b.az - va);
  return { x: q(a.x, v.x, b.x), z: q(a.z, v.z, b.z), dist: Math.exp(q(Math.log(a.dist), Math.log(v.dist), Math.log(b.dist))), az: q(a.az, va, vb), tilt: q(a.tilt, v.tilt, b.tilt) };
}

/** Pick the vehicle a ride step should follow, or null. Pure, for tests. */
export function pickRide(tracks: Iterable<Track>, s: ShowcaseStep): Track | null {
  const kinds = new Set(s.kinds ?? []), near = s.near, label = s.label ? new RegExp(s.label, 'i') : null;
  let best: Track | null = null, bs = Infinity;
  for (const t of tracks) {
    if (!kinds.has(t.kind)) continue;
    if (label && !label.test(t.e.label ?? '')) continue;
    const alt = t.e.alt ?? 0, sp = t.e.speed ?? 0;
    if (s.minAlt != null && alt < s.minAlt) continue;
    if (s.maxAlt != null && alt > s.maxAlt) continue;
    if (s.minSpeed != null && sp < s.minSpeed) continue;
    if (s.toward && !new RegExp(s.toward, 'i').test(String(t.e.props?.to ?? ''))) continue;
    if (s.surface && t.u === 1) continue;
    const d = near ? Math.hypot(t.x - near[0], t.z - near[1]) : 0;
    if (near && s.within != null && d > s.within) continue;
    if (d < bs) { bs = d; best = t; }
  }
  return best;
}

type Run = { s: ShowcaseStep; T: number; from: Pose; to?: Pose; id?: string | null; az0?: number; clicked?: boolean };

export class Showcase {
  steps: ShowcaseStep[] = CITY.showcase?.steps ?? [];
  /** the tour's own season and light, for a recorder that sets the scene before the first step */
  readonly config = { preview: CITY.showcase?.preview ?? null, light: CITY.showcase?.light ?? null };
  /** a recorder that lined the tour up with one real vehicle names it here, by step index; that step rides it if it is on the map */
  prefer = new Map<number, string>();
  on = false; paused = false; i = 0; t = 0; private run: Run | null = null; private card: HTMLElement | null = null; private sm = { x: 0, z: 0, y: 0, ok: false };
  /** the recorder sets this so the tour does not advance on its own past the last step */
  constructor(private host: ShowcaseHost) {}
  get available() { return this.steps.length > 0; }
  get length() { return this.steps.reduce((s, x) => s + x.seconds, 0); }

  start() { if (!this.available) return; this.on = true; this.paused = false; this.i = -1; this.host.rig.drift = 0; this.next(); }
  /** The demo train's place at fraction u of the step: a straight run from `from` to `to` at an even speed. */
  private demoAt(s: ShowcaseStep, u: number) {
    const d = s.demo!; this.host.demo?.({ id: DEMO_ID, route: d.route, label: d.label, to: d.to_, stop: d.stop, cars: d.cars ?? 6, x: L(d.from[0], d.to[0], u), z: L(d.from[1], d.to[1], u), clear: d.clear ?? 1200 });
  }
  stop() {
    if (!this.on) return; this.host.demo?.(null); this.on = false; this.run = null; this.card?.remove(); this.card = null;
    const r = this.host.rig; r.follow = null; this.host.clearSelection(); this.host.light(null); this.host.preview(null); this.host.seasonBlend(null); this.host.onEnd?.();
  }
  next() { this.go(this.i + 1); }
  back() { this.go(Math.max(0, this.i - 1)); }
  private go(i: number) {
    if (i >= this.steps.length) { this.stop(); return; }
    this.i = i; this.t = 0; const s = this.steps[i], r = this.host.rig, from = { ...r.pose };
    const run: Run = { s, T: s.seconds, from };
    this.host.demo?.(null);
    if (s.demo) this.demoAt(s, 0);
    if (s.ride) {
      const want = s.demo ? DEMO_ID : this.prefer.get(i), t = (want ? [...this.host.tracks()].find((x) => x.e.id === want) : undefined) ?? pickRide(this.host.tracks(), s);
      if (!t) { this.go(i + 1); return; }                        // nothing real fits: skip, never fake
      run.id = t.e.id; run.az0 = t.hd; this.sm.ok = false;
    } else if (s.pose) run.to = { ...from, ...s.pose };
    this.host.clearSelection();
    if (s.light === undefined && s.lightTo === undefined) this.host.light(CITY.showcase?.light ?? null);
    if (!s.preview && !s.season) { this.host.preview(CITY.showcase?.preview ?? null); this.host.seasonBlend(null); }
    this.run = run; r.follow = null; this.render();
  }

  private vpos(id: string, dt: number) {
    const v = this.host.centre?.(id) ?? this.host.pos(id); if (!v) return null; const m = this.sm, k = m.ok ? 1 - Math.exp(-dt * 6) : 1;
    m.x += (v.x - m.x) * k; m.z += (v.z - m.z) * k; m.y += (v.y - m.y) * k; m.ok = true; return { x: m.x, y: m.y, z: m.z };
  }

  /** Advance by dt seconds. Called each frame while on. */
  tick(dt: number) {
    if (!this.on || !this.run) return; if (!this.paused) this.t += dt;
    const run = this.run, s = run.s, r = this.host.rig, u = Math.min(1, this.t / run.T), ease = s.ease ?? Math.min(run.T, 4);
    const kIn = S(this.t / ease);
    // light and season
    if (s.light !== undefined || s.lightTo !== undefined) { const a = s.light ?? 13, b = s.lightTo ?? a; this.host.light(L(a, b, S(u * 1.15 - 0.05))); }
    if (s.preview) this.host.preview(s.preview);
    if (s.season) { const k = S((this.t - 1.5) / Math.max(1, run.T - 4)); this.host.preview(k < 0.3 ? (CITY.showcase?.preview ?? null) : s.season); this.host.seasonBlend(k); }
    if (s.demo) this.demoAt(s, u);
    let p: Pose | null = null, y: number | null = null;
    if (s.ride && run.id) {
      const v = this.vpos(run.id, dt); if (!v) { this.next(); return; }
      const tr = [...this.host.tracks()].find((t) => t.e.id === run.id); if (tr) run.az0 = (run.az0 ?? tr.hd) + wrap(tr.hd - (run.az0 ?? tr.hd)) * (1 - Math.exp(-dt * 0.8));
      const az = (run.az0 ?? 0) + (s.side ?? 0) + (s.swing ?? 0) * (u - 0.5);
      const at: Pose = { x: v.x, z: v.z, dist: L(s.dist?.[0] ?? 600, s.dist?.[1] ?? s.dist?.[0] ?? 600, S(u)), az, tilt: L(s.tilt?.[0] ?? 22, s.tilt?.[1] ?? s.tilt?.[0] ?? 22, u) };
      p = mixPose(run.from, at, kIn); y = L(this.host.height(p.x, p.z), v.y, kIn);
      if (!run.clicked && this.t > Math.min(ease, run.T) * 0.6) { run.clicked = true; this.host.selectEntity(run.id); }
    } else if (s.orbit) {
      const [cx, cz] = s.orbit, az = (s.az ?? 0) + (s.spin ?? 30) * this.t / run.T;
      const at: Pose = { x: cx, z: cz, dist: L(s.dist?.[0] ?? 500, s.dist?.[1] ?? s.dist?.[0] ?? 500, S(u)), az, tilt: L(s.tilt?.[0] ?? 28, s.tilt?.[1] ?? s.tilt?.[0] ?? 28, u) };
      p = mixPose(run.from, at, kIn); if (s.aimY) y = this.host.height(p.x, p.z) + s.aimY * kIn;
      if (s.landmark && !run.clicked && this.t > ease * 0.75) { run.clicked = true; this.host.selectLandmark(s.landmark); }
      if (!run.clicked && s.click && this.t > ease * 0.7) { run.clicked = true; const t = pickRide(this.host.tracks(), { ...s, kinds: s.kinds, near: s.orbit, within: s.within ?? 400 } as ShowcaseStep); if (t) this.host.selectEntity(t.e.id); }
    } else if (run.to) {
      // arrive, then drift a little (spin degrees and a slow push-in) for the rest of the step
      const hold = { ...run.to, az: run.to.az + (s.spin ?? 0) * S(u), dist: run.to.dist * L(1, s.push ?? 1, S(u)) };
      if (s.via) {
        // one smooth curve through the waypoint; near it the camera aims partway up the landmark (via.y), not at its foot
        const k = S(this.t / ease), at = s.via.at ?? 0.5; p = viaPose(run.from, { ...run.from, ...s.via }, hold, k, at);
        if (s.via.y) { const w = Math.max(0, (k * (k - 1)) / (at * (at - 1))); y = this.host.height(p.x, p.z) + s.via.y * w; }
      } else p = mixPose(run.from, hold, kIn);
      if (s.landmark && !run.clicked && this.t > ease * 0.75) { run.clicked = true; this.host.selectLandmark(s.landmark); }
      if (s.select && !run.clicked && this.t > ease * 0.75) { run.clicked = true; this.host.selectEntity(s.select); }
    }
    if (p) { r.follow = y == null ? null : (() => { const yy = y; return () => ({ x: p!.x, y: yy, z: p!.z }); })(); r.snap(p); }
    if (this.t >= run.T && !this.paused) this.next();
  }

  private render() {
    const s = this.steps[this.i], n = this.steps.length; this.card?.remove();
    const bar = h('i', { class: 'sc-bar' }); bar.style.setProperty('--d', `${s.seconds}s`);
    this.card = h('section', { class: 'card sc', 'aria-label': 'Tour', 'aria-live': 'polite' }, bar,
      h('p', { class: 'sc-n' }, `${this.i + 1} of ${n}`), h('h2', {}, s.title), h('p', {}, s.text),
      h('p', { class: 'acts' }, h('button', { disabled: this.i === 0, onclick: () => this.back() }, 'Back'), h('button', { class: 'pri', onclick: () => this.next() }, this.i + 1 === n ? 'Finish' : 'Next'), h('button', { onclick: () => { this.paused = !this.paused; this.render(); } }, this.paused ? 'Play' : 'Pause'), h('button', { class: 'sc-end', onclick: () => this.stop() }, 'End tour')));
    if (this.paused) this.card.classList.add('paused');
    this.host.root.append(this.card);
  }
}
