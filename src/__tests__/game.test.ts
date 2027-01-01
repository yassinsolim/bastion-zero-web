import { describe, expect, test } from 'vitest';
import { CAMPAIGN, composeWave, isBossWave, waveHealth, waveSize } from '../enemies/waves';
import { MAPS } from '../maps/maps';
import { EARLY_RATE, Game, INTERVAL, LIVES, STEP, type Tower } from '../sim/game';
import { KINDS, TURRETS } from '../turrets/specs';
import { play } from './bot';

const run = (g: Game, seconds: number): void => { for (let i = 0; i < seconds / STEP; i++) g.step(); };

describe('building', () => {
  test.each(KINDS)('%s: two upgrades, each stronger, and 75 percent back', (kind) => {
    const game = new Game({ ...MAPS[0]!, credits: 5000 }), t = game.build(kind, game.grid.cell(5, 5)) as Tower, tiers = TURRETS[kind].tiers;
    expect(game.credits).toBe(5000 - tiers[0].cost);
    for (const next of [1, 2] as const) {
      const before = { ...game.tierOf(t) };
      expect(game.upgradeCost(t)).toBe(tiers[next].cost);
      expect(game.upgrade(t)).toBe(true);
      expect(game.tierOf(t).damage).toBeGreaterThan(before.damage);
      expect(game.tierOf(t).range).toBeGreaterThan(before.range);
    }
    expect(game.upgrade(t)).toBe(false);
    const spent = tiers[0].cost + tiers[1].cost + tiers[2].cost;
    expect(t.spent).toBe(spent);
    expect(game.sell(t)).toBe(Math.floor(spent * 0.75));
    expect(game.credits).toBe(5000 - spent + Math.floor(spent * 0.75));
    expect(game.sell(t)).toBe(0);
  });

  test('nothing is charged or built when credits are short or the cell is refused', () => {
    const game = new Game({ ...MAPS[0]!, credits: 50 });
    expect(game.build('rail', game.grid.cell(8, 5))).toBe('credits');
    expect(game.build('pulse', game.grid.portals[0]!)).toBe('terrain');
    const t = game.build('pulse', game.grid.cell(8, 5)) as Tower;
    expect(game.upgrade(t)).toBe(false);
    expect(t.tier).toBe(1);
    expect(game.credits).toBe(20);
    expect(game.towers).toHaveLength(1);
  });

  test('building reroutes enemies already on the board, and selling puts the route back', () => {
    const game = new Game({ ...MAPS[0]!, credits: 5000 }), portal = game.grid.portals[0]!, open = game.field.dist[portal]!;
    game.sendWave();
    run(game, 2);
    const walker = game.enemies[0]!, before = walker.remaining;
    // A wall across the canyon with a gap at the bottom.
    const wall = Array.from({ length: 10 }, (_, r) => game.build('pulse', game.grid.cell(8, r)));
    expect(wall.every((t) => typeof t !== 'string')).toBe(true);
    expect(game.field.dist[portal]).toBeGreaterThan(open);
    expect(game.routes[0]).toContain(game.grid.cell(8, 10));
    expect(game.build('pulse', game.grid.cell(8, 10))).toBe('sealed');
    game.step();
    expect(walker.remaining).toBeGreaterThan(before);
    wall.forEach((t) => game.sell(t as Tower));
    expect(game.field.dist[portal]).toBe(open);
  });

  test('enemies follow the gaps and never stand inside a turret', () => {
    const game = new Game({ ...MAPS[0]!, credits: 5000 });
    for (let r = 0; r < 10; r++) game.build('pulse', game.grid.cell(8, r));
    for (let r = 1; r < 11; r++) game.build('pulse', game.grid.cell(12, r));
    game.towers.forEach((t) => { t.cool = 1e9; });
    game.sendWave();
    while (game.lives === LIVES) {
      game.step();
      for (const e of game.enemies) expect(game.grid.tower[game.grid.cell(Math.floor(e.x + game.grid.w / 2), Math.floor(e.z + game.grid.h / 2))]).toBe(0);
    }
  });
});

describe('waves', () => {
  test('every fifth wave of the campaign brings a Juggernaut and no other does', () => {
    for (let n = 1; n <= CAMPAIGN; n++) expect(composeWave(n).some((g) => g.kind === 'boss')).toBe(isBossWave(n));
  });
  test('all five enemy classes appear, and health only ever grows', () => {
    const kinds = new Set(Array.from({ length: CAMPAIGN }, (_, i) => composeWave(i + 1)).flat().map((g) => g.kind));
    expect([...kinds].sort()).toEqual(['boss', 'crawler', 'drone', 'runner', 'swarm']);
    for (let n = 2; n <= 60; n++) expect(waveHealth(n)).toBeGreaterThan(waveHealth(n - 1));
  });
  test('endless waves keep the boss rhythm and grow', () => {
    for (let n = CAMPAIGN + 1; n <= 60; n++) {
      expect(composeWave(n).some((g) => g.kind === 'boss')).toBe(isBossWave(n));
      if (n > CAMPAIGN + 5) expect(waveSize(n)).toBeGreaterThan(waveSize(n - 5));
    }
  });

  test('a wave can be sent early once the last has arrived, for credits by the second', () => {
    const game = new Game(MAPS[0]!);
    expect(game.sendWave()).toBe(true);
    expect(game.credits).toBe(MAPS[0]!.credits);
    expect(game.sendWave()).toBe(false);
    while (game.countdown === null) game.step();
    run(game, 2);
    const bonus = game.earlyBonus, before = game.credits;
    expect(bonus).toBe((INTERVAL - 2) * EARLY_RATE);
    expect(game.sendWave()).toBe(true);
    expect(game.credits).toBe(before + bonus);
    expect(game.wave).toBe(2);
  });
  test('the next wave comes by itself when the countdown ends', () => {
    const game = new Game(MAPS[0]!);
    game.sendWave();
    while (game.countdown === null) game.step();
    run(game, INTERVAL + 0.1);
    expect(game.wave).toBe(2);
  });
  test('both portals of the Citadel send enemies', () => {
    const game = new Game(MAPS[1]!);
    game.sendWave();
    run(game, 3);
    expect(game.enemies.some((e) => e.x < 0) && game.enemies.some((e) => e.x > 0)).toBe(true);
  });
});

describe.each(MAPS)('campaign on $name', (map) => {
  test('is lost without turrets, and stays lost', () => {
    const { game } = play(map, null);
    expect(game.phase).toBe('lost');
    expect(game.lives).toBe(0);
    const t = game.time;
    game.step();
    expect(game.time).toBe(t);
  });
  test('is won by building a maze but not by lining the road', () => {
    const maze = play(map, {}).game, road = play(map, { maze: false }).game;
    expect(maze.phase).toBe('won');
    expect(maze.wave).toBe(CAMPAIGN);
    expect(road.phase).toBe('lost');
    maze.continueEndless();
    run(maze, INTERVAL + 1);
    expect(maze.wave).toBe(CAMPAIGN + 1);
  }, 30_000);
});
