import type { MapDef } from '../maps/maps';
import { flowField } from '../pathing/flow';
import { Game } from '../sim/game';
import { type TurretKind, TURRETS } from '../turrets/specs';

const PLAN: readonly TurretKind[] = ['pulse', 'pulse', 'pulse', 'pulse', 'tesla', 'cryo', 'pulse', 'mortar', 'pulse', 'laser', 'pulse', 'pulse', 'mortar', 'rail', 'tesla', 'cryo', 'laser', 'rail'];

export interface Style {
  /** Build where it lengthens the route, rather than only beside it. */
  maze?: boolean;
  /** Turrets to build before spending on upgrades. */
  limit?: number;
}

function bestCell(game: Game, maze: boolean): number {
  let best = -1, bestGain = -1;
  const g = game.grid, route = game.routes.flat();
  for (let c = 0; c < g.w * g.h; c++) {
    if (!g.buildable(c) || g.tower[c]) continue;
    const close = route.reduce((n, r) => n + (Math.hypot(g.col(r) - g.col(c), g.row(r) - g.row(c)) < 2.3 ? 1 : 0), 0);
    if (!close || !game.check(c).ok) continue;
    const f = g.ledge(c) ? game.field : flowField(g, c);
    const longer = g.portals.reduce((s, p) => s + f.dist[p]! - game.field.dist[p]!, 0);
    if (!maze && longer > 0) continue;
    const gain = (maze ? longer * 3 : 0) + close;
    if (gain > bestGain) { best = c; bestGain = gain; }
  }
  return best;
}

function spend(game: Game, style: Style): void {
  for (;;) {
    const kind = PLAN[game.towers.length % PLAN.length]!;
    if (game.towers.length >= (style.limit ?? 30)) {
      const t = game.towers.filter((v) => v.tier < 3).sort((a, b) => b.damage / b.spent - a.damage / a.spent)[0];
      if (!t || !game.upgrade(t)) return;
      continue;
    }
    if (TURRETS[kind].tiers[0].cost > game.credits) return;
    const cell = bestCell(game, style.maze ?? true);
    if (cell < 0 || typeof game.build(kind, cell) === 'string') return;
  }
}

/** Plays a whole campaign and reports the state at the start of each wave. */
export function play(map: MapDef, style: Style | null): { game: Game; log: string[] } {
  const game = new Game(map), log: string[] = [];
  for (let i = 0; i < 60 * 60 * 30 && !game.over; i++) {
    if (style && i % 30 === 0) spend(game, style);
    if (game.phase === 'build') game.sendWave();
    if (style && game.strikeCool === 0) {
      const e = game.enemies.find((v) => v.kind === 'boss') ?? (game.enemies.length > 8 ? game.enemies[4] : undefined);
      if (e) game.callStrike(e.x, e.z);
    }
    game.step();
    for (const e of game.events) if (e.type === 'wave') log.push(`w${e.n} ${game.lives}L ${Math.round(game.credits)}c ${game.towers.length}t r${game.routes.map((r) => r.length)}`);
    game.events.length = 0;
  }
  return { game, log };
}
