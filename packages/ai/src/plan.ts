import {
  hpPips,
  NO_OWNER,
  NO_TILE,
  NO_UNIT,
  type TileIndex,
  type Unit,
  type UnitId,
} from '@tactics/engine';
import { underFire, unitValue, type Board } from './board';
import { costsFrom, costsTo, FAR } from './distance';
import { runningDry } from './fuel';
import { fightGoal, marchGoal, type GoalCache } from './goals';
import { buildingBias } from './preference';
import { reachesFight } from './production';
import {
  isCarrier,
  paceOf,
  planMeeting,
  rideField,
  turnsAboard,
  walkTurns,
  type Ride,
} from './transport';

/** Decisions that span the whole army, made once per position. */
export interface Plan {
  /** Property each capturing unit is heading for, including units aboard transports. */
  readonly captureTargets: ReadonlyMap<UnitId, TileIndex>;
  /** Capturable properties that no unit is heading for. */
  readonly unclaimed: readonly TileIndex[];
  /** Units able to capture, including ones that are repairing or aboard. */
  readonly capturers: number;
  /** Journeys by transport, by passenger. */
  readonly rides: ReadonlyMap<UnitId, Ride>;
  /** The same journeys, by transport. */
  readonly ferries: ReadonlyMap<UnitId, readonly Ride[]>;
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

/** How much the profile likes the building on `tile`, by the units it makes. */
function liking(board: Board, tile: TileIndex): number {
  const { ruleset, state, profile } = board;
  return buildingBias(ruleset, profile, ruleset.terrain[state.terrain[tile]!]!.builds);
}

/**
 * Funds-equivalent worth of owning the property on `tile`. A building that makes
 * units counts for more, scaled by how much the profile likes what it makes.
 */
export function propertyValue(board: Board, tile: TileIndex): number {
  const { ruleset, state, profile } = board;
  const terrain = ruleset.terrain[state.terrain[tile]!]!;
  let days = profile.captureIncomeDays;
  const gain = productionGain(board, tile);
  const bonus = gain === 'none' ? 0 : liking(board, tile);
  if (gain !== 'none') days += profile.productionBonusDays * bonus;
  if (gain === 'new') days += profile.newProductionDays * bonus;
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
  /** Turns to get there, less the property's priority. Lower pairs first. */
  readonly key: number;
  /** The transport it goes in, or null to walk. */
  readonly ride: Ride | null;
}

/** The fastest ride to the goal `walk` leads to, among carriers with room for `unit`. */
function fastestRide(
  board: Board,
  unit: Unit,
  walk: Int32Array,
  carriers: readonly Unit[],
  room: ReadonlyMap<UnitId, number>,
): Ride | null {
  let best: Ride | null = null;
  for (const carrier of carriers) {
    if ((room.get(carrier.id) ?? 0) <= 0) continue;
    if (board.ruleset.units[carrier.type]!.carries[unit.type] !== 1) continue;
    const ride = rideField(board, carrier.type, unit.type, walk);
    if (ride === null) continue;
    const meeting = planMeeting(board, carrier, unit, ride);
    if (meeting === null || (best !== null && meeting.turns >= best.turns)) continue;
    best = {
      passenger: unit.id,
      carrier: carrier.id,
      meet: meeting.meet,
      walk,
      ride,
      turns: meeting.turns,
    };
  }
  return best;
}

/** The journey of a unit already aboard, to the goal `walk` leads to, or null if it leads nowhere. */
function rideOn(board: Board, unit: Unit, walk: Int32Array): Ride | null {
  const carrier = board.state.units[unit.carrier];
  if (carrier === undefined || carrier.pos === NO_TILE) return null;
  const ride = rideField(board, carrier.type, unit.type, walk);
  if (ride === null) return null;
  const turns = turnsAboard(board.ruleset, carrier, ride);
  if (turns === Infinity) return null;
  return { passenger: unit.id, carrier: carrier.id, meet: carrier.pos, walk, ride, turns };
}

function priorityOf(board: Board, tile: TileIndex): number {
  const { ruleset, state, profile } = board;
  const terrain = ruleset.terrain[state.terrain[tile]!]!;
  let priority = 0;
  if (terrain.isHq) priority += profile.hqPriority;
  const gain = productionGain(board, tile);
  const bonus = gain === 'none' ? 0 : liking(board, tile);
  if (gain !== 'none') priority += profile.productionPriority * bonus;
  if (gain === 'new') priority += profile.newProductionPriority * bonus;
  if (state.owner[tile] !== NO_OWNER) priority += profile.enemyPropertyPriority;
  if (board.attackers[tile] !== undefined) priority -= profile.contestedPriority;
  return priority;
}

/**
 * Sends each capturing unit to a different property. Pairs are taken cheapest
 * first, where cost is turns to get there less a priority for HQs, production
 * buildings (more for one that builds new kinds of units) and enemy property,
 * plus a penalty for property under enemy guns. So buildings that make units are
 * taken before cities, each property gets the unit nearest it, and none double
 * up. A unit already capturing keeps its property.
 *
 * A capturer with a long walk, or none at all (a city across the sea), may ride
 * in a transport that has room, if that gets it there sooner; a unit aboard goes
 * on with its transport. Rides only go to property no enemy that could hurt the
 * capturer can fire on.
 */
function assignCaptures(
  board: Board,
  targets: readonly TileIndex[],
  capturers: readonly Unit[],
  carriers: readonly Unit[],
  room: Map<UnitId, number>,
  rides: Map<UnitId, Ride>,
): Map<UnitId, TileIndex> {
  const { ruleset, state, profile } = board;
  const pairs: Pairing[] = [];
  for (const unit of capturers) {
    const def = ruleset.units[unit.type]!;
    if (unit.pos === NO_TILE) {
      for (const tile of targets) {
        if (underFire(board, tile, unit.type)) continue;
        const ride = rideOn(board, unit, costsTo(ruleset, state, def.moveType, [tile]));
        if (ride === null) continue;
        pairs.push({ unit: unit.id, tile, key: ride.turns - priorityOf(board, tile), ride });
      }
      continue;
    }
    const capturing = isCapturing(board, unit);
    if (!capturing && needsRepair(board, unit)) continue;
    const costs = costsFrom(ruleset, state, def.moveType, [unit.pos]);
    const pace = paceOf(ruleset, unit.type);
    for (const tile of targets) {
      const cost = costs[tile]!;
      if (capturing && tile === unit.pos) {
        pairs.push({ unit: unit.id, tile, key: -FAR, ride: null });
        continue;
      }
      const priority = priorityOf(board, tile);
      if (cost < FAR) pairs.push({ unit: unit.id, tile, key: cost / pace - priority, ride: null });
      const walking = walkTurns(ruleset, unit.type, cost);
      // A capturer set down under enemy guns is lost before it can finish.
      if (carriers.length === 0 || walking <= profile.minRideTurns) continue;
      if (underFire(board, tile, unit.type)) continue;
      const walk = costsTo(ruleset, state, def.moveType, [tile]);
      const ride = fastestRide(board, unit, walk, carriers, room);
      if (ride !== null && ride.turns + profile.rideMargin <= walking) {
        pairs.push({ unit: unit.id, tile, key: ride.turns - priority, ride });
      }
    }
  }
  pairs.sort((a, b) => a.key - b.key || a.unit - b.unit || a.tile - b.tile);

  const captureTargets = new Map<UnitId, TileIndex>();
  const claimed = new Set<TileIndex>();
  for (const pair of pairs) {
    if (captureTargets.has(pair.unit) || claimed.has(pair.tile)) continue;
    const ride = pair.ride;
    const boarding = ride !== null && state.units[pair.unit]!.pos !== NO_TILE;
    if (boarding && (room.get(ride.carrier) ?? 0) <= 0) continue;
    captureTargets.set(pair.unit, pair.tile);
    claimed.add(pair.tile);
    if (ride === null) continue;
    rides.set(pair.unit, ride);
    if (boarding) room.set(ride.carrier, room.get(ride.carrier)! - 1);
  }
  return captureTargets;
}

/**
 * Rides for units that fight: one aboard goes on toward the fight, and one whose
 * walk there is long (or impossible, from an island) takes a transport that still
 * has room, the units that would save the most first.
 */
function assignFightRides(
  board: Board,
  carriers: readonly Unit[],
  room: Map<UnitId, number>,
  rides: Map<UnitId, Ride>,
): void {
  const { ruleset, profile } = board;
  const cache: GoalCache = new Map();
  const goalOf = (unit: Unit) => {
    const def = ruleset.units[unit.type]!;
    const fight = def.maxRange > 0 ? fightGoal(board, unit.type, cache) : null;
    // A profile that defends does not ride out to march on the enemy.
    if (fight !== null || board.profile.defendRadius !== Infinity) return fight;
    return marchGoal(board, def.moveType, cache);
  };
  const wanted: { ride: Ride; saving: number }[] = [];
  for (const unit of [...board.mine, ...board.carried]) {
    const def = ruleset.units[unit.type]!;
    if (rides.has(unit.id) || def.canCapture || def.capacity > 0) continue;
    if (unit.pos !== NO_TILE && (unit.moved || needsRepair(board, unit))) continue;
    const walk = goalOf(unit);
    if (walk === null) continue;
    if (unit.pos === NO_TILE) {
      const ride = rideOn(board, unit, walk);
      if (ride !== null) rides.set(unit.id, ride);
      continue;
    }
    const walking = walkTurns(ruleset, unit.type, walk[unit.pos]!);
    if (carriers.length === 0 || walking <= profile.minRideTurns) continue;
    const ride = fastestRide(board, unit, walk, carriers, room);
    if (ride === null || ride.turns + profile.fightRideMargin > walking) continue;
    const saved = Math.min(walking, profile.rideHorizon) - ride.turns;
    wanted.push({ ride, saving: saved * unitValue(ruleset, board.state, unit) });
  }
  wanted.sort((a, b) => b.saving - a.saving || a.ride.passenger - b.ride.passenger);
  for (const { ride } of wanted) {
    if ((room.get(ride.carrier) ?? 0) <= 0) continue;
    rides.set(ride.passenger, ride);
    room.set(ride.carrier, room.get(ride.carrier)! - 1);
  }
}

/**
 * Plans the army's captures and rides for this position: which property each
 * capturer heads for, and which units go by transport.
 */
export function makePlan(board: Board): Plan {
  const { ruleset, state, me } = board;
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

  // Transports in working order, and the room each has for passengers to pick up.
  const carriers = board.mine.filter(
    (unit) => isCarrier(ruleset, unit.type) && !needsRepair(board, unit),
  );
  const room = new Map<UnitId, number>();
  for (const carrier of carriers) {
    room.set(carrier.id, ruleset.units[carrier.type]!.capacity - carrier.cargo.length);
  }

  const capturers = [...board.mine, ...board.carried].filter(
    (unit) => ruleset.units[unit.type]!.canCapture,
  );
  const rides = new Map<UnitId, Ride>();
  const captureTargets = assignCaptures(board, targets, capturers, carriers, room, rides);
  assignFightRides(board, carriers, room, rides);

  const ferries = new Map<UnitId, Ride[]>();
  for (const ride of rides.values()) {
    const list = ferries.get(ride.carrier);
    if (list === undefined) ferries.set(ride.carrier, [ride]);
    else list.push(ride);
  }
  const claimed = new Set(captureTargets.values());
  return {
    captureTargets,
    unclaimed: targets.filter((tile) => !claimed.has(tile)),
    capturers: capturers.length,
    rides,
    ferries,
  };
}
