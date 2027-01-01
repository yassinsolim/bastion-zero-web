/** Cell flags. Ground is both, a bridge can only be walked on, a ledge can only be built on. */
export const WALK = 1;
export const BUILD = 2;

export class Grid {
  readonly base: Uint8Array;
  /** 1 where a turret stands. */
  readonly tower: Uint8Array;
  readonly portals: number[] = [];
  readonly core: number;

  /** Rows of `.` ground, `+` bridge, `^` ledge, `#` rock, `~` lava, `P` portal, `C` core. */
  constructor(readonly w: number, readonly h: number, readonly rows: readonly string[]) {
    if (rows.length !== h || rows.some((r) => r.length !== w)) throw new Error(`map is not ${w}x${h}`);
    this.base = new Uint8Array(w * h);
    this.tower = new Uint8Array(w * h);
    let core = -1;
    rows.join('').split('').forEach((ch, c) => {
      this.base[c] = ch === '.' ? WALK | BUILD : ch === '^' ? BUILD : ch === '+' || ch === 'P' || ch === 'C' ? WALK : 0;
      if (ch === 'P') this.portals.push(c);
      if (ch === 'C') core = c;
    });
    if (core < 0 || !this.portals.length) throw new Error('map needs a core and a portal');
    this.core = core;
  }

  cell(col: number, row: number): number { return col < 0 || row < 0 || col >= this.w || row >= this.h ? -1 : row * this.w + col; }
  col(c: number): number { return c % this.w; }
  row(c: number): number { return (c / this.w) | 0; }
  /** World position of a cell centre; the board is centred on the origin, one unit per cell. */
  x(c: number): number { return (c % this.w) + 0.5 - this.w / 2; }
  z(c: number): number { return ((c / this.w) | 0) + 0.5 - this.h / 2; }

  walkable(c: number): boolean { return (this.base[c]! & WALK) !== 0 && !this.tower[c]; }
  buildable(c: number): boolean { return (this.base[c]! & BUILD) !== 0; }
  ledge(c: number): boolean { return this.base[c] === BUILD; }
}

export const STRAIGHT = 10;
export const DIAGONAL = 14;
const DX = [1, 0, -1, 0, 1, -1, -1, 1];
const DZ = [0, 1, 0, -1, 1, 1, -1, -1];

/**
 * Writes the cells that can be stepped to from `c` into `out` and returns how many there are.
 * Diagonal steps need both corners free, so nothing squeezes between two turrets.
 * `extra` is a cell to treat as built on.
 */
export function neighbors(g: Grid, c: number, extra: number, out: Int32Array, cost: Int32Array): number {
  const col = c % g.w, row = (c / g.w) | 0;
  let n = 0, open = 0;
  for (let i = 0; i < 8; i++) {
    const x = col + DX[i]!, z = row + DZ[i]!;
    if (x < 0 || z < 0 || x >= g.w || z >= g.h) continue;
    const t = z * g.w + x;
    if (t === extra || !g.walkable(t)) continue;
    if (i < 4) open |= 1 << i;
    else if (!(open & (1 << (i - 4))) || !(open & (1 << ((i - 3) & 3)))) continue;
    out[n] = t;
    cost[n++] = i < 4 ? STRAIGHT : DIAGONAL;
  }
  return n;
}
