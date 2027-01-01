import type { Field } from '../pathing/flow';
import type { Grid } from '../pathing/grid';
import {
  BOSS_CHILL, CHILL_CAP, CHILL_STACK, type EnemyKind, ENEMIES, type EnemySpec, SHIELD_DELAY, SHIELD_REGEN, SPRINT_BOOST, SPRINT_EVERY, SPRINT_TIME,
} from './specs';

interface Chill { source: number; slow: number; left: number }

export interface Enemy {
  id: number;
  kind: EnemyKind;
  spec: EnemySpec;
  wave: number;
  hp: number;
  maxHp: number;
  shield: number;
  maxShield: number;
  /** Seconds since it was last damaged. */
  calm: number;
  /** It is `along` of the `span` units between two neighbouring cells. */
  from: number;
  next: number;
  along: number;
  span: number;
  x: number;
  z: number;
  /** Smoothed unit heading. */
  hx: number;
  hz: number;
  /** Sideways offset, so a pack does not walk in single file. */
  lane: number;
  age: number;
  sprinting: boolean;
  chills: Chill[];
  /** Share of speed lost to cold right now. */
  slow: number;
  /** Cells left to the core. */
  remaining: number;
  alive: boolean;
}

export function makeEnemy(id: number, kind: EnemyKind, wave: number, health: number, g: Grid, f: Field, cell: number, lane: number): Enemy {
  const spec = ENEMIES[kind], hp = spec.hp * health;
  const e: Enemy = {
    id, kind, spec, wave, hp, maxHp: hp, shield: hp * spec.shield, maxShield: hp * spec.shield, calm: 99,
    from: cell, next: cell, along: 0, span: 0, x: 0, z: 0, hx: 0, hz: 0, lane, age: 0, sprinting: false,
    chills: [], slow: 0, remaining: 0, alive: true,
  };
  enter(e, g, f);
  const dx = g.x(e.next) - g.x(cell), dz = g.z(e.next) - g.z(cell), d = Math.hypot(dx, dz) || 1;
  e.hx = dx / d;
  e.hz = dz / d;
  locate(e, g, f);
  return e;
}

/** Aims for the cell after `next`. */
function enter(e: Enemy, g: Grid, f: Field): void {
  e.from = e.next;
  e.next = f.next[e.from]!;
  e.span = g.col(e.from) !== g.col(e.next) && g.row(e.from) !== g.row(e.next) ? Math.SQRT2 : 1;
}

function locate(e: Enemy, g: Grid, f: Field): void {
  const t = e.along / e.span, ax = g.x(e.from), az = g.z(e.from);
  e.x = ax + (g.x(e.next) - ax) * t - e.hz * e.lane;
  e.z = az + (g.z(e.next) - az) * t + e.hx * e.lane;
  e.remaining = f.dist[e.next]! / 10 + e.span - e.along;
}

export const speedOf = (e: Enemy): number => e.spec.speed * (1 - e.slow) * (e.sprinting ? SPRINT_BOOST : 1);

/** Moves one enemy. Returns true when it has reached the core. */
export function stepEnemy(e: Enemy, g: Grid, f: Field, dt: number): boolean {
  e.age += dt;
  e.calm += dt;
  if (e.maxShield && e.calm > SHIELD_DELAY) e.shield = Math.min(e.maxShield, e.shield + e.maxShield * SHIELD_REGEN * dt);
  if (e.kind === 'runner') e.sprinting = (e.age + e.id * 0.37) % SPRINT_EVERY > SPRINT_EVERY - SPRINT_TIME;
  if (e.chills.length) {
    for (const c of e.chills) c.left -= dt;
    e.chills = e.chills.filter((c) => c.left > 0);
    e.slow = totalSlow(e);
  }
  const move = speedOf(e) * dt;
  e.along += move;
  while (e.along >= e.span) {
    if (e.next === g.core) return true;
    e.along -= e.span;
    enter(e, g, f);
  }
  // Turn over about half a cell, which rounds the corners of the route.
  const dx = (g.x(e.next) - g.x(e.from)) / e.span, dz = (g.z(e.next) - g.z(e.from)) / e.span, k = Math.min(1, move * 5);
  e.hx += (dx - e.hx) * k;
  e.hz += (dz - e.hz) * k;
  const d = Math.hypot(e.hx, e.hz);
  if (d > 1e-3) { e.hx /= d; e.hz /= d; } else { e.hx = dx; e.hz = dz; }
  locate(e, g, f);
  return false;
}

function totalSlow(e: Enemy): number {
  let most = 0;
  for (const c of e.chills) most = Math.max(most, c.slow);
  const slow = e.chills.length ? Math.min(CHILL_CAP, most + CHILL_STACK * (e.chills.length - 1)) : 0;
  return e.kind === 'boss' ? slow * BOSS_CHILL : slow;
}

/** The same emitter only renews its own chill; different emitters stack. */
export function chill(e: Enemy, source: number, slow: number, time: number): void {
  const old = e.chills.find((c) => c.source === source);
  if (old) { old.slow = slow; old.left = time; } else e.chills.push({ source, slow, left: time });
  e.slow = totalSlow(e);
}

/** Takes damage off the shield, then the hull. Returns how much was really lost. */
export function hurt(e: Enemy, amount: number, pierce: number, vsShield: number): number {
  e.calm = 0;
  let left = amount, lost = 0;
  if (e.shield > 0) {
    const taken = Math.min(e.shield, left * vsShield);
    e.shield -= taken;
    lost += taken;
    left -= taken / vsShield;
  }
  const hull = Math.min(e.hp, left * (1 - e.spec.armor * (1 - pierce)));
  e.hp -= hull;
  return lost + hull;
}

/** Where the enemy will be in `time` seconds if nothing changes. */
export function ahead(e: Enemy, g: Grid, f: Field, time: number): { x: number; z: number } {
  let from = e.from, next = e.next, span = e.span, along = e.along + e.spec.speed * (1 - e.slow) * time;
  while (along >= span && next !== g.core) {
    along -= span;
    from = next;
    next = f.next[from]!;
    span = g.col(from) !== g.col(next) && g.row(from) !== g.row(next) ? Math.SQRT2 : 1;
  }
  const t = Math.min(1, along / span);
  return { x: g.x(from) + (g.x(next) - g.x(from)) * t, z: g.z(from) + (g.z(next) - g.z(from)) * t };
}
