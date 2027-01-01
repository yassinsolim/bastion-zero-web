export type TurretKind = 'pulse' | 'tesla' | 'laser' | 'cryo' | 'mortar' | 'rail';
export type Mode = 'first' | 'strong' | 'close' | 'weak';
export const MODES: readonly Mode[] = ['first', 'strong', 'close', 'weak'];

export interface TierSpec {
  /** Price of this tier alone. */
  cost: number;
  /** Per hit, or per second for the laser. */
  damage: number;
  range: number;
  /** Shots per second. */
  rate: number;
  /** Tesla: enemies hit by one discharge. */
  chain?: number;
  /** Cryo: share of speed taken away. */
  slow?: number;
  /** Mortar: blast radius. */
  splash?: number;
}

export interface TurretSpec {
  kind: TurretKind;
  name: string;
  /** One word for tight places. */
  short: string;
  role: string;
  /** Share of an enemy's armor this weapon ignores. */
  pierce: number;
  /** Damage multiplier against energy shields. */
  vsShield: number;
  tiers: readonly [TierSpec, TierSpec, TierSpec];
}

export const TURRETS: Record<TurretKind, TurretSpec> = {
  pulse: {
    kind: 'pulse', name: 'Pulse Autocannon', short: 'Pulse', role: 'Cheap and fast. Your maze walls that shoot.', pierce: 0, vsShield: 1,
    tiers: [
      { cost: 30, damage: 6, range: 2.6, rate: 3 },
      { cost: 45, damage: 11, range: 2.9, rate: 4 },
      { cost: 110, damage: 20, range: 3.2, rate: 5.5 },
    ],
  },
  tesla: {
    kind: 'tesla', name: 'Tesla Arc Spire', short: 'Tesla', role: 'Lightning jumps through packs and strips shields.', pierce: 0.2, vsShield: 2.5,
    tiers: [
      { cost: 110, damage: 20, range: 2.5, rate: 1, chain: 3 },
      { cost: 130, damage: 38, range: 2.8, rate: 1.1, chain: 4 },
      { cost: 260, damage: 74, range: 3.1, rate: 1.25, chain: 5 },
    ],
  },
  laser: {
    kind: 'laser', name: 'Thermal Laser Prism', short: 'Laser', role: 'Burns up to 3× hotter the longer it holds one target.', pierce: 0.7, vsShield: 0.8,
    tiers: [
      { cost: 140, damage: 20, range: 3, rate: 0 },
      { cost: 160, damage: 40, range: 3.3, rate: 0 },
      { cost: 320, damage: 84, range: 3.6, rate: 0 },
    ],
  },
  cryo: {
    kind: 'cryo', name: 'Cryo Frost Emitter', short: 'Cryo', role: 'Slows everything near it. Frozen armor cracks under mortars and railguns.', pierce: 1, vsShield: 1,
    tiers: [
      { cost: 80, damage: 3, range: 1.9, rate: 0.8, slow: 0.35 },
      { cost: 90, damage: 7, range: 2.2, rate: 0.85, slow: 0.45 },
      { cost: 180, damage: 16, range: 2.5, rate: 0.9, slow: 0.55 },
    ],
  },
  mortar: {
    kind: 'mortar', name: 'Plasma Mortar', short: 'Mortar', role: 'Shells arc over walls and hit whole groups. Cannot hit close by.', pierce: 0.35, vsShield: 1,
    tiers: [
      { cost: 130, damage: 38, range: 4.8, rate: 0.5, splash: 1.1 },
      { cost: 150, damage: 76, range: 5.2, rate: 0.55, splash: 1.3 },
      { cost: 300, damage: 155, range: 5.7, rate: 0.6, splash: 1.55 },
    ],
  },
  rail: {
    kind: 'rail', name: 'HV Railgun', short: 'Railgun', role: 'One shot through a whole line, straight past armor.', pierce: 1, vsShield: 0.7,
    tiers: [
      { cost: 200, damage: 110, range: 6.5, rate: 0.36 },
      { cost: 230, damage: 230, range: 7.3, rate: 0.4 },
      { cost: 460, damage: 440, range: 8.2, rate: 0.45 },
    ],
  },
};
export const KINDS = Object.keys(TURRETS) as TurretKind[];

export const SELL_SHARE = 0.75;
export const LEDGE_RANGE = 1.2;
export const MORTAR_MIN_RANGE = 1.5;
export const CHAIN_JUMP = 1.9;
export const CHAIN_FALLOFF = 0.85;
export const LASER_RAMP_TIME = 3;
export const LASER_RAMP_MAX = 3;
export const RAIL_WIDTH = 0.38;
/** Mortar and railgun damage multiplier against chilled enemies. */
export const SHATTER = 1.25;

export const sellValue = (spent: number): number => Math.floor(spent * SELL_SHARE);
/** Laser damage multiplier after holding one target for `held` seconds. */
export const laserRamp = (held: number): number => 1 + (LASER_RAMP_MAX - 1) * Math.min(1, held / LASER_RAMP_TIME);
