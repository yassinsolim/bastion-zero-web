import * as THREE from 'three';
import { Batch, gem, Kit, upload } from './kit';

const QUAD = new Float32Array([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, -1, 0, 1, 1, 0, 0, 1, 0]);

/** Camera-facing quads drawn with one call, refilled every frame. Colours are linear and may exceed 1. */
class Quads {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly data: THREE.InstancedBufferAttribute[];
  private n = 0;

  constructor(private readonly capacity: number, sizes: readonly [string, number][], vertex: string, fragment: string, additive = true) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(QUAD, 3));
    this.data = sizes.map(([name, size]) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(capacity * size), size).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, a);
      return a;
    });
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: vertex, fragmentShader: fragment, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending }));
    this.mesh.frustumCulled = false;
  }

  begin(): void { this.n = 0; }
  /** One value list per attribute, flattened in declaration order. */
  push(...v: number[]): void {
    if (this.n >= this.capacity) return;
    let i = 0;
    for (const a of this.data) for (let k = 0; k < a.itemSize; k++) a.array[this.n * a.itemSize + k] = v[i++]!;
    this.n++;
  }
  end(): void {
    this.mesh.geometry.instanceCount = this.n;
    this.mesh.visible = this.n > 0;
    if (this.n) for (const a of this.data) upload(a, this.n);
  }
}

const beams = (): Quads => new Quads(3000, [['aFrom', 3], ['aTo', 3], ['aColor', 4], ['aWidth', 1]], /* glsl */ `
  attribute vec3 aFrom; attribute vec3 aTo; attribute vec4 aColor; attribute float aWidth;
  varying vec2 vAt; varying vec4 vColor;
  void main(){
    vec3 a = (viewMatrix*vec4(aFrom,1.)).xyz, b = (viewMatrix*vec4(aTo,1.)).xyz;
    vec3 p = mix(a, b, position.x), side = normalize(cross(b-a, p));
    vAt = position.xy; vColor = aColor;
    gl_Position = projectionMatrix*vec4(p + side*position.y*aWidth, 1.);
  }`, /* glsl */ `
  varying vec2 vAt; varying vec4 vColor;
  void main(){
    float d = abs(vAt.y), halo = exp(-d*d*5.) - .0067, core = smoothstep(.32,.1,d);
    gl_FragColor = vec4((vColor.rgb*halo*.8 + mix(vColor.rgb, vec3(1.), .7)*core*1.8)*vColor.a, 1.);
  }`);

const sparks = (): Quads => new Quads(4000, [['aAt', 3], ['aColor', 3], ['aSize', 1]], /* glsl */ `
  attribute vec3 aAt; attribute vec3 aColor; attribute float aSize; varying vec2 vAt; varying vec3 vColor;
  void main(){
    vAt = vec2(position.x*2.-1., position.y); vColor = aColor;
    vec4 p = viewMatrix*vec4(aAt,1.); p.xy += vAt*aSize; gl_Position = projectionMatrix*p;
  }`, /* glsl */ `
  varying vec2 vAt; varying vec3 vColor;
  void main(){ float r = dot(vAt,vAt); gl_FragColor = vec4(vColor*(exp(-r*5.)-.0067)*1.6, 1.); }`);

const rings = (): Quads => new Quads(160, [['aAt', 3], ['aColor', 3], ['aShape', 3]], /* glsl */ `
  attribute vec3 aAt; attribute vec3 aColor; attribute vec3 aShape; varying vec2 vAt; varying vec3 vColor; varying vec3 vShape;
  void main(){
    vAt = vec2(position.x*2.-1., position.y)*1.15; vColor = aColor; vShape = aShape;
    gl_Position = projectionMatrix*viewMatrix*vec4(aAt + vec3(vAt.x,0.,vAt.y)*aShape.x, 1.);
  }`, /* glsl */ `
  varying vec2 vAt; varying vec3 vColor; varying vec3 vShape;
  // aShape: radius, line thickness as a share of it, and facets (0 for a plain ring).
  void main(){
    float r = length(vAt), a = atan(vAt.y, vAt.x);
    float line = smoothstep(vShape.y, 0., abs(r-.97+vShape.y)) + smoothstep(1.,.2,1.-r)*step(r,1.)*.14;
    if (vShape.z > 0.) line *= .55 + .9*pow(abs(sin(a*vShape.z + r*3.)), 6.);
    gl_FragColor = vec4(vColor*line, 1.);
  }`);

const bars = (): Quads => new Quads(700, [['aAt', 3], ['aFill', 3]], /* glsl */ `
  attribute vec3 aAt; attribute vec3 aFill; varying vec2 vAt; varying vec3 vFill;
  void main(){
    vAt = vec2(position.x, position.y*.5+.5); vFill = aFill;
    vec4 p = viewMatrix*vec4(aAt,1.); p.xy += vec2((position.x-.5)*aFill.z, position.y*.035); gl_Position = projectionMatrix*p;
  }`, /* glsl */ `
  varying vec2 vAt; varying vec3 vFill;
  void main(){
    bool shield = vFill.y > 0. && vAt.y > .55;
    float f = shield ? vFill.y : vFill.x;
    vec3 on = shield ? vec3(.25,.6,1.3) : mix(vec3(1.1,.12,.08), vec3(.45,1.,.3), smoothstep(.2,.8,vFill.x));
    gl_FragColor = vec4(vAt.x < f ? on : vec3(.02), vAt.x < f ? 1. : .7);
  }`, false);

interface Flash { ax: number; ay: number; az: number; bx: number; by: number; bz: number; color: THREE.Color; width: number; age: number; life: number }
interface Arc { points: THREE.Vector3[]; age: number; seed: number }
interface Ring { x: number; y: number; z: number; r0: number; r1: number; color: THREE.Color; thick: number; facets: number; age: number; life: number }
interface Chunk { m: THREE.Vector3; v: THREE.Vector3; spin: number; size: number; life: number }
interface Column { x: number; z: number; age: number }

const MAX = 4000;

/** Shots, explosions and everything else that glows and is gone in a second. */
export class Effects {
  readonly group = new THREE.Group();
  readonly bars = bars();
  private readonly beams = beams();
  private readonly sparks = sparks();
  private readonly rings = rings();
  private readonly chunks: Batch;
  private readonly lights: { light: THREE.PointLight; left: number; life: number; power: number }[] = [];
  private flashes: Flash[] = [];
  private arcs: Arc[] = [];
  private ringList: Ring[] = [];
  private chunkList: Chunk[] = [];
  private columns: Column[] = [];
  // Particles: position, velocity, colour, size, life, span, gravity.
  private readonly pool = new Float32Array(MAX * 13);
  private live = 0;
  private readonly tmp = new THREE.Matrix4();

  constructor(kit: THREE.Material) {
    this.chunks = new Batch(new Kit().add(gem(0.06, 1, 0.5, 1.4), { color: 0x4a3650, metal: 0.5, rough: 0.4 }).build(), kit, 260);
    for (const q of [this.rings, this.beams, this.sparks, this.bars]) this.group.add(q.mesh);
    this.bars.mesh.renderOrder = 5;
    this.group.add(this.chunks.mesh);
    for (let i = 0; i < 3; i++) { const light = new THREE.PointLight(0xffffff, 0, 6, 1.5); this.group.add(light); this.lights.push({ light, left: 0, life: 1, power: 0 }); }
  }

  clear(): void { this.flashes = []; this.arcs = []; this.ringList = []; this.chunkList = []; this.columns = []; this.live = 0; }

  get busy(): number { return this.live + this.flashes.length + this.arcs.length; }

  flash(ax: number, ay: number, az: number, bx: number, by: number, bz: number, color: THREE.Color, width: number, life: number): void { this.flashes.push({ ax, ay, az, bx, by, bz, color, width, age: 0, life }); }
  arc(points: THREE.Vector3[]): void { this.arcs.push({ points, age: 0, seed: Math.random() * 1000 }); }
  ring(x: number, y: number, z: number, r0: number, r1: number, color: THREE.Color, life: number, thick = 0.16, facets = 0): void { this.ringList.push({ x, y, z, r0, r1, color, thick, facets, age: 0, life }); }
  /** A beam for this frame only. */
  beam(ax: number, ay: number, az: number, bx: number, by: number, bz: number, c: THREE.Color, power: number, width: number): void { this.beams.push(ax, ay, az, bx, by, bz, c.r, c.g, c.b, power, width); }
  column(x: number, z: number): void { this.columns.push({ x, z, age: 0 }); }

  light(x: number, y: number, z: number, color: THREE.Color, power: number, life: number): void {
    const l = this.lights.reduce((a, b) => (a.left < b.left ? a : b));
    l.light.position.set(x, y, z);
    l.light.color.copy(color);
    Object.assign(l, { left: life, life, power });
  }

  spark(x: number, y: number, z: number, vx: number, vy: number, vz: number, c: THREE.Color, power: number, size: number, life: number, gravity = 5): void {
    if (this.live >= MAX) return;
    this.pool.set([x, y, z, vx, vy, vz, c.r * power, c.g * power, c.b * power, size, life, life, gravity], this.live++ * 13);
  }

  burst(x: number, y: number, z: number, count: number, speed: number, c: THREE.Color, power: number, size: number, life: number, up = 0.6, gravity = 5): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * 6.283, h = Math.random() * 2 - 1 + up, s = speed * (0.35 + Math.random() * 0.65);
      this.spark(x, y, z, Math.cos(a) * s, h * s, Math.sin(a) * s, c, power, size * (0.5 + Math.random() * 0.7), life * (0.5 + Math.random() * 0.5), gravity);
    }
  }

  debris(x: number, y: number, z: number, count: number, size: number): void {
    for (let i = 0; i < count && this.chunkList.length < 260; i++) {
      const a = Math.random() * 6.283, s = 1 + Math.random() * 1.8;
      this.chunkList.push({ m: new THREE.Vector3(x, y, z), v: new THREE.Vector3(Math.cos(a) * s, 1.5 + Math.random() * 2, Math.sin(a) * s), spin: Math.random() * 9, size: size * (0.6 + Math.random() * 0.8), life: 1 + Math.random() * 0.6 });
    }
  }

  begin(): void { for (const q of [this.beams, this.sparks, this.rings, this.bars]) q.begin(); }

  end(dt: number): void {
    this.drawParticles(dt);
    for (const f of this.flashes) {
      const k = 1 - f.age / f.life;
      this.beams.push(f.ax, f.ay, f.az, f.bx, f.by, f.bz, f.color.r, f.color.g, f.color.b, 2.2 * k * k, f.width * (0.35 + 0.65 * k));
      f.age += dt;
    }
    this.flashes = this.flashes.filter((f) => f.age < f.life);
    for (const a of this.arcs) { this.drawArc(a); a.age += dt; }
    this.arcs = this.arcs.filter((a) => a.age < 0.24);
    for (const r of this.ringList) {
      const k = r.age / r.life, grow = 1 - (1 - k) ** 3, fade = (1 - k) ** 1.6;
      this.rings.push(r.x, r.y, r.z, r.color.r * fade, r.color.g * fade, r.color.b * fade, r.r0 + (r.r1 - r.r0) * grow, r.thick, r.facets);
      r.age += dt;
    }
    this.ringList = this.ringList.filter((r) => r.age < r.life);
    for (const c of this.columns) { this.drawColumn(c, dt); c.age += dt; }
    this.columns = this.columns.filter((c) => c.age < 1.1);
    this.chunks.begin();
    for (const c of this.chunkList) {
      c.life -= dt;
      c.v.y -= 9 * dt;
      c.m.addScaledVector(c.v, dt);
      if (c.m.y < 0.05) { c.m.y = 0.05; c.v.set(c.v.x * 0.5, Math.abs(c.v.y) * 0.35, c.v.z * 0.5); c.spin *= 0.6; }
      const s = c.size * Math.min(1, c.life * 3);
      this.chunks.push(this.tmp.makeRotationFromEuler(new THREE.Euler(c.life * c.spin, c.life * c.spin * 0.7, 0)).scale(new THREE.Vector3(s, s, s)).setPosition(c.m));
    }
    this.chunkList = this.chunkList.filter((c) => c.life > 0);
    this.chunks.end();
    for (const l of this.lights) { l.left = Math.max(0, l.left - dt); l.light.intensity = l.power * (l.left / l.life) ** 2; }
    for (const q of [this.beams, this.sparks, this.rings, this.bars]) q.end();
  }

  private drawParticles(dt: number): void {
    const p = this.pool;
    for (let i = 0; i < this.live;) {
      const o = i * 13;
      p[o + 10]! -= dt;
      if (p[o + 10]! <= 0) { p.copyWithin(o, --this.live * 13, this.live * 13 + 13); continue; }
      p[o + 4]! -= p[o + 12]! * dt;
      for (let k = 0; k < 3; k++) { p[o + 3 + k]! *= 1 - 1.6 * dt; p[o + k]! += p[o + 3 + k]! * dt; }
      if (p[o + 1]! < 0.03 && p[o + 4]! < 0) p[o + 4]! *= -0.4;
      const f = p[o + 10]! / p[o + 11]!;
      this.sparks.push(p[o]!, p[o + 1]!, p[o + 2]!, p[o + 6]! * f, p[o + 7]! * f, p[o + 8]! * f, p[o + 9]! * (0.4 + 0.6 * f));
      i++;
    }
  }

  /** Redraws the bolt along a new jagged line about 25 times a second. */
  private drawArc(a: Arc): void {
    let seed = a.seed + Math.floor(a.age * 25) * 17.3;
    const random = (): number => { seed += 1.37; const v = Math.sin(seed * 12.9898) * 43758.5453; return v - Math.floor(v) - 0.5; };
    const power = 2.6 * (1 - a.age / 0.24) ** 0.7 * (0.75 + random() * 0.5);
    for (let i = 1; i < a.points.length; i++) {
      const s = a.points[i - 1]!, e = a.points[i]!, length = s.distanceTo(e), steps = Math.max(3, Math.ceil(length * 5)), amp = Math.min(0.3, 0.12 + length * 0.05);
      let x = s.x, y = s.y, z = s.z;
      for (let j = 1; j <= steps; j++) {
        const t = j / steps, w = j === steps ? 0 : amp;
        const nx = s.x + (e.x - s.x) * t + random() * w, ny = s.y + (e.y - s.y) * t + random() * w + Math.sin(t * Math.PI) * 0.1, nz = s.z + (e.z - s.z) * t + random() * w;
        this.beams.push(x, y, z, nx, ny, nz, 0.2, 0.72, 1.25, power, 0.07);
        if (random() > 0.33) this.beams.push(nx, ny, nz, nx + random() * 0.5, ny + random() * 0.4, nz + random() * 0.5, 0.15, 0.5, 1.2, power * 0.6, 0.035);
        x = nx; y = ny; z = nz;
      }
    }
  }

  private drawColumn(c: Column, dt: number): void {
    const k = c.age / 1.1, on = Math.min(1, c.age * 14) * (1 - k) ** 1.3;
    for (const [w, r, g, b, p] of [[1.7, 0.1, 0.5, 1, 0.9], [0.8, 0.4, 0.85, 1.1, 2], [0.3, 1, 1, 1, 4]] as const) this.beams.push(c.x, 0, c.z, c.x, 40, c.z, r, g, b, p * on, w * (0.5 + 0.5 * on) * (0.94 + Math.random() * 0.12));
    if (c.age < 0.5) for (let i = 0; i < 120 * dt * 3; i++) {
      const a = Math.random() * 6.283, r = 0.5 + Math.random() * 1.4;
      this.spark(c.x + Math.cos(a) * r, 0.1, c.z + Math.sin(a) * r, -Math.cos(a), 5 + Math.random() * 6, -Math.sin(a), new THREE.Color(0.35, 0.8, 1.2), 1.5, 0.07, 0.7, -2);
    }
  }
}
