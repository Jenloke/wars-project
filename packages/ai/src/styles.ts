import { DEFAULT_PROFILE, type AiProfile, type Role } from './profile';

/**
 * Playstyles: named profiles a player can pick for each computer side. Each is
 * the default profile with a few weights changed, so every style still plays the
 * whole game (captures, fights, transports, supply) and differs in what it
 * favours. Styles name unit classes by selector ("air", "naval", "ground",
 * "indirect", "direct"); on a ruleset or map without a class, a style that
 * favours it plays much like the balanced one.
 */
export interface AiStyle {
  readonly id: string;
  readonly name: string;
  /** One line for the player choosing an opponent. */
  readonly summary: string;
  readonly profile: AiProfile;
}

type ProfilePatch = Partial<Omit<AiProfile, 'progress' | 'danger'>> & {
  readonly progress?: Partial<Record<Role, number>>;
  readonly danger?: Partial<Record<Role, number>>;
};

function style(id: string, name: string, summary: string, patch: ProfilePatch): AiStyle {
  const profile: AiProfile = {
    ...DEFAULT_PROFILE,
    ...patch,
    progress: { ...DEFAULT_PROFILE.progress, ...patch.progress },
    danger: { ...DEFAULT_PROFILE.danger, ...patch.danger },
  };
  return { id, name, summary, profile };
}

export const DEFAULT_STYLE_ID = 'balanced';

/** Every playstyle, in the order they are offered. */
export const AI_STYLES: readonly AiStyle[] = [
  style(
    DEFAULT_STYLE_ID,
    'Balanced',
    'Captures, fights and builds to counter whatever it faces.',
    {},
  ),
  style(
    'aggressive',
    'Aggressive',
    'Presses the attack, takes risky trades and goes for your HQ.',
    {
      minCaution: 0.3,
      maxCaution: 0.9,
      killBonus: 0.8,
      attackExposure: 0.1,
      counterCredit: 0.7,
      progress: { fight: 0.5, artillery: 0.4, march: 0.5 },
      danger: { fight: 0.3, march: 0.3, capture: 0.45 },
      retreatPips: 2,
      hqPriority: 3,
      enemyPropertyPriority: 1.5,
      mix: { direct: 0.6, indirect: 0.1 },
      bankValue: 0.7,
      saveTurns: 1,
    },
  ),
  style('defensive', 'Defensive', 'Holds a line around its buildings and makes you come to it.', {
    defendRadius: 5,
    minCaution: 1,
    maxCaution: 2,
    terrainStar: 0.04,
    guardHqDays: 15,
    retreatPips: 4,
    attackExposure: 0.5,
    contestedPriority: 3,
    enemyPropertyPriority: 0,
    maxCapturers: 4,
    mix: { indirect: 0.35 },
    danger: { fight: 0.8, artillery: 1.5 },
  }),
  style(
    'income',
    'Income',
    'Takes every building it can, ferrying capturers far and wide, to outspend you later.',
    {
      maxCapturers: 12,
      captureNeedDays: 6,
      captureIncomeDays: 5,
      captureExposure: 0.15,
      contestedPriority: 0.5,
      enemyPropertyPriority: 1,
      ferryValue: 4,
      maxCarriers: 3,
      minRideTurns: 1,
      danger: { capture: 0.4 },
    },
  ),
  style('saving', 'Saving', 'Saves up for a few strong, expensive units over many cheap ones.', {
    bankValue: 0.95,
    saveTurns: 4,
    saveDiscount: 0.92,
    costBias: 0.6,
    diversity: 0.2,
    maxCapturers: 4,
  }),
  style('swarm', 'Swarm', 'Spends everything at once on as many cheap units as it can field.', {
    bankValue: 0.3,
    saveTurns: 0,
    costBias: -0.6,
    diversity: 0.15,
    maxCapturers: 10,
    mixWeight: 2,
  }),
  style(
    'indirect',
    'Indirect fire',
    'Shells you from afar with artillery, rockets and battleships behind a screen.',
    {
      bias: { indirect: 1.5 },
      mix: { indirect: 0.45, direct: 0.35 },
      mixWeight: 5,
      indirectInitiative: 0.6,
      progress: { fight: 0.2 },
      danger: { artillery: 1.6 },
    },
  ),
  style('direct', 'Direct fire', 'Closes in with tanks and other direct-fire units.', {
    bias: { direct: 1.4, indirect: 0.4 },
    mix: { direct: 0.85 },
    progress: { fight: 0.45 },
    danger: { fight: 0.4 },
  }),
  style('air', 'Air', 'Takes airports first and fights from the sky.', {
    bias: { air: 1.8, ground: 0.8, naval: 0.7 },
    mix: { air: 0.6, indirect: 0.1 },
    mixWeight: 5,
    maxCarriers: 3,
  }),
  style('sea', 'Sea', 'Takes ports first and fights from the water.', {
    bias: { naval: 1.8, ground: 0.85, air: 0.8 },
    mix: { naval: 0.55, indirect: 0.1 },
    mixWeight: 5,
  }),
  style('land', 'Land', 'Fights on the ground, with aircraft and ships only to carry troops.', {
    bias: { ground: 1.3, air: 0.2, naval: 0.2 },
    mix: { ground: 0.95, indirect: 0.2 },
  }),
  style('blitz', 'Blitz', 'Builds fast units and strikes early, before you are ready.', {
    speedBias: 1.2,
    minCaution: 0.4,
    maxCaution: 1,
    progress: { fight: 0.5, march: 0.5, capture: 0.6 },
    enemyPropertyPriority: 1.5,
    mix: { direct: 0.8 },
    bankValue: 0.6,
    saveTurns: 0,
  }),
];

/** The playstyle with this id; the balanced one for an id it does not know, or none. */
export function styleById(id: string | undefined): AiStyle {
  return AI_STYLES.find((candidate) => candidate.id === id) ?? AI_STYLES[0]!;
}

/** The profile a computer side plays with, by its playstyle id. */
export function profileFor(id: string | undefined): AiProfile {
  return styleById(id).profile;
}
