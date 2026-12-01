import { hpPips, NO_OWNER, NO_UNIT, type TileIndex, type Unit, type UnitId } from '@tactics/engine';
import type { Board } from './board';
import { costsFrom, FAR } from './distance';
import { runningDry } from './fuel';
import { reachesFight } from './production';

/** Decisions that span the whole army, made once per position. */
export interface Plan {
  /** Property each capturing unit is heading for. */
  readonly captureTargets: ReadonlyMap<UnitId, TileIndex>;
  /** Capturable properties that no unit is heading for. */
  readonly unclaimed: number;
  /** Units able to capture, including ones that are repairing. */
  readonly capturers: number;
}

/**
 * What owning a building adds to the army: `none` if it builds no unit that could
 * get into the fight from there, `new` if it builds kinds of units none of our
 * other buildings can, else `more` of what we can build already.
 */
export type ProductionGain = 'none' | 'more' | 'new';

const gains = new WeakMap<Board, Map<TileIndex, ProductionGain>>();

function findProductionGain(board: Board, tile: TileIndex): ProductionGain {
  const { ruleset, state, me } = board;
  const builds = ruleset.terrain[state.terrain[tile]!]!.builds;
  if (builds.length === 0) return 'none';
  const owned = new Set<number>();
  for (let other = 0; other < state.owner.length; other++) {
    if (other === tile || state.owner[other] !== me) continue;
    for (const unitType of ruleset.terrain[state.terrain[other]!]!.builds) owned.add(unitType);
  }
  const fields = new Map<number, Int32Array>();
  let gain: ProductionGain = 'none';
  for (const unitType of builds) {
    if (!reachesFight(board, unitType, tile, fields)) continue;
    if (!owned.has(unitType)) return 'new';
    gain = 'more';
  }
  return gain;
}

/** What owning the building on `tile` would add, worked out once per decision. */
export function productionGain(board: Board, tile: TileIndex): ProductionGain {
  let byTile = gains.get(board);
  if (byTile === undefined) {
    byTile = new Map();
    gains.set(board, byTile);
  }
  let gain = byTile.get(tile);
  if (gain === undefined) {
    gain = findProductionGain(board, tile);
    byTile.set(tile, gain);
  }
  return gain;
}

/** Funds-equivalent worth of owning the property on `tile`. */
export function propertyValue(board: Board, tile: TileIndex): number {
  const { ruleset, state, profile } = board;
  const terrain = ruleset.terrain[state.terrain[tile]!]!;
  let days = profile.captureIncomeDays;
  const gain = productionGain(board, tile);
  if (gain !== 'none') days += profile.productionBonusDays;
  if (gain === 'new') days += profile.newProductionDays;
  if (terrain.isHq) days += profile.hqBonusDays;
  const owner = state.owner[tile]!;
  if (owner !== NO_OWNER && owner !== board.me) days *= profile.enemyPropertyFactor;
  return days * board.income;
}

/** True if the unit is worn down enough that only a property can put it right. */
export function isWornDown(board: Board, unit: Unit): boolean {
  return hpPips(board.ruleset, unit.hp) <= board.profile.retreatPips;
}

/**
 * True if the unit must refill before it goes on: low on fuel, out of ammo, or an
 * aircraft or ship whose fuel will soon only just get it home. A supply unit can
 * put that right as well as a property can.
 */
export function needsSupply(board: Board, unit: Unit): boolean {
  const def = board.ruleset.units[unit.type]!;
  return (
    unit.fuel <= def.maxFuel * board.profile.lowFuel ||
    (def.maxAmmo > 0 && unit.ammo === 0) ||
    runningDry(board, unit)
  );
}

/** True if the unit should break off for repair or supply. */
export function needsRepair(board: Board, unit: Unit): boolean {
  return isWornDown(board, unit) || needsSupply(board, unit);
}

/** True if `unit` is partway through capturing the property it stands on. */
export function isCapturing(board: Board, unit: Unit): boolean {
  const { ruleset, state } = board;
  return (
    ruleset.terrain[state.terrain[unit.pos]!]!.isProperty &&
    state.owner[unit.pos] !== unit.owner &&
    state.capture[unit.pos]! < ruleset.rules.capturePoints
  );
}

interface Pairing {
  readonly unit: UnitId;
  readonly tile: TileIndex;
  /** Turns of walking, less the property's priority. Lower pairs first. */
  readonly key: number;
}

/**
 * Sends each capturing unit to a different property. Pairs are taken cheapest
 * first, where cost is turns of walking less a priority for HQs, production
 * buildings (more for one that builds new kinds of units) and enemy property,
 * plus a penalty for property under enemy guns. So buildings that make units are
 * taken before cities, each property gets the unit nearest it, and none double
 * up. A unit already capturing keeps its property.
 */
export function makePlan(board: Board): Plan {
  const { ruleset, state, profile, me } = board;
  const tileCount = state.width * state.height;

  const targets: TileIndex[] = [];
  for (let tile = 0; tile < tileCount; tile++) {
    const terrain = ruleset.terrain[state.terrain[tile]!]!;
    if (!terrain.isProperty || state.owner[tile] === me) continue;
    const occupant = state.occupant[tile]!;
    // A property an enemy stands on cannot be captured until it moves.
    if (occupant !== NO_UNIT && state.units[occupant]!.owner !== me) continue;
    targets.push(tile);
  }

  const capturers = board.mine.filter((unit) => ruleset.units[unit.type]!.canCapture);
  const pairs: Pairing[] = [];
  for (const unit of capturers) {
    const capturing = isCapturing(board, unit);
    if (!capturing && needsRepair(board, unit)) continue;
    const def = ruleset.units[unit.type]!;
    const costs = costsFrom(ruleset, state, def.moveType, [unit.pos]);
    const pace = Math.max(1, def.movePoints);
    for (const tile of targets) {
      const cost = costs[tile]!;
      if (cost >= FAR) continue;
      if (capturing && tile === unit.pos) {
        pairs.push({ unit: unit.id, tile, key: -FAR });
        continue;
      }
      const terrain = ruleset.terrain[state.terrain[tile]!]!;
      let priority = 0;
      if (terrain.isHq) priority += profile.hqPriority;
      const gain = productionGain(board, tile);
      if (gain !== 'none') priority += profile.productionPriority;
      if (gain === 'new') priority += profile.newProductionPriority;
      if (state.owner[tile] !== NO_OWNER) priority += profile.enemyPropertyPriority;
      if (board.attackers[tile] !== undefined) priority -= profile.contestedPriority;
      pairs.push({ unit: unit.id, tile, key: cost / pace - priority });
    }
  }
  pairs.sort((a, b) => a.key - b.key || a.unit - b.unit || a.tile - b.tile);

  const captureTargets = new Map<UnitId, TileIndex>();
  const claimed = new Set<TileIndex>();
  for (const pair of pairs) {
    if (captureTargets.has(pair.unit) || claimed.has(pair.tile)) continue;
    captureTargets.set(pair.unit, pair.tile);
    claimed.add(pair.tile);
  }
  return {
    captureTargets,
    unclaimed: targets.length - claimed.size,
    capturers: capturers.length,
  };
}
