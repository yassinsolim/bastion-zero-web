import type { EnemyKind } from './specs';

export const CAMPAIGN = 20;

export interface Group {
  kind: EnemyKind;
  count: number;
  /** Seconds between two of them. */
  gap: number;
  /** Seconds after the wave starts. */
  at: number;
}

const g = (kind: EnemyKind, count: number, gap: number, at = 0): Group => ({ kind, count, gap, at });

const TABLE: readonly (readonly Group[])[] = [
  [g('swarm', 8, 0.8)],
  [g('swarm', 14, 0.5)],
  [g('crawler', 3, 2), g('swarm', 10, 0.4, 5)],
  [g('runner', 7, 0.9), g('swarm', 10, 0.35, 6)],
  [g('boss', 1, 1), g('swarm', 12, 0.5, 5)],
  [g('drone', 7, 1.1), g('swarm', 12, 0.3, 4)],
  [g('crawler', 9, 1.2)],
  [g('runner', 12, 0.6), g('drone', 5, 1, 6)],
  [g('swarm', 45, 0.18)],
  [g('crawler', 6, 1.2), g('boss', 1, 1, 6)],
  [g('drone', 15, 0.7)],
  [g('crawler', 9, 1), g('runner', 12, 0.5, 7)],
  [g('swarm', 50, 0.16), g('drone', 8, 0.8, 6)],
  [g('runner', 28, 0.35)],
  [g('boss', 2, 6), g('drone', 10, 0.8, 4)],
  [g('crawler', 18, 0.7), g('drone', 8, 0.8, 8)],
  [g('swarm', 80, 0.12)],
  [g('runner', 20, 0.4), g('crawler', 14, 0.7, 6)],
  [g('drone', 24, 0.45), g('swarm', 40, 0.14, 8)],
  [g('boss', 3, 5), g('crawler', 10, 0.9, 4), g('drone', 10, 0.7, 10), g('runner', 12, 0.4, 16)],
];

/** What comes in wave `n`, counted from 1. Past the campaign the last five waves repeat, larger each time. */
export function composeWave(n: number): Group[] {
  if (n <= CAMPAIGN) return TABLE[n - 1]!.map((x) => ({ ...x }));
  const over = n - CAMPAIGN, lap = Math.ceil(over / 5), base = TABLE[CAMPAIGN - 5 + ((over - 1) % 5)]!;
  return base.map((x) => ({
    ...x,
    count: x.kind === 'boss' ? x.count + lap : Math.round(x.count * (1 + lap * 0.2)),
    gap: x.kind === 'boss' ? x.gap : Math.max(0.08, x.gap / (1 + lap * 0.2)),
  }));
}

export const waveSize = (n: number): number => composeWave(n).reduce((s, x) => s + x.count, 0);
export const isBossWave = (n: number): boolean => n % 5 === 0;

/** Health multiplier of wave `n`: steady through the campaign, compounding in endless mode. */
export const waveHealth = (n: number): number => (1 + 0.14 * (n - 1)) * 1.085 ** (n - 1) * (n > CAMPAIGN ? 1.06 ** (n - CAMPAIGN) : 1);
