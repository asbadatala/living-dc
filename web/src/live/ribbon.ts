import * as THREE from 'three';
import { U } from '../engine/env.ts';

/**
 * Lines laid on the ground with a width on screen: a road's live speed, or any path a layer wants to stand out. Each
 * segment is a quad expanded in the vertex shader, a few pixels wide however far the camera is, plus a little world width
 * so it keeps the road's shape up close. Paths are [x, y, z] in the scene. A soft edge, flow dashes moving along it at a
 * speed the caller gives, and a glow after dark.
 */
export interface RibbonPath { pts: [number, number, number][]; color: THREE.Color; flow: number; alpha?: number }

/** Two vertices per point, both carrying the segment's direction; the shader pushes them apart. */
export function buildRibbon(paths: RibbonPath[]) {
  const P: number[] = [], N: number[] = [], C: number[] = [], S: number[] = [], I: number[] = [];
  let base = 0;
  for (const r of paths) {
    const pts = r.pts; if (pts.length < 2) continue;
    let along = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      let dx = b[0] - a[0], dz = b[2] - a[2]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
      if (i) along += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][2] - pts[i - 1][2]);
      for (const side of [-1, 1]) { P.push(...pts[i]); N.push(dx, dz, side); C.push(r.color.r, r.color.g, r.color.b, r.alpha ?? 0.9); S.push(along, r.flow); }
    }
    for (let i = 0; i + 1 < pts.length; i++) { const v = base + i * 2; I.push(v, v + 1, v + 2, v + 1, v + 3, v + 2); }
    base += pts.length * 2;
  }
  return { position: new Float32Array(P), dir: new Float32Array(N), col: new Float32Array(C), flow: new Float32Array(S), index: base > 65535 ? new Uint32Array(I) : new Uint16Array(I) };
}

/** Speed colour as a fraction of free flow: green, amber, orange, red. */
export function speedColor(ratio: number): string { return ratio > 0.85 ? '#4fbf6a' : ratio > 0.6 ? '#e8b72e' : ratio > 0.35 ? '#ee7a2b' : '#d8362c'; }

export class Ribbons {
  mesh: THREE.Mesh;
  constructor(px = 3.2, worldM = 2.2) {
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { ...U, uWidthPx: { value: px }, uWidthM: { value: worldM } },
      vertexShader: /* glsl */ `uniform float uPx,uWidthPx,uWidthM; attribute vec3 dir; attribute vec4 col; attribute vec2 flow; varying vec4 vC; varying float vSide,vAlong,vFlow;
        void main(){ vec4 mv=modelViewMatrix*vec4(position,1.); float mpp=uPx*-mv.z; float hw=(uWidthPx*mpp+uWidthM)*.5;
          vec3 w=position+vec3(-dir.y,0.,dir.x)*dir.z*hw; vec4 p=projectionMatrix*modelViewMatrix*vec4(w,1.); p.z-=.0008*p.w; gl_Position=p;
          vC=col; vSide=dir.z; vAlong=flow.x; vFlow=flow.y; }`,
      fragmentShader: /* glsl */ `precision highp float; uniform float uTime,uLamps; varying vec4 vC; varying float vSide,vAlong,vFlow;
        void main(){ float e=1.-smoothstep(.55,1.,abs(vSide)); float dash=.72+.28*smoothstep(.35,.6,fract(vAlong/42.-uTime*vFlow));
          vec3 c=vC.rgb*dash*(1.+uLamps*.9); gl_FragColor=vec4(c,vC.a*e*(.75+.25*uLamps)); }`,
    });
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 43; this.mesh.visible = false;
  }
  set(paths: RibbonPath[]) {
    const r = buildRibbon(paths), g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(r.position, 3)); g.setAttribute('dir', new THREE.BufferAttribute(r.dir, 3));
    g.setAttribute('col', new THREE.BufferAttribute(r.col, 4)); g.setAttribute('flow', new THREE.BufferAttribute(r.flow, 2)); g.setIndex(new THREE.BufferAttribute(r.index, 1));
    this.mesh.geometry.dispose(); this.mesh.geometry = g; this.mesh.visible = r.index.length > 0;
  }
}
