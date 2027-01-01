import { describe, expect, test } from 'vitest';
import { mulberry } from '../core/math';
import { makeGrid, MAPS } from '../maps/maps';
import { astar } from '../pathing/astar';
import { flowField, trace, UNREACHABLE } from '../pathing/flow';
import { Grid } from '../pathing/grid';
import { checkPlacement } from '../pathing/placement';

const grid = (...rows: string[]): Grid => new Grid(rows[0]!.length, rows.length, rows);
const build = (g: Grid, ...cells: [number, number][]): void => { for (const [c, r] of cells) g.tower[g.cell(c, r)] = 1; };

describe('flow field', () => {
  test('goes straight on open ground and cuts diagonally', () => {
    const line = grid('P....C');
    expect(flowField(line).dist[line.cell(0, 0)]).toBe(50);
    const box = grid('P..', '...', '..C');
    expect(flowField(box).dist[0]).toBe(28);
  });

  test('never cuts the corner of a turret', () => {
    const g = grid('P.', '.C');
    build(g, [1, 0]);
    expect(trace(flowField(g), 0)).toEqual([0, 2, 3]);
  });

  test('a wall with one gap sends the route through the gap', () => {
    const g = grid('.....', 'P...C', '.....');
    build(g, [2, 0], [2, 1]);
    const route = trace(flowField(g), g.cell(0, 1));
    expect(route).toContain(g.cell(2, 2));
    expect(route.at(-1)).toBe(g.core);
  });

  test('each wall of a maze lengthens the route, and selling restores it', () => {
    const g = grid('.......', '.......', 'P.....C', '.......', '.......');
    const length = (): number => flowField(g).dist[g.portals[0]!]!;
    const open = length();
    build(g, [2, 0], [2, 1], [2, 2], [2, 3]);
    const one = length();
    build(g, [4, 1], [4, 2], [4, 3], [4, 4]);
    const two = length();
    expect(one).toBeGreaterThan(open);
    expect(two).toBeGreaterThan(one);
    g.tower.fill(0);
    expect(length()).toBe(open);
  });

  test('ledges and rock cannot be walked on', () => {
    const g = grid('P^C', '.#.', '...');
    expect(trace(flowField(g), 0)).toHaveLength(7);
  });
});

test('A* and the flow field agree on 400 random boards', () => {
  const random = mulberry(7);
  let blocked = 0;
  for (let i = 0; i < 400; i++) {
    const g = grid('P.........', '..........', '..........', '..........', '..........', '..........', '.........C');
    for (let c = 1; c < g.w * g.h - 1; c++) if (random() < 0.3) g.tower[c] = 1;
    const way = astar(g, 0, g.core), dist = flowField(g).dist[0]!;
    if (!way) { blocked++; expect(dist).toBe(UNREACHABLE); continue; }
    expect(way.cost).toBe(dist);
    expect(way.cells[0]).toBe(0);
    expect(way.cells.at(-1)).toBe(g.core);
  }
  expect(blocked).toBeGreaterThan(20);
  expect(blocked).toBeLessThan(380);
});

describe('placement', () => {
  const check = (g: Grid, col: number, row: number, walkers: { from: number; next: number }[] = []) => checkPlacement(g, g.cell(col, row), walkers, flowField(g));

  test('refuses the turret that would seal the portal off', () => {
    const g = grid('.....', 'P...C', '.....');
    build(g, [2, 0], [2, 1]);
    expect(check(g, 2, 2)).toEqual({ ok: false, reason: 'sealed' });
    expect(check(g, 4, 2).ok).toBe(true);
  });

  test('a diagonal gap between two turrets counts as sealed', () => {
    const g = grid('.....', 'P...C', '.....');
    build(g, [2, 0], [2, 1]);
    // (1, 2) leaves only the diagonal step from (1, 1) to (2, 2).
    expect(check(g, 1, 2)).toEqual({ ok: false, reason: 'sealed' });
  });

  test('refuses to seal off one of two portals', () => {
    const two = grid('P.C.P');
    expect(check(two, 1, 0)).toEqual({ ok: false, reason: 'sealed' });
    expect(check(two, 3, 0)).toEqual({ ok: false, reason: 'sealed' });
  });

  test('refuses to trap an enemy in a pocket even when the portal stays open', () => {
    const g = grid('.....', 'P...C', '#.###', '#..##');
    const pocket = g.cell(2, 3), inside = { from: pocket, next: pocket };
    expect(check(g, 1, 2).ok).toBe(true);
    expect(check(g, 1, 2, [inside])).toEqual({ ok: false, reason: 'trapped' });
  });

  test('refuses the cells an enemy is crossing', () => {
    const g = grid('.....', 'P...C', '.....'), walker = { from: g.cell(1, 1), next: g.cell(2, 1) };
    expect(check(g, 1, 1, [walker])).toEqual({ ok: false, reason: 'enemy' });
    expect(check(g, 2, 1, [walker])).toEqual({ ok: false, reason: 'enemy' });
    expect(check(g, 3, 1, [walker]).ok).toBe(true);
  });

  test('refuses rock, lava, bridges, portals, the core, taken cells and the outside', () => {
    const g = grid('P#~+C', '.....');
    for (const c of [0, 1, 2, 3, 4]) expect(check(g, c, 0)).toEqual({ ok: false, reason: 'terrain' });
    expect(checkPlacement(g, -1, [], flowField(g))).toEqual({ ok: false, reason: 'terrain' });
    build(g, [1, 1]);
    expect(check(g, 1, 1)).toEqual({ ok: false, reason: 'occupied' });
  });

  test('the field it returns is the field after building, and the board is untouched', () => {
    const g = grid('.....', 'P...C', '.....'), p = check(g, 2, 1);
    expect(g.tower.every((t) => t === 0)).toBe(true);
    build(g, [2, 1]);
    expect(p.ok && [...p.field.dist]).toEqual([...flowField(g).dist]);
  });
});

describe.each(MAPS)('map $name', (map) => {
  test('every portal reaches the core and every buildable cell is answered', () => {
    const g = makeGrid(map), f = flowField(g);
    expect(g.portals).toHaveLength(map.id === 'citadel' ? 2 : 1);
    for (const p of g.portals) expect(f.dist[p]).toBeLessThan(UNREACHABLE);
    for (let c = 0; c < g.w * g.h; c++) expect(checkPlacement(g, c, [], f).ok).toBe(g.buildable(c));
  });

  test('random building can never cut a portal off', () => {
    const g = makeGrid(map), random = mulberry(11);
    let sealed = 0;
    for (let i = 0; i < 3000; i++) {
      const c = Math.floor(random() * g.w * g.h), p = checkPlacement(g, c, [], flowField(g));
      if (p.ok) g.tower[c] = 1;
      else if (p.reason === 'sealed') sealed++;
    }
    const f = flowField(g);
    for (const p of g.portals) expect(f.dist[p]).toBeLessThan(UNREACHABLE);
    expect(sealed).toBeGreaterThan(0);
  });
});

test('Magma Bridge has ledges to build on that never touch the route', () => {
  const g = makeGrid(MAPS[2]!), f = flowField(g), ledges = [...g.base.keys()].filter((c) => g.ledge(c));
  expect(ledges.length).toBeGreaterThan(20);
  for (const c of ledges) expect(checkPlacement(g, c, [], f)).toEqual({ ok: true, field: f });
});
