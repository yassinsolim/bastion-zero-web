import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp } from '../core/math';
import { type Enemy, speedOf } from '../enemies/enemy';
import type { EnemyKind } from '../enemies/specs';
import { type Game, LIVES, STRIKE_DELAY, STRIKE_RADIUS, type Tower } from '../sim/game';
import { KINDS, laserRamp, LEDGE_RANGE, type TurretKind, TURRETS } from '../turrets/specs';
import { Board, LEDGE_HEIGHT, THEMES } from './board';
import { Rig } from './camera';
import { BODY, ENEMY_MODELS, GAIT, SIZE } from './enemyModels';
import { Effects } from './fx';
import { Batch, gem, Kit, kitMaterial } from './kit';
import { Governor, Post } from './post';
import { RouteLine } from './route';
import { ACCENT, type Motion, MUZZLE, turretParts } from './turretModels';

/** What the player is pointing at, decided by the controls and only drawn here. */
export interface Aim {
  kind: TurretKind | null;
  cell: number;
  ok: boolean;
  /** Routes as they would be with the turret in place. */
  routes: readonly (readonly number[])[] | null;
  selected: Tower | null;
  strike: { x: number; z: number } | null;
}

interface Pose { yaw: number; recoil: number; spin: number; heat: number; age: number; seen: number }

const LEVELS: { scale: number; shadow: boolean; bloom: boolean }[] = [
  { scale: 1, shadow: true, bloom: true },
  { scale: 0.8, shadow: true, bloom: true },
  { scale: 0.65, shadow: true, bloom: true },
  { scale: 0.55, shadow: false, bloom: true },
  { scale: 0.42, shadow: false, bloom: false },
];
const CAPACITY: Record<EnemyKind, number> = { swarm: 600, crawler: 200, drone: 200, runner: 200, boss: 24 };
const ROUTE = 0x19c8e8, DETOUR = 0xffa01e, BLOCKED = 0xff1a1a;

const HOLO = {
  vertex: 'varying vec3 vN; varying vec3 vV; varying float vY; void main(){ vec4 p = modelViewMatrix*vec4(position,1.); vN = normalMatrix*normal; vV = -p.xyz; vY = position.y; gl_Position = projectionMatrix*p; }',
  fragment: 'varying vec3 vN; varying vec3 vV; varying float vY; uniform vec3 color; uniform float time; void main(){ float f = pow(1.-abs(dot(normalize(vN), normalize(vV))), 1.5); float s = .8+.2*sin(vY*90.-time*6.); gl_FragColor = vec4(color*(.22+f*1.1)*s, 1.); }',
};
const DISC = /* glsl */ `
  varying vec2 vUv; uniform vec3 color; uniform float time; uniform float inner; uniform float radius;
  void main(){
    float r = length(vUv*2.-1.)*1.02, a = atan(vUv.y-.5, vUv.x-.5), w = .035/radius;
    float line = smoothstep(w*1.6, w*.4, abs(r-1.+w)), dash = step(.35, fract(a*radius*1.9+time*.25));
    float fill = step(r, 1.-w)*step(inner, r)*(.05+.1*r*r);
    float hole = inner > 0. ? smoothstep(w*1.6, w*.4, abs(r-inner))*.6 : 0.;
    gl_FragColor = vec4(color, line*(.45+.55*dash) + fill + hole);
  }`;
const MARK = /* glsl */ `
  varying vec2 vUv; uniform vec3 color; uniform float bad; uniform float time;
  void main(){
    vec2 p = abs(vUv*2.-1.); float e = max(p.x,p.y);
    float frame = smoothstep(.8,.86,e)*step(e,.96)*(bad > .5 ? 1. : step(.45, min(p.x,p.y)));
    float cross_ = bad*smoothstep(.16,.10,abs(p.x-p.y))*step(e,.7);
    gl_FragColor = vec4(color, max(frame, cross_)*(.8+.2*sin(time*9.)) + .2);
  }`;
const UV = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }';

const flat = (fragment: string, uniforms: Record<string, THREE.IUniform>): THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> => {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ vertexShader: UV, fragmentShader: fragment, uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  m.visible = false;
  return m;
};
/** A colour pushed past white so it blooms. */
const hot = (hex: number, power = 1.4): THREE.Color => new THREE.Color(hex).multiplyScalar(power);

export class View {
  readonly rig = new Rig();
  readonly renderer: THREE.WebGLRenderer;
  readonly governor = new Governor(LEVELS.length);
  calls = 0;
  private readonly scene = new THREE.Scene();
  private readonly post: Post;
  private readonly kit = kitMaterial();
  private readonly fx = new Effects(this.kit);
  private readonly turrets = new Map<string, { motion: Motion; at: [number, number, number][]; batch: Batch }[]>();
  private readonly enemies: Record<EnemyKind, Batch>;
  private readonly shields: THREE.InstancedMesh;
  private readonly shells: Batch;
  private readonly sun = new THREE.DirectionalLight();
  private readonly hemi = new THREE.HemisphereLight();
  private readonly route = new RouteLine(ROUTE, 0.2, 0.035);
  private readonly detour = new RouteLine(DETOUR, 0.24, 0.05);
  private readonly ghost: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly ghosts = new Map<TurretKind, THREE.BufferGeometry>();
  private readonly disc = flat(DISC, { color: { value: new THREE.Color() }, time: { value: 0 }, inner: { value: 0 }, radius: { value: 1 } });
  private readonly mark = flat(MARK, { color: { value: new THREE.Color() }, time: { value: 0 }, bad: { value: 0 } });
  private readonly reticle = flat(DISC, { color: { value: new THREE.Color(0x7fe9ff) }, time: { value: 0 }, inner: { value: 0.3 }, radius: { value: STRIKE_RADIUS } });
  private readonly poses = new Map<number, Pose>();
  private readonly accents = Object.fromEntries(KINDS.map((k) => [k, hot(ACCENT[k])])) as Record<TurretKind, THREE.Color>;
  /** Dimmer than the accent, because the rings of many emitters overlap. */
  private readonly frost = hot(0x4fb4e8, 0.6);
  private board: Board | null = null;
  private env: THREE.WebGLRenderTarget | null = null;
  private game: Game | null = null;
  private time = 0;
  private size = { w: 1, h: 1 };
  private embers = 0;
  private readonly m = new THREE.Matrix4();
  private readonly m2 = new THREE.Matrix4();

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.info.autoReset = false;
    this.post = new Post(this.renderer, this.scene, this.rig.camera, 4);
    this.enemies = Object.fromEntries((Object.keys(ENEMY_MODELS) as EnemyKind[]).map((k) => [k, new Batch(ENEMY_MODELS[k](), this.kit, CAPACITY[k])])) as Record<EnemyKind, Batch>;
    for (const b of Object.values(this.enemies)) this.scene.add(b.mesh);
    for (const kind of KINDS) {
      for (const tier of [1, 2, 3]) {
        const parts = turretParts(kind, tier).map((p) => ({ motion: p.motion, at: p.at, batch: new Batch(p.geometry, this.kit, p.at.length * 360) }));
        for (const p of parts) this.scene.add(p.batch.mesh);
        this.turrets.set(kind + tier, parts);
      }
    }
    this.shells = new Batch(new Kit().add(gem(0.1, 1, 1, 1, 3), { color: 0xff8a2a, glow: 3 }).build(), this.kit, 200, false);
    this.shields = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.4, 3), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: 'varying vec3 vN; varying vec3 vV; varying float vP; varying vec3 vO; void main(){ vec4 p = modelViewMatrix*instanceMatrix*vec4(position,1.); vN = normalize(normalMatrix*normal); vV = normalize(-p.xyz); vP = instanceColor.r; vO = position; gl_Position = projectionMatrix*p; }',
      fragmentShader: 'varying vec3 vN; varying vec3 vV; varying float vP; varying vec3 vO; void main(){ float f = pow(1.-abs(dot(vN,vV)), 2.2); float h = smoothstep(.75,1.,abs(sin(vO.y*26.))*abs(sin(atan(vO.z,vO.x)*6.))); gl_FragColor = vec4(vec3(.15,.5,1.5)*(f*1.5+h*.25+.06)*vP, 1.); }',
    }), 200);
    this.shields.setColorAt(0, new THREE.Color());
    this.shields.frustumCulled = false;
    this.ghost = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({ vertexShader: HOLO.vertex, fragmentShader: HOLO.fragment, uniforms: { color: { value: new THREE.Color() }, time: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.ghost.visible = false;

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.02;
    this.sun.shadow.radius = 2;
    this.scene.add(this.sun, this.sun.target, this.hemi, this.route.group, this.detour.group, this.shells.mesh, this.shields, this.fx.group, this.ghost, this.disc, this.mark, this.reticle);
    this.scene.add(this.rig.camera);
  }

  /** Shows a new game, rebuilding the board only when the map changes. */
  load(game: Game): void {
    const sameMap = this.game?.map.id === game.map.id;
    this.game = game;
    this.fx.clear();
    this.poses.clear();
    if (sameMap) return;
    if (this.board) { this.scene.remove(this.board.group); this.board.dispose(); }
    const t = THEMES[game.map.id], { w, h } = game.grid;
    this.board = new Board(game.map.id, game.grid, this.kit);
    this.scene.add(this.board.group);
    this.sun.color.set(t.sun);
    this.sun.intensity = t.sunPower;
    this.sun.position.set(...t.sunAt).normalize().multiplyScalar(34);
    const c = this.sun.shadow.camera, r = Math.hypot(w, h) / 2 + 1;
    Object.assign(c, { left: -r, right: r, top: r, bottom: -r, near: 8, far: 60 });
    c.updateProjectionMatrix();
    this.hemi.color.set(t.horizon).lerp(new THREE.Color(0xffffff), 0.35);
    this.hemi.groundColor.set(t.low);
    this.hemi.intensity = t.hemi;
    this.scene.fog = new THREE.Fog(t.horizon, ...t.fog);
    this.environment(t.env);
    this.governor.settle();
  }

  /** Reflections come from the map's own sky plus two soft lamps. */
  private environment(power: number): void {
    const s = new THREE.Scene(), sky = this.board!.sky.clone(), lamp = new THREE.Mesh(new THREE.PlaneGeometry(50, 22), new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 5, 5), side: THREE.DoubleSide }));
    lamp.position.set(-30, 50, 20);
    lamp.lookAt(0, 0, 0);
    const back = lamp.clone();
    back.position.set(45, 24, -35);
    back.lookAt(0, 0, 0);
    s.add(sky, lamp, back);
    const g = new THREE.PMREMGenerator(this.renderer);
    this.env?.dispose();
    this.env = g.fromScene(s, 0.03, 0.1, 400);
    g.dispose();
    lamp.geometry.dispose();
    lamp.material.dispose();
    this.scene.environment = this.env.texture;
    this.scene.environmentIntensity = power;
  }

  /** `top` and `bottom` are the shares of the height the HUD covers. */
  resize(w: number, h: number, top: number, bottom: number, jump: boolean): void {
    this.size = { w, h };
    this.rig.camera.aspect = w / h;
    this.rig.camera.updateProjectionMatrix();
    if (this.game) this.rig.frame(this.game.grid.w, this.game.grid.h, top, bottom, jump);
    this.applyLevel();
  }

  private applyLevel(): void {
    const l = LEVELS[this.governor.level]!;
    this.sun.castShadow = l.shadow;
    this.post.bloomOn = l.bloom;
    this.post.resize(this.size.w, this.size.h, Math.min(devicePixelRatio, 2) * l.scale);
  }

  /** Board position and cell under a screen point; the cell is -1 off the board. */
  pick(px: number, py: number): { cell: number; x: number; z: number } {
    const o = this.rig.camera.position, d = new THREE.Vector3((px / this.size.w) * 2 - 1, 1 - (py / this.size.h) * 2, 0.5).unproject(this.rig.camera).sub(o), g = this.game!.grid;
    const at = (y: number): { cell: number; x: number; z: number } => {
      const t = d.y < -1e-4 ? (y - o.y) / d.y : 1e4, x = o.x + d.x * t, z = o.z + d.z * t;
      return { x, z, cell: g.cell(Math.floor(x + g.w / 2), Math.floor(z + g.h / 2)) };
    };
    const high = at(LEDGE_HEIGHT);
    return high.cell >= 0 && g.ledge(high.cell) ? high : at(0);
  }

  project(x: number, y: number, z: number): { x: number; y: number } {
    const v = new THREE.Vector3(x, y, z).project(this.rig.camera);
    return { x: ((v.x + 1) / 2) * this.size.w, y: ((1 - v.y) / 2) * this.size.h };
  }

  /** Draws one frame. `simDt` is game time passed and `lead` the part of a step not simulated yet. */
  frame(dt: number, simDt: number, lead: number, aim: Aim): void {
    const game = this.game!;
    this.time += dt;
    this.fx.begin();
    this.consume(game);
    this.drawTowers(game, simDt);
    this.drawEnemies(game, lead);
    this.drawShells(game, lead, simDt);
    for (const s of game.strikes) {
      const k = 1 - s.left / STRIKE_DELAY;
      this.fx.beam(s.x, 0, s.z, s.x, 40, s.z, STRIKE, 0.3 + k, 0.04 + k * 0.05);
    }
    this.drawAim(game, aim);
    this.ambient(game, dt);
    this.fx.end(Math.min(dt, 0.05) * (simDt > 0 || game.over || !game.towers.length ? 1 : 0.15));
    this.board!.update(dt, game.lives / LIVES);
    this.rig.update(dt);
    this.renderer.info.reset();
    this.post.render(dt);
    this.calls = this.renderer.info.render.calls;
    if (this.governor.tick(dt)) this.applyLevel();
  }

  private height(t: Tower): number { return t.ledge ? LEDGE_HEIGHT : 0; }

  private consume(game: Game): void {
    const fx = this.fx;
    for (const e of game.events) {
      switch (e.type) {
        case 'shot': {
          const p = this.pose(e.tower), y = this.height(e.tower) + MUZZLE.pulse, s = Math.sin(e.tower.aim), c = Math.cos(e.tower.aim), side = (p.seen++ % 2 ? 1 : -1) * 0.095;
          const x = e.tower.x + s * 0.5 + c * side, z = e.tower.z + c * 0.5 - s * side, ty = BODY[e.enemy.kind];
          fx.flash(x, y, z, e.enemy.x, ty, e.enemy.z, this.accents.pulse, 0.032 + e.tower.tier * 0.006, 0.09);
          fx.spark(x, y, z, 0, 0, 0, this.accents.pulse, 2, 0.16, 0.06, 0);
          fx.burst(e.enemy.x, ty, e.enemy.z, 2, 1.6, this.accents.pulse, 1.5, 0.035, 0.25);
          p.recoil = 0.05;
          break;
        }
        case 'arc': {
          const y = this.height(e.tower) + 0.74 + e.tower.tier * 0.07;
          fx.arc([new THREE.Vector3(e.tower.x, y, e.tower.z), ...e.points.map((p) => new THREE.Vector3(p.x, 0.28, p.z))]);
          for (const p of e.points) fx.burst(p.x, 0.28, p.z, 5, 1.8, this.accents.tesla, 2, 0.04, 0.3);
          fx.light(e.points[0]!.x, 0.7, e.points[0]!.z, this.accents.tesla, 14, 0.2);
          this.pose(e.tower).heat = 1;
          break;
        }
        case 'frost': {
          const y = this.height(e.tower) + 0.06;
          fx.ring(e.tower.x, y + 0.02, e.tower.z, 0.3, e.range, this.frost, 0.6, 0.07, 9);
          fx.ring(e.tower.x, y + 0.16, e.tower.z, 0.2, e.range * 0.72, this.frost, 0.4, 0.04);
          for (let i = 0; i < 10; i++) { const a = Math.random() * 6.283; fx.spark(e.tower.x, y + 0.3, e.tower.z, Math.cos(a) * 2.6, 0.5, Math.sin(a) * 2.6, this.frost, 0.9, 0.05, 0.7, 1); }
          this.pose(e.tower).heat = 1;
          break;
        }
        case 'launch': {
          const y = this.height(e.tower) + MUZZLE.mortar, s = Math.sin(e.tower.aim) * 0.22, c = Math.cos(e.tower.aim) * 0.22;
          fx.burst(e.tower.x + s, y, e.tower.z + c, 9, 1.8, this.accents.mortar, 1.8, 0.07, 0.35, 1);
          this.pose(e.tower).recoil = 0.14;
          break;
        }
        case 'blast':
          fx.ring(e.x, 0.07, e.z, 0.15, e.radius * 1.1, this.accents.mortar, 0.45, 0.2);
          fx.burst(e.x, 0.2, e.z, 26, 3.6, this.accents.mortar, 1.9, 0.09, 0.55, 0.9);
          fx.spark(e.x, 0.35, e.z, 0, 0.4, 0, this.accents.mortar, 2.6, e.radius * 0.8, 0.16, 0);
          fx.light(e.x, 0.8, e.z, this.accents.mortar, 26, 0.35);
          this.rig.shake(0.05, 0.15);
          break;
        case 'rail': {
          const y = this.height(e.tower) + MUZZLE.rail, s = Math.sin(e.tower.aim), c = Math.cos(e.tower.aim), x = e.tower.x + s * 0.75, z = e.tower.z + c * 0.75;
          // The beam slopes to body height, then runs level through the line.
          const first = e.hits[0], fx0 = first ? Math.hypot(first.x - e.tower.x, first.z - e.tower.z) : 3, mx = e.tower.x + s * Math.max(0.9, fx0), mz = e.tower.z + c * Math.max(0.9, fx0);
          fx.flash(x, y, z, mx, 0.32, mz, this.accents.rail, 0.1, 0.32);
          fx.flash(mx, 0.32, mz, e.x, 0.32, e.z, this.accents.rail, 0.1, 0.32);
          for (let i = 0; i < 24; i++) { const t = i / 24; fx.spark(x + (e.x - x) * t, 0.34, z + (e.z - z) * t, (Math.random() - 0.5) * 0.7, (Math.random() - 0.3) * 0.7, (Math.random() - 0.5) * 0.7, this.accents.rail, 1.2, 0.045, 0.6, 0); }
          for (const h of e.hits) fx.burst(h.x, BODY[h.kind], h.z, 10, 3, this.accents.rail, 2, 0.06, 0.4);
          fx.light(x, y + 0.2, z, this.accents.rail, 18, 0.22);
          const p = this.pose(e.tower);
          p.recoil = 0.2;
          p.heat = 1;
          break;
        }
        case 'kill': this.death(e.enemy); break;
        case 'leak':
          fx.ring(e.enemy.x, 0.1, e.enemy.z, 0.2, 1.8, LEAK, 0.7, 0.2);
          fx.burst(e.enemy.x, 0.5, e.enemy.z, 24, 3, LEAK, 2, 0.08, 0.6);
          this.rig.shake(e.enemy.kind === 'boss' ? 0.5 : 0.14, 0.35);
          break;
        case 'strikeCalled': fx.ring(e.x, 0.08, e.z, STRIKE_RADIUS * 1.6, STRIKE_RADIUS, STRIKE, STRIKE_DELAY, 0.06, 12); break;
        case 'strike':
          fx.column(e.x, e.z);
          fx.ring(e.x, 0.08, e.z, 0.3, STRIKE_RADIUS * 2.4, STRIKE, 0.9, 0.22);
          fx.ring(e.x, 0.3, e.z, 0.2, STRIKE_RADIUS * 1.5, STRIKE, 0.6, 0.12, 10);
          fx.burst(e.x, 0.3, e.z, 90, 7, STRIKE, 2, 0.1, 0.9, 0.7);
          fx.light(e.x, 2, e.z, STRIKE, 160, 0.9);
          this.rig.shake(0.55, 0.7);
          break;
        case 'built': case 'upgraded': {
          const y = this.height(e.tower) + 0.08, c = this.accents[e.tower.kind];
          fx.ring(e.tower.x, y, e.tower.z, 0.3, e.type === 'built' ? 0.9 : 1.3, c, 0.45, 0.16);
          fx.burst(e.tower.x, y + 0.1, e.tower.z, e.type === 'built' ? 10 : 24, 2, c, 1.4, 0.05, 0.5, 1);
          this.pose(e.tower).age = e.type === 'built' ? 0 : 0.12;
          break;
        }
        case 'sold': fx.debris(e.tower.x, this.height(e.tower) + 0.3, e.tower.z, 9, 1.1); this.poses.delete(e.tower.id); break;
        default: break;
      }
    }
  }

  private death(e: Enemy): void {
    const y = BODY[e.kind], big = e.kind === 'boss' ? 5 : e.kind === 'crawler' ? 1.8 : 1, c = e.kind === 'drone' ? DRONE : e.kind === 'runner' ? RUNNER : e.kind === 'swarm' ? SWARM : FIRE;
    this.fx.burst(e.x, y, e.z, Math.round(10 * big), 2 + big * 0.5, c, 1.8, 0.055 + big * 0.008, 0.45 + big * 0.08);
    this.fx.debris(e.x, y, e.z, Math.round(3 * big), 0.7 + big * 0.18);
    this.fx.ring(e.x, 0.06, e.z, 0.1, 0.45 * big ** 0.8, c, 0.32, 0.2);
    if (e.kind !== 'boss') return;
    for (let i = 0; i < 4; i++) this.fx.burst(e.x + (Math.random() - 0.5), y + Math.random() * 0.5, e.z + (Math.random() - 0.5), 30, 4.5, FIRE, 2.4, 0.13, 0.9);
    this.fx.ring(e.x, 0.1, e.z, 0.3, 3.4, FIRE, 0.8, 0.16);
    this.fx.light(e.x, 1.4, e.z, FIRE, 90, 0.8);
    this.rig.shake(0.35, 0.6);
  }

  private pose(t: Tower): Pose {
    let p = this.poses.get(t.id);
    if (!p) this.poses.set(t.id, (p = { yaw: t.aim, recoil: 0, spin: t.id, heat: 0, age: 0, seen: 0 }));
    return p;
  }

  private drawTowers(game: Game, dt: number): void {
    for (const parts of this.turrets.values()) for (const p of parts) p.batch.begin();
    const k = 1 - Math.exp(-dt * 16);
    for (const t of game.towers) {
      const p = this.pose(t), y = this.height(t);
      p.age += Math.max(dt, game.phase === 'build' ? 1 / 60 : 0);
      p.yaw += Math.atan2(Math.sin(t.aim - p.yaw), Math.cos(t.aim - p.yaw)) * k;
      p.recoil *= Math.exp(-dt * 9);
      p.heat *= Math.exp(-dt * 5);
      p.spin += dt * (t.kind === 'pulse' ? (t.cool > 0 ? 16 : 0) : t.kind === 'laser' ? 1 + (t.target ? laserRamp(t.held) * 4 : 0) : t.kind === 'cryo' ? 0.8 + p.heat * 5 : 1);
      const grow = Math.min(1, p.age / 0.28), s = grow < 1 ? 0.55 + 0.45 * grow + Math.sin(grow * Math.PI) * 0.16 : 1, flash = (1 - grow) * 0.9 + p.heat * 0.16;
      for (const part of this.turrets.get(t.kind + t.tier)!) {
        for (const at of part.at) {
          if (part.motion === 'still') this.m.makeScale(s, s, s);
          else if (part.motion === 'turn') this.m.makeRotationY(p.spin).scale(V.set(s, s, s));
          else {
            this.m.makeRotationY(p.yaw).scale(V.set(s, s, s)).multiply(this.m2.makeTranslation(at[0], at[1], at[2] - p.recoil));
            if (part.motion === 'barrel') this.m.multiply(this.m2.makeRotationZ(p.spin * (at[0] < 0 ? 1 : -1)));
          }
          const e = this.m.elements;
          e[12]! += t.x; e[13]! += y; e[14]! += t.z;
          part.batch.push(this.m, 0, 0, flash, 0);
        }
      }
      if (t.kind === 'laser' && t.target?.alive) this.drawLaser(t, y, dt);
    }
    for (const parts of this.turrets.values()) for (const p of parts) p.batch.end();
  }

  private drawLaser(t: Tower, base: number, dt: number): void {
    const ramp = (laserRamp(t.held) - 1) / 2, e = t.target!, y = base + MUZZLE.laser, s = Math.sin(t.aim), c = Math.cos(t.aim), ty = BODY[e.kind];
    const color = new THREE.Color(1.5, 0.12 + ramp * 0.55, 0.12), flicker = 0.9 + Math.random() * 0.2, x = t.x + s * 0.24, z = t.z + c * 0.24;
    this.fx.beam(x, y, z, e.x, ty, e.z, color, (0.9 + ramp * 1.3) * flicker, (0.045 + ramp * 0.07) * flicker);
    this.fx.spark(e.x, ty, e.z, 0, 0, 0, color, 1.4, 0.16 + ramp * 0.2, 0.05, 0);
    if (dt > 0 && Math.random() < 0.35 + ramp * 0.5) this.fx.burst(e.x, ty, e.z, 2, 2.4, color, 1.8, 0.04, 0.4, 0.8);
  }

  private drawEnemies(game: Game, lead: number): void {
    for (const b of Object.values(this.enemies)) b.begin();
    this.shields.count = 0;
    for (const e of game.enemies) {
      const move = speedOf(e) * lead, x = e.x + e.hx * move, z = e.z + e.hz * move, drone = e.kind === 'drone';
      const walk = -e.remaining * GAIT[e.kind], y = drone ? Math.sin(e.age * 3 + e.id) * 0.04 : 0, s = Math.min(1, 0.3 + e.age * 2.5) * SIZE[e.kind];
      this.m.makeRotationY(Math.atan2(e.hx, e.hz)).scale(V.set(s, s, s)).setPosition(x, y, z);
      this.enemies[e.kind].push(this.m, walk, clamp(e.slow * 2.2, 0, 1), e.calm < 0.07 ? 0.22 : 0, e.sprinting ? 1 : 0);
      if (e.sprinting && Math.random() < 0.5) this.fx.spark(x, 0.3, z, 0, 0.1, 0, RUNNER, 0.8, 0.13, 0.3, 0);
      if (e.slow > 0 && Math.random() < 0.05) this.fx.spark(x, 0.35, z, 0, 0.35, 0, this.accents.cryo, 0.8, 0.04, 0.6, 0);
      const shield = e.maxShield ? e.shield / e.maxShield : 0;
      if (shield > 0.01 && this.shields.count < 200) {
        const i = this.shields.count++;
        this.shields.setMatrixAt(i, this.m.makeTranslation(x, BODY.drone + y, z).scale(V.setScalar(SIZE.drone)));
        this.shields.setColorAt(i, C.setScalar(0.25 + shield * 0.6 + (e.calm < 0.08 ? 1 : 0)));
      }
      if (e.hp < e.maxHp || shield < 1 && e.maxShield) {
        const w = e.kind === 'boss' ? 1.2 : e.kind === 'crawler' ? 0.55 : 0.38;
        this.fx.bars.push(x, e.kind === 'boss' ? 1.65 : drone ? 1.22 : e.kind === 'swarm' ? 0.6 : 0.88, z, Math.max(0, e.hp / e.maxHp), shield, w);
      }
    }
    for (const b of Object.values(this.enemies)) b.end();
    this.shields.visible = this.shields.count > 0;
    this.shields.instanceMatrix.needsUpdate = true;
    this.shields.instanceColor!.needsUpdate = true;
  }

  private drawShells(game: Game, lead: number, dt: number): void {
    this.shells.begin();
    for (const s of game.shells) {
      const k = Math.min(1, (s.age + lead) / s.time), far = Math.hypot(s.x1 - s.x0, s.z1 - s.z0), x = s.x0 + (s.x1 - s.x0) * k, z = s.z0 + (s.z1 - s.z0) * k, y = s.y0 * (1 - k) + 4 * k * (1 - k) * (1.3 + far * 0.32);
      this.shells.push(this.m.makeTranslation(x, y, z));
      if (dt > 0) for (let i = 0; i < 2; i++) this.fx.spark(x, y, z, (Math.random() - 0.5) * 0.3, 0, (Math.random() - 0.5) * 0.3, this.accents.mortar, 1.3, 0.11, 0.32, 1);
    }
    this.shells.end();
  }

  private drawAim(game: Game, aim: Aim): void {
    const g = game.grid, blocked = aim.kind !== null && aim.cell >= 0 && !aim.ok, seals = blocked && g.buildable(aim.cell) && !g.tower[aim.cell];
    const changed = aim.ok && aim.routes !== null && !aim.routes.every((r, i) => r.length === game.routes[i]!.length && r.every((c, k) => c === game.routes[i]![k]));
    this.route.show(g, game.routes);
    this.route.color = seals ? BLOCKED : ROUTE;
    this.route.power = seals ? 2.2 + Math.sin(this.time * 12) * 0.7 : changed ? 0.3 : 1.15;
    this.route.tick(this.time);
    this.detour.group.visible = changed;
    if (changed) { this.detour.show(g, aim.routes!); this.detour.power = 1.7; this.detour.tick(this.time); }

    const shown = aim.kind !== null && aim.cell >= 0;
    this.ghost.visible = this.mark.visible = shown;
    if (shown) {
      const x = g.x(aim.cell), z = g.z(aim.cell), y = g.ledge(aim.cell) ? LEDGE_HEIGHT : 0, color = aim.ok ? 0x35ffb0 : BLOCKED;
      this.ghost.geometry = this.ghostOf(aim.kind!);
      this.ghost.position.set(x, y + 0.01, z);
      this.mark.position.set(x, y + 0.06, z);
      for (const o of [this.ghost, this.mark]) { (o.material.uniforms.color!.value as THREE.Color).set(color); o.material.uniforms.time!.value = this.time; }
      this.mark.material.uniforms.bad!.value = aim.ok ? 0 : 1;
      this.range(x, y, z, TURRETS[aim.kind!].tiers[0].range * (y ? LEDGE_RANGE : 1), aim.kind === 'mortar' ? 1.5 : 0, aim.ok ? 0xbff5e0 : BLOCKED);
    } else if (aim.selected) {
      const t = aim.selected;
      this.range(t.x, this.height(t), t.z, game.rangeOf(t), t.kind === 'mortar' ? 1.5 : 0, ACCENT[t.kind]);
    } else this.disc.visible = false;

    this.reticle.visible = aim.strike !== null;
    if (aim.strike) {
      this.reticle.position.set(aim.strike.x, 0.09, aim.strike.z);
      this.reticle.scale.setScalar(STRIKE_RADIUS * 2);
      this.reticle.material.uniforms.time!.value = this.time * 3;
    }
  }

  private range(x: number, y: number, z: number, r: number, inner: number, color: number): void {
    const u = this.disc.material.uniforms;
    this.disc.visible = true;
    this.disc.position.set(x, y + 0.075, z);
    this.disc.scale.setScalar(r * 2);
    (u.color!.value as THREE.Color).set(color);
    u.radius!.value = r;
    u.inner!.value = inner / r;
    u.time!.value = this.time;
  }

  private ghostOf(kind: TurretKind): THREE.BufferGeometry {
    let g = this.ghosts.get(kind);
    if (!g) this.ghosts.set(kind, (g = mergeGeometries(turretParts(kind, 1).flatMap((p) => p.at.map((at) => p.geometry.clone().translate(...at))))));
    return g;
  }

  /** Embers over lava, dust in the canyon. */
  private ambient(game: Game, dt: number): void {
    if (game.map.id === 'citadel') return;
    const lava = game.map.id === 'magma', w = game.grid.w + 8, h = game.grid.h + 6;
    for (this.embers += dt * (lava ? 26 : 9); this.embers > 1; this.embers--) {
      const x = (Math.random() - 0.5) * w, z = (Math.random() - 0.5) * h, c = game.grid.cell(Math.floor(x + game.grid.w / 2), Math.floor(z + game.grid.h / 2));
      if (lava && (c < 0 || game.grid.base[c] === 0)) this.fx.spark(x, -0.5, z, (Math.random() - 0.5) * 0.4, 0.9, (Math.random() - 0.5) * 0.4, this.accents.mortar, 0.9, 0.035, 3, -0.35);
      else if (!lava) this.fx.spark(x, 0.3 + Math.random() * 2, z, 0.5, 0.05, 0.1, DUST, 0.25, 0.03, 4, 0);
    }
  }
}

const V = new THREE.Vector3(), C = new THREE.Color();
const STRIKE = new THREE.Color(0.35, 1, 1.5), LEAK = hot(0xff2a1c), FIRE = hot(0xff7a2a), DRONE = hot(0x4a9dff), RUNNER = hot(0xa85cff), SWARM = hot(0xff3f8e), DUST = new THREE.Color(1, 0.75, 0.5);
