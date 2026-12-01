import type { GameState, Unit } from '@tactics/engine';
import { describe, expect, it } from 'vitest';
import { chooseAction } from '../src/chooseAction';
import { apply, destination, makeGame, rules, unitAt } from './fixtures';

function withUnit(state: GameState, unit: Unit, patch: Partial<Unit>): GameState {
  return { ...state, units: { ...state.units, [unit.id]: { ...unit, ...patch } } };
}

/** An airport on the left of open sea, with an enemy far off on the right. */
const LONG_SEA = ['A' + '~'.repeat(28) + '.'];

describe('diving', () => {
  it('dives a submarine that an enemy could otherwise hit', () => {
    const state = makeGame(
      ['~~~~~~~~~~'],
      [
        { x: 0, y: 0, type: 'submarine', owner: 0 },
        { x: 6, y: 0, type: 'bomber', owner: 1 },
      ],
    );
    const sub = unitAt(state, 0, 0);
    const action = chooseAction(rules, state);
    expect(action).toMatchObject({ type: 'Dive', unit: sub.id });
  });

  it('surfaces when nothing that could hit it is near, to save fuel', () => {
    const base = makeGame(
      ['~~~~~~~...'],
      [
        { x: 0, y: 0, type: 'submarine', owner: 0 },
        { x: 9, y: 0, type: 'infantry', owner: 1 },
      ],
    );
    const state = withUnit(base, unitAt(base, 0, 0), { dived: true });
    expect(chooseAction(rules, state)).toMatchObject({ type: 'Surface' });
  });

  it('surfaces to head home when staying under would strand it', () => {
    const base = makeGame(
      ['P~~~~~~~~~'],
      [
        { x: 6, y: 0, type: 'submarine', owner: 0 },
        { x: 9, y: 0, type: 'bomber', owner: 1 },
      ],
    );
    const sub = unitAt(base, 6, 0);
    const state = withUnit(base, sub, { dived: true, fuel: 20 });
    const action = chooseAction(rules, state);
    expect(action.type).toBe('Surface');
    expect(destination(state, action) % state.width).toBeLessThan(6);
  });
});

describe('aircraft', () => {
  it('flies past a mountain rather than stopping for cover it would not get', () => {
    // Six tiles of move: the mountain is one short of the furthest reachable tile.
    const state = makeGame(
      ['.....M' + '.'.repeat(14)],
      [
        { x: 0, y: 0, type: 'battleCopter', owner: 0 },
        { x: 19, y: 0, type: 'infantry', owner: 1 },
      ],
    );
    const action = chooseAction(rules, state);
    expect(action.type).toBe('Move');
    expect(destination(state, action)).toBe(6);
  });
});

describe('fuel', () => {
  const sortie = (x: number, fuel: number) => {
    const state = makeGame(LONG_SEA, [
      { x, y: 0, type: 'bomber', owner: 0 },
      { x: 29, y: 0, type: 'infantry', owner: 1 },
    ]);
    return withUnit(state, unitAt(state, x, 0), { fuel });
  };

  it('turns an aircraft for home once its fuel would only just get it back', () => {
    // 14 tiles from the airport: two days of flying at 5 fuel a day, plus a reserve.
    const state = sortie(14, 30);
    const action = chooseAction(rules, state);
    expect(action.type).toBe('Move');
    expect(destination(state, action) % state.width).toBeLessThan(14);
  });

  it('presses on toward the enemy while it has fuel to spare', () => {
    const state = sortie(14, 99);
    const action = chooseAction(rules, state);
    expect(action.type).toBe('Move');
    expect(destination(state, action) % state.width).toBeGreaterThan(14);
  });

  it('moves a unit off the airport a damaged aircraft needs to land on', () => {
    const base = makeGame(
      ['~A~~~~~~~~~~~~~~~~~.'],
      [
        { x: 1, y: 0, type: 'battleCopter', owner: 0 },
        { x: 3, y: 0, type: 'battleCopter', owner: 0, hp: 20 },
        { x: 19, y: 0, type: 'infantry', owner: 1 },
      ],
    );
    const parked = unitAt(base, 1, 0);
    const action = chooseAction(rules, base);
    expect(action).toMatchObject({ type: 'Move', unit: parked.id });
    const next = chooseAction(rules, apply(base, action));
    expect(destination(apply(base, action), next)).toBe(1);
  });

  it('turns home instead of attacking from where it could not get back', () => {
    // Thirteen tiles out with just enough fuel to get home; the enemy is two tiles
    // further out, and attacking it would leave the bomber short.
    const base = makeGame(
      ['A' + '~'.repeat(15) + '....'],
      [
        { x: 13, y: 0, type: 'bomber', owner: 0 },
        { x: 16, y: 0, type: 'infantry', owner: 1 },
      ],
    );
    const state = withUnit(base, unitAt(base, 13, 0), { fuel: 28 });
    const action = chooseAction(rules, state);
    expect(action.type).toBe('Move');
    expect(destination(state, action) % state.width).toBeLessThan(13);
  });

  it('lands at home under fire rather than wait somewhere safe and crash', () => {
    // Anti-air beside the airport makes landing costly, but a night at sea is fatal.
    const base = makeGame(
      ['.A' + '~'.repeat(12)],
      [
        { x: 7, y: 0, type: 'bomber', owner: 0 },
        { x: 0, y: 0, type: 'antiAir', owner: 1 },
      ],
    );
    const state = withUnit(base, unitAt(base, 7, 0), { fuel: 12 });
    const action = chooseAction(rules, state);
    expect(action.type).toBe('Move');
    expect(destination(state, action)).toBe(1);
  });

  it('gives the only airport in reach to the aircraft that would crash without it', () => {
    // The damaged bomber is nearer, but it has fuel to spare; the fighter has none.
    const base = makeGame(
      ['A' + '~'.repeat(12)],
      [
        { x: 3, y: 0, type: 'bomber', owner: 0, hp: 20 },
        { x: 9, y: 0, type: 'fighter', owner: 0 },
      ],
    );
    const fighter = unitAt(base, 9, 0);
    const state = withUnit(base, fighter, { fuel: 15 });
    const action = chooseAction(rules, state);
    expect(action).toMatchObject({ type: 'Move', unit: fighter.id });
    expect(destination(state, action)).toBe(0);
  });

  it('never flies further out than it could come back from', () => {
    // From x, the way back needs x fuel, 5 a day on the way and a reserve of 5.
    const state = sortie(0, 20);
    const action = chooseAction(rules, state);
    expect(action.type).toBe('Move');
    const x = destination(state, action) % state.width;
    expect(x).toBeGreaterThan(0);
    expect(x).toBeLessThanOrEqual(5);
  });
});
