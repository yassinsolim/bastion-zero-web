import { mulberry } from '../core/math';
import { ahead, chill, type Enemy, hurt, makeEnemy, stepEnemy } from '../enemies/enemy';
import { CHILL_TIME, type EnemyKind } from '../enemies/specs';
import { CAMPAIGN, composeWave, waveHealth, waveSize } from '../enemies/waves';
import type { MapDef } from '../maps/maps';
import { makeGrid } from '../maps/maps';
import { type Field, flowField, trace } from '../pathing/flow';
import type { Grid } from '../pathing/grid';
import { checkPlacement, type Placement, type Refusal } from '../pathing/placement';
import {
  CHAIN_FALLOFF, CHAIN_JUMP, KINDS, laserRamp, LEDGE_RANGE, type Mode, MORTAR_MIN_RANGE, RAIL_WIDTH, sellValue, SHATTER, type TierSpec, type TurretKind, TURRETS,
} from '../turrets/specs';
import { chainFrom, onLine, pickTarget } from '../turrets/targeting';

export const STEP = 1 / 60;
export const LIVES = 20;
export const STRIKE_COOLDOWN = 45;
/** Seconds between calling a strike and the beam landing. */
export const STRIKE_DELAY = 0.7;
export const STRIKE_RADIUS = 2.1;
/** Seconds from the last spawn of a wave to the next wave. */
export const INTERVAL = 22;
/** Credits per second skipped by sending a wave early. */
export const EARLY_RATE = 2;
const SHELL_TIME = 0.95;

export interface Tower {
  id: number;
  kind: TurretKind;
  cell: number;
  x: number;
  z: number;
  ledge: boolean;
  tier: 1 | 2 | 3;
  mode: Mode;
  spent: number;
  cool: number;
  /** Heading of the last target, as atan2(dx, dz). */
  aim: number;
  /** Laser: who it is burning and for how long. */
  target: Enemy | null;
  held: number;
  kills: number;
  damage: number;
}

export interface Shell { x0: number; z0: number; y0: number; x1: number; z1: number; age: number; time: number; damage: number; splash: number; tower: Tower }
export interface Strike { x: number; z: number; left: number }

type Point = { x: number; z: number };
export type GameEvent =
  | { type: 'shot'; tower: Tower; enemy: Enemy }
  | { type: 'arc'; tower: Tower; points: Point[] }
  | { type: 'frost'; tower: Tower; range: number }
  | { type: 'launch'; tower: Tower }
  | { type: 'blast'; x: number; z: number; radius: number }
  | { type: 'rail'; tower: Tower; x: number; z: number; hits: Enemy[] }
  | { type: 'kill'; enemy: Enemy; reward: number }
  | { type: 'leak'; enemy: Enemy }
  | { type: 'strikeCalled'; x: number; z: number }
  | { type: 'strike'; x: number; z: number; kills: number }
  | { type: 'built' | 'upgraded' | 'sold'; tower: Tower }
  | { type: 'wave'; n: number; bonus: number }
  | { type: 'cleared'; n: number; bonus: number }
  | { type: 'won' }
  | { type: 'lost' };

interface Spawn { kind: EnemyKind; at: number; portal: number }
interface Live { n: number; clock: number; queue: Spawn[]; alive: number; total: number; done: number }

export type Phase = 'build' | 'play' | 'won' | 'lost';
export type Refused = Refusal | 'credits';

export class Game {
  readonly grid: Grid;
  field: Field;
  /** One route per portal, as cells from portal to core. */
  routes: number[][] = [];
  towers: Tower[] = [];
  enemies: Enemy[] = [];
  shells: Shell[] = [];
  strikes: Strike[] = [];
  waves: Live[] = [];
  /** Emptied by whoever draws and plays them. */
  events: GameEvent[] = [];
  phase: Phase = 'build';
  endless = false;
  wave = 0;
  /** Seconds until the next wave comes by itself; null while the current one is still arriving. */
  countdown: number | null = null;
  credits: number;
  lives = LIVES;
  score = 0;
  kills = 0;
  time = 0;
  strikeCool = 0;
  dealt: Record<TurretKind | 'strike', number> = { pulse: 0, tesla: 0, laser: 0, cryo: 0, mortar: 0, rail: 0, strike: 0 };
  /** Damage per second of each weapon, averaged over the last few seconds. */
  dps: Record<TurretKind | 'strike', number> = { ...this.dealt };
  private recent = { ...this.dealt };
  private recentTime = 0;
  private nextId = 1;
  private readonly random: () => number;

  constructor(readonly map: MapDef, seed = 1) {
    this.grid = makeGrid(map);
    this.credits = map.credits;
    this.random = mulberry(seed);
    this.field = flowField(this.grid);
    this.reroute();
  }

  get over(): boolean { return this.phase === 'won' || this.phase === 'lost'; }

  // --- Orders -----------------------------------------------------------------------------

  check(cell: number): Placement { return checkPlacement(this.grid, cell, this.enemies, this.field); }

  /** Builds a turret, or says why not. A refusal changes nothing. */
  build(kind: TurretKind, cell: number): Tower | Refused {
    const placement = this.check(cell), cost = TURRETS[kind].tiers[0].cost;
    if (!placement.ok) return placement.reason;
    if (this.over || cost > this.credits) return 'credits';
    this.credits -= cost;
    this.grid.tower[cell] = 1;
    this.field = placement.field;
    this.reroute();
    const tower: Tower = {
      id: this.nextId++, kind, cell, x: this.grid.x(cell), z: this.grid.z(cell), ledge: this.grid.ledge(cell), tier: 1,
      mode: kind === 'laser' || kind === 'rail' ? 'strong' : 'first', spent: cost, cool: 0.25, aim: 0, target: null, held: 0, kills: 0, damage: 0,
    };
    this.towers.push(tower);
    this.events.push({ type: 'built', tower });
    return tower;
  }

  upgradeCost(t: Tower): number | null { return t.tier === 3 ? null : TURRETS[t.kind].tiers[t.tier]!.cost; }

  upgrade(t: Tower): boolean {
    const cost = this.upgradeCost(t);
    if (cost === null || cost > this.credits || this.over) return false;
    this.credits -= cost;
    t.spent += cost;
    t.tier++;
    this.events.push({ type: 'upgraded', tower: t });
    return true;
  }

  sell(t: Tower): number {
    const i = this.towers.indexOf(t);
    if (i < 0 || this.over) return 0;
    this.towers.splice(i, 1);
    this.grid.tower[t.cell] = 0;
    if (!t.ledge) { this.field = flowField(this.grid); this.reroute(); }
    const back = sellValue(t.spent);
    this.credits += back;
    this.events.push({ type: 'sold', tower: t });
    return back;
  }

  setMode(t: Tower, mode: Mode): void { t.mode = mode; t.target = null; t.held = 0; }

  /** Credits for calling the next wave now. */
  get earlyBonus(): number { return this.countdown === null ? 0 : Math.ceil(this.countdown) * EARLY_RATE; }
  /** A wave can be called once the one before has fully arrived. */
  get canSend(): boolean { return this.phase === 'build' || (this.phase === 'play' && this.countdown !== null); }

  sendWave(): boolean {
    if (!this.canSend) return false;
    const bonus = this.earlyBonus;
    this.credits += bonus;
    this.score += bonus * 5;
    this.startWave(bonus);
    return true;
  }

  callStrike(x: number, z: number): boolean {
    if (this.strikeCool > 0 || this.phase !== 'play') return false;
    this.strikeCool = STRIKE_COOLDOWN;
    this.strikes.push({ x, z, left: STRIKE_DELAY });
    this.events.push({ type: 'strikeCalled', x, z });
    return true;
  }

  continueEndless(): void {
    if (this.phase !== 'won') return;
    this.endless = true;
    this.phase = 'play';
    this.countdown = INTERVAL;
  }

  // --- Numbers for the HUD ----------------------------------------------------------------

  tierOf(t: Tower): TierSpec { return TURRETS[t.kind].tiers[t.tier - 1]!; }
  rangeOf(t: Tower): number { return this.tierOf(t).range * (t.ledge ? LEDGE_RANGE : 1); }
  /** Share of the enemies in the waves now on the board that are gone. */
  get progress(): number {
    let total = 0, done = 0;
    for (const w of this.waves) { total += w.total; done += w.done; }
    return total ? done / total : 0;
  }

  // --- Simulation -------------------------------------------------------------------------

  /** Advances one fixed step of STEP seconds. */
  step(): void {
    if (this.phase === 'lost') return;
    const dt = STEP;
    this.time += dt;
    this.strikeCool = Math.max(0, this.strikeCool - dt);
    this.spawn(dt);
    for (const e of this.enemies) if (stepEnemy(e, this.grid, this.field, dt)) this.leak(e);
    for (const t of this.towers) this.fire(t, dt);
    this.fly(dt);
    this.fall(dt);
    this.enemies = this.enemies.filter((e) => e.alive);
    this.settle();
    this.recentTime += dt;
    if (this.recentTime >= 0.5) {
      for (const k of [...KINDS, 'strike'] as const) { this.dps[k] += (this.recent[k] / this.recentTime - this.dps[k]) * 0.25; this.recent[k] = 0; }
      this.recentTime = 0;
    }
  }

  private reroute(): void { this.routes = this.grid.portals.map((p) => trace(this.field, p)); }

  private startWave(bonus: number): void {
    const n = ++this.wave, queue: Spawn[] = [];
    for (const g of composeWave(n)) for (let i = 0; i < g.count; i++) queue.push({ kind: g.kind, at: g.at + i * g.gap, portal: this.grid.portals[(i + n) % this.grid.portals.length]! });
    queue.sort((a, b) => a.at - b.at);
    this.waves.push({ n, clock: 0, queue, alive: 0, total: waveSize(n), done: 0 });
    this.phase = 'play';
    this.countdown = null;
    this.events.push({ type: 'wave', n, bonus });
  }

  private spawn(dt: number): void {
    for (const w of this.waves) {
      if (!w.queue.length) continue;
      w.clock += dt;
      while (w.queue.length && w.queue[0]!.at <= w.clock) {
        const s = w.queue.shift()!;
        const lane = s.kind === 'boss' ? 0 : (this.random() - 0.5) * 0.5;
        this.enemies.push(makeEnemy(this.nextId++, s.kind, w.n, waveHealth(w.n), this.grid, this.field, s.portal, lane));
        w.alive++;
      }
      if (!w.queue.length && w.n === this.wave && (this.endless || w.n < CAMPAIGN)) this.countdown = INTERVAL;
    }
    if (this.countdown !== null) {
      this.countdown -= dt;
      if (this.countdown <= 0) { this.countdown = 0; this.startWave(0); }
    }
  }

  private gone(e: Enemy): void {
    e.alive = false;
    const w = this.waves.find((v) => v.n === e.wave)!;
    w.alive--;
    w.done++;
  }

  private leak(e: Enemy): void {
    this.gone(e);
    this.lives = Math.max(0, this.lives - e.spec.toll);
    this.events.push({ type: 'leak', enemy: e });
    if (!this.lives && this.phase === 'play') { this.phase = 'lost'; this.events.push({ type: 'lost' }); }
  }

  private settle(): void {
    for (const w of this.waves) {
      if (w.queue.length || w.alive) continue;
      const bonus = 20 + w.n * 4;
      this.credits += bonus;
      this.score += 100 * w.n;
      this.events.push({ type: 'cleared', n: w.n, bonus });
    }
    this.waves = this.waves.filter((w) => w.queue.length || w.alive);
    if (!this.waves.length && this.phase === 'play' && this.wave === CAMPAIGN && !this.endless) {
      this.phase = 'won';
      this.score += this.lives * 500;
      this.events.push({ type: 'won' });
    }
  }

  private hit(e: Enemy, amount: number, t: Tower | null, pierce: number, vsShield: number): void {
    if (!e.alive) return;
    const lost = hurt(e, amount, pierce, vsShield), by = t?.kind ?? 'strike';
    this.dealt[by] += lost;
    this.recent[by] += lost;
    if (t) t.damage += lost;
    if (e.hp > 0) return;
    this.gone(e);
    this.kills++;
    if (t) t.kills++;
    this.credits += e.spec.reward;
    this.score += e.spec.reward * 10;
    this.events.push({ type: 'kill', enemy: e, reward: e.spec.reward });
  }

  private fire(t: Tower, dt: number): void {
    const spec = TURRETS[t.kind], tier = this.tierOf(t), range = this.rangeOf(t);
    if (t.kind === 'laser') {
      const held = t.target;
      if (!held?.alive || (held.x - t.x) ** 2 + (held.z - t.z) ** 2 > range * range) {
        t.target = pickTarget(t.mode, t.x, t.z, range, this.enemies);
        t.held = 0;
      }
      if (!t.target) return;
      t.aim = Math.atan2(t.target.x - t.x, t.target.z - t.z);
      this.hit(t.target, tier.damage * laserRamp(t.held) * dt, t, spec.pierce, spec.vsShield);
      t.held += dt;
      return;
    }
    t.cool -= dt;
    if (t.cool > 0) return;
    const target = pickTarget(t.mode, t.x, t.z, range, this.enemies, t.kind === 'mortar' ? MORTAR_MIN_RANGE : 0);
    if (!target) { t.cool = 0; return; }
    t.cool += 1 / tier.rate;
    t.aim = Math.atan2(target.x - t.x, target.z - t.z);
    const shatter = (e: Enemy): number => (e.slow > 0 ? SHATTER : 1);
    switch (t.kind) {
      case 'pulse':
        this.events.push({ type: 'shot', tower: t, enemy: target });
        this.hit(target, tier.damage, t, spec.pierce, spec.vsShield);
        break;
      case 'tesla': {
        const chain = chainFrom(target, this.enemies, tier.chain!, CHAIN_JUMP);
        this.events.push({ type: 'arc', tower: t, points: chain.map((e) => ({ x: e.x, z: e.z })) });
        chain.forEach((e, i) => this.hit(e, tier.damage * CHAIN_FALLOFF ** i, t, spec.pierce, spec.vsShield));
        break;
      }
      case 'cryo':
        this.events.push({ type: 'frost', tower: t, range });
        for (const e of this.enemies) {
          if (!e.alive || (e.x - t.x) ** 2 + (e.z - t.z) ** 2 > range * range) continue;
          chill(e, t.id, tier.slow!, CHILL_TIME);
          this.hit(e, tier.damage, t, spec.pierce, spec.vsShield);
        }
        break;
      case 'mortar': {
        const p = ahead(target, this.grid, this.field, SHELL_TIME);
        this.shells.push({ x0: t.x, z0: t.z, y0: t.ledge ? 1.3 : 0.75, x1: p.x, z1: p.z, age: 0, time: SHELL_TIME, damage: tier.damage, splash: tier.splash!, tower: t });
        this.events.push({ type: 'launch', tower: t });
        break;
      }
      case 'rail': {
        const dx = Math.sin(t.aim), dz = Math.cos(t.aim), hits = onLine(t.x, t.z, dx, dz, range, RAIL_WIDTH, this.enemies);
        this.events.push({ type: 'rail', tower: t, x: t.x + dx * range, z: t.z + dz * range, hits });
        for (const e of hits) this.hit(e, tier.damage * shatter(e), t, spec.pierce, spec.vsShield);
        break;
      }
    }
  }

  private fly(dt: number): void {
    if (!this.shells.length) return;
    const { pierce, vsShield } = TURRETS.mortar;
    for (const s of this.shells) {
      s.age += dt;
      if (s.age < s.time) continue;
      this.events.push({ type: 'blast', x: s.x1, z: s.z1, radius: s.splash });
      for (const e of this.enemies) {
        const d = Math.hypot(e.x - s.x1, e.z - s.z1) - e.spec.radius * 0.5;
        // Full damage in the middle, half at the edge.
        if (d <= s.splash) this.hit(e, s.damage * (1 - 0.5 * Math.max(0, d / s.splash)) * (e.slow > 0 ? SHATTER : 1), s.tower, pierce, vsShield);
      }
    }
    this.shells = this.shells.filter((s) => s.age < s.time);
  }

  private fall(dt: number): void {
    if (!this.strikes.length) return;
    for (const s of this.strikes) {
      s.left -= dt;
      if (s.left > 0) continue;
      const before = this.kills;
      for (const e of this.enemies) {
        if (Math.hypot(e.x - s.x, e.z - s.z) <= STRIKE_RADIUS + e.spec.radius * 0.5) this.hit(e, strikeDamage(this.wave), null, 1, 1);
      }
      this.events.push({ type: 'strike', x: s.x, z: s.z, kills: this.kills - before });
    }
    this.strikes = this.strikes.filter((s) => s.left > 0);
  }
}

/** Grows with enemy health, so a strike wipes a pack in any wave and dents a Juggernaut. */
export const strikeDamage = (wave: number): number => 300 * waveHealth(Math.max(1, wave));
