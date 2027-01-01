import { describe, expect, test } from 'vitest';
import { chill, type Enemy, hurt, makeEnemy, speedOf, stepEnemy } from '../enemies/enemy';
import { type EnemyKind, ENEMIES, SHIELD_DELAY } from '../enemies/specs';
import { MAPS, type MapDef } from '../maps/maps';
import { Game, STEP, STRIKE_COOLDOWN, STRIKE_DELAY, strikeDamage, type Tower } from '../sim/game';
import { LASER_RAMP_TIME, laserRamp, type Mode, SHATTER, type TurretKind, TURRETS } from '../turrets/specs';
import { chainFrom, onLine, pickTarget } from '../turrets/targeting';

const FIELD: MapDef = { id: 'canyon', name: 'Range', brief: '', credits: 100000, rows: ['...........', '...........', '...........', 'P.........C', '...........', '...........', '...........'] };

/** A game with enemies standing still where the test wants them. */
function range(): { game: Game; put: (kind: EnemyKind, col: number, row: number, hp?: number) => Enemy; run: (seconds: number) => void } {
  const game = new Game(FIELD);
  game.sendWave();
  game.waves[0]!.queue.length = 0;
  game.waves[0]!.alive = 1e6;
  game.countdown = null;
  let id = 1000;
  return {
    game,
    put(kind, col, row, hp) {
      const e = makeEnemy(id++, kind, 1, 1, game.grid, game.field, game.grid.cell(col, row), 0);
      e.spec = { ...e.spec, speed: 0 };
      if (hp !== undefined) { e.hp = hp; e.maxHp = hp; }
      game.enemies.push(e);
      return e;
    },
    run(seconds) { for (let i = 0; i < Math.round(seconds / STEP); i++) game.step(); },
  };
}
const place = (game: Game, kind: TurretKind, col: number, row: number, tier = 1): Tower => {
  const t = game.build(kind, game.grid.cell(col, row));
  if (typeof t === 'string') throw new Error(t);
  while (t.tier < tier) game.upgrade(t);
  return t;
};

describe('targeting', () => {
  const { put } = range();
  const nearCore = put('swarm', 7, 3, 50), strong = put('boss', 4, 1, 900), close = put('swarm', 5, 4, 60), weak = put('swarm', 3, 3, 5);
  const all = [weak, close, strong, nearCore];
  const pick = (mode: Mode, r = 9) => pickTarget(mode, close.x, close.z + 0.5, r, all);

  test('each mode picks its own enemy', () => {
    expect(pick('first')).toBe(nearCore);
    expect(pick('strong')).toBe(strong);
    expect(pick('close')).toBe(close);
    expect(pick('weak')).toBe(weak);
  });
  test('range, minimum range and death are respected', () => {
    expect(pick('first', 0.6)).toBe(close);
    expect(pick('first', 0.1)).toBeNull();
    expect(pickTarget('close', close.x, close.z, 9, all, 0.5)).not.toBe(close);
    expect(pickTarget('weak', 0, 0, 20, [{ ...weak, alive: false }, close])).toBe(close);
  });
  test('shields count towards strength', () => {
    const drone = put('drone', 5, 3), plain = put('swarm', 5, 3, drone.hp + 1);
    expect(pickTarget('strong', drone.x, drone.z, 3, [plain, drone])).toBe(drone);
  });
});

describe('turrets', () => {
  test('Autocannon hits at its rate, and armor turns shots away', () => {
    const { game, put, run } = range(), t = place(game, 'pulse', 5, 2), e = put('crawler', 5, 3, 1e5);
    run(4);
    const shots = Math.round((1e5 - e.hp) / (6 * (1 - ENEMIES.crawler.armor)));
    expect(shots).toBeGreaterThanOrEqual(11);
    expect(shots).toBeLessThanOrEqual(12);
    expect(t.damage).toBeCloseTo(1e5 - e.hp, 3);
  });

  test.each([[1, 3], [2, 4], [3, 5]])('Tesla tier %i jumps across %i enemies, weaker each time', (tier, count) => {
    const { game, put, run } = range();
    const pack = Array.from({ length: 7 }, (_, i) => put('swarm', 3 + i, 3, 1e4));
    place(game, 'tesla', 9, 2, tier);
    run(0.4);
    const lost = pack.map((e) => 1e4 - e.hp).filter((d) => d > 0).sort((a, b) => b - a);
    expect(lost).toHaveLength(count);
    expect(lost[1]! / lost[0]!).toBeCloseTo(0.85);
  });
  test('a chain stops at a gap too wide to jump and never hits twice', () => {
    const { put } = range(), a = put('swarm', 1, 3), b = put('swarm', 2, 3), far = put('swarm', 6, 3);
    expect(chainFrom(a, [a, b, far], 5, 1.9)).toEqual([a, b]);
  });
  test('Tesla strips shields 2.5 times faster, and the rest carries into the hull', () => {
    const { put } = range(), e = put('drone', 3, 3);
    hurt(e, 10, 0, 2.5);
    expect(e.shield).toBeCloseTo(35);
    hurt(e, 20, 0, 2.5);
    expect(e.shield).toBe(0);
    expect(e.hp).toBeCloseTo(54);
  });

  test('Laser ramps to 3 times over 3 seconds and starts over on a new target', () => {
    expect([laserRamp(0), laserRamp(LASER_RAMP_TIME / 2), laserRamp(99)]).toEqual([1, 2, 3]);
    const { game, put, run } = range(), t = place(game, 'laser', 5, 2), a = put('swarm', 5, 3, 1e5);
    run(1);
    const first = 1e5 - a.hp;
    run(3);
    const before = a.hp;
    run(1);
    expect((before - a.hp) / TURRETS.laser.tiers[0].damage).toBeCloseTo(3, 1);
    expect(before - a.hp).toBeGreaterThan(first * 1.8);
    const b = put('swarm', 6, 3, 1e5);
    a.hp = 0.01;
    run(0.05);
    expect(t.target).toBe(b);
    expect(t.held).toBeLessThan(0.1);
  });

  test('Cryo slows by 35, 45 and 55 percent by tier', () => {
    for (const [tier, slow] of [[1, 0.35], [2, 0.45], [3, 0.55]] as const) {
      const { game, put, run } = range();
      place(game, 'cryo', 5, 2, tier);
      const near = put('swarm', 5, 3, 1e5), far = put('swarm', 9, 3, 1e5);
      run(0.5);
      expect(near.slow).toBeCloseTo(slow);
      expect(far.slow).toBe(0);
    }
  });
  test('one emitter only renews its chill, others stack up to the cap, and it wears off', () => {
    const { game, put } = range(), e = put('swarm', 2, 3);
    e.spec = ENEMIES.swarm;
    chill(e, 1, 0.35, 1);
    chill(e, 1, 0.35, 1);
    expect(e.slow).toBeCloseTo(0.35);
    chill(e, 2, 0.35, 0.5);
    expect(e.slow).toBeCloseTo(0.43);
    for (let s = 3; s < 12; s++) chill(e, s, 0.55, 0.5);
    expect(e.slow).toBe(0.7);
    expect(speedOf(e)).toBeCloseTo(1.5 * 0.3);
    for (let i = 0; i < 36; i++) stepEnemy(e, game.grid, game.field, STEP);
    expect(e.slow).toBeCloseTo(0.35);
    for (let i = 0; i < 30; i++) stepEnemy(e, game.grid, game.field, STEP);
    expect(e.slow).toBe(0);
  });
  test('a Juggernaut feels half the cold', () => {
    const { put } = range(), boss = put('boss', 2, 3);
    chill(boss, 1, 0.5, 1);
    expect(boss.slow).toBeCloseTo(0.25);
  });

  test('Mortar splashes a group, less at the edge, and harder when frozen', () => {
    const { game, put, run } = range();
    place(game, 'mortar', 2, 0);
    const mid = put('swarm', 5, 3, 1e5), edge = put('swarm', 6, 3, 1e5), out = put('swarm', 8, 3, 1e5);
    game.towers[0]!.mode = 'weak';
    mid.hp = 9e4;
    run(1.3);
    const a = 9e4 - mid.hp, b = 1e5 - edge.hp;
    expect(a).toBeCloseTo(38);
    expect(b).toBeGreaterThan(15);
    expect(b).toBeLessThan(a);
    expect(out.hp).toBe(1e5);
    const cold = mid.hp;
    chill(mid, 99, 0.35, 60);
    run(2);
    expect(cold - mid.hp).toBeCloseTo(38 * SHATTER);
  });
  test('Mortar cannot hit what stands next to it', () => {
    const { game, put, run } = range();
    place(game, 'mortar', 5, 2);
    const e = put('swarm', 5, 3, 100);
    run(3);
    expect(e.hp).toBe(100);
  });
  test('Mortar leads a walking target', () => {
    const { game, put, run } = range(), e = put('crawler', 3, 3, 1e5);
    e.spec = ENEMIES.crawler;
    place(game, 'mortar', 5, 0);
    run(1.3);
    expect(1e5 - e.hp).toBeGreaterThan(20);
  });

  test('Railgun goes through a whole line and ignores armor', () => {
    const { game, put, run } = range();
    place(game, 'rail', 1, 3 - 1);
    const line = [3, 4, 5, 6].map((c) => put('crawler', c, 2, 1e5)), aside = put('crawler', 4, 4, 1e4);
    run(0.4);
    for (const e of line) expect(1e5 - e.hp).toBeCloseTo(TURRETS.rail.tiers[0].damage);
    expect(aside.hp).toBe(1e4);
  });
  test('nothing behind the muzzle or past the end of the line is hit', () => {
    const { put } = range(), behind = put('swarm', 1, 3), ahead = put('swarm', 5, 3), past = put('swarm', 9, 3);
    expect(onLine(behind.x + 1, behind.z, 1, 0, 5, 0.4, [behind, ahead, past])).toEqual([ahead]);
  });

  test('a ledge adds a fifth to the range', () => {
    const game = new Game({ ...MAPS[2]!, credits: 9999 }), g = game.grid;
    const high = game.build('pulse', g.cell(2, 1)) as Tower, low = game.build('pulse', g.cell(2, 3)) as Tower;
    expect(game.rangeOf(high) / game.rangeOf(low)).toBeCloseTo(1.2);
  });
});

describe('enemies', () => {
  test('drone shields come back only after a quiet spell', () => {
    const { game, put } = range(), e = put('drone', 3, 3);
    hurt(e, 30, 0, 1);
    const step = (s: number): void => { for (let i = 0; i < Math.round(s / STEP); i++) stepEnemy(e, game.grid, game.field, STEP); };
    step(SHIELD_DELAY - 0.1);
    expect(e.shield).toBeCloseTo(30);
    step(10);
    expect(e.shield).toBe(e.maxShield);
  });
  test('Phase Runners move in bursts', () => {
    const { game, put } = range(), e = put('runner', 0, 3), speeds = new Set<number>();
    e.spec = ENEMIES.runner;
    for (let i = 0; i < 200; i++) { stepEnemy(e, game.grid, game.field, STEP); speeds.add(Math.round(speedOf(e) * 100) / 100); }
    expect([...speeds].sort()).toEqual([1.1, 2.86]);
  });
});

describe('Orbital Ion Strike', () => {
  test('lands after a moment, kills the pack under it and then recharges for 45 seconds', () => {
    const { game, put, run } = range(), pack = [4, 5, 6].map((c) => put('swarm', c, 3)), far = put('swarm', 9, 3), boss = put('boss', 5, 3);
    expect(game.callStrike(pack[1]!.x, pack[1]!.z)).toBe(true);
    run(STRIKE_DELAY - 0.1);
    expect(pack.every((e) => e.alive)).toBe(true);
    run(0.2);
    expect(pack.some((e) => e.alive)).toBe(false);
    expect(far.hp).toBe(far.maxHp);
    expect(boss.maxHp - boss.hp).toBeCloseTo(strikeDamage(1));
    expect(game.callStrike(0, 0)).toBe(false);
    run(STRIKE_COOLDOWN - STRIKE_DELAY - 0.2);
    expect(game.callStrike(0, 0)).toBe(false);
    run(0.2);
    expect(game.callStrike(0, 0)).toBe(true);
  });
  test('cannot be called before the first wave', () => {
    expect(new Game(MAPS[0]!).callStrike(0, 0)).toBe(false);
  });
});
