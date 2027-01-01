import { DIAGONAL, type Grid, neighbors, STRAIGHT } from './grid';
import { Heap } from './heap';

const near = new Int32Array(8), cost = new Int32Array(8);

/** Shortest way between two cells, or null. Visits far fewer cells than a flood when the way is open. */
export function astar(g: Grid, from: number, to: number, extra = -1): { cells: number[]; cost: number } | null {
  if (from === extra || to === extra || !g.walkable(from) || !g.walkable(to)) return null;
  const size = g.w * g.h, best = new Int32Array(size).fill(0x7fffffff), parent = new Int32Array(size).fill(-1), done = new Uint8Array(size);
  const tc = g.col(to), tr = g.row(to);
  const guess = (c: number): number => {
    const dx = Math.abs(g.col(c) - tc), dz = Math.abs(g.row(c) - tr);
    return STRAIGHT * Math.max(dx, dz) + (DIAGONAL - STRAIGHT) * Math.min(dx, dz);
  };
  const heap = new Heap();
  best[from] = 0;
  heap.push(guess(from), from);
  while (heap.size) {
    const c = heap.pop();
    if (c === to) {
      const cells = [c];
      for (let p = parent[c]!; p >= 0; p = parent[p]!) cells.push(p);
      return { cells: cells.reverse(), cost: best[to]! };
    }
    if (done[c]) continue;
    done[c] = 1;
    const n = neighbors(g, c, extra, near, cost);
    for (let i = 0; i < n; i++) {
      const t = near[i]!, d = best[c]! + cost[i]!;
      if (d < best[t]!) { best[t] = d; parent[t] = c; heap.push(d + guess(t), t); }
    }
  }
  return null;
}
