import type * as THREE from 'three';
import type { TurretKind } from '../turrets/specs';
import { box, gem, Kit, type Look, prism, ring, tube } from './kit';

/** How a part moves: not at all, with the aim, round its own upright axis, or round its barrel. */
export type Motion = 'still' | 'aim' | 'turn' | 'barrel';
export interface Part { geometry: THREE.BufferGeometry; motion: Motion; at: [number, number, number][] }

const DARK: Look = { color: 0x2b3038, metal: 0.75, rough: 0.42 };
const STEEL: Look = { color: 0x7d858f, metal: 0.85, rough: 0.3 };
const SHELL: Look = { color: 0xc9c2b2, metal: 0.1, rough: 0.48 };
const GOLD: Look = { color: 0xd9a441, metal: 0.95, rough: 0.25 };

/** Accent colour of each weapon, in the model, its shots and its card. */
export const ACCENT: Record<TurretKind, number> = { pulse: 0xffb52e, tesla: 0x3aa8ff, laser: 0xff2c3c, cryo: 0x9fe6ff, mortar: 0xff6a14, rail: 0x3dffe0 };
/** Height shots leave from, by kind. */
export const MUZZLE: Record<TurretKind, number> = { pulse: 0.47, tesla: 1, laser: 0.62, cryo: 0.5, mortar: 0.72, rail: 0.66 };

const glow = (kind: TurretKind, g = 2.2): Look => ({ color: ACCENT[kind], glow: g, rough: 0.4, metal: 0 });

function foundation(kind: TurretKind, tier: number): Kit {
  const k = new Kit().add(prism(8, 0.47, 0.43, 0.09), DARK).add(prism(8, 0.36, 0.33, 0.05), SHELL, [0, 0.09, 0]);
  // One light per tier on each side, so the level shows from above.
  for (let side = 0; side < 4; side++) {
    for (let i = 0; i < tier; i++) {
      const a = (side * Math.PI) / 2 + (i - (tier - 1) / 2) * 0.24;
      k.add(box(0.07, 0.025, 0.035, 0.005), glow(kind, 2.6), [Math.sin(a) * 0.395, 0.1, Math.cos(a) * 0.395], [0, a, 0]);
    }
  }
  if (tier > 1) for (let i = 0; i < 4; i++) { const a = Math.PI / 4 + (i * Math.PI) / 2; k.add(box(0.13, 0.1 + tier * 0.03, 0.09), tier === 3 ? GOLD : STEEL, [Math.sin(a) * 0.39, 0.1, Math.cos(a) * 0.39], [0, a, 0]); }
  return k;
}

function pulse(t: number): Part[] {
  const base = foundation('pulse', t).add(prism(8, 0.2, 0.15, 0.22), STEEL, [0, 0.14, 0]);
  const head = new Kit()
    .add(box(0.3, 0.2, 0.36, 0.04), SHELL, [0, 0.47, -0.05])
    .add(box(0.1, 0.07, 0.2), DARK, [0, 0.59, -0.06])
    .add(box(0.05, 0.03, 0.1, 0.005), glow('pulse'), [0, 0.635, -0.02]);
  for (const s of [-1, 1]) {
    head.add(box(0.08, 0.17, 0.3), DARK, [s * 0.19, 0.47, 0]);
    if (t > 1) head.add(prism(10, 0.09, 0.09, 0.1), STEEL, [s * 0.25, 0.47, -0.14], [0, 0, s * -Math.PI / 2]);
    if (t > 2) head.add(box(0.03, 0.26, 0.3, 0.01), GOLD, [s * 0.32, 0.5, 0.05], [0, 0, s * 0.25]);
  }
  const length = 0.3 + t * 0.05, barrel = new Kit().add(tube(0.045, 0.06), DARK, [0, 0, 0.03]).add(tube(0.05, 0.035), DARK, [0, 0, length * 0.8]);
  for (let i = 0; i < 3; i++) { const a = (i * Math.PI * 2) / 3; barrel.add(tube(0.017, length, 6), STEEL, [Math.cos(a) * 0.028, Math.sin(a) * 0.028, length / 2]); }
  barrel.add(ring(0.042, 0.01, 12), glow('pulse', 1.6), [0, 0, length * 0.62]);
  return [
    { geometry: base.build(), motion: 'still', at: [[0, 0, 0]] },
    { geometry: head.build(), motion: 'aim', at: [[0, 0, 0]] },
    { geometry: barrel.build(), motion: 'barrel', at: [[-0.095, 0.46, 0.12], [0.095, 0.46, 0.12]] },
  ];
}

function tesla(t: number): Part[] {
  const height = 0.5 + t * 0.07, base = foundation('tesla', t).add(prism(6, 0.2, 0.08, height), DARK, [0, 0.14, 0]);
  const coils = 2 + t;
  for (let i = 0; i < coils; i++) {
    const f = i / (coils - 1), y = 0.24 + f * (height - 0.16);
    base.add(ring(0.23 - f * 0.1, 0.026), i % 2 ? GOLD : { color: 0xb5622c, metal: 0.95, rough: 0.28 }, [0, y, 0], [Math.PI / 2, 0, 0]);
  }
  base.add(gem(0.1 + t * 0.014, 1, 1, 1, 3), glow('tesla', 2.8), [0, height + 0.24, 0]);
  const crown = new Kit();
  for (let i = 0; i < 2 + t; i++) {
    const a = (i * Math.PI * 2) / (2 + t);
    crown.add(box(0.025, 0.22, 0.045, 0.008), STEEL, [Math.sin(a) * 0.2, height + 0.2, Math.cos(a) * 0.2], [0.35, a, 0]);
    crown.add(gem(0.025), glow('tesla'), [Math.sin(a) * 0.24, height + 0.32, Math.cos(a) * 0.24]);
  }
  crown.add(ring(0.19, 0.012), STEEL, [0, height + 0.12, 0], [Math.PI / 2, 0, 0]);
  return [
    { geometry: base.build(), motion: 'still', at: [[0, 0, 0]] },
    { geometry: crown.build(), motion: 'turn', at: [[0, 0, 0]] },
  ];
}

function laser(t: number): Part[] {
  const base = foundation('laser', t).add(prism(6, 0.22, 0.18, 0.16), DARK, [0, 0.14, 0]);
  const head = new Kit().add(box(0.36, 0.07, 0.3), SHELL, [0, 0.35, -0.02]);
  for (const s of [-1, 1]) {
    head.add(box(0.07, 0.36, 0.17, 0.025), SHELL, [s * 0.2, 0.53, -0.04], [0, 0, s * -0.1]);
    if (t > 1) head.add(box(0.02, 0.28, 0.24, 0.005), GOLD, [s * 0.3, 0.58, -0.08], [0.1, s * 0.35, s * -0.2]);
    if (t > 2) head.add(box(0.02, 0.2, 0.2, 0.005), GOLD, [s * 0.14, 0.86, -0.16], [0.5, s * 0.25, s * 0.5]);
  }
  head.add(ring(0.11, 0.02), GOLD, [0, 0.62, 0.16]).add(ring(0.075, 0.012), glow('laser', 1.8), [0, 0.62, 0.22]).add(box(0.14, 0.14, 0.14), DARK, [0, 0.58, -0.18]);
  const crystal = new Kit().add(prism(3, 0.1, 0.1, 0.26 + t * 0.03), glow('laser', 1.5), [0, 0.47, 0]).add(gem(0.1, 1, 0.9, 1), glow('laser', 2.4), [0, 0.78 + t * 0.03, 0]);
  return [
    { geometry: base.build(), motion: 'still', at: [[0, 0, 0]] },
    { geometry: head.build(), motion: 'aim', at: [[0, 0, 0]] },
    { geometry: crystal.build(), motion: 'turn', at: [[0, 0, 0]] },
  ];
}

function cryo(t: number): Part[] {
  const ICE: Look = { color: 0xbfeaff, glow: 0.55, metal: 0, rough: 0.12 };
  const base = foundation('cryo', t).add(prism(8, 0.26, 0.2, 0.18), SHELL, [0, 0.14, 0]).add(ring(0.24, 0.022), glow('cryo', 1.2), [0, 0.26, 0], [Math.PI / 2, 0, 0]);
  for (let i = 0; i < 4; i++) { const a = (i * Math.PI) / 2; base.add(tube(0.03, 0.2, 8), STEEL, [Math.sin(a) * 0.26, 0.24, Math.cos(a) * 0.26], [-0.9, a, 0]); }
  const crystals = new Kit().add(gem(0.15, 0.7, 1.9 + t * 0.2, 0.7), ICE, [0, 0.56, 0]);
  const shards = 3 + t;
  for (let i = 0; i < shards; i++) {
    const a = (i * Math.PI * 2) / shards;
    crystals.add(gem(0.07 + t * 0.006, 0.6, 1.8, 0.6), ICE, [Math.sin(a) * 0.2, 0.46, Math.cos(a) * 0.2], [Math.cos(a) * 0.45, 0, -Math.sin(a) * 0.45]);
  }
  return [
    { geometry: base.build(), motion: 'still', at: [[0, 0, 0]] },
    { geometry: crystals.build(), motion: 'turn', at: [[0, 0, 0]] },
  ];
}

function mortar(t: number): Part[] {
  const base = foundation('mortar', t).add(prism(10, 0.3, 0.27, 0.1), DARK, [0, 0.14, 0]);
  const up = -0.95, length = 0.42 + t * 0.03, sin = Math.sin(-up), cos = Math.cos(-up), head = new Kit();
  const along = (d: number): [number, number, number] => [0, 0.34 + sin * d, -0.08 + cos * d];
  for (const s of [-1, 1]) head.add(box(0.08, 0.28, 0.26, 0.03), SHELL, [s * 0.2, 0.34, -0.06]);
  head.add(tube(0.14, length, 14), STEEL, along(length / 2), [up, 0, 0]).add(tube(0.17, 0.09, 14), DARK, along(length), [up, 0, 0]).add(tube(0.115, 0.1, 14), glow('mortar', 2.4), along(length), [up, 0, 0]);
  for (let i = 0; i < t; i++) head.add(tube(0.152, 0.03, 14), glow('mortar', 1.1), along(0.1 + i * 0.1), [up, 0, 0]);
  if (t > 1) for (const s of [-1, 1]) head.add(tube(0.045, 0.3), GOLD, [s * 0.29, 0.44, -0.04], [up, 0, 0]);
  if (t > 2) head.add(box(0.42, 0.1, 0.1, 0.03), GOLD, [0, 0.3, -0.24]);
  return [
    { geometry: base.build(), motion: 'still', at: [[0, 0, 0]] },
    { geometry: head.build(), motion: 'aim', at: [[0, 0, 0]] },
  ];
}

function rail(t: number): Part[] {
  const base = foundation('rail', t).add(prism(6, 0.17, 0.13, 0.34), DARK, [0, 0.14, 0]), length = 0.9 + t * 0.06, head = new Kit();
  head.add(box(0.24, 0.2, 0.32, 0.04), SHELL, [0, 0.62, -0.22]).add(box(0.1, 0.06, 0.2), DARK, [0, 0.76, -0.16]).add(tube(0.03, 0.05, 8), glow('rail'), [0, 0.76, -0.05]);
  for (const s of [-1, 1]) head.add(box(0.045, 0.11, length, 0.012), STEEL, [s * 0.065, 0.62, length / 2 - 0.16]);
  head.add(box(0.05, 0.025, length * 0.92, 0.005), glow('rail', 1.9), [0, 0.62, length / 2 - 0.16]);
  for (let i = 0; i < 1 + t; i++) head.add(box(0.2, 0.16, 0.05, 0.015), t === 3 ? GOLD : DARK, [0, 0.62, 0.06 + i * 0.17]);
  if (t > 1) for (const s of [-1, 1]) head.add(box(0.03, 0.14, 0.26, 0.01), GOLD, [s * 0.17, 0.66, -0.26], [0, 0, s * -0.4]);
  return [
    { geometry: base.build(), motion: 'still', at: [[0, 0, 0]] },
    { geometry: head.build(), motion: 'aim', at: [[0, 0, 0]] },
  ];
}

const MAKERS: Record<TurretKind, (tier: number) => Part[]> = { pulse, tesla, laser, cryo, mortar, rail };
export const turretParts = (kind: TurretKind, tier: number): Part[] => MAKERS[kind](tier);
