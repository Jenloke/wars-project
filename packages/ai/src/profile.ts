/**
 * What a unit is trying to do this turn when it is not attacking or capturing.
 *
 * - `capture`: walk to the property it has been assigned.
 * - `fight`: close in on enemies it can hurt (direct fire).
 * - `artillery`: reach a tile from which enemies will be in range (indirect fire).
 * - `retreat`: return to an owned property to repair and resupply, or to a supply unit.
 * - `support`: stay next to friendly units (supply carriers).
 * - `march`: head for enemy property when there is nothing else to do.
 * - `hold`: nowhere to go, but standing on a base that should be left free.
 * - `board`: walk to where a transport will pick it up.
 * - `pickup`: a transport going to pick up a passenger.
 * - `ferry`: a transport taking its cargo to where it should get off.
 * - `standby`: a transport with no passenger, staying near units it could carry.
 * - `guard`: wait beside our HQ and buildings for the enemy to come (defending profiles).
 */
export type Role =
  | 'capture'
  | 'fight'
  | 'artillery'
  | 'retreat'
  | 'support'
  | 'march'
  | 'hold'
  | 'board'
  | 'pickup'
  | 'ferry'
  | 'standby'
  | 'guard';

/**
 * Tuning for the computer opponent. These are play-style heuristics, not game
 * rules, so they live here rather than in the ruleset: changing them changes how
 * the AI plays, never what an action log replays to.
 *
 * Everything is measured in funds. A unit is worth its build cost, damage is worth
 * the share of that cost it removes, and a property is worth days of income.
 */
export interface AiProfile {
  /** Worth of one full move of progress toward the unit's goal, as a share of its cost. */
  readonly progress: Readonly<Record<Role, number>>;
  /** Share of the expected loss to enemy fire counted against standing on a tile. */
  readonly danger: Readonly<Record<Role, number>>;
  /** Bounds of the caution multiplier on danger, set by the army value ratio. */
  readonly minCaution: number;
  readonly maxCaution: number;
  /** Worth of each defence star under a unit, as a share of its cost. */
  readonly terrainStar: number;
  /** Share of a counterattack's value credited back when judging danger. */
  readonly counterCredit: number;
  /** Share of the threat from each enemy in range beyond the most dangerous one. */
  readonly extraAttackers: number;

  /** Bonus for destroying the target, as a share of its cost. */
  readonly killBonus: number;
  /** Share of the danger at the attack position counted against an attack. */
  readonly attackExposure: number;
  /** Share of a property's value earned by stopping an enemy capturing it. */
  readonly captureBreak: number;

  /** Days of income a captured property is worth. */
  readonly captureIncomeDays: number;
  /** Extra days of income for a property that builds units that can reach the fight. */
  readonly productionBonusDays: number;
  /** Further days for one that builds kinds of units none of our buildings can. */
  readonly newProductionDays: number;
  /** Extra days of income for an HQ that is not captured this turn. */
  readonly hqBonusDays: number;
  /** Multiplier for taking a property from an enemy instead of from neutral. */
  readonly enemyPropertyFactor: number;
  /** Share of a property's value earned per share of its capture points removed. */
  readonly captureProgress: number;
  /** Share of the danger on a property counted against capturing it. */
  readonly captureExposure: number;
  /** Worth of an action that wins the game, or of stopping one that would lose it. */
  readonly winValue: number;
  /** Income assumed per property when a map pays none, so properties keep a value. */
  readonly minIncome: number;

  /** How many turns of walking each kind of property is worth when assigning capturers. */
  readonly hqPriority: number;
  /** A building that makes units the army can use. */
  readonly productionPriority: number;
  /** Further turns for one that makes kinds of units none of our buildings can. */
  readonly newProductionPriority: number;
  readonly enemyPropertyPriority: number;
  /** Turns of walking counted against a property enemies could fire on next turn. */
  readonly contestedPriority: number;

  /**
   * Tiles from our nearest property within which an enemy is worth going after.
   * Beyond it, units wait around our buildings instead of marching on the enemy.
   * `Infinity` to go anywhere.
   */
  readonly defendRadius: number;

  /** HP pips at or below which a unit goes back to repair. */
  readonly retreatPips: number;
  /** Share of fuel at or below which a unit goes back to resupply. */
  readonly lowFuel: number;
  /**
   * Fuel an aircraft or ship keeps beyond what the trip home and the days on the
   * way will use, so it turns back before it can crash or sink.
   */
  readonly fuelReserve: number;
  /** Cost, in days of income, of ending a move on a base that could build. */
  readonly blockBaseDays: number;
  /** Cost, in days of income, of ending a move on a property another unit is going to capture. */
  readonly blockCaptureDays: number;
  /** Worth, in days of income, of standing on an own HQ an enemy capturer can reach. */
  readonly guardHqDays: number;
  /** Base damage below which a unit does not go looking for that target. */
  readonly minTargetDamage: number;
  /** Smallest improvement, in funds, worth spending a move on. */
  readonly minMoveGain: number;

  /** Worth of refilling a unit, as a share of its cost per share of fuel or ammo restored. */
  readonly supplyValue: number;
  /** Share of fuel or ammo below which a unit counts as needing supply. */
  readonly supplyNeed: number;

  /** Turns of walking beyond which a unit looks for a ride in a transport. */
  readonly minRideTurns: number;
  /** Turns a ride must save over walking to be worth arranging. */
  readonly rideMargin: number;
  /** Turns a ride toward a fight must save, more than a capturer's ride since it heads into danger. */
  readonly fightRideMargin: number;
  /** Most turns a ride is counted as saving, so a unit that could never walk there is not valued without limit. */
  readonly rideHorizon: number;

  /**
   * Worth of a fund kept in the bank, against a fund spent on a unit. Below 1, so
   * a unit that only just repays its price is still bought over idle funds.
   */
  readonly bankValue: number;
  /** Share of the danger on its base counted against a unit about to be built there. */
  readonly buildExposure: number;
  /** Most turns the AI holds funds back to afford a stronger unit. */
  readonly saveTurns: number;
  /** Share of a unit's worth kept for each turn it has to wait to be bought. */
  readonly saveDiscount: number;
  /**
   * The army make-up to build toward: per unit selector (a tag, move type, unit id,
   * `direct` or `indirect`), the share of the armed army's value it should have.
   */
  readonly mix: Readonly<Record<string, number>>;
  /**
   * How much the AI likes each class of unit, per unit selector: a multiplier on
   * what a unit of that class is worth in a fight when deciding what to buy, and on
   * the worth of capturing a building that makes such units. Classes it does not
   * name count 1, and a unit in several named classes takes the product.
   */
  readonly bias: Readonly<Record<string, number>>;
  /**
   * Taste for expensive units (above 0) or cheap ones (below 0): a unit's worth in
   * a fight is scaled by its price over a typical unit's, to this power.
   */
  readonly costBias: number;
  /** Taste for fast units: worth scales by move points over a typical unit's, to this power. */
  readonly speedBias: number;
  /** Worth of a unit, as a share of its price, per share of the army its class is short of. */
  readonly mixWeight: number;
  /** Armed units the army must have before its mix counts. */
  readonly mixFrom: number;
  /** Capturing units kept in the field while properties remain unclaimed. */
  readonly maxCapturers: number;
  /** Worth, in days of income, of a new capturer while properties remain unclaimed. */
  readonly captureNeedDays: number;
  /** Most transports kept for ferrying units. */
  readonly maxCarriers: number;
  /** Worth of a transport, as a multiple of each property it alone could take a capturer to. */
  readonly ferryValue: number;
  /** Worth of a transport, as a share of each unit it alone could take to the fight. */
  readonly strandedValue: number;
  /** Armed units for each supply unit the army keeps. */
  readonly unitsPerSupply: number;
  /** Turns from a property that would refill it beyond which a unit counts as far from supply. */
  readonly supplyDistance: number;
  /** Worth of a supply unit, as a share of the value of the fuel and ammo it would restore. */
  readonly supplyBuildValue: number;
  /** Worth, in days of income, of a first supply unit for an army big enough to need one. */
  readonly supplyBaselineDays: number;
  /** Share of its engagements with direct units an indirect unit gets to start. */
  readonly indirectInitiative: number;
  /** Extra share of those engagements per tile of range its commander adds. */
  readonly rangeInitiative: number;
  /** Least share of its HP a unit is assumed to lose per engagement, which caps its lifetime. */
  readonly minAttrition: number;
  /** Cost, as a share of the price, of a unit type for each share of the army it already is. */
  readonly diversity: number;
}

export const DEFAULT_PROFILE: AiProfile = {
  progress: {
    capture: 0.5,
    fight: 0.3,
    artillery: 0.3,
    retreat: 0.4,
    support: 0.3,
    march: 0.3,
    hold: 0,
    board: 0.5,
    pickup: 0.4,
    ferry: 0.5,
    standby: 0.2,
    guard: 0.3,
  },
  danger: {
    capture: 0.6,
    fight: 0.5,
    artillery: 1.2,
    retreat: 1,
    support: 1,
    march: 0.6,
    hold: 1,
    board: 0.6,
    pickup: 1,
    ferry: 1,
    standby: 1.2,
    guard: 1,
  },
  minCaution: 0.5,
  maxCaution: 1.5,
  terrainStar: 0.02,
  counterCredit: 0.5,
  extraAttackers: 0.35,

  killBonus: 0.5,
  attackExposure: 0.3,
  captureBreak: 0.5,

  captureIncomeDays: 3,
  productionBonusDays: 3,
  newProductionDays: 4,
  hqBonusDays: 10,
  enemyPropertyFactor: 1.5,
  captureProgress: 0.8,
  captureExposure: 0.3,
  winValue: 1_000_000,
  minIncome: 1000,

  hqPriority: 1.5,
  productionPriority: 2.5,
  newProductionPriority: 2.5,
  enemyPropertyPriority: 0.5,
  contestedPriority: 1,

  defendRadius: Infinity,

  retreatPips: 3,
  lowFuel: 0.2,
  fuelReserve: 5,
  blockBaseDays: 1.5,
  blockCaptureDays: 4,
  guardHqDays: 8,
  minTargetDamage: 25,
  minMoveGain: 1,

  supplyValue: 0.25,
  supplyNeed: 0.5,

  minRideTurns: 2,
  rideMargin: 1,
  fightRideMargin: 2,
  rideHorizon: 8,

  bankValue: 0.8,
  buildExposure: 0.5,
  saveTurns: 2,
  saveDiscount: 0.8,
  mix: { indirect: 0.2 },
  bias: {},
  costBias: 0,
  speedBias: 0,
  mixWeight: 4,
  mixFrom: 4,
  maxCapturers: 6,
  captureNeedDays: 3,
  maxCarriers: 2,
  ferryValue: 2.5,
  strandedValue: 1,
  unitsPerSupply: 8,
  supplyDistance: 2,
  supplyBuildValue: 0.6,
  supplyBaselineDays: 2.5,
  indirectInitiative: 0.5,
  rangeInitiative: 0.1,
  minAttrition: 0.05,
  diversity: 0.5,
};
