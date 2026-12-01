import {
  NO_DAMAGE,
  weaponBaseDamage,
  type Action,
  type GameState,
  type Unit,
} from '@tactics/engine';
import { describe, expect, it } from 'vitest';
import { readBoard } from '../src/board';
import { makePlan } from '../src/plan';
import { buildableOnMap, findBuild } from '../src/production';
import { DEFAULT_PROFILE } from '../src/profile';
import { apply, makeGame, rules, unitAt, unitType, type PlacedUnit } from './fixtures';

function build(state: GameState): Extract<Action, { type: 'Build' }> {
  const board = readBoard(rules, state, DEFAULT_PROFILE);
  const action = findBuild(board, makePlan(board));
  if (action?.type !== 'Build') throw new Error('Expected a build');
  return action;
}

function base(attacker: number, defender: number): number {
  const damage = weaponBaseDamage(rules, attacker, rules.units[attacker]!.maxAmmo, defender);
  return damage === NO_DAMAGE ? 0 : damage;
}

const tank = unitType('tank');
const infantry = unitType('infantry');

describe('buildableOnMap', () => {
  const buildable = (rows: readonly string[]) => {
    const board = readBoard(rules, makeGame(rows), DEFAULT_PROFILE);
    return [...buildableOnMap(board)].map((type) => rules.units[type]!.id);
  };

  it('expects only units that some property on the map can build', () => {
    const landOnly = buildable(['R....', '....b']);
    expect(landOnly).toContain('tank');
    expect(landOnly).not.toContain('submarine');
    expect(landOnly).not.toContain('fighter');

    // Neutral properties count too: whoever captures them can build there.
    const withHarbours = buildable(['R.Q~~', 'T...b']);
    expect(withHarbours).toEqual(expect.arrayContaining(['tank', 'submarine', 'fighter']));
  });
});

describe('production at ports', () => {
  it('builds no ships in a harbour that cannot reach the enemy', () => {
    const state = makeGame(
      ['P~.......', '~~.......'],
      [{ x: 8, y: 0, type: 'tank', owner: 1 }],
      [30000, 0],
    );
    const board = readBoard(rules, state, DEFAULT_PROFILE);
    expect(findBuild(board, makePlan(board))).toBeNull();
  });

  it('builds a battleship that can shell the enemy from open water', () => {
    const state = makeGame(
      ['P~~~~~..', '~~~~~~..'],
      [{ x: 7, y: 0, type: 'tank', owner: 1 }],
      [30000, 0],
    );
    expect(rules.units[build(state).unitType]!.id).toBe('battleship');
  });
});

describe('production', () => {
  it('builds capturers while neutral properties are unclaimed', () => {
    const state = makeGame(['R.C.C.C', '.......'], [], [5000, 0]);
    expect(rules.units[build(state).unitType]!.canCapture).toBe(true);
  });

  it('builds something that beats tanks against a tank army', () => {
    const state = makeGame(
      ['R.......', '........'],
      [
        { x: 7, y: 0, type: 'tank', owner: 1 },
        { x: 7, y: 1, type: 'tank', owner: 1 },
        { x: 6, y: 1, type: 'tank', owner: 1 },
      ],
      [8000, 0],
    );
    const built = build(state).unitType;
    expect(base(built, tank)).toBeGreaterThanOrEqual(45);
    expect(built).not.toBe(infantry);
  });

  it('builds something that beats infantry, and that infantry cannot hurt, against infantry', () => {
    const state = makeGame(
      ['R.......', '........'],
      [
        { x: 7, y: 0, type: 'infantry', owner: 1 },
        { x: 7, y: 1, type: 'infantry', owner: 1 },
        { x: 6, y: 1, type: 'infantry', owner: 1 },
        { x: 6, y: 0, type: 'infantry', owner: 1 },
      ],
      [8000, 0],
    );
    const built = build(state).unitType;
    expect(base(built, infantry)).toBeGreaterThanOrEqual(65);
    expect(base(infantry, built)).toBeLessThanOrEqual(20);
  });

  it('spends more on one unit when the funds would otherwise sit idle', () => {
    const army = [
      { x: 7, y: 0, type: 'tank', owner: 1 },
      { x: 7, y: 1, type: 'tank', owner: 1 },
    ];
    const poor = build(makeGame(['R.......', '........'], army, [3000, 0])).unitType;
    const rich = build(makeGame(['R.......', '........'], army, [40000, 0])).unitType;
    expect(rules.units[rich]!.cost).toBeGreaterThan(rules.units[poor]!.cost);
  });

  it('splits funds between free bases instead of emptying them on the first', () => {
    const state = makeGame(
      ['RR......', '........'],
      [{ x: 7, y: 0, type: 'tank', owner: 1 }],
      [9000, 0],
    );
    // One base could take a 9000 unit, but that would leave the other idle.
    expect(rules.units[build(state).unitType]!.cost).toBeLessThanOrEqual(6750);
  });

  it('builds nothing without a free base or the funds for the cheapest unit', () => {
    const board = (state: GameState) => readBoard(rules, state, DEFAULT_PROFILE);
    const broke = makeGame(['R.'], [], [500, 0]);
    expect(findBuild(board(broke), makePlan(board(broke)))).toBeNull();
    const blocked = makeGame(['R.'], [{ x: 0, y: 0, type: 'infantry', owner: 0 }], [9000, 0]);
    expect(findBuild(board(blocked), makePlan(board(blocked)))).toBeNull();
  });
});

/** Everything the AI builds this turn, by unit id, building it as it goes. */
function buildAll(state: GameState): string[] {
  const built: string[] = [];
  for (;;) {
    const board = readBoard(rules, state, DEFAULT_PROFILE);
    const action = findBuild(board, makePlan(board));
    if (action?.type !== 'Build') return built;
    built.push(rules.units[action.unitType]!.id);
    state = apply(state, action);
  }
}

/** What the AI would build, or null, by unit id. */
function buildId(state: GameState): string | null {
  const board = readBoard(rules, state, DEFAULT_PROFILE);
  const action = findBuild(board, makePlan(board));
  return action?.type === 'Build' ? rules.units[action.unitType]!.id : null;
}

function withUnit(state: GameState, x: number, y: number, patch: Partial<Unit>): GameState {
  const unit = unitAt(state, x, y);
  return { ...state, units: { ...state.units, [unit.id]: { ...unit, ...patch } } };
}

/** A ground army on the right for buildings on the left to build against. */
const groundArmy = (x: number): PlacedUnit[] => [
  { x, y: 0, type: 'tank', owner: 1 },
  { x, y: 1, type: 'infantry', owner: 1 },
  { x: x - 1, y: 1, type: 'artillery', owner: 1 },
];

describe('spending', () => {
  it('spends most of its funds on a bomber when nothing of the enemy can hit aircraft', () => {
    // Split evenly, 25000 over three buildings would never buy a 22000 bomber.
    const state = makeGame(['ARR.........', '............'], groundArmy(11), [25000, 0]);
    expect(buildAll(state)).toContain('bomber');
  });

  it('saves for a bomber it can afford next turn instead of spending on less', () => {
    // Five properties pay 5000 a day: 18000 now is 23000 next turn.
    const rows = ['Acccc.......', '............'];
    expect(buildId(makeGame(rows, groundArmy(11), [18000, 0]))).toBeNull();
    expect(buildId(makeGame(rows, groundArmy(11), [23000, 0]))).toBe('bomber');
  });

  it('does not save while there is property to capture', () => {
    const state = makeGame(['ARcc.C.C....', '............'], groundArmy(11), [18000, 0]);
    expect(buildId(state)).not.toBeNull();
  });

  it('adds indirect fire to an army that has none', () => {
    const tanks = [0, 1, 2, 3].map((y) => ({ x: 3, y, type: 'tank', owner: 0 }));
    const state = makeGame(
      ['R...........', '............', '............', '............'],
      [...tanks, ...groundArmy(11)],
      [7000, 0],
    );
    expect(rules.units[unitType(buildId(state)!)]!.minRange).toBeGreaterThan(1);
  });

  it('builds nothing unarmed where it would be shot before it can move', () => {
    // A transport copter would help reach the city, but the anti-air would down it.
    const safe = makeGame(['A...~~~.C'], [{ x: 1, y: 0, type: 'infantry', owner: 0 }], [6000, 0]);
    expect(buildId(safe)).toBe('transportCopter');
    const covered = makeGame(
      ['A...~~~.C', '.........'],
      [
        { x: 1, y: 0, type: 'infantry', owner: 0 },
        { x: 0, y: 1, type: 'antiAir', owner: 1 },
      ],
      [6000, 0],
    );
    expect(buildId(covered)).not.toBe('transportCopter');
  });
});

describe('transports and supply', () => {
  it('builds a transport for a city across the sea that no unit can walk to', () => {
    const state = makeGame(['A...~~~.C'], [{ x: 1, y: 0, type: 'infantry', owner: 0 }], [6000, 0]);
    expect(buildId(state)).toBe('transportCopter');
  });

  it('buys one transport for a journey, not one at every building that could make it', () => {
    const state = makeGame(['AA..~~~.C'], [{ x: 2, y: 0, type: 'infantry', owner: 0 }], [10000, 0]);
    expect(buildAll(state).filter((id) => id === 'transportCopter')).toHaveLength(1);
  });

  it('buys no transport for a journey one it already has could make', () => {
    // The copter is in for repairs, so it is not ferrying anyone yet, but it will.
    const state = makeGame(
      ['AA..~~~.C'],
      [
        { x: 2, y: 0, type: 'infantry', owner: 0 },
        { x: 3, y: 0, type: 'transportCopter', owner: 0, hp: 20 },
      ],
      [10000, 0],
    );
    expect(buildAll(state)).not.toContain('transportCopter');
  });

  it('builds a supply unit for an army out of ammo far from any property', () => {
    const ours = [0, 1, 2, 3].map((y): PlacedUnit => ({ x: 20, y, type: 'tank', owner: 0 }));
    const theirs = [0, 1, 2, 3].map((y): PlacedUnit => ({ x: 29, y, type: 'tank', owner: 1 }));
    const rows = ['R' + '.'.repeat(29), ...Array<string>(3).fill('.'.repeat(30))];
    let state = makeGame(rows, [...ours, ...theirs], [5000, 0]);
    for (let y = 0; y < 4; y++) state = withUnit(state, 20, y, { ammo: 0 });
    expect(buildId(state)).toBe('apc');
  });
});

describe('landers', () => {
  it('builds a lander for tanks that cannot reach the enemy on another island', () => {
    const state = makeGame(
      ['..P~~~~:..', '...~~~~:..'],
      [
        { x: 0, y: 0, type: 'tank', owner: 0 },
        { x: 0, y: 1, type: 'tank', owner: 0 },
        { x: 9, y: 0, type: 'infantry', owner: 1 },
      ],
      [12000, 0],
    );
    expect(buildId(state)).toBe('lander');
  });
});
