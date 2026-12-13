/**
 * Music spots: places that light up and play a recording when the camera comes down over them, and may put on fireworks.
 * A city lists its spots in cities/<id>/web.ts and calls musicSpots(en, SPOTS). Recordings are the city's own static
 * files (cities/<id>/static/audio/*.mp3, served at /audio/*.mp3). A missing file plays nothing; the light still shows.
 *
 * Only the nearest spot the camera is inside plays. Sound waits for the first click or key press, as browsers require, and
 * the pill at the top has a mute button that is remembered. Fireworks are additive points, so they never hide anything.
 */
import * as THREE from 'three';
import type { Engine } from '../engine/engine.ts';
import { toX, toZ } from '../../../shared/geo.ts';

export interface Spot {
  /** a short name, e.g. "Lincoln Memorial" */
  label: string;
  /** what plays, shown after the name, e.g. "Hail to the Chief" */
  song?: string;
  /** the recording, e.g. "/audio/hail-to-the-chief.mp3" */
  audio?: string;
  /** or a YouTube video (its address or id), streamed from its owner in a small player shown while the spot is on */
  youtube?: string;
  /** where in the video to start, in seconds */
  start?: number;
  lat: number; lon: number;
  /** metres around the spot, and the farthest camera distance, at which it switches on */
  radius: number; far: number;
  /** the ring's two colours, as 0xRRGGBB */
  colors: [number, number];
  /** a fireworks show over the spot, in these colours */
  fireworks?: number[];
  /** the tempo the light pulses at, in beats a minute */
  bpm?: number;
}

const VS = `attribute float size; attribute vec3 color; attribute float alpha; varying vec3 vC; varying float vA;
void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = clamp(size * 1500.0 / -mv.z, 2.5, 16.0); vC = color; vA = alpha; }`;
const FS = `varying vec3 vC; varying float vA; void main(){ vec2 d = gl_PointCoord - 0.5; float r = dot(d, d); if (r > 0.25) discard; float k = 1.0 - r * 4.0; gl_FragColor = vec4(mix(vC, vec3(1.0), k * k * k * 0.35) * 2.0, vA * k); }`;

/** A fireworks show: shells rise from the ground, burst into sparks that fall and fade. */
class Fireworks {
  private readonly MAX = 6000; private n = 0; readonly points: THREE.Points;
  private pos = new Float32Array(this.MAX * 3); private vel = new Float32Array(this.MAX * 3); private col = new Float32Array(this.MAX * 3);
  private size = new Float32Array(this.MAX); private alpha = new Float32Array(this.MAX); private life = new Float32Array(this.MAX); private age = new Float32Array(this.MAX);
  private shells: { x: number; y: number; z: number; vy: number; top: number; c: THREE.Color }[] = []; private wait = 0;
  constructor(private colors: number[], private boom: (delay: number, big: boolean) => void) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1)); g.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1));
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.points.frustumCulled = false; this.points.renderOrder = 46;
  }
  private spark(x: number, y: number, z: number, vx: number, vy: number, vz: number, c: THREE.Color, life: number, size: number) {
    const i = this.n < this.MAX ? this.n++ : Math.floor(Math.random() * this.MAX), j = i * 3;
    this.pos[j] = x; this.pos[j + 1] = y; this.pos[j + 2] = z; this.vel[j] = vx; this.vel[j + 1] = vy; this.vel[j + 2] = vz;
    this.col[j] = c.r; this.col[j + 1] = c.g; this.col[j + 2] = c.b; this.life[i] = life; this.age[i] = 0; this.size[i] = size; this.alpha[i] = 1;
  }
  /** on: whether new shells go up (sparks already in the air finish either way) */
  update(dt: number, on: boolean) {
    dt = Math.min(dt, 0.05);
    if (on && (this.wait -= dt) <= 0) {
      this.wait = 0.35 + Math.random() * 0.9; const k = Math.random() < 0.2 ? 3 : 1;
      for (let s = 0; s < k; s++) this.shells.push({ x: (Math.random() - 0.5) * 300, y: 0, z: (Math.random() - 0.5) * 300, vy: 170 + Math.random() * 40, top: 140 + Math.random() * 160, c: new THREE.Color(this.colors[Math.floor(Math.random() * this.colors.length)]) });
    }
    for (let s = this.shells.length - 1; s >= 0; s--) {
      const h = this.shells[s]; h.y += h.vy * dt; h.vy -= 40 * dt;
      this.spark(h.x + (Math.random() - 0.5) * 2, h.y, h.z + (Math.random() - 0.5) * 2, 0, -6, 0, new THREE.Color(0xffd9a0), 0.6, 3.5); // the trail
      if (h.y >= h.top || h.vy < 20) {
        const big = Math.random() < 0.35, count = big ? 320 : 200, speed = big ? 200 : 150, ring = Math.random() < 0.25, second = Math.random() < 0.3 ? new THREE.Color(this.colors[Math.floor(Math.random() * this.colors.length)]) : null;
        for (let i = 0; i < count; i++) {
          const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = Math.sqrt(1 - u * u), v = speed * (ring ? 1 : 0.55 + Math.random() * 0.45);
          const vx = r * Math.cos(a) * v, vy = (ring ? 0 : u) * v + 8, vz = r * Math.sin(a) * v;
          this.spark(h.x, h.y, h.z, vx, vy, vz, second && i % 2 ? second : h.c, 2.4 + Math.random() * 1.6, big ? 7 : 5.5);
        }
        this.boom(Math.hypot(h.x, h.y, h.z) / 343, big); this.shells.splice(s, 1);
      }
    }
    for (let i = 0; i < this.n; i++) {
      if (this.alpha[i] <= 0) continue; const j = i * 3, drag = Math.exp(-1.25 * dt);
      this.age[i] += dt; this.vel[j] *= drag; this.vel[j + 2] *= drag; this.vel[j + 1] = this.vel[j + 1] * drag - 30 * dt;
      this.pos[j] += this.vel[j] * dt; this.pos[j + 1] += this.vel[j + 1] * dt; this.pos[j + 2] += this.vel[j + 2] * dt;
      const t = this.age[i] / this.life[i]; this.alpha[i] = t >= 1 ? 0 : (1 - t) * (1 - t) * (0.75 + 0.25 * Math.sin(this.age[i] * 40 + i));
    }
    const g = this.points.geometry; for (const k of ['position', 'color', 'size', 'alpha']) g.getAttribute(k).needsUpdate = true;
    g.setDrawRange(0, this.n); return this.shells.length > 0 || this.alpha.some((a) => a > 0);
  }
}

/** A YouTube player in a small card, driven by messages to the embed. The card is shown whenever it plays, as YouTube requires. */
class Tube {
  private el: HTMLDivElement | null = null; private frame: HTMLIFrameElement | null = null; private playing = false; private vol = -1; private volT = 0;
  constructor(private id: string, private start = 0) {}
  static id(v: string) { return /(?:v=|youtu\.be\/|embed\/|shorts\/)([\w-]{11})/.exec(v)?.[1] ?? (/^[\w-]{11}$/.test(v) ? v : null); }
  private cmd(func: string, args: unknown[] = []) { this.frame?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args }), 'https://www.youtube-nocookie.com'); }
  /** on: 0 to 1, how loud and whether it is shown */
  update(on: number, play: boolean, now: number) {
    if (play && on > 0.02 && !this.el) {
      this.el = document.createElement('div'); this.el.style.cssText = 'position:fixed;right:16px;bottom:44px;z-index:30;width:356px;height:200px;max-width:calc(100vw - 32px);border-radius:12px;overflow:hidden;box-shadow:0 8px 30px #0008;border:1px solid #ffffff22;background:#000;transition:opacity .6s';
      this.frame = document.createElement('iframe'); this.frame.width = '100%'; this.frame.height = '100%'; this.frame.style.border = '0'; this.frame.allow = 'autoplay; encrypted-media; picture-in-picture'; this.frame.title = 'Music';
      this.frame.src = `https://www.youtube-nocookie.com/embed/${this.id}?autoplay=1&loop=1&playlist=${this.id}&enablejsapi=1&playsinline=1&rel=0&start=${Math.floor(this.start)}&origin=${encodeURIComponent(location.origin)}`;
      this.frame.addEventListener('load', () => { this.vol = -1; this.cmd('playVideo'); });
      this.el.append(this.frame); document.body.append(this.el); this.playing = true; return;
    }
    if (!this.el) return;
    const want = play && on > 0.02; this.el.style.opacity = want ? '1' : '0'; this.el.style.pointerEvents = want ? 'auto' : 'none';
    if (want !== this.playing) { this.playing = want; this.cmd(want ? 'playVideo' : 'pauseVideo'); if (!want && on < 0.005) this.cmd('seekTo', [this.start, true]); }
    const v = Math.round(Math.min(1, on) * 100); if (want && v !== this.vol && now - this.volT > 150) { this.vol = v; this.volT = now; this.cmd('setVolume', [v]); }
  }
}

export function musicSpots(en: Engine, spots: Spot[]) {
  // one audio context for the fireworks' bangs, opened on the first click or key press
  let ctx: AudioContext | null = null, noise: AudioBuffer | null = null, unlocked = false;
  const unlock = () => {
    unlocked = true; if (ctx) { void ctx.resume().catch(() => {}); return; }
    try { ctx = new AudioContext(); noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; } catch { ctx = null; }
  };
  const first = () => { unlock(); removeEventListener('pointerdown', first, true); removeEventListener('keydown', first, true); };
  addEventListener('pointerdown', first, true); addEventListener('keydown', first, true);

  let muted = false; try { muted = localStorage.getItem('lb.music.off') === '1'; } catch { /* ignore */ }
  const boom = (delay: number, big: boolean) => {
    if (!ctx || muted || ctx.state !== 'running' || !noise) return; const t = ctx.currentTime + Math.min(delay, 1.5);
    const src = ctx.createBufferSource(), lp = ctx.createBiquadFilter(), g = ctx.createGain(); src.buffer = noise; lp.type = 'lowpass'; lp.frequency.setValueAtTime(big ? 900 : 1400, t); lp.frequency.exponentialRampToValueAtTime(120, t + 1.2);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(big ? 0.55 : 0.35, t + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + (big ? 1.8 : 1.1));
    src.connect(lp).connect(g).connect(ctx.destination); src.start(t, Math.random()); src.stop(t + 2);
    // the crackle after a big one
    if (big) for (let k = 0; k < 14; k++) { const c = ctx.createBufferSource(), hp = ctx.createBiquadFilter(), cg = ctx.createGain(), tk = t + 0.5 + Math.random() * 1.2; c.buffer = noise; hp.type = 'highpass'; hp.frequency.value = 2500; cg.gain.setValueAtTime(0.08, tk); cg.gain.exponentialRampToValueAtTime(0.001, tk + 0.05); c.connect(hp).connect(cg).connect(ctx.destination); c.start(tk, Math.random()); c.stop(tk + 0.06); }
  };

  const pill = document.createElement('div'), label = document.createElement('span'), btn = document.createElement('button'); pill.append(label, btn);
  pill.style.cssText = 'position:fixed;left:50%;top:14px;transform:translateX(-50%);z-index:30;display:flex;gap:8px;align-items:center;padding:5px 6px 5px 14px;border-radius:999px;background:#0f1318e6;border:1px solid #ffffff33;color:#e9edf2;font-size:12.5px;backdrop-filter:blur(8px);opacity:0;pointer-events:none;transition:opacity .6s,border-color .6s';
  btn.style.cssText = 'flex:none;padding:3px 10px;border-radius:999px;background:#ffffff1a;color:inherit;font-size:12px;border:0;cursor:pointer';
  const sync = () => { btn.textContent = !unlocked ? '\u{1F50A} Play' : muted ? '\u{1F507} Unmute' : '\u{1F50A} Mute'; btn.title = muted ? 'Play the music' : 'Stop the music'; };
  btn.onclick = () => { if (!unlocked) { unlock(); muted = false; } else muted = !muted; sync(); try { localStorage.setItem('lb.music.off', muted ? '1' : '0'); } catch { /* ignore */ } };
  sync(); document.body.append(pill);

  const glow = (c: number) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const live = spots.map((s) => {
    const ring = new THREE.Mesh(new THREE.RingGeometry(70, 82, 96), glow(s.colors[0])); ring.rotation.x = -Math.PI / 2;
    const inner = new THREE.Mesh(new THREE.RingGeometry(55, 60, 96), glow(s.colors[1])); inner.rotation.x = -Math.PI / 2;
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(6, 14, 260, 24, 1, true), glow(s.colors[1])); beam.position.y = 130;
    const g = new THREE.Group(); g.add(ring, inner, beam); g.renderOrder = 45; g.visible = false; en.scene.add(g);
    const fw = s.fireworks ? new Fireworks(s.fireworks, boom) : null; if (fw) { fw.points.visible = false; en.scene.add(fw.points); }
    let file: HTMLAudioElement | null = null;
    if (s.audio) { const a = new Audio(s.audio); a.loop = true; a.preload = 'auto'; a.addEventListener('canplay', () => { file = a; }, { once: true }); a.addEventListener('error', () => { file = null; }, { once: true }); }
    const yt = s.youtube ? Tube.id(s.youtube) : null, tube = yt ? new Tube(yt, s.start) : null;
    return { s, x: toX(s.lon), z: toZ(s.lat), g, ring, inner, beam, fw, tube, file: () => file, on: 0, placed: false, fwLive: false };
  });

  let t = 0, shown: Spot | null = null, wasUnlocked = false;
  en.onFrame.push((dt) => {
    t += dt; const p = en.rig.pose;
    let want: (typeof live)[number] | null = null, best = Infinity;
    for (const l of live) { const d = Math.hypot(p.x - l.x, p.z - l.z); if (d < l.s.radius && p.dist < l.s.far && d < best) { best = d; want = l; } }
    for (const l of live) {
      const active = l === want; l.on += ((active ? 1 : 0) - l.on) * Math.min(1, dt * 3);
      l.tube?.update(l.on, active && unlocked && !muted, t * 1000);
      const a = l.tube ? null : l.file();
      if (a) { a.volume = Math.max(0, Math.min(1, l.on * 0.8)); if (active && unlocked && !muted && a.paused) void a.play().catch(() => {}); else if ((muted || l.on < 0.005) && !a.paused) { a.pause(); if (l.on < 0.005) a.currentTime = 0; } }
      // the ground is read again while the spot is on, as tiles arrive after the first frames
      if (!l.placed || active) { const h = en.city.height(l.x, l.z); if (Number.isFinite(h) && h > -50) { l.g.position.set(l.x, h + 2, l.z); l.fw?.points.position.set(l.x, h, l.z); l.placed = true; } }
      if (l.fw && l.placed && (active || l.fwLive)) { l.fw.points.visible = true; l.fwLive = l.fw.update(dt, active); if (!l.fwLive && !active) l.fw.points.visible = false; }
      if (l.on < 0.005) { l.g.visible = false; continue; }
      l.g.visible = l.placed; const pulse = 0.75 + 0.25 * Math.sin(t * (Math.PI * 2 * (l.s.bpm ?? 120)) / 60);
      (l.ring.material as THREE.MeshBasicMaterial).opacity = 0.75 * l.on * pulse; (l.inner.material as THREE.MeshBasicMaterial).opacity = 0.9 * l.on; (l.beam.material as THREE.MeshBasicMaterial).opacity = 0.22 * l.on * pulse;
    }
    const s = want?.s ?? null;
    if (s !== shown || unlocked !== wasUnlocked) { shown = s; wasUnlocked = unlocked; if (s) { label.textContent = s.song ? `${s.label} • ${s.song}` : s.label; pill.style.borderColor = '#' + s.colors[0].toString(16).padStart(6, '0') + '99'; } pill.style.opacity = s ? '1' : '0'; pill.style.pointerEvents = s ? 'auto' : 'none'; sync(); }
  });
}
