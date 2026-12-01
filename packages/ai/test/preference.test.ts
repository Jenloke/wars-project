import type { GameState } from '@tactics/engine';
import { describe, expect, it } from 'vitest';
import { readBoard } from '../src/board';
import { makePlan } from '../src/plan';
import { classBias } from '../src/preference';
import { findBuild } from '../src/production';
import { DEFAULT_PROFILE, type AiProfile } from '../src/profile';
import { apply, at, makeGame, rules, unitAt, unitType, type PlacedUnit } from './fixtures';

function profileWith(patch: Partial<AiProfile>): AiProfile {
  return { ...DEFAULT_PROFILE, ...patch };
}

/** Everything the AI builds this turn under `profile`, by unit id. */
function buildAll(state: GameState, profile: AiProfile): string[] {
  const built: string[] = [];
  for (;;) {
    const board = readBoard(rules, state, profile);
    const action = findBuild(board, makePlan(board));
    if (action?.type !== 'Build') return built;
    built.push(rules.units[action.unitType]!.id);
    state = apply(state, action);
  }
}

const groundArmy: PlacedUnit[] = [
  { x: 11, y: 0, type: 'tank', owner: 1 },
  { x: 11, y: 1, type: 'infantry', owner: 1 },
  { x: 10, y: 1, type: 'mech', owner: 1 },
];

const isAir = (id: string) => rules.units[unitType(id)]!.tags.includes('air');

describe('class bias', () => {
  it('multiplies the bias of every class a unit is in, and ignores classes nobody is in', () => {
    const profile = profileWith({ bias: { air: 2, plane: 1.5, naval: 0.5, dragon: 9 } });
    expect(classBias(rules, profile, unitType('bomber'))).toBe(3);
    expect(classBias(rules, profile, unitType('battleCopter'))).toBe(2);
    expect(classBias(rules, profile, unitType('cruiser'))).toBe(0.5);
    expect(classBias(rules, profile, unitType('tank'))).toBe(1);
  });

  it('buys more of the classes it favours', () => {
    const state = makeGame(['AR..........', '............'], groundArmy, [16000, 0]);
    const balanced = buildAll(state, DEFAULT_PROFILE);
    const airborne = buildAll(state, profileWith({ bias: { air: 2, ground: 0.5 } }));
    expect(airborne.filter(isAir).length).toBeGreaterThan(balanced.filter(isAir).length);
  });

  it('takes the buildings that make the classes it favours first', () => {
    // The base is nearer, but the airport makes the aircraft it wants.
    const state = makeGame(['N...........T'], [{ x: 4, y: 0, type: 'infantry', owner: 0 }]);
    const infantry = unitAt(state, 4, 0).id;
    const target = (profile: AiProfile) =>
      makePlan(readBoard(rules, state, profile)).captureTargets.get(infantry);
    expect(target(DEFAULT_PROFILE)).toBe(at(state, 0, 0));
    expect(target(profileWith({ bias: { air: 2, ground: 0.5 } }))).toBe(at(state, 12, 0));
  });
});

describe('taste in price and speed', () => {
  const average = (ids: readonly string[], field: 'cost' | 'movePoints') =>
    ids.reduce((sum, id) => sum + rules.units[unitType(id)]![field], 0) / Math.max(1, ids.length);

  it('buys dearer units with a taste for them, cheaper ones without', () => {
    const state = makeGame(['RRR.........', '............'], groundArmy, [20000, 0]);
    const dear = buildAll(state, profileWith({ costBias: 1 }));
    const cheap = buildAll(state, profileWith({ costBias: -1 }));
    expect(average(dear, 'cost')).toBeGreaterThan(average(cheap, 'cost'));
  });

  it('buys faster units with a taste for speed', () => {
    const state = makeGame(['RRR.........', '............'], groundArmy, [20000, 0]);
    const fast = buildAll(state, profileWith({ speedBias: 2 }));
    const slow = buildAll(state, profileWith({ speedBias: -2 }));
    expect(average(fast, 'movePoints')).toBeGreaterThan(average(slow, 'movePoints'));
  });
});
