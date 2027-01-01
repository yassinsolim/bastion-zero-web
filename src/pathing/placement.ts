import { astar } from './astar';
import { type Field, flowField, UNREACHABLE } from './flow';
import type { Grid } from './grid';

export type Refusal = 'terrain' | 'occupied' | 'enemy' | 'sealed' | 'trapped';
export type Placement = { ok: true; field: Field } | { ok: false; reason: Refusal };

/** An enemy is always crossing from one cell to the next, and may not lose either of them. */
export interface Walker { from: number; next: number }

/**
 * Decides whether a turret may stand on `cell` without cutting any portal or any living enemy off from the core.
 * On success returns the flow field as it will be with the turret in place.
 */
export function checkPlacement(g: Grid, cell: number, walkers: readonly Walker[], current: Field): Placement {
  if (cell < 0 || !g.buildable(cell)) return { ok: false, reason: 'terrain' };
  if (g.tower[cell]) return { ok: false, reason: 'occupied' };
  if (g.ledge(cell)) return { ok: true, field: current };
  if (walkers.some((w) => w.from === cell || w.next === cell)) return { ok: false, reason: 'enemy' };
  // A* settles the common refusal, a sealed portal, without flooding the board.
  if (g.portals.some((p) => !astar(g, p, g.core, cell))) return { ok: false, reason: 'sealed' };
  const field = flowField(g, cell);
  if (walkers.some((w) => field.dist[w.next] === UNREACHABLE)) return { ok: false, reason: 'trapped' };
  return { ok: true, field };
}
