import {
  getBuildOptions,
  incomeOf,
  isIndirect,
  manhattan,
  maxRangeOf,
  modifiersOf,
  NO_DAMAGE,
  NO_UNIT,
  unitMatches,
  type Unit,
  weaponBaseDamage,
  type Action,
  type PlayerIndex,
  type TileIndex,
} from '@tactics/engine';
import { dangerAt, unitValue, type Board } from './board';
import { costsFrom, costsTo, FAR, tilesInRange } from './distance';
import { refuelField } from './fuel';
import { fightGoal, type GoalCache } from './goals';
import { needsSupply, propertyValue, type Plan } from './plan';
import { classBias, unitPreference, type Typical } from './preference';
import { isCarrier, paceOf, rideField } from './transport';

/** One enemy unit (or, before any exist, one expected kind) to build against. */
interface Opponent {
  readonly type: number;
  readonly owner: PlayerIndex;
  readonly ammo: number;
  /** Funds value of the unit. */
  readonly worth: number;
  /** How much it counts toward the army's make-up. */
  readonly weight: number;
}

/**
 * Unit types some property on this map can build. A ruleset may have ports and
 * airports, but on a map without them nobody can build ships or aircraft.
 */
export function buildableOnMap(board: Board): Set<number> {
  const { ruleset, state } = board;
  const present = new Uint8Array(ruleset.terrainCount);
  for (const terrain of state.terrain) present[terrain] = 1;
  const buildable = new Set<number>();
  ruleset.terrain.forEach((terrain, index) => {
    if (present[index] === 1) for (const unitType of terrain.builds) buildable.add(unitType);
  });
  return buildable;
}

/**
 * The enemy army, weighted by remaining HP. Before the enemy has any units, every
 * armed type that can be built on this map stands in for it, commoner the cheaper
 * it is.
 */
function opposition(board: Board): Opponent[] {
  const { ruleset, state } = board;
  const maxHp = ruleset.rules.maxHp;
  if (board.enemies.length > 0) {
    return board.enemies.map((enemy) => ({
      type: enemy.type,
      owner: enemy.owner,
      ammo: enemy.ammo,
      worth: unitValue(ruleset, state, enemy),
      weight: enemy.hp / maxHp,
    }));
  }
  const expected: Opponent[] = [];
  const rival = state.players.findIndex((player, i) => i !== board.me && player.alive);
  for (const unitType of buildableOnMap(board)) {
    const def = ruleset.units[unitType]!;
    if (def.maxRange === 0) continue;
    expected.push({
      type: unitType,
      owner: rival,
      ammo: def.maxAmmo,
      worth: def.cost,
      weight: 1 / Math.max(1, def.cost),
    });
  }
  return expected;
}

/**
 * Base damage as a share of a full-HP unit, 0..1, after the attacker's
 * firepower and the defender's defence percentages. Terrain is left out.
 */
function share(base: number, attack: number, defence: number): number {
  if (base === NO_DAMAGE || base <= 0) return 0;
  return Math.min(1, (base * attack * Math.max(0, 200 - defence)) / 1_000_000);
}

/** Share of engagements an indirect unit starts, given the range its commander adds. */
function indirectInitiative(board: Board, owner: PlayerIndex, unitType: number): number {
  const { ruleset, state, profile } = board;
  const extra = maxRangeOf(ruleset, state, owner, unitType) - ruleset.units[unitType]!.maxRange;
  return Math.min(0.9, Math.max(0.1, profile.indirectInitiative + profile.rangeInitiative * extra));
}

/**
 * Funds a unit of `unitType` is expected to take off the enemy army over its
 * life.
 *
 * An engagement is one attack, started by either side: the attacker hits first,
 * and the target fires back at its reduced strength only when both fight at close
 * range. Indirect units pick their fights, so they start more of them, and a unit
 * that cannot hurt an opponent never starts one. A unit lasts as many engagements
 * as it takes to lose its HP, so a strong, durable unit repays its price many
 * times, while one that trades badly takes less than it costs.
 *
 * Null if it cannot hurt any opponent.
 */
export function lifetimeValue(
  board: Board,
  unitType: number,
  army: readonly Opponent[],
): number | null {
  const { ruleset, state, me } = board;
  const def = ruleset.units[unitType]!;
  const indirect = isIndirect(ruleset, unitType);
  const mine = modifiersOf(ruleset, state, me);
  let dealtValue = 0;
  let lostShare = 0;
  let weights = 0;
  let canHurt = false;
  for (const opponent of army) {
    weights += opponent.weight;
    const theirs = modifiersOf(ruleset, state, opponent.owner);
    const dealt = share(
      weaponBaseDamage(ruleset, unitType, def.maxAmmo, opponent.type),
      mine.attack[unitType]!,
      theirs.defence[opponent.type]!,
    );
    const taken = share(
      weaponBaseDamage(ruleset, opponent.type, opponent.ammo, unitType),
      theirs.attack[opponent.type]!,
      mine.defence[unitType]!,
    );
    if (dealt === 0 && taken === 0) continue;
    if (dealt > 0) canHurt = true;

    const opponentIndirect = isIndirect(ruleset, opponent.type);
    const exchange = !indirect && !opponentIndirect;
    let initiative = 0.5;
    if (dealt === 0) initiative = 0;
    else if (taken === 0) initiative = 1;
    else if (indirect !== opponentIndirect) {
      initiative = indirect
        ? indirectInitiative(board, me, unitType)
        : 1 - indirectInitiative(board, opponent.owner, opponent.type);
    }
    const dealtWhenStriking = dealt;
    const dealtWhenStruck = exchange ? dealt * (1 - taken) : 0;
    const takenWhenStriking = exchange ? taken * (1 - dealt) : 0;
    const takenWhenStruck = taken;
    dealtValue +=
      opponent.weight *
      opponent.worth *
      (initiative * dealtWhenStriking + (1 - initiative) * dealtWhenStruck);
    lostShare +=
      opponent.weight * (initiative * takenWhenStriking + (1 - initiative) * takenWhenStruck);
  }
  if (!canHurt || weights === 0) return null;
  const attrition = Math.max(board.profile.minAttrition, lostShare / weights);
  return dealtValue / weights / attrition;
}

/**
 * True if a unit of `unitType` built on `at` could ever get into the fight: stand
 * where it can fire on an enemy unit or property, or, if it captures, walk onto a
 * property we do not own. A port on an enclosed lake builds nothing useful.
 * `fields` caches the terrain reach from `at` per move type.
 */
export function reachesFight(
  board: Board,
  unitType: number,
  at: TileIndex,
  fields: Map<number, Int32Array>,
): boolean {
  const { ruleset, state, me } = board;
  const def = ruleset.units[unitType]!;
  let field = fields.get(def.moveType);
  if (field === undefined) {
    field = costsFrom(ruleset, state, def.moveType, [at]);
    fields.set(def.moveType, field);
  }
  const reach = field;
  const reachable = (tile: TileIndex) => reach[tile]! < FAR;
  const band: TileIndex[] = [];
  const maxRange = maxRangeOf(ruleset, state, me, unitType);
  const canFireOn = (target: TileIndex) =>
    def.maxRange > 0 &&
    tilesInRange(target, def.minRange, maxRange, state.width, state.height, band).some(reachable);

  for (const enemy of board.enemies) if (canFireOn(enemy.pos)) return true;
  for (let tile = 0; tile < state.owner.length; tile++) {
    if (state.owner[tile] === me || !ruleset.terrain[state.terrain[tile]!]!.isProperty) continue;
    if (def.canCapture ? reachable(tile) : canFireOn(tile)) return true;
  }
  return false;
}

/**
 * Our buildings that an aircraft or ship of ours short of fuel could land on by
 * the end of next turn. A unit built there would shut it out, and it would crash
 * or sink.
 */
function landingSpots(board: Board): Set<TileIndex> {
  const { ruleset, state, me } = board;
  const spots = new Set<TileIndex>();
  for (const unit of board.mine) {
    const def = ruleset.units[unit.type]!;
    if (!def.lostWithoutFuel || !needsSupply(board, unit)) continue;
    const reach = costsFrom(ruleset, state, def.moveType, [unit.pos]);
    for (let tile = 0; tile < state.owner.length; tile++) {
      if (state.owner[tile] !== me || reach[tile]! > 2 * def.movePoints) continue;
      if (ruleset.terrain[state.terrain[tile]!]!.repairs[def.moveType] === 1) spots.add(tile);
    }
  }
  return spots;
}

/**
 * Our bases that are free to build on, nearest the enemy first. A building an
 * aircraft or ship short of fuel may need to land on is not free.
 */
function freeBases(board: Board): TileIndex[] {
  const { ruleset, state, me } = board;
  const fronts: TileIndex[] = board.enemies.map((enemy) => enemy.pos);
  const bases: TileIndex[] = [];
  const landing = landingSpots(board);
  for (let tile = 0; tile < state.owner.length; tile++) {
    const owner = state.owner[tile]!;
    if (owner !== me && owner >= 0) fronts.push(tile);
    if (owner !== me || state.occupant[tile] !== NO_UNIT || landing.has(tile)) continue;
    if (ruleset.terrain[state.terrain[tile]!]!.builds.length > 0) bases.push(tile);
  }
  const nearest = (tile: TileIndex) => {
    let best = Infinity;
    for (const front of fronts) best = Math.min(best, manhattan(tile, front, state.width));
    return best;
  };
  return bases
    .map((tile) => ({ tile, distance: nearest(tile) }))
    .sort((a, b) => a.distance - b.distance || a.tile - b.tile)
    .map((entry) => entry.tile);
}

/** What the whole army looks like, worked out once for every option on every base. */
interface Muster {
  readonly opponents: readonly Opponent[];
  /** Units of each type we have, aboard transports included. */
  readonly owned: ReadonlyMap<number, number>;
  readonly armySize: number;
  /** Armed units, which make up the army's mix. */
  readonly armed: number;
  /** Per mix selector: the share of our armed strength, by value, it already has. */
  readonly shares: ReadonlyMap<string, number>;
  readonly capturers: number;
  readonly supplyUnits: number;
  /** Our transports on the map. */
  readonly carriers: readonly Unit[];
  /**
   * Capturing types we have or can build, and where they start from: our units of
   * that type on the map and our bases that build it.
   */
  readonly capturerOrigins: ReadonlyMap<number, readonly TileIndex[]>;
  /** The armed units this map can build, on average, for the profile's taste in units. */
  readonly typical: Typical;
  readonly goals: GoalCache;
}

/**
 * The average price and move points of the armed units some property on the map
 * builds, and the profile's liking for its favourite armed unit we can build now.
 */
function typicalUnit(board: Board): Typical {
  const { ruleset, state, profile, me } = board;
  let count = 0;
  let cost = 0;
  let movePoints = 0;
  for (const unitType of buildableOnMap(board)) {
    const def = ruleset.units[unitType]!;
    if (def.maxRange === 0) continue;
    count++;
    cost += def.cost;
    movePoints += def.movePoints;
  }
  let bestBias = 0;
  for (let tile = 0; tile < state.owner.length; tile++) {
    if (state.owner[tile] !== me) continue;
    for (const unitType of ruleset.terrain[state.terrain[tile]!]!.builds) {
      if (ruleset.units[unitType]!.maxRange === 0) continue;
      bestBias = Math.max(bestBias, classBias(ruleset, profile, unitType));
    }
  }
  if (count === 0) return { cost: 0, movePoints: 0, bestBias };
  return { cost: cost / count, movePoints: movePoints / count, bestBias };
}

function muster(board: Board): Muster {
  const { ruleset, state, profile, me } = board;
  const owned = new Map<number, number>();
  const army = [...board.mine, ...board.carried];
  let armedValue = 0;
  const matched = new Map<string, number>();
  let armed = 0;
  let capturers = 0;
  let supplyUnits = 0;
  for (const unit of army) {
    owned.set(unit.type, (owned.get(unit.type) ?? 0) + 1);
    const def = ruleset.units[unit.type]!;
    if (def.canCapture) capturers++;
    if (def.canSupply) supplyUnits++;
    if (def.maxRange === 0) continue;
    armed++;
    const worth = (unitValue(ruleset, state, unit) * unit.hp) / ruleset.rules.maxHp;
    armedValue += worth;
    for (const selector of Object.keys(profile.mix)) {
      if (unitMatches(ruleset, unit.type, selector)) {
        matched.set(selector, (matched.get(selector) ?? 0) + worth);
      }
    }
  }
  const shares = new Map<string, number>();
  for (const selector of Object.keys(profile.mix)) {
    shares.set(selector, armedValue > 0 ? (matched.get(selector) ?? 0) / armedValue : 0);
  }
  const capturerOrigins = new Map<number, TileIndex[]>();
  const addOrigin = (unitType: number, tile: TileIndex) => {
    const list = capturerOrigins.get(unitType);
    if (list === undefined) capturerOrigins.set(unitType, [tile]);
    else list.push(tile);
  };
  for (const unit of board.mine) {
    if (ruleset.units[unit.type]!.canCapture) addOrigin(unit.type, unit.pos);
  }
  for (let tile = 0; tile < state.owner.length; tile++) {
    if (state.owner[tile] !== me) continue;
    for (const unitType of ruleset.terrain[state.terrain[tile]!]!.builds) {
      if (ruleset.units[unitType]!.canCapture) addOrigin(unitType, tile);
    }
  }
  return {
    opponents: opposition(board),
    owned,
    armySize: Math.max(1, army.length),
    armed,
    shares,
    capturers,
    supplyUnits,
    carriers: board.mine.filter((unit) => isCarrier(ruleset, unit.type)),
    capturerOrigins,
    typical: typicalUnit(board),
    goals: new Map(),
  };
}

/** True if a unit of `unitType` could walk onto `tile` from one of `origins`. */
function walkableFrom(
  board: Board,
  unitType: number,
  tile: TileIndex,
  origins: readonly TileIndex[],
): boolean {
  const { ruleset, state } = board;
  const walk = costsTo(ruleset, state, ruleset.units[unitType]!.moveType, [tile]);
  return origins.some((origin) => walk[origin]! < FAR);
}

/**
 * Worth of a new capturer built on `at`: while we have fewer than we want and
 * some unclaimed property can be walked to from there.
 */
function captureNeed(
  board: Board,
  plan: Plan,
  muster: Muster,
  unitType: number,
  at: TileIndex,
): number {
  const { profile } = board;
  if (muster.capturers >= profile.maxCapturers) return 0;
  const reachable = plan.unclaimed.some((tile) => walkableFrom(board, unitType, tile, [at]));
  return reachable ? profile.captureNeedDays * board.income : 0;
}

/**
 * True if a transport of `carrierType` standing on `from` could take a unit of
 * `cargoType` to where it can walk the rest of the way along `walk`.
 */
function canFerry(
  board: Board,
  carrierType: number,
  cargoType: number,
  walk: Int32Array,
  from: TileIndex,
): boolean {
  if (board.ruleset.units[carrierType]!.carries[cargoType] !== 1) return false;
  const ride = rideField(board, carrierType, cargoType, walk);
  return ride !== null && ride[from]! < FAR;
}

/**
 * Worth of a transport of `carrierType` built on `at`: the properties nothing of
 * ours can walk to that it could carry a capturer to, and our units it could take
 * to a fight they cannot walk to. A journey one of our transports could already
 * make counts for nothing, and so does everything once we have as many
 * transports as we want.
 */
function ferryNeed(
  board: Board,
  plan: Plan,
  muster: Muster,
  carrierType: number,
  at: TileIndex,
): number {
  const { ruleset, state, profile } = board;
  if (muster.carriers.length >= profile.maxCarriers) return 0;
  const served = (cargoType: number, walk: Int32Array) =>
    muster.carriers.some((carrier) => canFerry(board, carrier.type, cargoType, walk, carrier.pos));
  let need = 0;
  for (const tile of plan.unclaimed) {
    for (const [capturer, origins] of muster.capturerOrigins) {
      if (walkableFrom(board, capturer, tile, origins)) break;
      const walk = costsTo(ruleset, state, ruleset.units[capturer]!.moveType, [tile]);
      if (served(capturer, walk)) break;
      if (!canFerry(board, carrierType, capturer, walk, at)) continue;
      need += propertyValue(board, tile) * profile.ferryValue;
      break;
    }
  }
  for (const unit of board.mine) {
    const def = ruleset.units[unit.type]!;
    if (def.maxRange === 0 || def.capacity > 0) continue;
    const walk = fightGoal(board, unit.type, muster.goals);
    if (walk === null || walk[unit.pos]! < FAR || served(unit.type, walk)) continue;
    if (!canFerry(board, carrierType, unit.type, walk, at)) continue;
    need += unitValue(ruleset, state, unit) * profile.strandedValue;
  }
  return need;
}

/**
 * Worth of a supply unit of `supplyType` built on `at`: the fuel and ammo our
 * units it can reach are short of, counting only those far from a property that
 * would refill them, and a little more for a large army that has none.
 */
function supplyNeed(board: Board, muster: Muster, supplyType: number, at: TileIndex): number {
  const { ruleset, state, profile } = board;
  if (muster.supplyUnits * profile.unitsPerSupply >= Math.max(1, muster.armed)) return 0;
  const reach = costsFrom(ruleset, state, ruleset.units[supplyType]!.moveType, [at]);
  let need = 0;
  for (const unit of board.mine) {
    const def = ruleset.units[unit.type]!;
    if (def.canSupply || reach[unit.pos]! >= FAR) continue;
    const fuel = unit.fuel / Math.max(1, def.maxFuel);
    const ammo = def.maxAmmo > 0 ? unit.ammo / def.maxAmmo : 1;
    const low = Math.min(fuel, ammo);
    if (low >= profile.supplyNeed) continue;
    const home = refuelField(board, def.moveType)[unit.pos]!;
    if (home < FAR && home / paceOf(ruleset, unit.type) < profile.supplyDistance) continue;
    need += unitValue(ruleset, state, unit) * (1 - low) * profile.supplyBuildValue;
  }
  if (muster.supplyUnits === 0 && muster.armed >= profile.unitsPerSupply) {
    need += profile.supplyBaselineDays * board.income;
  }
  return need;
}

/** Bonus for a unit of a class the army has less of than the profile's mix asks for. */
function mixBonus(board: Board, muster: Muster, unitType: number, cost: number): number {
  const { ruleset, profile } = board;
  if (muster.armed < profile.mixFrom) return 0;
  let bonus = 0;
  for (const [selector, wanted] of Object.entries(profile.mix)) {
    if (!unitMatches(ruleset, unitType, selector)) continue;
    const short = wanted - (muster.shares.get(selector) ?? 0);
    if (short > 0) bonus += short * profile.mixWeight * cost;
  }
  return bonus;
}

/** A unit of `unitType` as it would stand on `at` the moment it is built. */
function newUnit(board: Board, unitType: number, at: TileIndex): Unit {
  const def = board.ruleset.units[unitType]!;
  return {
    id: NO_UNIT,
    type: unitType,
    owner: board.me,
    pos: at,
    hp: board.ruleset.rules.maxHp,
    fuel: def.maxFuel,
    ammo: def.maxAmmo,
    moved: true,
    cargo: [],
    carrier: NO_UNIT,
    dived: false,
  };
}

/** A unit we could build on one base, and what it is worth there net of its price. */
interface Purchase {
  readonly unitType: number;
  readonly cost: number;
  /** What the unit is worth less the worth of the funds it takes. Only positive ones are kept. */
  readonly value: number;
  /** The parts of its worth that come from the army's needs rather than from fighting. */
  readonly capture: number;
  readonly ferry: number;
  readonly supply: number;
}

/** Needs one purchase fills for the whole army, which a second would not fill again. */
const SHARED_NEEDS = ['ferry', 'supply'] as const;

/**
 * Keeps each shared need on the most valuable purchase that fills it and takes it
 * off the rest, so two transports are not bought for one journey, nor two supply
 * units for one shortage. Purchases left worth nothing are dropped.
 */
function shareNeeds(menus: readonly (readonly Purchase[])[]): Purchase[][] {
  let shared = menus.map((menu) => [...menu]);
  for (const need of SHARED_NEEDS) {
    let keep: Purchase | null = null;
    for (const menu of shared) {
      for (const purchase of menu) {
        if (purchase[need] > 0 && (keep === null || purchase.value > keep.value)) keep = purchase;
      }
    }
    shared = shared.map((menu) =>
      menu
        .map((purchase) =>
          purchase[need] > 0 && purchase !== keep
            ? { ...purchase, value: purchase.value - purchase[need], [need]: 0 }
            : purchase,
        )
        .filter((purchase) => purchase.value > 0),
    );
  }
  return shared;
}

/**
 * What each unit buildable on `at` is worth there: what it should take off the
 * enemy over its life (scaled by the profile's taste for its class, price and
 * speed), the captures, rides and refills the army needs it for, and
 * a bonus toward the profile's mix, less what it stands to lose to enemies that
 * can hit its base before it can move, and a penalty for types the army already
 * has many of. Funds kept in the bank count for something, but less than a unit that
 * repays its price, so only units worth more than their price times
 * `bankValue` are listed. Unaffordable units are listed too, for saving up.
 */
function purchasesAt(board: Board, plan: Plan, muster: Muster, at: TileIndex): Purchase[] {
  const { ruleset, state, profile } = board;
  const maxHp = ruleset.rules.maxHp;
  const fields = new Map<number, Int32Array>();
  const purchases: Purchase[] = [];
  for (const option of getBuildOptions(ruleset, state, at)) {
    const { unitType, cost } = option;
    const def = ruleset.units[unitType]!;
    let worth = 0;
    if (def.maxRange > 0 && reachesFight(board, unitType, at, fields)) {
      const lifetime = lifetimeValue(board, unitType, muster.opponents) ?? 0;
      worth += lifetime * unitPreference(ruleset, profile, unitType, muster.typical);
      worth += mixBonus(board, muster, unitType, cost);
    }
    const capture = def.canCapture ? captureNeed(board, plan, muster, unitType, at) : 0;
    const ferry = isCarrier(ruleset, unitType) ? ferryNeed(board, plan, muster, unitType, at) : 0;
    const supply = def.canSupply ? supplyNeed(board, muster, unitType, at) : 0;
    worth += capture + ferry + supply;
    // A new unit cannot move until next turn, so it takes whatever is aimed at its base.
    worth -= profile.buildExposure * dangerAt(board, newUnit(board, unitType, at), at, maxHp);
    if (worth <= 0) continue;
    const common = (muster.owned.get(unitType) ?? 0) / muster.armySize;
    const value = worth - profile.diversity * common * cost - profile.bankValue * cost;
    if (value > 0) purchases.push({ unitType, cost, value, capture, ferry, supply });
  }
  return purchases;
}

/** Funds are counted in steps this size when choosing what to buy. */
const FUNDS_STEP = 100;

/**
 * The purchases, one or none per base, that are worth the most together within
 * `budget`. A knapsack over the bases: each base's best choice depends on what the
 * funds left would buy at the others, so one expensive unit is bought when it is
 * worth more than several cheaper ones, and not when it would leave better uses
 * of the funds undone.
 */
function bestPurchases(
  menus: readonly (readonly Purchase[])[],
  budget: number,
): { picks: (Purchase | null)[]; value: number } {
  const slots = Math.max(0, Math.floor(budget / FUNDS_STEP));
  const count = menus.length;
  const best: Float64Array[] = [];
  const choice: Int16Array[] = [];
  for (let i = 0; i <= count; i++) {
    best.push(new Float64Array(slots + 1));
    choice.push(new Int16Array(slots + 1).fill(-1));
  }
  for (let i = count - 1; i >= 0; i--) {
    const menu = menus[i]!;
    for (let funds = 0; funds <= slots; funds++) {
      let value = best[i + 1]![funds]!;
      let pick = -1;
      for (let k = 0; k < menu.length; k++) {
        const steps = Math.ceil(menu[k]!.cost / FUNDS_STEP);
        if (steps > funds) continue;
        const total = menu[k]!.value + best[i + 1]![funds - steps]!;
        if (total > value) {
          value = total;
          pick = k;
        }
      }
      best[i]![funds] = value;
      choice[i]![funds] = pick;
    }
  }
  const picks: (Purchase | null)[] = [];
  let funds = slots;
  for (let i = 0; i < count; i++) {
    const k = choice[i]![funds]!;
    if (k < 0) {
      picks.push(null);
      continue;
    }
    const purchase = menus[i]![k]!;
    picks.push(purchase);
    funds -= Math.ceil(purchase.cost / FUNDS_STEP);
  }
  return { picks, value: best[0]![slots]! };
}

/**
 * Funds to hold back this turn so the most valuable unit we cannot yet afford can
 * be bought within `saveTurns`. Saving is worth it when that unit, discounted
 * for each turn it waits, is worth more than what the held-back funds would buy
 * now. Never while capturers are still wanted: property taken early pays for
 * the rest of the game. 0 to spend freely.
 */
function savings(board: Board, menus: readonly (readonly Purchase[])[], funds: number): number {
  const { ruleset, state, profile, me } = board;
  if (menus.some((menu) => menu.some((purchase) => purchase.capture > 0))) return 0;
  let goal: Purchase | null = null;
  for (const menu of menus) {
    for (const purchase of menu) {
      if (purchase.cost > funds && (goal === null || purchase.value > goal.value)) goal = purchase;
    }
  }
  if (goal === null) return 0;
  const income = incomeOf(ruleset, state, me);
  if (income <= 0) return 0;
  const turns = Math.ceil((goal.cost - funds) / income);
  if (turns > profile.saveTurns) return 0;
  const reserve = Math.max(0, goal.cost - turns * income);
  const spendFreely = bestPurchases(menus, funds).value;
  const spendLess = bestPurchases(menus, funds - reserve).value;
  return goal.value * profile.saveDiscount ** turns > spendFreely - spendLess ? reserve : 0;
}

/**
 * The next unit to build, or null when no base is free or nothing is worth its
 * price. Each unit is valued for what it should take off the enemy army, for the
 * captures, rides and refills the army needs, and for the profile's mix; then the
 * best set of purchases across all free bases is chosen for the funds, saving up
 * for a stronger unit when that is worth the wait. Units are built nearest the
 * enemy first.
 */
export function findBuild(board: Board, plan: Plan): Action | null {
  const funds = board.state.players[board.me]!.funds;
  const bases = freeBases(board);
  if (bases.length === 0) return null;
  const army = muster(board);
  const menus = shareNeeds(bases.map((at) => purchasesAt(board, plan, army, at)));
  const budget = funds - savings(board, menus, funds);
  const { picks } = bestPurchases(menus, budget);
  const first = picks.findIndex((pick) => pick !== null);
  if (first < 0) return null;
  return { type: 'Build', at: bases[first]!, unitType: picks[first]!.unitType };
}
