/** Binary min-heap of integers ordered by key. Ties leave in no particular order. */
export class Heap {
  private keys: number[] = [];
  private vals: number[] = [];

  get size(): number { return this.keys.length; }

  push(key: number, val: number): void {
    const k = this.keys, v = this.vals;
    let i = k.length;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p]! <= key) break;
      k[i] = k[p]!; v[i] = v[p]!;
      i = p;
    }
    k[i] = key; v[i] = val;
  }

  pop(): number {
    const k = this.keys, v = this.vals, top = v[0]!, key = k.pop()!, val = v.pop()!, n = k.length;
    if (n) {
      let i = 0;
      for (;;) {
        let s = 2 * i + 1;
        if (s >= n) break;
        if (s + 1 < n && k[s + 1]! < k[s]!) s++;
        if (k[s]! >= key) break;
        k[i] = k[s]!; v[i] = v[s]!;
        i = s;
      }
      k[i] = key; v[i] = val;
    }
    return top;
  }
}
