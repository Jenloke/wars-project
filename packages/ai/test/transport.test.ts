import type { Action, GameState } from '@tactics/engine';
import { describe, expect, it } from 'vitest';
import { readBoard } from '../src/board';
import { chooseAction } from '../src/chooseAction';
import { makePlan } from '../src/plan';
import { DEFAULT_PROFILE } from '../src/profile';
import { apply, at, destination, makeGame, playTurn, rules, unitAt } from './fixtures';

/** Plays the AI's turn, then lets the other side pass. */
function playRound(state: GameState): { state: GameState; actions: Action[] } {
  const turn = playTurn(state);
  return { state: apply(turn.state, { type: 'EndTurn' }), actions: turn.actions };
}

const kinds = (actions: readonly Action[]) => actions.map((action) => action.type);

describe('transports', () => {
  it('flies a capturer over the sea and sets it down by the city it could not walk to', () => {
    const state = makeGame(
      ['..~~~~..C'],
      [
        { x: 0, y: 0, type: 'infantry', owner: 0 },
        { x: 1, y: 0, type: 'transportCopter', owner: 0 },
      ],
    );
    const infantry = unitAt(state, 0, 0).id;
    const copter = unitAt(state, 1, 0).id;
    const city = at(state, 8, 0);

    const board = chooseAction(rules, state);
    expect(board).toEqual({ type: 'Load', unit: infantry, path: [at(state, 1, 0)] });
    const aboard = apply(state, board);
    const unload = chooseAction(rules, aboard);
    expect(unload).toMatchObject({ type: 'Unload', unit: copter });
    const landed = apply(aboard, unload).units[infantry]!;
    expect(Math.abs(landed.pos - city)).toBeLessThanOrEqual(1);

    const next = playRound(playRound(state).state);
    expect(next.actions).toContainEqual(
      expect.objectContaining({ type: 'Capture', unit: infantry }),
    );
  });

  it('ferries a tank in a lander to an enemy on another island', () => {
    const state = makeGame(
      ['..:~~~:..'],
      [
        { x: 0, y: 0, type: 'tank', owner: 0 },
        { x: 3, y: 0, type: 'lander', owner: 0 },
        { x: 8, y: 0, type: 'infantry', owner: 1 },
      ],
    );
    const tank = unitAt(state, 0, 0).id;
    // The first turn brings the two together at the beach; the second crosses.
    const first = playRound(state);
    expect(first.state.units[tank]!.pos).not.toBe(at(state, 0, 0));
    const second = playRound(first.state);
    expect(kinds(second.actions)).toEqual(expect.arrayContaining(['Load', 'Unload']));
    expect(second.state.units[tank]!.pos).toBe(at(state, 7, 0));
  });

  it('sends an empty transport to pick up a passenger beyond its reach', () => {
    const state = makeGame(
      ['.......~~~~..C'],
      [
        { x: 0, y: 0, type: 'transportCopter', owner: 0 },
        { x: 6, y: 0, type: 'infantry', owner: 0 },
      ],
    );
    const copter = unitAt(state, 0, 0).id;
    const infantry = unitAt(state, 6, 0).id;
    const fly = chooseAction(rules, state);
    expect(fly).toMatchObject({ type: 'Move', unit: copter });
    expect(Math.abs(destination(state, fly) - at(state, 6, 0))).toBe(1);
    const board = chooseAction(rules, apply(state, fly));
    expect(board).toMatchObject({ type: 'Load', unit: infantry });
  });

  it('drives a capturer to a distant city faster than it could walk', () => {
    const state = makeGame(
      ['..............C'],
      [
        { x: 0, y: 0, type: 'infantry', owner: 0 },
        { x: 1, y: 0, type: 'apc', owner: 0 },
      ],
    );
    const infantry = unitAt(state, 0, 0).id;
    const { actions, state: after } = playRound(state);
    expect(kinds(actions)).toEqual(expect.arrayContaining(['Load', 'Unload']));
    // On foot it would be at x = 3; the ride takes it most of the way.
    expect(after.units[infantry]!.pos).toBeGreaterThan(at(state, 6, 0));
  });

  it('carries no capturer to property enemies could fire on', () => {
    const state = makeGame(
      ['..~~~~..C', '..~~~~...'],
      [
        { x: 0, y: 0, type: 'infantry', owner: 0 },
        { x: 1, y: 0, type: 'transportCopter', owner: 0 },
        { x: 8, y: 1, type: 'tank', owner: 1 },
      ],
    );
    expect(makePlan(readBoard(rules, state, DEFAULT_PROFILE)).rides.size).toBe(0);
  });

  it('keeps its cargo aboard when setting it down would cost more than it gains', () => {
    // The city is safe for infantry, but the fighter would down the copter that lands
    // beside it to drop them off.
    const state = makeGame(
      ['..~~~.C', '~~~~~~~'],
      [
        { x: 0, y: 0, type: 'infantry', owner: 0 },
        { x: 1, y: 0, type: 'transportCopter', owner: 0 },
        { x: 3, y: 1, type: 'fighter', owner: 1 },
      ],
    );
    const infantry = unitAt(state, 0, 0).id;
    const board = chooseAction(rules, state);
    expect(board).toMatchObject({ type: 'Load', unit: infantry });
    expect(chooseAction(rules, apply(state, board)).type).not.toBe('Unload');
  });

  it('walks when a ride would save no time', () => {
    const state = makeGame(
      ['.....C'],
      [
        { x: 0, y: 0, type: 'infantry', owner: 0 },
        { x: 1, y: 0, type: 'apc', owner: 0 },
      ],
    );
    const action = chooseAction(rules, state);
    expect(action).toMatchObject({ type: 'Move', unit: unitAt(state, 0, 0).id });
  });
});
