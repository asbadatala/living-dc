/**
 * Bike share stations as small 3D docks.
 *
 * Close up, a station is a short concrete plinth with one post per dock. A post carries a bike where the feed says one is
 * parked: blue for a classic bike, a brighter teal for an electric one, a dull red for a bike docked but out of service.
 * An empty dock is a bare gray post. So a full station reads as a block of colour and an empty one as a row of gray.
 *
 * Further out, the docks give way to one coloured dot per station, by how many bikes can be rented: green for plenty,
 * amber for a few, red for none, gray for a station that is not renting. The dots are drawn by World (world.ts), which
 * reads `dockState` from here.
 *
 * Everything is in one instanced mesh, so 900 stations cost one draw call. Posts are laid out along the station's
 * long axis, two rows deep past 20 docks, so a 55-dock hub at Union Station is a believable length.
 */
import * as THREE from 'three';
import { COMMON_FRAG, COMMON_VERT, U } from '../engine/env.ts';

export interface DockCounts { bikes?: number; ebikes?: number; disabled?: number; docks?: number; docksOff?: number; capacity?: number; status?: string }
/** What one dock slot holds: 0 empty, 1 classic bike, 2 e-bike, 3 bike out of service, 4 dock out of service. */
export type Slot = 0 | 1 | 2 | 3 | 4;

/**
 * The slots of one station, in order. Bikes first (e-bikes, then classic), then broken bikes, then out-of-service docks,
 * then open docks. The feed does not say which physical dock holds which bike, so this is a faithful count, not a map
 * of the rack. The feed's counts do not always sum to its capacity (a station mid-update, or a dock not yet listed);
 * the slot count is the larger of the two, so nothing the feed reports is dropped.
 */
export function dockSlots(c: DockCounts): Slot[] {
  const bikes = Math.max(0, c.bikes ?? 0), e = Math.min(bikes, Math.max(0, c.ebikes ?? 0)), broken = Math.max(0, c.disabled ?? 0);
  const open = Math.max(0, c.docks ?? 0), off = Math.max(0, c.docksOff ?? 0);
  const reported = bikes + broken + open + off, n = Math.min(80, Math.max(reported, c.capacity ?? 0));
  const out: Slot[] = [];
  for (let i = 0; i < e; i++) out.push(2);
  for (let i = 0; i < bikes - e; i++) out.push(1);
  for (let i = 0; i < broken; i++) out.push(3);
  for (let i = 0; i < off; i++) out.push(4);
  while (out.length < n) out.push(0);
  return out.slice(0, n);
}

/** The zoomed-out colour of a station: 3 not renting, 2 empty, 1 a few bikes, 0 plenty. */
export function dockState(c: DockCounts): 0 | 1 | 2 | 3 {
  if (c.status === 'Out of service' || c.status === 'Returns only') return 3;
  const b = c.bikes ?? 0, cap = c.capacity ?? 0;
  if (b <= 0) return 2;
  if (b <= 2 || (cap > 0 && b / cap < 0.2)) return 1;
  return 0;
}
export const DOT_COLOURS = ['#3fae6a', '#e0a23a', '#d0503f', '#8b9096'] as const;

/** Where each post of a station stands, in metres from the station point, along an axis turned `angle` radians. */
export function dockLayout(n: number, angle: number): { x: number; z: number }[] {
  const rows = n > 20 ? 2 : 1, per = Math.ceil(n / rows), step = 0.95, rowGap = 1.7, ca = Math.cos(angle), sa = Math.sin(angle), out: { x: number; z: number }[] = [];
  for (let i = 0; i < n; i++) {
    const r = Math.floor(i / per), k = i % per, along = (k - (per - 1) / 2) * step, across = (r - (rows - 1) / 2) * rowGap;
    out.push({ x: along * ca - across * sa, z: along * sa + across * ca });
  }
  return out;
}

const MAX = 24000;
const SLOT_COL: Record<Slot, [number, number, number]> = { 0: [0.56, 0.58, 0.6], 1: [0.18, 0.47, 0.78], 2: [0.15, 0.74, 0.72], 3: [0.66, 0.27, 0.22], 4: [0.32, 0.33, 0.35] };

/** Docks for every station on the map. `set` rebuilds them; `update` fades them in and out with distance. */
export class Docks {
  mesh: THREE.InstancedMesh; private plinth: THREE.InstancedMesh; private col: THREE.InstancedBufferAttribute; private n = 0; private np = 0;
  /** metres per pixel past which the docks fade out and the dots take over */
  static readonly NEAR = 0.2;
  constructor(scene: THREE.Scene) {
    // a post: a slim upright with a bike-sized block on top; one box, scaled per instance
    const g = new THREE.BoxGeometry(0.34, 1, 1.5); g.translate(0, 0.5, 0);
    this.col = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4); this.col.setUsage(THREE.DynamicDrawUsage); g.setAttribute('iCol', this.col);
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...U, uFade: { value: 1 } },
      vertexShader: COMMON_VERT + /* glsl */ `attribute vec4 iCol; varying vec3 vW; varying vec3 vN; varying vec4 vC; uniform float uFade;
        void main(){ vec4 w=modelMatrix*instanceMatrix*vec4(position,1.); vW=w.xyz; vN=normalize(mat3(instanceMatrix)*normal); vC=iCol; gl_Position=projectionMatrix*viewMatrix*w; }`,
      fragmentShader: COMMON_FRAG + /* glsl */ `varying vec3 vW; varying vec3 vN; varying vec4 vC; uniform float uFade;
        void main(){ if(uFade<.01) discard; vec3 N=normalize(vN); vec3 c=lit(vC.rgb,N,vW,mix(.7,1.,N.y*.5+.5));
          ${'' /* a bike's reflector and the dock's status light catch the street lamps after dark */}
          c+=vC.rgb*uLamps*(vC.a>.5?.55:.12); gl_FragColor=vec4(c,uFade); }`,
      transparent: true,
    });
    this.mesh = new THREE.InstancedMesh(g, mat, MAX); this.mesh.frustumCulled = false; this.mesh.count = 0; this.mesh.renderOrder = 12;
    const pg = new THREE.BoxGeometry(1, 0.22, 1); pg.translate(0, 0.11, 0);
    const pm = mat.clone(); pm.uniforms = mat.uniforms;
    const pc = new THREE.InstancedBufferAttribute(new Float32Array(2000 * 4), 4); pg.setAttribute('iCol', pc); for (let i = 0; i < 2000; i++) pc.setXYZW(i, 0.62, 0.61, 0.58, 0);
    this.plinth = new THREE.InstancedMesh(pg, pm, 2000); this.plinth.frustumCulled = false; this.plinth.count = 0; this.plinth.renderOrder = 11;
    scene.add(this.mesh, this.plinth);
  }

  /**
   * Lay out the docks. `stations` gives each station's point (scene metres), the ground height there, its counts and the
   * direction of the street it stands on (radians), so a rack lines up with the kerb rather than facing north.
   */
  set(stations: { x: number; y: number; z: number; angle: number; c: DockCounts }[]) {
    const M = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    let n = 0, np = 0;
    for (const st of stations) {
      const slots = dockSlots(st.c); if (!slots.length) continue;
      const lay = dockLayout(slots.length, st.angle), rows = slots.length > 20 ? 2 : 1, per = Math.ceil(slots.length / rows);
      q.setFromAxisAngle(up, -st.angle);
      if (np < 2000) { s.set(per * 0.95 + 0.9, 1, rows * 1.7 + 0.5); p.set(st.x, st.y, st.z); this.plinth.setMatrixAt(np++, M.compose(p, q, s)); }
      for (let i = 0; i < slots.length && n < MAX; i++) {
        const k = slots[i], tall = k === 1 || k === 2 || k === 3 ? 1.05 : 0.62, [r, g, b] = SLOT_COL[k];
        p.set(st.x + lay[i].x, st.y + 0.22, st.z + lay[i].z); s.set(1, tall, k === 0 || k === 4 ? 0.3 : 1);
        this.mesh.setMatrixAt(n, M.compose(p, q, s)); this.col.setXYZW(n, r, g, b, k === 1 || k === 2 ? 1 : 0); n++;
      }
    }
    this.n = n; this.np = np; this.mesh.count = n; this.plinth.count = np;
    this.mesh.instanceMatrix.needsUpdate = true; this.plinth.instanceMatrix.needsUpdate = true; this.col.needsUpdate = true;
  }

  /** Fade with zoom: full below NEAR metres per pixel, gone by 1.75 times that, where a post is under two pixels wide. */
  update(mpp: number, on: boolean) {
    const f = on ? 1 - Math.min(1, Math.max(0, (mpp - Docks.NEAR) / (Docks.NEAR * 0.75))) : 0;
    (this.mesh.material as THREE.ShaderMaterial).uniforms.uFade.value = f;
    this.mesh.visible = this.plinth.visible = f > 0.01 && this.n > 0;
  }
  /** 0 when the docks are fully drawn (no dot needed), 1 when they are gone (dot only). */
  dotWeight(mpp: number) { return Math.min(1, Math.max(0, (mpp - Docks.NEAR * 1.1) / (Docks.NEAR * 0.5))); }
}
