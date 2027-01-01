export type EnemyKind = 'swarm' | 'crawler' | 'drone' | 'runner' | 'boss';

export interface EnemySpec {
  kind: EnemyKind;
  name: string;
  hp: number;
  /** Energy shield as a share of full health. */
  shield: number;
  /** Cells per second. */
  speed: number;
  /** Share of damage the hull turns away. */
  armor: number;
  reward: number;
  /** Lives lost when it reaches the core. */
  toll: number;
  radius: number;
}

export const ENEMIES: Record<EnemyKind, EnemySpec> = {
  swarm: { kind: 'swarm', name: 'Swarmling', hp: 22, shield: 0, speed: 1.5, armor: 0, reward: 3, toll: 1, radius: 0.2 },
  crawler: { kind: 'crawler', name: 'Armored Crawler', hp: 120, shield: 0, speed: 0.75, armor: 0.45, reward: 11, toll: 2, radius: 0.34 },
  drone: { kind: 'drone', name: 'Shielded Hover-Drone', hp: 60, shield: 1, speed: 1.05, armor: 0, reward: 9, toll: 1, radius: 0.28 },
  runner: { kind: 'runner', name: 'Phase Runner', hp: 48, shield: 0, speed: 1.1, armor: 0, reward: 7, toll: 1, radius: 0.22 },
  boss: { kind: 'boss', name: 'Juggernaut', hp: 1250, shield: 0, speed: 0.48, armor: 0.3, reward: 130, toll: 10, radius: 0.62 },
};

/** Shields start to come back after this long without a hit, at this share of full per second. */
export const SHIELD_DELAY = 2.5;
export const SHIELD_REGEN = 0.2;
/** Phase Runners sprint for SPRINT_TIME in every SPRINT_EVERY seconds. */
export const SPRINT_EVERY = 3.2;
export const SPRINT_TIME = 0.9;
export const SPRINT_BOOST = 2.6;
/** How much of a slow reaches a Juggernaut. */
export const BOSS_CHILL = 0.5;
/** Each further emitter adds this much on top of the strongest slow, up to the cap. */
export const CHILL_STACK = 0.08;
export const CHILL_CAP = 0.7;
export const CHILL_TIME = 1.7;
