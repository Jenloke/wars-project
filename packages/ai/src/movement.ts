import {
  canLoadInto,
  defenceStars,
  isIndirect,
  NO_TILE,
  pathTo,
  unitCost,
  UNREACHABLE,
  type Action,
  type TileIndex,
  type Unit,
} from '@tactics/engine';
import { dangerAt, reachOf, standTiles, unitValue, type Board } from './board';
import { costsTo } from './distance';
import { fuelToReturn, runningDry } from './fuel';
import {
  besideGoal,
  fightGoal,
  guardGoal,
  leadsSomewhere,
  marchGoal,
  retreatGoal,
  standbyGoal,
  supportGoal,
  type GoalCache,
} from './goals';
import { isWornDown, needsRepair, type Plan } from './plan';
import type { Role } from './profile';
import { findUnload } from './transport';

/** Where a unit is heading when it has nothing to attack or capture. */
export interface Orders {
  readonly role: Role;
  /** Per tile: movement cost from there to the goal, or `FAR`. */
  readonly goal: Int32Array;
}

/**
 * Picks a unit's role, in order: repair when worn down; for a transport, carry its
 * cargo on or go to pick up a passenger; for a passenger, walk to where it will be
 * picked up; walk to its assigned property, close in on enemies, escort friends
 * (supply units), stay near units it could carry (idle transports), march on
 * enemy property (or, for a profile that defends, wait around its buildings),
 * and finally step off a base it is blocking. Null if it has nowhere useful to go.
 */
export function ordersFor(board: Board, plan: Plan, unit: Unit, cache: GoalCache): Orders | null {
  const { ruleset, state } = board;
  const def = ruleset.units[unit.type]!;

  if (needsRepair(board, unit)) {
    // A supply unit may move or be lost before it refills, which an aircraft or
    // ship short of fuel cannot afford: those go home to a property.
    const refillOnly = !isWornDown(board, unit) && !def.lostWithoutFuel;
    const goal = retreatGoal(board, unit, refillOnly);
    if (leadsSomewhere(goal, unit.pos)) return { role: 'retreat', goal };
  }
  const ferry = plan.ferries.get(unit.id);
  if (ferry !== undefined) {
    // Cargo aboard comes first: the journey that ends soonest.
    let aboard = null;
    for (const ride of ferry) {
      if (unit.cargo.includes(ride.passenger) && (aboard === null || ride.turns < aboard.turns)) {
        aboard = ride;
      }
    }
    if (aboard !== null) return { role: 'ferry', goal: aboard.ride };
    const goal = costsTo(ruleset, state, def.moveType, [ferry[0]!.meet]);
    if (leadsSomewhere(goal, unit.pos)) return { role: 'pickup', goal };
  }
  const ride = plan.rides.get(unit.id);
  if (ride !== undefined) {
    const goal = besideGoal(board, def.moveType, ride.meet);
    if (leadsSomewhere(goal, unit.pos)) return { role: 'board', goal };
  }
  const target = plan.captureTargets.get(unit.id);
  if (target !== undefined) {
    const goal = costsTo(ruleset, state, def.moveType, [target]);
    if (leadsSomewhere(goal, unit.pos)) return { role: 'capture', goal };
  }
  if (def.maxRange > 0) {
    const goal = fightGoal(board, unit.type, cache);
    if (leadsSomewhere(goal, unit.pos)) {
      return { role: isIndirect(ruleset, unit.type) ? 'artillery' : 'fight', goal };
    }
  }
  if (def.canSupply) {
    const goal = supportGoal(board, def.moveType, cache);
    if (leadsSomewhere(goal, unit.pos)) return { role: 'support', goal };
  }
  // A transport with nothing to carry and no gun has no business at the front.
  const idleCarrier = def.capacity > 0 && def.maxRange === 0;
  if (idleCarrier) {
    const goal = standbyGoal(board, unit.type, cache);
    if (leadsSomewhere(goal, unit.pos)) return { role: 'standby', goal };
  }
  // A profile that defends waits around its buildings instead of marching out.
  if (!idleCarrier && board.profile.defendRadius !== Infinity) {
    const goal = guardGoal(board, def.moveType, cache);
    if (leadsSomewhere(goal, unit.pos)) return { role: 'guard', goal };
  }
  const marching = !idleCarrier && board.profile.defendRadius === Infinity;
  const goal = marching ? marchGoal(board, def.moveType, cache) : null;
  if (leadsSomewhere(goal, unit.pos)) return { role: 'march', goal };
  // Nowhere to go, but a unit left on a base stops it building.
  const terrain = ruleset.terrain[state.terrain[unit.pos]!]!;
  if (state.owner[unit.pos] === board.me && terrain.builds.length > 0) {
    return { role: 'hold', goal: new Int32Array(state.width * state.height) };
  }
  return null;
}

/** Facts about the position that every move is judged against. */
interface MoveContext {
  /** True if the AI could afford to build this turn, so bases should be left clear. */
  readonly canBuild: boolean;
  /**
   * Per tile: the move types (as a bit set) of worn-down friends that could repair
   * or refuel on it. Units that cannot use such a tile themselves keep off it.
   */
  readonly reserved: Uint32Array;
  /** Property each of our capturers is heading for, and the capturer: others keep off it. */
  readonly claimedBy: ReadonlyMap<TileIndex, number>;
}

/**
 * Owned properties where a friend that needs repair (or fuel) could be serviced,
 * marked with the move types it is needed for.
 */
function reservedTiles(board: Board): Uint32Array {
  const { ruleset, state, me } = board;
  const reserved = new Uint32Array(state.width * state.height);
  let needs = 0;
  for (const unit of board.mine) {
    if (needsRepair(board, unit)) needs |= 1 << ruleset.units[unit.type]!.moveType;
  }
  if (needs === 0) return reserved;
  for (let tile = 0; tile < reserved.length; tile++) {
    if (state.owner[tile] !== me) continue;
    const repairs = ruleset.terrain[state.terrain[tile]!]!.repairs;
    for (let moveType = 0; moveType < repairs.length; moveType++) {
      if ((needs & (1 << moveType)) !== 0 && repairs[moveType] === 1)
        reserved[tile]! |= 1 << moveType;
    }
  }
  return reserved;
}

/** True if `unit` should keep off `tile`, which a friend needs and it cannot use. */
function keepsOff(board: Board, unit: Unit, tile: TileIndex, context: MoveContext): boolean {
  const own = 1 << board.ruleset.units[unit.type]!.moveType;
  return context.reserved[tile] !== 0 && (context.reserved[tile]! & own) === 0;
}

/**
 * Whether a unit that can dive should be under once it stands on `tile`, having
 * spent `cost` fuel getting there; null for units that cannot dive. Diving keeps
 * it out of reach of most attackers but burns fuel fast, so it stays up when
 * nothing that could hit it surfaced is near, or when the dived burn would leave
 * it unable to get home.
 */
function diveAt(board: Board, unit: Unit, tile: TileIndex, cost: number): boolean | null {
  if (!board.ruleset.units[unit.type]!.canDive) return null;
  const under: Unit = { ...unit, dived: true, fuel: unit.fuel - cost };
  if (runningDry(board, under, tile)) return false;
  const exposed = dangerAt(board, { ...unit, dived: false }, tile, unit.hp);
  return exposed > dangerAt(board, under, tile, unit.hp);
}

/** The unit as it would stand on `tile`: dived or not, as `diveAt` decides. */
function asItWouldStand(board: Board, unit: Unit, tile: TileIndex): Unit {
  const dive = diveAt(board, unit, tile, 0);
  return dive === null || dive === unit.dived ? unit : { ...unit, dived: dive };
}

/** The order that takes `unit` along `path` to `tile`: a move, or a dive or surface there. */
function orderAlong(
  board: Board,
  unit: Unit,
  path: TileIndex[],
  tile: TileIndex,
  cost: number,
): Action {
  const dive = diveAt(board, unit, tile, cost);
  if (dive === true && !unit.dived) return { type: 'Dive', unit: unit.id, path };
  if (dive === false && unit.dived) return { type: 'Surface', unit: unit.id, path };
  return { type: 'Move', unit: unit.id, path };
}

/** A dive or surface without moving, if the unit should change where it stands. */
function diveInPlace(board: Board, unit: Unit): Action | null {
  const dive = diveAt(board, unit, unit.pos, 0);
  if (dive === null || dive === unit.dived) return null;
  return { type: dive ? 'Dive' : 'Surface', unit: unit.id, path: [] };
}

function tileScore(
  board: Board,
  unit: Unit,
  orders: Orders,
  tile: TileIndex,
  context: MoveContext,
): number {
  const { ruleset, state, profile } = board;
  const def = ruleset.units[unit.type]!;
  const terrain = ruleset.terrain[state.terrain[tile]!]!;
  const worth = unitValue(ruleset, state, unit);

  let score =
    -(orders.goal[tile]! / Math.max(1, def.movePoints)) * profile.progress[orders.role] * worth;
  const standing = asItWouldStand(board, unit, tile);
  score -= profile.danger[orders.role] * board.caution * dangerAt(board, standing, tile, unit.hp);
  score += profile.terrainStar * defenceStars(ruleset, state, unit.type, tile) * worth;
  if (state.owner[tile] === board.me) {
    // A building left clear can build, unless this unit has come to it for repairs.
    const repairsHere = orders.role === 'retreat' && terrain.repairs[def.moveType] === 1;
    if (context.canBuild && terrain.builds.length > 0 && !repairsHere) {
      score -= profile.blockBaseDays * board.income;
    }
    // Standing on our HQ is the surest way to stop an enemy capturing it.
    if (terrain.isHq && board.captureReach[tile] === 1) score += profile.guardHqDays * board.income;
  }
  // A unit parked on a property one of our capturers is heading for keeps it out.
  const capturer = context.claimedBy.get(tile);
  if (capturer !== undefined && capturer !== unit.id) {
    score -= profile.blockCaptureDays * board.income;
  }
  return score;
}

/**
 * The tile `unit` should move to, or null if staying put is as good.
 *
 * An aircraft or ship never stops where it could not get home from to refuel,
 * however safe the tile, since a night there means a crash. Only a unit already
 * coming home that can no longer manage it anywhere does the best it can.
 */
export function bestMove(
  board: Board,
  unit: Unit,
  orders: Orders,
  context: MoveContext,
): TileIndex | null {
  const field = reachOf(board, unit);
  const options = standTiles(board, unit, field).filter(
    (tile) => tile === unit.pos || !keepsOff(board, unit, tile, context),
  );
  const safe = options.filter(
    (tile) => unit.fuel - field.cost[tile]! >= fuelToReturn(board, unit, tile),
  );
  const pool = safe.length > 0 || orders.role !== 'retreat' ? safe : options;
  let best = unit.pos;
  let bestScore = -Infinity;
  for (const tile of pool) {
    const score = tileScore(board, unit, orders, tile, context);
    if (score > bestScore) {
      best = tile;
      bestScore = score;
    }
  }
  if (best === unit.pos) return null;
  // Staying is the default when it is allowed and moving gains too little.
  if (!pool.includes(unit.pos)) return best;
  const stay = tileScore(board, unit, orders, unit.pos, context);
  return bestScore - stay >= board.profile.minMoveGain ? best : null;
}

/**
 * A passenger stepping aboard the transport it is to ride in, if that transport
 * is within its reach. Boarding comes before the transport moves, so a transport
 * that has not moved yet can set off with it the same turn.
 */
function findBoarding(
  board: Board,
  plan: Plan,
  isLegal: (action: Action) => boolean,
): Action | null {
  const { ruleset, state } = board;
  for (const [id, ride] of plan.rides) {
    const passenger = state.units[id]!;
    if (passenger.pos === NO_TILE || passenger.moved) continue;
    const carrier = state.units[ride.carrier];
    if (carrier === undefined || carrier.pos === NO_TILE) continue;
    if (!canLoadInto(ruleset, passenger, carrier)) continue;
    const field = reachOf(board, passenger);
    if (field.cost[carrier.pos] === UNREACHABLE) continue;
    const action: Action = { type: 'Load', unit: id, path: pathTo(field, carrier.pos, []) };
    if (isLegal(action)) return action;
  }
  return null;
}

/**
 * The next repositioning move, or null when every unit is where it wants to be.
 * Passengers board first and transports drop off cargo that should get off; then
 * units nearest their goals move first, clearing the way for those behind.
 */
export function findMove(
  board: Board,
  plan: Plan,
  isLegal: (action: Action) => boolean,
): Action | null {
  const { ruleset, state } = board;
  const boarding = findBoarding(board, plan, isLegal);
  if (boarding !== null) return boarding;
  for (const unit of board.mine) {
    if (unit.moved || unit.cargo.length === 0) continue;
    const unload = findUnload(board, plan.rides, unit);
    if (unload !== null && isLegal(unload)) return unload;
  }

  const cache: GoalCache = new Map();
  const funds = state.players[board.me]!.funds;
  let cheapest = Infinity;
  for (const terrain of ruleset.terrain) {
    for (const unitType of terrain.builds) {
      cheapest = Math.min(cheapest, unitCost(ruleset, state, board.me, unitType));
    }
  }
  const claimedBy = new Map<TileIndex, number>();
  for (const [capturer, tile] of plan.captureTargets) claimedBy.set(tile, capturer);
  const context: MoveContext = {
    canBuild: funds >= cheapest,
    reserved: reservedTiles(board),
    claimedBy,
  };

  const movers: { unit: Unit; orders: Orders }[] = [];
  for (const unit of board.mine) {
    if (unit.moved) continue;
    const orders = ordersFor(board, plan, unit, cache);
    if (orders !== null) movers.push({ unit, orders });
  }
  // Units parked on a property a worn-down friend needs to repair or refuel at
  // (a unit built there last turn, say) move first, so they do not shut it out.
  // The friend may not even have a way home yet: occupied properties are not goals.
  const blocking = (mover: { unit: Unit; orders: Orders }) =>
    mover.orders.role !== 'retreat' && context.reserved[mover.unit.pos] !== 0 ? 0 : 1;
  // Before anything else, aircraft and ships that must refuel or be lost, the one
  // with the least fuel to spare first, so no other unit takes the airport or
  // port they need.
  const slack = (mover: { unit: Unit }) =>
    runningDry(board, mover.unit)
      ? mover.unit.fuel - fuelToReturn(board, mover.unit, mover.unit.pos)
      : Infinity;
  movers.sort(
    (a, b) =>
      Math.sign(slack(a) - slack(b)) ||
      blocking(a) - blocking(b) ||
      a.orders.goal[a.unit.pos]! - b.orders.goal[b.unit.pos]! ||
      a.unit.id - b.unit.id,
  );

  for (const { unit, orders } of movers) {
    const tile = bestMove(board, unit, orders, context);
    let action: Action | null;
    if (tile === null) {
      action = diveInPlace(board, unit);
    } else {
      const field = reachOf(board, unit);
      action = orderAlong(board, unit, pathTo(field, tile, []), tile, field.cost[tile]!);
    }
    if (action !== null && isLegal(action)) return action;
  }
  // Units with nowhere to go may still need to dive or surface where they are.
  for (const unit of board.mine) {
    if (unit.moved || movers.some((mover) => mover.unit === unit)) continue;
    const action = diveInPlace(board, unit);
    if (action !== null && isLegal(action)) return action;
  }
  return null;
}
