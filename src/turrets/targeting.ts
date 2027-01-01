import type { Enemy } from '../enemies/enemy';
import type { Mode } from './specs';

/** Lower is preferred. */
function score(mode: Mode, e: Enemy, d2: number): number {
  switch (mode) {
    case 'first': return e.remaining;
    case 'strong': return -(e.hp + e.shield);
    case 'weak': return e.hp + e.shield;
    case 'close': return d2;
  }
}

/** The living enemy between `min` and `range` of (x, z) that the mode prefers; ties go to the one nearest the core. */
export function pickTarget(mode: Mode, x: number, z: number, range: number, enemies: readonly Enemy[], min = 0): Enemy | null {
  let best: Enemy | null = null, bestScore = Infinity;
  for (const e of enemies) {
    if (!e.alive) continue;
    const d2 = (e.x - x) ** 2 + (e.z - z) ** 2;
    if (d2 > range * range || d2 < min * min) continue;
    const s = score(mode, e, d2);
    if (s < bestScore || (s === bestScore && best && e.remaining < best.remaining)) { best = e; bestScore = s; }
  }
  return best;
}

/** `first`, then up to `count - 1` more, each the nearest unhit enemy within `jump` of the one before. */
export function chainFrom(first: Enemy, enemies: readonly Enemy[], count: number, jump: number): Enemy[] {
  const hit = [first];
  while (hit.length < count) {
    const last = hit[hit.length - 1]!;
    let best: Enemy | null = null, bestD = jump * jump;
    for (const e of enemies) {
      if (!e.alive || hit.includes(e)) continue;
      const d = (e.x - last.x) ** 2 + (e.z - last.z) ** 2;
      if (d <= bestD) { best = e; bestD = d; }
    }
    if (!best) break;
    hit.push(best);
  }
  return hit;
}

/** Everything within `width` of the segment that starts at (x, z) and runs `length` along the unit vector (dx, dz). */
export function onLine(x: number, z: number, dx: number, dz: number, length: number, width: number, enemies: readonly Enemy[]): Enemy[] {
  return enemies.filter((e) => {
    if (!e.alive) return false;
    const rx = e.x - x, rz = e.z - z, along = rx * dx + rz * dz;
    return along >= 0 && along <= length && Math.abs(rx * dz - rz * dx) <= width + e.spec.radius * 0.5;
  });
}
