import type * as THREE from 'three';
import type { EnemyKind } from '../enemies/specs';
import { box, gem, Kit, type Look, prism, ring, tube } from './kit';

const CHITIN: Look = { color: 0x5a3f6b, metal: 0.45, rough: 0.35 };
const PLATE: Look = { color: 0xb8405c, metal: 0.55, rough: 0.35 };
const BONE: Look = { color: 0xb9a7a0, metal: 0.2, rough: 0.5 };
const JOINT: Look = { color: 0x1c1822, metal: 0.7, rough: 0.4 };
const eye = (color: number, glow = 3): Look => ({ color, glow, metal: 0, rough: 0.5 });

/** Drawn size, so that small enemies read from above. */
export const SIZE: Record<EnemyKind, number> = { swarm: 1.55, crawler: 1.25, drone: 1.25, runner: 1.4, boss: 1.2 };
/** Height of the middle of each body, where shots land. */
export const BODY: Record<EnemyKind, number> = { swarm: 0.25, crawler: 0.31, drone: 0.62, runner: 0.5, boss: 0.74 };

/** Pairs of jointed legs along the body; each side steps half a stride after the other. */
function legs(k: Kit, pairs: number, hip: number, reach: number, from: number, to: number, thick: number, amp: number): void {
  for (let i = 0; i < pairs; i++) {
    const z = pairs > 1 ? from + ((to - from) * i) / (pairs - 1) : from;
    for (const s of [-1, 1]) {
      const swing = { amp, phase: i * 2.1 + (s > 0 ? Math.PI : 0), top: hip };
      k.add(box(reach * 0.62, thick, thick, thick * 0.3), JOINT, [s * reach * 0.52, hip * 1.02, z], [0, 0, s * 0.5], swing);
      k.add(box(thick * 0.85, hip * 1.25, thick * 0.85, thick * 0.3), BONE, [s * reach * 0.92, hip * 0.58, z], [0, 0, s * 0.18], swing);
    }
  }
}

function swarm(): THREE.BufferGeometry {
  const k = new Kit().add(gem(0.15, 0.85, 0.6, 1.25, 2), CHITIN, [0, 0.16, -0.02]).add(gem(0.09, 1, 0.7, 1, 2), PLATE, [0, 0.16, 0.16]);
  k.add(box(0.1, 0.022, 0.03, 0.005), eye(0xff3f8e), [0, 0.18, 0.235]).add(gem(0.06, 0.7, 0.6, 1.4), eye(0xff3f8e, 1.4), [0, 0.24, -0.06]);
  legs(k, 3, 0.15, 0.2, -0.12, 0.12, 0.028, 0.07);
  return k.build();
}

function crawler(): THREE.BufferGeometry {
  const k = new Kit().add(box(0.42, 0.18, 0.62, 0.06), CHITIN, [0, 0.2, 0]);
  for (let i = 0; i < 4; i++) k.add(prism(6, 0.27 - Math.abs(i - 1.4) * 0.025, 0.14, 0.12), PLATE, [0, 0.27, -0.25 + i * 0.16], [0.16, 0, 0]);
  k.add(box(0.3, 0.13, 0.12, 0.03), BONE, [0, 0.2, 0.34]).add(box(0.2, 0.025, 0.03, 0.005), eye(0xff5a2e), [0, 0.22, 0.405]);
  for (const s of [-1, 1]) k.add(prism(4, 0.035, 0.005, 0.16), BONE, [s * 0.12, 0.16, 0.38], [1.35, 0, 0]);
  legs(k, 4, 0.19, 0.31, -0.24, 0.24, 0.05, 0.06);
  return k.build();
}

function drone(): THREE.BufferGeometry {
  const k = new Kit().add(gem(0.17, 1, 0.55, 1, 3), BONE, [0, 0.5, 0]).add(ring(0.23, 0.032, 18), CHITIN, [0, 0.5, 0], [Math.PI / 2, 0, 0]);
  k.add(prism(8, 0.05, 0.1, 0.08), eye(0x4a8dff, 2.6), [0, 0.37, 0]).add(gem(0.055, 1, 1, 1, 3), eye(0xff3f8e), [0, 0.51, 0.15]);
  for (let i = 0; i < 3; i++) { const a = (i * Math.PI * 2) / 3 + Math.PI; k.add(box(0.05, 0.03, 0.2, 0.01), PLATE, [Math.sin(a) * 0.3, 0.52, Math.cos(a) * 0.3], [-0.25, a, 0]).add(gem(0.03), eye(0x4a8dff), [Math.sin(a) * 0.4, 0.55, Math.cos(a) * 0.4]); }
  return k.build();
}

function runner(): THREE.BufferGeometry {
  const k = new Kit().add(gem(0.14, 0.6, 0.65, 1.7), CHITIN, [0, 0.38, 0]).add(gem(0.08, 0.7, 0.7, 1.5), PLATE, [0, 0.45, 0.22]);
  k.add(box(0.07, 0.02, 0.03, 0.005), eye(0xb56bff), [0, 0.47, 0.31]).add(prism(4, 0.035, 0.004, 0.32), CHITIN, [0, 0.4, -0.18], [-1.75, 0, 0]);
  for (let i = 0; i < 3; i++) k.add(box(0.015, 0.09 - i * 0.015, 0.05, 0.004), eye(0xb56bff, 1.6), [0, 0.49 - i * 0.02, 0.04 - i * 0.1], [-0.5, 0, 0]);
  for (const s of [-1, 1]) {
    const swing = { amp: 0.17, phase: s > 0 ? Math.PI : 0, top: 0.38 };
    k.add(box(0.045, 0.22, 0.07, 0.015), PLATE, [s * 0.09, 0.29, -0.03], [0.5, 0, 0], swing).add(box(0.025, 0.24, 0.035, 0.008), BONE, [s * 0.1, 0.12, -0.02], [-0.35, 0, 0], swing);
  }
  return k.build();
}

function boss(): THREE.BufferGeometry {
  const k = new Kit().add(box(0.72, 0.26, 0.95, 0.1), CHITIN, [0, 0.52, -0.02]).add(prism(6, 0.46, 0.28, 0.22), PLATE, [0, 0.62, -0.08]);
  k.add(box(0.46, 0.2, 0.26, 0.06), BONE, [0, 0.5, 0.52]).add(box(0.34, 0.035, 0.03, 0.01), eye(0xff2a1f, 3.5), [0, 0.54, 0.655]);
  k.add(gem(0.14, 1, 0.8, 1, 3), eye(0xff2a1f, 2.2), [0, 0.86, -0.1]).add(ring(0.2, 0.03, 16), JOINT, [0, 0.84, -0.1], [Math.PI / 2, 0, 0]);
  for (const s of [-1, 1]) {
    k.add(prism(8, 0.13, 0.1, 0.12), JOINT, [s * 0.3, 0.68, 0.2]).add(box(0.15, 0.11, 0.2, 0.03), PLATE, [s * 0.3, 0.82, 0.18]);
    for (const b of [-1, 1]) k.add(tube(0.02, 0.3, 8), JOINT, [s * 0.3 + b * 0.035, 0.83, 0.4]);
    k.add(box(0.1, 0.2, 0.5, 0.04), PLATE, [s * 0.42, 0.56, -0.05], [0, 0, s * -0.35]).add(box(0.02, 0.05, 0.3, 0.005), eye(0xff2a1f, 1.5), [s * 0.475, 0.58, -0.05]);
    k.add(tube(0.07, 0.24, 10), JOINT, [s * 0.18, 0.66, -0.5]).add(tube(0.05, 0.02, 10), eye(0xff7a2a, 2), [s * 0.18, 0.66, -0.625]);
  }
  k.add(tube(0.045, 0.5, 10), JOINT, [0, 0.96, 0.18], [-0.08, 0, 0]);
  legs(k, 4, 0.48, 0.74, -0.38, 0.38, 0.085, 0.16);
  return k.build();
}

export const ENEMY_MODELS: Record<EnemyKind, () => THREE.BufferGeometry> = { swarm, crawler, drone, runner, boss };
/** Steps per cell walked; also how fast drones bob. */
export const GAIT: Record<EnemyKind, number> = { swarm: 16, crawler: 15, drone: 3, runner: 8, boss: 8 };
