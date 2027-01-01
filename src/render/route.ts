import * as THREE from 'three';
import type { Grid } from '../pathing/grid';

const SHADER = /* glsl */ `
  varying vec2 vAt; uniform float time; uniform vec3 color; uniform float power;
  void main(){
    float side = abs(vAt.y);
    float f = fract(vAt.x*1.5 - time*1.3 + side*.32);
    float chevron = smoothstep(.0,.08,f) * smoothstep(.34,.24,f) * smoothstep(.86,.7,side);
    float edge = smoothstep(.1,.0,abs(side-.93))*.55;
    float a = (chevron + edge + .07) * smoothstep(0.,.6,vAt.x);
    gl_FragColor = vec4(color*power, a);
  }`;

/** Rounds the corners of a route by cutting them, twice. */
export function roundCorners(points: [number, number][]): [number, number][] {
  for (let pass = 0; pass < 2; pass++) {
    const out: [number, number][] = [points[0]!];
    for (let i = 0; i < points.length - 1; i++) {
      const [ax, az] = points[i]!, [bx, bz] = points[i + 1]!;
      out.push([ax * 0.75 + bx * 0.25, az * 0.75 + bz * 0.25], [ax * 0.25 + bx * 0.75, az * 0.25 + bz * 0.75]);
    }
    out.push(points.at(-1)!);
    points = out;
  }
  return points;
}

/** The glowing ribbon of arrows from each portal to the core. */
export class RouteLine {
  readonly group = new THREE.Group();
  private readonly material: THREE.ShaderMaterial;
  private key = '';

  constructor(color: number, private readonly half: number, private readonly y: number) {
    this.material = new THREE.ShaderMaterial({
      vertexShader: 'attribute vec2 at; varying vec2 vAt; void main(){ vAt = at; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: SHADER, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { time: { value: 0 }, color: { value: new THREE.Color(color) }, power: { value: 1 } },
    });
  }

  set color(c: number) { (this.material.uniforms.color!.value as THREE.Color).set(c); }
  set power(p: number) { this.material.uniforms.power!.value = p; }
  tick(time: number): void { this.material.uniforms.time!.value = time; }

  show(g: Grid, routes: readonly (readonly number[])[]): void {
    const key = routes.map((r) => r.join()).join('|');
    if (key === this.key) return;
    this.key = key;
    for (const m of this.group.children as THREE.Mesh[]) m.geometry.dispose();
    this.group.clear();
    for (const r of routes) if (r.length > 1) this.group.add(new THREE.Mesh(this.ribbon(roundCorners(r.map((c) => [g.x(c), g.z(c)]))), this.material));
  }

  private ribbon(p: [number, number][]): THREE.BufferGeometry {
    const pos = new Float32Array(p.length * 6), at = new Float32Array(p.length * 4), index: number[] = [];
    let along = 0;
    p.forEach(([x, z], i) => {
      const a = p[Math.max(0, i - 1)]!, b = p[Math.min(p.length - 1, i + 1)]!, d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const nx = (-(b[1] - a[1]) / d) * this.half, nz = ((b[0] - a[0]) / d) * this.half;
      if (i) along += Math.hypot(x - p[i - 1]![0], z - p[i - 1]![1]);
      pos.set([x + nx, this.y, z + nz, x - nx, this.y, z - nz], i * 6);
      at.set([along, 1, along, -1], i * 4);
      if (i) { const k = i * 2; index.push(k - 2, k - 1, k, k, k - 1, k + 1); }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('at', new THREE.BufferAttribute(at, 2));
    g.setIndex(index);
    return g;
  }
}
