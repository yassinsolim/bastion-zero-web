import { type Grid, neighbors } from './grid';
import { Heap } from './heap';

export const UNREACHABLE = 0x7fffffff;

/** Every walkable cell's distance to the core (10 per straight step, 14 per diagonal) and its next cell. */
export interface Field {
  dist: Int32Array;
  next: Int32Array;
}

const near = new Int32Array(8), cost = new Int32Array(8);

/** Floods outward from the core once, whatever the number of enemies. `extra` is a cell to treat as built on. */
export function flowField(g: Grid, extra = -1): Field {
  const size = g.w * g.h, dist = new Int32Array(size).fill(UNREACHABLE), next = new Int32Array(size).fill(-1);
  const heap = new Heap();
  dist[g.core] = 0;
  heap.push(0, g.core);
  const done = new Uint8Array(size);
  while (heap.size) {
    const c = heap.pop();
    if (done[c]) continue;
    done[c] = 1;
    const n = neighbors(g, c, extra, near, cost);
    for (let i = 0; i < n; i++) {
      const t = near[i]!, d = dist[c]! + cost[i]!;
      if (d < dist[t]!) { dist[t] = d; heap.push(d, t); }
    }
  }
  // Choosing directions afterwards, in a fixed order, makes ties come out the same every time.
  for (let c = 0; c < size; c++) {
    if (dist[c] === UNREACHABLE || c === g.core) continue;
    const n = neighbors(g, c, extra, near, cost);
    for (let i = 0; i < n; i++) if (dist[near[i]!] !== UNREACHABLE && dist[near[i]!]! + cost[i]! === dist[c]) { next[c] = near[i]!; break; }
  }
  return { dist, next };
}

/** Cells from `from` to the core along the field, both included; empty when there is no way. */
export function trace(f: Field, from: number): number[] {
  if (f.dist[from] === UNREACHABLE) return [];
  const out = [from];
  for (let c = f.next[from]!; c >= 0; c = f.next[c]!) out.push(c);
  return out;
}
