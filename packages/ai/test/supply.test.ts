import type { GameState, Unit } from '@tactics/engine';
import { describe, expect, it } from 'vitest';
import { chooseAction } from '../src/chooseAction';
import { apply, makeGame, playTurn, rules, unitAt } from './fixtures';

function withUnit(state: GameState, unit: Unit, patch: Partial<Unit>): GameState {
  return { ...state, units: { ...state.units, [unit.id]: { ...unit, ...patch } } };
}

const maxAmmo = (type: string) => rules.units[rules.unitIndex.get(type)!]!.maxAmmo;

describe('supply in the field', () => {
  it('refills a friend that is out of ammo from a supply unit in reach', () => {
    const base = makeGame(
      ['c...........'],
      [
        { x: 8, y: 0, type: 'tank', owner: 0 },
        { x: 3, y: 0, type: 'apc', owner: 0 },
      ],
    );
    const state = withUnit(base, unitAt(base, 8, 0), { ammo: 0 });
    const action = chooseAction(rules, state);
    expect(action).toMatchObject({ type: 'Supply', unit: unitAt(state, 3, 0).id });
    expect(apply(state, action).units[unitAt(state, 8, 0).id]!.ammo).toBe(maxAmmo('tank'));
  });

  it('meets a supply unit to refill instead of going back to a distant city', () => {
    // The city is two turns behind the tank; the supply unit is ahead of it, out
    // of reach this turn, but the two can meet.
    const base = makeGame(
      ['c........................'],
      [
        { x: 12, y: 0, type: 'tank', owner: 0 },
        { x: 24, y: 0, type: 'apc', owner: 0 },
      ],
    );
    const tank = unitAt(base, 12, 0);
    const state = withUnit(base, tank, { ammo: 0 });
    const after = playTurn(state).state;
    expect(after.units[tank.id]!.pos).toBeGreaterThan(12);
    // The supply unit refills whatever is beside it at the start of the next turn.
    const next = apply(after, { type: 'EndTurn' });
    expect(next.units[tank.id]!.ammo).toBe(maxAmmo('tank'));
  });

  it('brings an aircraft short of fuel home, not to a supply unit it could miss', () => {
    // The supply unit is nearer, but it could move away or be lost overnight.
    const base = makeGame(
      ['A' + '.'.repeat(24)],
      [
        { x: 14, y: 0, type: 'bomber', owner: 0 },
        { x: 24, y: 0, type: 'apc', owner: 0 },
      ],
    );
    const bomber = unitAt(base, 14, 0);
    const state = withUnit(base, bomber, { fuel: 30 });
    const after = playTurn(state).state;
    expect(after.units[bomber.id]!.pos % state.width).toBeLessThan(14);
  });

  it('still sends a worn-down unit to a property, which a supply unit cannot repair', () => {
    const base = makeGame(
      ['c........................'],
      [
        { x: 12, y: 0, type: 'tank', owner: 0, hp: 20 },
        { x: 24, y: 0, type: 'apc', owner: 0 },
      ],
    );
    const tank = unitAt(base, 12, 0);
    const after = playTurn(base).state;
    expect(after.units[tank.id]!.pos).toBeLessThan(12);
  });
});
