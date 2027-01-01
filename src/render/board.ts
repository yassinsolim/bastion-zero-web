import * as THREE from 'three';
import { clamp, hash2, lerp, noise2, smooth } from '../core/math';
import type { MapId } from '../maps/maps';
import type { Grid } from '../pathing/grid';
import { Batch, box, gem, Kit, type Look, prism, ring } from './kit';

export const LEDGE_HEIGHT = 0.5;

interface Theme {
  top: number; horizon: number; low: number;
  sun: number; sunPower: number; sunAt: [number, number, number];
  hemi: number; env: number; fog: [number, number];
  tile: number; inset: number; stars: number;
}

export const THEMES: Record<MapId, Theme> = {
  canyon: { top: 0x27506e, horizon: 0xe89a5c, low: 0x5a2e1e, sun: 0xffd2a0, sunPower: 3.4, sunAt: [-9, 13, 7], hemi: 0.7, env: 0.55, fog: [34, 95], tile: 0x5c5148, inset: 0x75675a, stars: 0 },
  citadel: { top: 0x03050b, horizon: 0x0d1626, low: 0x05070d, sun: 0xe4ecff, sunPower: 3.2, sunAt: [8, 14, 6], hemi: 0.45, env: 0.5, fog: [90, 200], tile: 0x3d444f, inset: 0x515a67, stars: 1 },
  magma: { top: 0x120a10, horizon: 0x6b2413, low: 0x3a0f06, sun: 0xffc9a8, sunPower: 2.3, sunAt: [7, 14, -5], hemi: 0.5, env: 0.5, fog: [30, 85], tile: 0x4a4852, inset: 0x5f5c68, stars: 0 },
};

const SKY = /* glsl */ `
  varying vec3 vDir;
  uniform vec3 top; uniform vec3 horizon; uniform vec3 low; uniform float stars;
  float h(vec3 p){ return fract(sin(dot(p, vec3(127.1,311.7,74.7)))*43758.5453); }
  void main(){
    vec3 d = normalize(vDir);
    vec3 c = d.y > 0. ? mix(horizon, top, pow(d.y, .45)) : mix(horizon, low, min(1., -d.y*3.));
    if (stars > 0.) {
      vec3 q = d*180., i = floor(q);
      float s = h(i);
      c += step(.9965, s) * smoothstep(.45, .0, length(fract(q)-.5)) * (1.+2.*h(i+3.)) * mix(vec3(.7,.85,1.), vec3(1.,.85,.7), h(i+9.));
      vec3 pd = normalize(vec3(-.45,-.62,-.65));
      float a = dot(d, pd), r = .9;
      if (a > r) {
        vec3 n = (d - pd*a) / sqrt(1.-r*r);
        float z = sqrt(max(0., 1.-dot(n,n)));
        vec3 wn = normalize(n - pd*z);
        float band = sin(wn.y*22. + sin(wn.x*9.+wn.y*5.)*1.2)*.5+.5;
        float light = max(0., dot(wn, normalize(vec3(.8,.5,.3))));
        c = mix(vec3(.10,.24,.34), vec3(.42,.5,.48), band) * (light*1.2+.015) + vec3(.2,.5,.8)*pow(1.-z, 3.)*(light+.1);
      } else c += vec3(.15,.38,.6) * exp((a-r)*90.) * .5;
    }
    gl_FragColor = vec4(c, 1.);
  }`;

const LAVA = /* glsl */ `
  varying vec2 vAt; uniform float time; uniform vec3 haze; uniform vec2 fog;
  float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
  float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
  float fbm(vec2 p){ return n(p)*.5 + n(p*2.03+7.)*.27 + n(p*4.1+3.)*.15 + n(p*8.3)*.08; }
  void main(){
    vec2 p = vAt*.55;
    vec2 q = vec2(fbm(p+time*.05), fbm(p+vec2(5.2,1.3)-time*.04));
    float f = fbm(p*1.3 + q*2.2 + vec2(time*.03,0.));
    float crack = smoothstep(.045, .0, abs(f-.5));
    float hot = smoothstep(.62, .84, f);
    vec3 c = mix(vec3(.035,.012,.012), vec3(.10,.014,.006), smoothstep(.3,.6,f));
    c += vec3(.75,.12,.015)*crack*(.2+.8*q.x) + vec3(.8,.15,.02)*hot;
    gl_FragColor = vec4(mix(c, haze, smoothstep(fog.x, fog.y, 1./gl_FragCoord.w)), 1.);
  }`;

const SWIRL = /* glsl */ `
  varying vec2 vUv; uniform float time;
  void main(){
    vec2 p = vUv*2.-1.; float r = length(p), a = atan(p.y,p.x);
    float s = sin(a*3. + 9.*r - time*5.)*.5+.5, t = sin(a*5. - 14.*r + time*3.)*.5+.5;
    vec3 c = mix(vec3(.5,.03,.25), vec3(1.6,.25,.75), s*t) * smoothstep(1.,.75,r) + vec3(1.8,.9,1.5)*exp(-r*r*9.);
    gl_FragColor = vec4(c, smoothstep(1.,.9,r)*(.55+.45*s));
  }`;

const PASS_DIR = 'varying vec3 vDir; void main(){ vDir = (modelMatrix*vec4(position,0.)).xyz; vec4 p = projectionMatrix*modelViewMatrix*vec4(position,1.); gl_Position = p; }';
const PASS_UV = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }';

/** Terrain, floor, portals and core of one map. */
export class Board {
  readonly group = new THREE.Group();
  readonly sky: THREE.Mesh;
  private readonly batches: Batch[] = [];
  private readonly clock = { value: 0 };
  private readonly gemMaterial = new THREE.MeshStandardMaterial({ color: 0x0a2a30, emissive: 0x3ef0ff, emissiveIntensity: 2.4, roughness: 0.15, flatShading: true });
  private readonly heart: THREE.Mesh;
  private readonly hoops: THREE.Mesh[] = [];
  private readonly coreLight = new THREE.PointLight(0x58e8ff, 9, 6, 1.6);
  private readonly calm = new THREE.Color(0x3ef0ff);
  private readonly alarm = new THREE.Color(0xff2a1c);

  constructor(id: MapId, private readonly grid: Grid, kit: THREE.Material) {
    const t = THEMES[id];
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(190, 48, 32), new THREE.ShaderMaterial({
      vertexShader: PASS_DIR, fragmentShader: SKY, side: THREE.BackSide, depthWrite: false,
      uniforms: { top: { value: new THREE.Color(t.top) }, horizon: { value: new THREE.Color(t.horizon) }, low: { value: new THREE.Color(t.low) }, stars: { value: t.stars } },
    }));
    this.group.add(this.sky);
    this.floor(id, t, kit);
    if (id === 'canyon') this.canyon();
    if (id === 'citadel') this.platform(kit);
    if (id === 'magma') this.lava(t, kit);
    for (const p of grid.portals) this.portal(p, kit);

    const x = grid.x(grid.core), z = grid.z(grid.core);
    const metal: Look = { color: 0x3b424c, metal: 0.8, rough: 0.35 }, lit: Look = { color: 0x3ef0ff, glow: 1.6 };
    const base = new Kit().add(prism(12, 0.5, 0.44, 0.14), metal).add(ring(0.38, 0.025, 32), lit, [0, 0.15, 0], [Math.PI / 2, 0, 0]).add(prism(12, 0.22, 0.14, 0.14), { color: 0xc9c2b2, metal: 0.2 }, [0, 0.14, 0]);
    for (let i = 0; i < 4; i++) { const a = Math.PI / 4 + (i * Math.PI) / 2; base.add(box(0.1, 0.62, 0.14, 0.03), { color: 0xc9c2b2, metal: 0.2 }, [Math.sin(a) * 0.43, 0.38, Math.cos(a) * 0.43], [-0.22, a, 0]); }
    this.fill(base.build(), kit, [[x, 0, z, 0, 1]]);
    this.heart = new THREE.Mesh(gem(0.24, 1, 1.25, 1, 2), this.gemMaterial);
    this.heart.position.set(x, 0.85, z);
    this.group.add(this.heart);
    for (const r of [0.38, 0.48]) {
      const h = new THREE.Mesh(new THREE.TorusGeometry(r, 0.018, 6, 48), this.gemMaterial);
      h.position.copy(this.heart.position);
      this.hoops.push(h);
      this.group.add(h);
    }
    this.coreLight.position.set(x, 1.3, z);
    this.group.add(this.coreLight);
  }

  /** `health` is the share of core lives left. */
  update(dt: number, health: number): void {
    const t = (this.clock.value += dt);
    this.heart.rotation.y = t * 0.9;
    this.heart.position.y = 0.85 + Math.sin(t * 1.7) * 0.04;
    this.hoops[0]!.rotation.set(t * 1.1, t * 0.7, 0);
    this.hoops[1]!.rotation.set(1.2 - t * 0.6, 0, t * 0.9);
    this.gemMaterial.emissive.lerpColors(this.alarm, this.calm, smooth(health * 1.3));
    this.coreLight.color.copy(this.gemMaterial.emissive);
    this.gemMaterial.emissiveIntensity = 2.2 + Math.sin(t * (health < 0.35 ? 9 : 2.5)) * 0.5;
  }

  dispose(): void {
    for (const b of this.batches) b.dispose();
    this.group.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || o instanceof THREE.InstancedMesh) return;
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    });
  }

  private fill(geometry: THREE.BufferGeometry, kit: THREE.Material, at: readonly (readonly [number, number, number, number, number])[]): void {
    if (!at.length) { geometry.dispose(); return; }
    const b = new Batch(geometry, kit, at.length), m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    b.begin();
    for (const [x, y, z, yaw, s] of at) b.push(m.compose(new THREE.Vector3(x, y, z), q.setFromAxisAngle(up, yaw), new THREE.Vector3(s, s, s)));
    b.end();
    this.batches.push(b);
    this.group.add(b.mesh);
  }

  private floor(id: MapId, t: Theme, kit: THREE.Material): void {
    const g = this.grid, kinds: Record<string, [number, number, number, number, number][]> = { a: [], b: [], c: [], bridge: [], ledge: [], rock: [], rock2: [], deep: [] };
    for (let c = 0; c < g.w * g.h; c++) {
      const ch = g.rows[g.row(c)]![g.col(c)]!, x = g.x(c), z = g.z(c), r = hash2(g.col(c) + 3, g.row(c) + 11), turn = (Math.floor(r * 4) * Math.PI) / 2;
      if (ch === '~') continue;
      if (ch === '+' && id === 'magma' && g.row(c) !== g.row(g.core) && g.row(c) !== g.row(g.portals[0]!)) { kinds.bridge!.push([x, 0, z, 0, 1]); continue; }
      if (id === 'magma') kinds.deep!.push([x, 0, z, turn, 1]);
      if (ch === '^') kinds.ledge!.push([x, 0, z, turn, 1]);
      else {
        kinds[r < 0.55 ? 'a' : r < 0.85 ? 'b' : 'c']!.push([x, 0, z, turn, 1]);
        if (ch === '#') kinds[id !== 'citadel' && r > 0.5 ? 'rock2' : 'rock']!.push([x, 0, z, id === 'citadel' ? 0 : r * 6.28, id === 'citadel' ? 1 : 0.95 + r * 0.25]);
      }
    }
    const tile: Look = { color: t.tile, metal: 0.25, rough: 0.72 }, inset: Look = { color: t.inset, metal: 0.3, rough: 0.6 }, dark: Look = { color: 0x1a1b1f, metal: 0.5, rough: 0.6 };
    const slab = (): Kit => new Kit().add(box(0.965, 0.16, 0.965, 0.03), tile, [0, -0.09, 0]);
    this.fill(slab().add(box(0.78, 0.03, 0.78, 0.01), inset, [0, -0.008, 0]).build(), kit, kinds.a!);
    this.fill(slab().add(box(0.78, 0.03, 0.37, 0.01), inset, [0, -0.008, 0.205]).add(box(0.37, 0.03, 0.37, 0.01), inset, [-0.205, -0.008, -0.205]).add(box(0.37, 0.03, 0.37, 0.01), tile, [0.205, -0.008, -0.205]).build(), kit, kinds.b!);
    const vent = slab().add(box(0.78, 0.02, 0.78, 0.005), dark, [0, -0.008, 0]);
    for (let i = 0; i < 5; i++) vent.add(box(0.74, 0.03, 0.07, 0.01), inset, [0, 0, -0.3 + i * 0.15]);
    this.fill(vent.build(), kit, kinds.c!);

    const bridge = new Kit();
    for (let i = 0; i < 4; i++) bridge.add(box(0.21, 0.06, 0.94, 0.012), { color: 0x6a655f, metal: 0.7, rough: 0.45 }, [-0.375 + i * 0.25, -0.03, 0]);
    for (const s of [-1, 1]) bridge.add(box(1, 0.14, 0.06, 0.015), { color: 0xc9c2b2, metal: 0.2 }, [0, 0.01, s * 0.47]).add(box(0.7, 0.03, 0.015, 0.004), { color: 0xffb52e, glow: 1.5 }, [0, 0.03, s * 0.505]).add(box(1, 0.16, 0.08), dark, [0, -0.14, s * 0.3]);
    this.fill(bridge.build(), kit, kinds.bridge!);
    this.fill(new Kit().add(box(1, 0.9, 1, 0.05), { color: 0x241f24, metal: 0.1, rough: 0.9 }, [0, -0.6, 0]).build(), kit, kinds.deep!);
    const ledge = new Kit().add(box(0.98, LEDGE_HEIGHT + 0.16, 0.98, 0.04), { color: 0x4a444c, metal: 0.3, rough: 0.65 }, [0, LEDGE_HEIGHT / 2 - 0.09, 0]).add(box(0.8, 0.03, 0.8, 0.01), { color: 0x77706f, metal: 0.35, rough: 0.5 }, [0, LEDGE_HEIGHT - 0.008, 0]);
    for (let i = 0; i < 4; i++) { const a = (i * Math.PI) / 2; ledge.add(box(0.5, 0.025, 0.012, 0.004), { color: 0x58e8c8, glow: 1.1 }, [Math.sin(a) * 0.49, LEDGE_HEIGHT - 0.1, Math.cos(a) * 0.49], [0, a, 0]); }
    this.fill(ledge.build(), kit, kinds.ledge!);

    if (id === 'canyon') {
      const A: Look = { color: 0xa85c34, metal: 0, rough: 0.95 }, B: Look = { color: 0xc98451, metal: 0, rough: 0.95 }, C: Look = { color: 0x7d3f26, metal: 0, rough: 0.95 };
      this.fill(new Kit().add(prism(7, 0.5, 0.44, 0.34), A).add(prism(7, 0.43, 0.41, 0.16), B, [0.01, 0.34, 0.02]).add(prism(6, 0.4, 0.28, 0.36), C, [-0.03, 0.5, 0]).add(prism(5, 0.14, 0.05, 0.2), B, [0.32, 0, 0.3]).build(), kit, kinds.rock!);
      this.fill(new Kit().add(prism(6, 0.49, 0.42, 0.24), C).add(prism(7, 0.42, 0.36, 0.2), B, [0, 0.24, 0]).add(prism(6, 0.34, 0.3, 0.3), A, [0.04, 0.44, 0.03]).add(prism(5, 0.24, 0.1, 0.24), B, [0.05, 0.74, 0]).build(), kit, kinds.rock2!);
    } else if (id === 'citadel') {
      const wall = new Kit().add(box(0.98, 0.6, 0.98, 0.05), { color: 0x59616d, metal: 0.55, rough: 0.45 }, [0, 0.28, 0]).add(box(0.84, 0.12, 0.84, 0.04), { color: 0xc9c2b2, metal: 0.15, rough: 0.5 }, [0, 0.62, 0]);
      for (let i = 0; i < 4; i++) { const a = (i * Math.PI) / 2; wall.add(box(0.44, 0.04, 0.012, 0.004), { color: 0xffb52e, glow: 1.3 }, [Math.sin(a) * 0.49, 0.42, Math.cos(a) * 0.49], [0, a, 0]); }
      this.fill(wall.build(), kit, kinds.rock!);
    } else {
      const columns = (seed: number): THREE.BufferGeometry => {
        const k = new Kit();
        for (let i = 0; i < 7; i++) { const a = i * 1.047, r = i ? 0.31 : 0; k.add(prism(6, 0.18, 0.17, 0.35 + hash2(i, seed) * 0.6), { color: i % 2 ? 0x2c272c : 0x3a343a, metal: 0.15, rough: 0.8 }, [Math.sin(a) * r, 0, Math.cos(a) * r]); }
        return k.build();
      };
      this.fill(columns(1), kit, kinds.rock!);
      this.fill(columns(5), kit, kinds.rock2!);
    }
  }

  private canyon(): void {
    const size = 110, n = 150, g = new THREE.PlaneGeometry(size, size, n, n).rotateX(-Math.PI / 2), p = g.attributes.position!, colors = new Float32Array(p.count * 3);
    const bands = [0x8a4526, 0xb86a3c, 0xcf8d57, 0x9c5230, 0xd9a06a, 0xa85c34].map((c) => new THREE.Color(c)), sand = new THREE.Color(0x9a6a45), c = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i) + (hash2(i, 1) - 0.5) * 0.4, z = p.getZ(i) + (hash2(i, 2) - 0.5) * 0.4;
      const d = Math.hypot(Math.max(0, Math.abs(x) - this.grid.w / 2 - 0.6), Math.max(0, Math.abs(z) - this.grid.h / 2 - 0.6));
      const rough = noise2(x * 0.16 + 40, z * 0.16 + 40) * 0.65 + noise2(x * 0.45, z * 0.45) * 0.35;
      // Lower toward the default camera, which looks in from +z.
      const rise = smooth((d - 0.8 - rough * 3) / 5) * lerp(8.5, 2, smooth((z + 4) / 12)) * (0.5 + rough);
      const step = Math.floor(rise / 0.85) * 0.85, y = -0.2 + lerp(step, rise, 0.3) + rough * 0.25 * clamp(d, 0, 1);
      p.setXYZ(i, x, y, z);
      c.copy(rise < 0.3 ? sand : bands[Math.abs(Math.floor(y / 0.55 + rough)) % bands.length]!).multiplyScalar(0.8 + hash2(i, 5) * 0.25);
      c.toArray(colors, i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95 }));
    m.receiveShadow = m.castShadow = true;
    this.group.add(m);
  }

  private platform(kit: THREE.Material): void {
    const w = this.grid.w, h = this.grid.h, hull: Look = { color: 0x2c323b, metal: 0.7, rough: 0.45 }, pale: Look = { color: 0xb5b0a4, metal: 0.2, rough: 0.5 };
    const k = new Kit().add(box(w + 1.1, 0.5, h + 1.1, 0.12), hull, [0, -0.43, 0]).add(box(w - 3, 0.9, h - 3, 0.2), hull, [0, -1, 0]).add(prism(8, 2.2, 4.2, 3.4), hull, [0, -4.8, 0]).add(prism(8, 0.4, 1.2, 4), pale, [0, -8.6, 0]);
    for (const s of [-1, 1]) {
      for (let x = -w / 2 + 1; x < w / 2; x += 2) k.add(box(1.1, 0.1, 0.1, 0.03), pale, [x, -0.14, s * (h / 2 + 0.42)]).add(box(0.3, 0.05, 0.02, 0.005), { color: 0xffb52e, glow: 1.6 }, [x, -0.4, s * (h / 2 + 0.56)]);
      for (let z = -h / 2 + 1; z < h / 2; z += 2) k.add(box(0.1, 0.1, 1.1, 0.03), pale, [s * (w / 2 + 0.42), -0.14, z]);
      for (const z of [-1, 1]) k.add(box(5, 0.08, 3, 0.03), { color: 0x1d2b52, metal: 0.6, rough: 0.25 }, [s * (w / 2 + 3.6), -1.2, z * 3.4]).add(box(3, 0.14, 0.14, 0.04), pale, [s * (w / 2 + 1.2), -1.2, z * 3.4]);
    }
    this.fill(k.build(), kit, [[0, 0, 0, 0, 1]]);
  }

  private lava(t: Theme, kit: THREE.Material): void {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(260, 260).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      vertexShader: 'varying vec2 vAt; void main(){ vAt = position.xz; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: LAVA,
      uniforms: { time: this.clock, haze: { value: new THREE.Color(t.horizon) }, fog: { value: new THREE.Vector2(...t.fog) } },
    }));
    m.position.y = -0.62;
    this.group.add(m);
    const spires: [number, number, number, number, number][] = [];
    for (let i = 0; i < 900 && spires.length < 130; i++) {
      const x = (hash2(i, 31) - 0.5) * 90, z = (hash2(i, 47) - 0.5) * 80, out = Math.max(Math.abs(x) - this.grid.w / 2, Math.abs(z) - this.grid.h / 2);
      if (out < 1.6 || (z > 6 && out < 6) || noise2(x * 0.15, z * 0.15) < 0.45) continue;
      spires.push([x, -0.9, z, hash2(i, 5) * 6, 0.8 + hash2(i, 9) * (out > 6 && z < 4 ? 3.4 : 1)]);
    }
    const k = new Kit();
    for (let i = 0; i < 9; i++) { const a = i * 0.9, r = i ? 0.28 + (i % 3) * 0.14 : 0; k.add(prism(6, 0.2, 0.18, 0.5 + hash2(i, 77) * 1), { color: i % 2 ? 0x1d181c : 0x2b2429, metal: 0.1, rough: 0.85 }, [Math.sin(a) * r, 0, Math.cos(a) * r]); }
    this.fill(k.build(), kit, spires);
  }

  private portal(cell: number, kit: THREE.Material): void {
    const g = this.grid, x = g.x(cell), z = g.z(cell), yaw = x < 0 ? Math.PI / 2 : -Math.PI / 2;
    const dark: Look = { color: 0x241c28, metal: 0.7, rough: 0.4 }, lit: Look = { color: 0xff3f8e, glow: 2 };
    const k = new Kit().add(new THREE.TorusGeometry(0.58, 0.075, 8, 40), dark, [0, 0.62, 0]).add(new THREE.TorusGeometry(0.505, 0.018, 6, 48), lit, [0, 0.62, 0.02]);
    for (let i = 0; i < 8; i++) { const a = Math.PI / 8 + (i * Math.PI) / 4; k.add(box(0.14, 0.13, 0.2, 0.03), dark, [Math.cos(a) * 0.6, 0.62 + Math.sin(a) * 0.6, 0], [0, 0, a]); }
    for (const s of [-1, 1]) k.add(box(0.2, 0.34, 0.5, 0.06), dark, [s * 0.5, 0.14, 0]).add(box(0.02, 0.05, 0.3, 0.005), lit, [s * 0.605, 0.2, 0]);
    this.fill(k.build(), kit, [[x, 0, z, yaw, 1]]);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.52, 40), new THREE.ShaderMaterial({ vertexShader: PASS_UV, fragmentShader: SWIRL, uniforms: { time: this.clock }, transparent: true, side: THREE.DoubleSide, depthWrite: false }));
    disc.position.set(x, 0.62, z);
    disc.rotation.y = yaw;
    this.group.add(disc);
    const light = new THREE.PointLight(0xff3f8e, 6, 5, 1.6);
    light.position.set(x + Math.sin(yaw) * 0.5, 0.9, z);
    this.group.add(light);
  }
}
