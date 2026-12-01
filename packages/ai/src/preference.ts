import { unitMatches, type CompiledRuleset } from '@tactics/engine';
import type { AiProfile } from './profile';

/**
 * How much a profile likes units of `unitType`: the product of its `bias` for
 * every class the unit belongs to. Classes are unit selectors, so a profile can
 * favour "air" or "indirect" without naming units; one a ruleset lacks is ignored.
 */
export function classBias(ruleset: CompiledRuleset, profile: AiProfile, unitType: number): number {
  let bias = 1;
  for (const [selector, factor] of Object.entries(profile.bias)) {
    if (unitMatches(ruleset, unitType, selector)) bias *= factor;
  }
  return bias;
}

/** How much a profile likes a building that makes `builds`: as much as its favourite among them. */
export function buildingBias(
  ruleset: CompiledRuleset,
  profile: AiProfile,
  builds: readonly number[],
): number {
  let best = 0;
  for (const unitType of builds) best = Math.max(best, classBias(ruleset, profile, unitType));
  return builds.length > 0 ? best : 1;
}

/** What a profile's taste in units is measured against. */
export interface Typical {
  /** What a typical unit costs and how far it moves. */
  readonly cost: number;
  readonly movePoints: number;
  /** The class bias of the profile's favourite armed unit that our buildings can make. */
  readonly bestBias: number;
}

/**
 * How much a profile likes units of `unitType` for a fight: its class bias, then
 * its taste for expensive or cheap units and for fast ones, each a power of how
 * the unit compares with a typical one. When none of the classes it favours can
 * be built (an air force with no airport), its favourite of what can be counts
 * as a neutral unit would, so it still builds an army.
 */
export function unitPreference(
  ruleset: CompiledRuleset,
  profile: AiProfile,
  unitType: number,
  typical: Typical,
): number {
  const def = ruleset.units[unitType]!;
  let preference = classBias(ruleset, profile, unitType);
  if (typical.bestBias > 0 && typical.bestBias < 1) preference /= typical.bestBias;
  if (profile.costBias !== 0 && typical.cost > 0) {
    preference *= (Math.max(1, def.cost) / typical.cost) ** profile.costBias;
  }
  if (profile.speedBias !== 0 && typical.movePoints > 0) {
    preference *= (Math.max(1, def.movePoints) / typical.movePoints) ** profile.speedBias;
  }
  return preference;
}
