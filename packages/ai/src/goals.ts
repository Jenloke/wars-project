/**
 * Where units head when they are not attacking or capturing this turn. Each goal
 * is a terrain distance field: per tile, the cost of walking from there to the
 * nearest goal tile, or `FAR`.
 */
import {
  manhattan,
  NO_DAMAGE,
  NO_UNIT,
  neighbours,
  maxRangeOf,
  weaponBaseDamage,
  type TileIndex,
  type Unit,
} from '@tactics/engine';
import type { Board } from './board';
import { costsTo, FAR, tilesInRange } from './distance';

/** Goal fields shared by units of one kind within a single decision. */
export type GoalCache = Map<string, Int32Array | null>;

function cached(cache: GoalCache, key: string, build: () => Int32Array | null): Int32Array | null {
  let field = cache.get(key);
  if (field === undefined) {
    field = build();
    cache.set(key, field);
  }
  return field;
}

/** True if `field` gives the unit standing on `from` somewhere to go. */
export function leadsSomewhere(field: Int32Array | null, from: TileIndex): field is Int32Array {
  return field !== null && field[from]! < FAR;
}

/** Our properties, for a profile that defends them. */
const homes = new WeakMap<Board, TileIndex[]>();

/**
 * True if `tile` is within the profile's `defendRadius` of a property of ours.
 * Always true for a profile that does not hold back.
 */
export function nearHome(board: Board, tile: TileIndex): boolean {
  const radius = board.profile.defendRadius;
  if (radius === Infinity) return true;
  let owned = homes.get(board);
  if (owned === undefined) {
    owned = [];
    for (let other = 0; other < board.state.owner.length; other++) {
      if (board.state.owner[other] === board.me) owned.push(other);
    }
    homes.set(board, owned);
  }
  const width = board.state.width;
  return owned.some((home) => manhattan(home, tile, width) <= radius);
}

/**
 * Tiles from which a unit of `unitType` could fire on an enemy: next to it for
 * direct fire, in the range band for indirect. Enemies it barely scratches are
 * only chased when there is nothing better, and a profile that defends only goes
 * after enemies near its property.
 */
export function fightGoal(board: Board, unitType: number, cache: GoalCache): Int32Array | null {
  return cached(cache, `fight:${unitType}`, () => {
    const { ruleset, state, profile } = board;
    const def = ruleset.units[unitType]!;
    const maxRange = maxRangeOf(ruleset, state, board.me, unitType);
    const strong: TileIndex[] = [];
    const weak: TileIndex[] = [];
    const band: TileIndex[] = [];
    for (const enemy of board.enemies) {
      if (!nearHome(board, enemy.pos)) continue;
      const base = weaponBaseDamage(ruleset, unitType, def.maxAmmo, enemy.type);
      if (base === NO_DAMAGE || base <= 0) continue;
      const into = base >= profile.minTargetDamage ? strong : weak;
      into.push(
        ...tilesInRange(enemy.pos, def.minRange, maxRange, state.width, state.height, band),
      );
    }
    const goals = strong.length > 0 ? strong : weak;
    return goals.length > 0 ? costsTo(ruleset, state, def.moveType, goals) : null;
  });
}

const adjacent = new Int32Array(4);

/** Tiles next to friendly units, preferring those that need fuel or ammo. */
export function supportGoal(board: Board, moveType: number, cache: GoalCache): Int32Array | null {
  return cached(cache, `support:${moveType}`, () => {
    const { ruleset, state, profile } = board;
    const needy: TileIndex[] = [];
    const escorts: TileIndex[] = [];
    for (const friend of board.mine) {
      const def = ruleset.units[friend.type]!;
      if (def.canSupply) continue;
      const low =
        friend.fuel < def.maxFuel * profile.supplyNeed ||
        (def.maxAmmo > 0 && friend.ammo < def.maxAmmo * profile.supplyNeed);
      if (!low && def.maxRange === 0) continue;
      const into = low ? needy : escorts;
      const count = neighbours(friend.pos, state.width, state.height, adjacent);
      for (let i = 0; i < count; i++) into.push(adjacent[i]!);
    }
    const goals = needy.length > 0 ? needy : escorts;
    return goals.length > 0 ? costsTo(ruleset, state, moveType, goals) : null;
  });
}

/**
 * Tiles beside `tile`, for a unit waiting to step onto a transport that will
 * stand there: it must leave the tile itself free for the transport.
 */
export function besideGoal(board: Board, moveType: number, tile: TileIndex): Int32Array | null {
  const { ruleset, state } = board;
  const count = neighbours(tile, state.width, state.height, adjacent);
  const goals: TileIndex[] = [];
  for (let i = 0; i < count; i++) goals.push(adjacent[i]!);
  return costsTo(ruleset, state, moveType, goals);
}

/**
 * Tiles beside friends a transport of `carrierType` could take aboard, so an idle
 * transport stays at hand instead of wandering toward the enemy.
 */
export function standbyGoal(
  board: Board,
  carrierType: number,
  cache: GoalCache,
): Int32Array | null {
  return cached(cache, `standby:${carrierType}`, () => {
    const { ruleset, state } = board;
    const def = ruleset.units[carrierType]!;
    const goals: TileIndex[] = [];
    for (const friend of board.mine) {
      if (def.carries[friend.type] !== 1 || ruleset.units[friend.type]!.capacity > 0) continue;
      const count = neighbours(friend.pos, state.width, state.height, adjacent);
      for (let i = 0; i < count; i++) goals.push(adjacent[i]!);
    }
    return goals.length > 0 ? costsTo(ruleset, state, def.moveType, goals) : null;
  });
}

/**
 * Tiles beside our HQ and our buildings that make units, where a profile that
 * defends waits for the enemy to come to it.
 */
export function guardGoal(board: Board, moveType: number, cache: GoalCache): Int32Array | null {
  return cached(cache, `guard:${moveType}`, () => {
    const { ruleset, state, me } = board;
    const goals: TileIndex[] = [];
    for (let tile = 0; tile < state.owner.length; tile++) {
      if (state.owner[tile] !== me) continue;
      const terrain = ruleset.terrain[state.terrain[tile]!]!;
      if (!terrain.isHq && terrain.builds.length === 0) continue;
      const count = neighbours(tile, state.width, state.height, adjacent);
      for (let i = 0; i < count; i++) goals.push(adjacent[i]!);
    }
    return goals.length > 0 ? costsTo(ruleset, state, moveType, goals) : null;
  });
}

/** Enemy-owned properties, for units with nothing else to do. */
export function marchGoal(board: Board, moveType: number, cache: GoalCache): Int32Array | null {
  return cached(cache, `march:${moveType}`, () => {
    const { state, me } = board;
    const goals: TileIndex[] = [];
    for (let tile = 0; tile < state.owner.length; tile++) {
      const owner = state.owner[tile]!;
      if (owner !== me && owner >= 0 && state.players[owner]!.alive) goals.push(tile);
    }
    return goals.length > 0 ? costsTo(board.ruleset, state, moveType, goals) : null;
  });
}

/**
 * Where `unit` can be put right: owned properties that repair its move type and
 * that it can stand on, and, if it only needs fuel or ammo (`refillOnly`), the
 * free tiles beside our supply units.
 */
export function retreatGoal(board: Board, unit: Unit, refillOnly: boolean): Int32Array | null {
  const { ruleset, state, me } = board;
  const moveType = ruleset.units[unit.type]!.moveType;
  const goals: TileIndex[] = [];
  const free = (tile: TileIndex) => {
    const occupant = state.occupant[tile]!;
    return occupant === NO_UNIT || occupant === unit.id;
  };
  for (let tile = 0; tile < state.owner.length; tile++) {
    if (state.owner[tile] !== me) continue;
    if (ruleset.terrain[state.terrain[tile]!]!.repairs[moveType] !== 1) continue;
    if (free(tile)) goals.push(tile);
  }
  // A supply unit refills whatever stands beside it at the start of our turn.
  if (refillOnly) {
    for (const friend of board.mine) {
      if (friend.id === unit.id || !ruleset.units[friend.type]!.canSupply) continue;
      const count = neighbours(friend.pos, state.width, state.height, adjacent);
      for (let i = 0; i < count; i++) if (free(adjacent[i]!)) goals.push(adjacent[i]!);
    }
  }
  return goals.length > 0 ? costsTo(ruleset, state, moveType, goals) : null;
}
