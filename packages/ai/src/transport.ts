import {
  canDropAt,
  canEnterTerrain,
  IMPASSABLE,
  neighbours,
  NO_TILE,
  NO_UNIT,
  pathTo,
  type Action,
  type CompiledRuleset,
  type TileIndex,
  type Unit,
  type UnitId,
  type UnloadDrop,
} from '@tactics/engine';
import { dangerAt, reachOf, standTiles, unitValue, type Board } from './board';
import { costsFrom, costsToVia, FAR } from './distance';

/**
 * Carrying units in transports: landers, transport copters, APCs, or any unit the
 * rules give room for cargo. Nothing here names a unit: what can carry what, and
 * where cargo can get on and off, all come from the ruleset.
 *
 * Journeys are measured in turns until the passenger can act at its goal, with
 * this turn as turn 1: a unit that walks there this turn takes 1, and one dropped
 * beside its goal this turn takes 2, since dropped units have used their turn.
 */

/** One unit's journey in a transport, decided afresh at every decision. */
export interface Ride {
  readonly passenger: UnitId;
  readonly carrier: UnitId;
  /** Where the carrier picks the passenger up; its own tile once the passenger is aboard. */
  readonly meet: TileIndex;
  /** Per tile: the passenger's walking cost from there to its goal. */
  readonly walk: Int32Array;
  /** Per tile: what is left of the journey for a carrier standing there (see `rideField`). */
  readonly ride: Int32Array;
  /** Turns the whole journey should take. */
  readonly turns: number;
}

/** Move points as a pace: never 0, so a unit that cannot move does not divide by zero. */
export function paceOf(ruleset: CompiledRuleset, unitType: number): number {
  return Math.max(1, ruleset.units[unitType]!.movePoints);
}

/** Turns a unit acting this turn takes to walk `cost`: at least 1, `Infinity` if it cannot. */
export function walkTurns(ruleset: CompiledRuleset, unitType: number, cost: number): number {
  return cost >= FAR ? Infinity : Math.max(1, Math.ceil(cost / paceOf(ruleset, unitType)));
}

/** True if units of `unitType` can carry others. */
export function isCarrier(ruleset: CompiledRuleset, unitType: number): boolean {
  return ruleset.units[unitType]!.capacity > 0;
}

/** True if `carrier` can take `cargoType` aboard now: the right kind, and room. */
export function hasRoomFor(ruleset: CompiledRuleset, carrier: Unit, cargoType: number): boolean {
  const def = ruleset.units[carrier.type]!;
  return def.carries[cargoType] === 1 && carrier.cargo.length < def.capacity;
}

/** Per-game caches, keyed by the ruleset and the terrain layout they were built for. */
const masks = new WeakMap<CompiledRuleset, WeakMap<readonly number[], Map<string, Uint8Array>>>();

/**
 * Per tile: 1 where a unit of `cargoType` can board or leave a carrier of
 * `carrierType`. Boarding moves the cargo onto the carrier's tile and leaving
 * starts from it, so both must be able to enter it: a lander takes on tanks only
 * from a beach or a port.
 */
export function transferTiles(board: Board, carrierType: number, cargoType: number): Uint8Array {
  const { ruleset, state } = board;
  let byTerrain = masks.get(ruleset);
  if (byTerrain === undefined) {
    byTerrain = new WeakMap();
    masks.set(ruleset, byTerrain);
  }
  let byPair = byTerrain.get(state.terrain);
  if (byPair === undefined) {
    byPair = new Map();
    byTerrain.set(state.terrain, byPair);
  }
  const key = `${carrierType}:${cargoType}`;
  let mask = byPair.get(key);
  if (mask === undefined) {
    const carrierRow = ruleset.units[carrierType]!.moveType * ruleset.terrainCount;
    const cargoRow = ruleset.units[cargoType]!.moveType * ruleset.terrainCount;
    mask = new Uint8Array(state.terrain.length);
    for (let tile = 0; tile < mask.length; tile++) {
      const terrain = state.terrain[tile]!;
      if (
        ruleset.moveCost[carrierRow + terrain] !== IMPASSABLE &&
        ruleset.moveCost[cargoRow + terrain] !== IMPASSABLE
      ) {
        mask[tile] = 1;
      }
    }
    byPair.set(key, mask);
  }
  return mask;
}

/** Ride fields, keyed by the passenger's walking field (itself kept per game). */
const rideFields = new WeakMap<Int32Array, Map<string, Int32Array | null>>();
const scratch = new Int32Array(4);

/**
 * Per tile: what is left of the journey for a unit of `cargoType` aboard a
 * carrier of `carrierType` standing there, in the carrier's move points. That is
 * the trip to a tile where the cargo can get off, then the turns the cargo takes
 * to walk (`walk`) from the best tile beside it, counted at the carrier's pace.
 * So a carrier standing on tile `t` gets its cargo to work in about
 * `ceil(field[t] / carrier pace)` turns. Null if no such tile leads anywhere.
 */
export function rideField(
  board: Board,
  carrierType: number,
  cargoType: number,
  walk: Int32Array,
): Int32Array | null {
  let byPair = rideFields.get(walk);
  if (byPair === undefined) {
    byPair = new Map();
    rideFields.set(walk, byPair);
  }
  const key = `${carrierType}:${cargoType}`;
  const known = byPair.get(key);
  if (known !== undefined) return known;

  const { ruleset, state } = board;
  const mask = transferTiles(board, carrierType, cargoType);
  const cargoRow = ruleset.units[cargoType]!.moveType * ruleset.terrainCount;
  const carrierPace = paceOf(ruleset, carrierType);
  const goals: TileIndex[] = [];
  const extra: number[] = [];
  for (let tile = 0; tile < mask.length; tile++) {
    if (mask[tile] !== 1) continue;
    const count = neighbours(tile, state.width, state.height, scratch);
    let best = FAR;
    for (let i = 0; i < count; i++) {
      const drop = scratch[i]!;
      if (ruleset.moveCost[cargoRow + state.terrain[drop]!] === IMPASSABLE) continue;
      if (walk[drop]! < best) best = walk[drop]!;
    }
    if (best >= FAR) continue;
    goals.push(tile);
    extra.push(walkTurns(ruleset, cargoType, best) * carrierPace);
  }
  const moveType = ruleset.units[carrierType]!.moveType;
  const field = goals.length > 0 ? costsToVia(ruleset, state, moveType, goals, extra) : null;
  byPair.set(key, field);
  return field;
}

/** Where a carrier and a passenger should meet, and the turns the journey takes from now. */
export interface Meeting {
  readonly meet: TileIndex;
  readonly turns: number;
}

/**
 * The tile where `carrier` should pick `passenger` up for the journey `ride`
 * describes: the one that gets the passenger to work soonest, counting the turns
 * until both can be there and then the ride. The passenger's own tile is left
 * out (it must step onto the carrier), as are tiles other units hold and our
 * buildings that make units. Null if they cannot meet anywhere useful.
 */
export function planMeeting(
  board: Board,
  carrier: Unit,
  passenger: Unit,
  ride: Int32Array,
): Meeting | null {
  const { ruleset, state, me } = board;
  const mask = transferTiles(board, carrier.type, passenger.type);
  const carrierMoves = ruleset.units[carrier.type]!.moveType;
  const passengerMoves = ruleset.units[passenger.type]!.moveType;
  const fromCarrier = costsFrom(ruleset, state, carrierMoves, [carrier.pos]);
  const fromPassenger = costsFrom(ruleset, state, passengerMoves, [passenger.pos]);
  const carrierPace = paceOf(ruleset, carrier.type);
  const passengerPace = paceOf(ruleset, passenger.type);

  let best: Meeting | null = null;
  let bestWalk = FAR;
  for (let tile = 0; tile < mask.length; tile++) {
    if (mask[tile] !== 1 || ride[tile]! >= FAR || tile === passenger.pos) continue;
    const toCarrier = fromCarrier[tile]!;
    const toPassenger = fromPassenger[tile]!;
    if (toCarrier >= FAR || toPassenger >= FAR) continue;
    const occupant = state.occupant[tile]!;
    if (occupant !== NO_UNIT && occupant !== carrier.id) continue;
    if (
      tile !== carrier.pos &&
      state.owner[tile] === me &&
      ruleset.terrain[state.terrain[tile]!]!.builds.length > 0
    ) {
      continue;
    }
    const together = Math.max(
      1,
      Math.ceil(toCarrier / carrierPace),
      Math.ceil(toPassenger / passengerPace),
    );
    // A carrier already waiting there can set off the turn the passenger boards.
    const waiting = toCarrier === 0 ? 1 : 0;
    const turns = together + Math.ceil(ride[tile]! / carrierPace) - waiting;
    if (best === null || turns < best.turns || (turns === best.turns && toPassenger < bestWalk)) {
      best = { meet: tile, turns };
      bestWalk = toPassenger;
    }
  }
  return best;
}

/** Turns until a unit aboard `carrier` can act at its goal, by the ride field `ride`. */
export function turnsAboard(ruleset: CompiledRuleset, carrier: Unit, ride: Int32Array): number {
  const left = ride[carrier.pos]!;
  if (left >= FAR) return Infinity;
  return Math.ceil(left / paceOf(ruleset, carrier.type)) + (carrier.moved ? 1 : 0);
}

/**
 * Drops the carrier's cargo where it should get off this turn, after moving it if
 * that helps: each unit is set down beside the tile where it gets to its goal
 * soonest, and only if riding on would not get it there sooner. Cargo with no
 * journey planned gets off wherever it safely can. The drop must be worth more
 * than what the carrier and the dropped units stand to lose where they end up.
 * Null if nothing should get off.
 */
export function findUnload(
  board: Board,
  rides: ReadonlyMap<UnitId, Ride>,
  carrier: Unit,
): Extract<Action, { type: 'Unload' }> | null {
  const { ruleset, state, profile } = board;
  const field = reachOf(board, carrier);
  const tiles = standTiles(board, carrier, field);
  const carrierPace = paceOf(ruleset, carrier.type);

  const cargo = carrier.cargo.map((id) => {
    const unit = state.units[id]!;
    const ride = rides.get(id);
    if (ride === undefined) return { unit, walk: null, stay: Infinity };
    // Turns until it can act if it stays aboard while the carrier goes as far as it can.
    let stay = Infinity;
    for (const tile of tiles) {
      const left = ride.ride[tile]!;
      if (left < FAR) stay = Math.min(stay, Math.ceil(left / carrierPace));
    }
    return { unit, walk: ride.walk, stay };
  });

  let best: { tile: TileIndex; drops: UnloadDrop[]; score: number } | null = null;
  for (const tile of tiles) {
    const vacated = tile === carrier.pos ? NO_TILE : carrier.pos;
    const drops: UnloadDrop[] = [];
    let score = 0;
    for (const { unit, walk, stay } of cargo) {
      if (!canEnterTerrain(ruleset, state, unit.type, tile)) continue;
      const count = neighbours(tile, state.width, state.height, scratch);
      let pick = NO_TILE;
      let pickTurns = Infinity;
      let pickDanger = Infinity;
      for (let i = 0; i < count; i++) {
        const to = scratch[i]!;
        if (drops.some((drop) => drop.to === to)) continue;
        if (!canDropAt(ruleset, state, unit, to, vacated)) continue;
        const turns = walk === null ? 1 : walkTurns(ruleset, unit.type, walk[to]!);
        if (turns > stay) continue;
        const danger = dangerAt(board, unit, to, unit.hp);
        if (turns < pickTurns || (turns === pickTurns && danger < pickDanger)) {
          pick = to;
          pickTurns = turns;
          pickDanger = danger;
        }
      }
      if (pick === NO_TILE) continue;
      drops.push({ cargo: unit.id, to: pick });
      const saved = Math.min(stay, profile.rideHorizon) - pickTurns + 1;
      score +=
        saved * profile.progress.ferry * unitValue(ruleset, state, unit) -
        profile.danger.board * board.caution * pickDanger;
    }
    if (drops.length === 0) continue;
    const left = carrier.cargo.filter((id) => !drops.some((drop) => drop.cargo === id));
    score -=
      profile.danger.ferry *
      board.caution *
      dangerAt(board, { ...carrier, cargo: left }, tile, carrier.hp);
    if (best === null || score > best.score) best = { tile, drops, score };
  }
  if (best === null || best.score <= 0) return null;
  return {
    type: 'Unload',
    unit: carrier.id,
    path: pathTo(field, best.tile, []),
    drops: best.drops,
  };
}
