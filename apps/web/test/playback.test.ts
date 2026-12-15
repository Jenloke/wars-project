import { MOTION_TIMING, ruleset as rawRuleset } from '@tactics/content';
import {
  applyAction,
  compileRuleset,
  NO_UNIT,
  type Action,
  type GameState,
  type TileIndex,
} from '@tactics/engine';
import { describe, expect, it } from 'vitest';
import { Playback, type PlayOptions, type Tween } from '../src/render/playback';
import { newGameRecord } from '../src/session/gameSession';
import { SHOWCASE_MAP } from '../src/session/showcase';

const ruleset = compileRuleset(rawRuleset);
const start = newGameRecord(ruleset, SHOWCASE_MAP, 1, ['local', 'local']).state;
const WIDTH = start.width;
const tile = (x: number, y: number): TileIndex => y * WIDTH + x;
const unitAt = (state: GameState, x: number, y: number) => {
  const id = state.occupant[tile(x, y)]!;
  expect(id, `a unit at (${x}, ${y})`).not.toBe(NO_UNIT);
  return id;
};

interface Played {
  readonly playback: Playback;
  readonly previous: GameState;
  readonly next: GameState;
}

/** Applies `action` to `state` and plays it. */
function play(state: GameState, action: Action, options: Partial<PlayOptions> = {}): Played {
  const result = applyAction(ruleset, state, action);
  if (!result.ok) throw new Error(result.error);
  const playback = new Playback();
  playback.play(state, result.state, result.events, 0, { ruleset, ...options });
  return { playback, previous: state, next: result.state };
}

const kinds = (tweens: readonly Tween[]) => tweens.map((tween) => tween.kind);

/** The recon at (5, 9) drives east along the road and turns south. */
function reconMove(state = start): Action {
  const unit = unitAt(state, 5, 9);
  return {
    type: 'Move',
    unit,
    path: [tile(6, 9), tile(7, 9), tile(8, 9), tile(8, 10), tile(8, 11)],
  };
}

describe('playback', () => {
  it('plays a move as a slide, a settle and a fade into the acted shade', () => {
    const { playback, next } = play(start, reconMove());
    const tweens = playback.tweens;
    expect(kinds(tweens)).toEqual(['slide', 'settle', 'dim']);
    const [slide, settle, dim] = tweens;
    if (slide?.kind !== 'slide' || settle?.kind !== 'settle' || dim?.kind !== 'dim') return;
    expect(slide.to).toBe(tile(8, 11));
    expect(settle).toMatchObject({ at: tile(8, 11), duration: MOTION_TIMING.settle });
    // It last went east, so it faces east as it arrives.
    expect(settle.facing).toBe(1);
    expect(dim).toMatchObject({
      units: [slide.unit],
      tiles: [tile(8, 11)],
      duration: MOTION_TIMING.dim,
    });
    expect(next.units[slide.unit]!.moved).toBe(true);
  });

  it('fades a unit that waits where it stands', () => {
    const unit = unitAt(start, 5, 9);
    const { playback } = play(start, { type: 'Move', unit, path: [] });
    expect(playback.tweens).toEqual([
      { kind: 'dim', units: [unit], tiles: [tile(5, 9)], duration: MOTION_TIMING.dim },
    ]);
  });

  it('draws the units of the tween in progress, and only those', () => {
    const { playback } = play(start, reconMove());
    const unit = unitAt(start, 5, 9);
    expect(playback.draws(unit)).toBe(true);
    expect(playback.draws(unitAt(start, 4, 10))).toBe(false);
    const slide = playback.tweens[0]!;
    playback.update(slide.duration + 1);
    expect(playback.current?.kind).toBe('settle');
    expect(playback.settled.get(unit)).toBe(tile(8, 11));
    expect(playback.draws(unit)).toBe(true);
  });

  it('fades nobody when a turn ends', () => {
    const moved = play(start, reconMove()).next;
    const { playback } = play(moved, { type: 'EndTurn' });
    expect(playback.active).toBe(false);
  });

  it('fades a unit onto its transport, which dips, and out of it when unloaded', () => {
    // The infantry at (7, 2) walks through the woods to the copter at (6, 4).
    const infantry = unitAt(start, 7, 2);
    const copter = unitAt(start, 6, 4);
    const boarding = play(start, {
      type: 'Load',
      unit: infantry,
      path: [tile(7, 3), tile(7, 4), tile(6, 4)],
    });
    expect(kinds(boarding.playback.tweens)).toEqual(['slide', 'fadeInto']);
    expect(boarding.playback.tweens[1]).toEqual({
      kind: 'fadeInto',
      unit: infantry,
      into: copter,
      at: tile(6, 4),
      // It last went west, so it fades facing west.
      facing: -1,
      duration: MOTION_TIMING.fade,
    });
    // Once faded it is gone from the board, and the copter is drawn dipping meanwhile.
    const { playback } = boarding;
    playback.update(playback.tweens[0]!.duration + 1);
    expect(playback.draws(copter)).toBe(true);
    playback.update(playback.tweens[0]!.duration + MOTION_TIMING.fade + 1);
    expect(playback.hidden.has(infantry)).toBe(true);

    const unloading = play(boarding.next, {
      type: 'Unload',
      unit: copter,
      path: [],
      drops: [{ cargo: infantry, to: tile(6, 5) }],
    });
    expect(kinds(unloading.playback.tweens)).toEqual(['slide', 'settle', 'dim']);
    expect(unloading.playback.tweens[0]).toMatchObject({
      unit: infantry,
      to: tile(6, 5),
      fadeIn: true,
    });
    // The copter acted; the infantry had already, when it boarded.
    expect(unloading.playback.tweens[2]).toMatchObject({ units: [copter] });
  });

  it('fades a unit into the unit it joins', () => {
    // A second, damaged infantry beside the first, which is damaged too.
    const infantry = unitAt(start, 7, 2);
    const partner = start.nextUnitId;
    const occupant = start.occupant.slice();
    occupant[tile(7, 4)] = partner;
    const state: GameState = {
      ...start,
      nextUnitId: partner + 1,
      occupant,
      units: {
        ...start.units,
        [infantry]: { ...start.units[infantry]!, hp: 40 },
        [partner]: { ...start.units[infantry]!, id: partner, pos: tile(7, 4), hp: 30 },
      },
    };
    const { playback } = play(state, {
      type: 'Join',
      unit: infantry,
      path: [tile(7, 3), tile(7, 4)],
    });
    expect(kinds(playback.tweens)).toEqual(['slide', 'fadeInto', 'dim']);
    expect(playback.tweens[1]).toMatchObject({ unit: infantry, into: partner, at: tile(7, 4) });
    expect(playback.tweens[2]).toMatchObject({ units: [partner], tiles: [tile(7, 4)] });
  });

  /** The state with the infantry from (7, 2) standing on the neutral city at (6, 7). */
  function onCity(capture?: number): GameState {
    const infantry = unitAt(start, 7, 2);
    const city = tile(6, 7);
    const occupant = start.occupant.slice();
    occupant[tile(7, 2)] = NO_UNIT;
    occupant[city] = infantry;
    const points = start.capture.slice();
    if (capture !== undefined) points[city] = capture;
    return {
      ...start,
      occupant,
      capture: points,
      units: { ...start.units, [infantry]: { ...start.units[infantry]!, pos: city } },
    };
  }

  it('fills the capture gauge from the points the building had before', () => {
    const state = onCity();
    const infantry = unitAt(state, 6, 7);
    const { playback, next } = play(state, { type: 'Capture', unit: infantry, path: [] });
    expect(kinds(playback.tweens)).toEqual(['capture', 'dim']);
    expect(playback.tweens[0]).toEqual({
      kind: 'capture',
      unit: infantry,
      at: tile(6, 7),
      from: ruleset.rules.capturePoints,
      to: next.capture[tile(6, 7)],
      owner: 0,
      hop: expect.any(Number),
      duration: MOTION_TIMING.captureGauge,
    });
    expect(next.capture[tile(6, 7)]).toBeLessThan(ruleset.rules.capturePoints);
    expect(playback.draws(infantry)).toBe(true);
  });

  it('wipes a captured building from its old owner to its new one', () => {
    const state = onCity(5);
    const infantry = unitAt(state, 6, 7);
    const { playback, next } = play(state, { type: 'Capture', unit: infantry, path: [] });
    expect(kinds(playback.tweens)).toEqual(['capture', 'claim', 'dim']);
    expect(playback.tweens[0]).toMatchObject({ from: 5, to: 0 });
    expect(playback.tweens[1]).toEqual({
      kind: 'claim',
      at: tile(6, 7),
      from: state.owner[tile(6, 7)],
      to: 0,
      burst: true,
      duration: MOTION_TIMING.colourWipe,
    });
    expect(next.owner[tile(6, 7)]).toBe(0);
    // The building shows its new owner from the end of the wipe to the end of the playback.
    const [gauge, claim] = playback.tweens;
    playback.update(gauge!.duration + claim!.duration + 1);
    expect(playback.current?.kind).toBe('dim');
    expect(playback.claimed.get(tile(6, 7))).toBe(0);
  });

  it('moves, then captures, then fades', () => {
    const infantry = unitAt(start, 7, 2);
    const state = onCity();
    // Back to (6, 6), one step from the city.
    const occupant = state.occupant.slice();
    occupant[tile(6, 7)] = NO_UNIT;
    occupant[tile(6, 6)] = infantry;
    const before: GameState = {
      ...state,
      occupant,
      units: { ...state.units, [infantry]: { ...state.units[infantry]!, pos: tile(6, 6) } },
    };
    const { playback } = play(before, { type: 'Capture', unit: infantry, path: [tile(6, 7)] });
    expect(kinds(playback.tweens)).toEqual(['slide', 'settle', 'capture', 'dim']);
  });

  /** Every action the tests above play, from their states. */
  function actions(): [GameState, Action][] {
    const infantry = unitAt(start, 7, 2);
    const boarded = play(start, {
      type: 'Load',
      unit: infantry,
      path: [tile(7, 3), tile(7, 4), tile(6, 4)],
    }).next;
    return [
      [start, reconMove()],
      [start, { type: 'Load', unit: infantry, path: [tile(7, 3), tile(7, 4), tile(6, 4)] }],
      [
        boarded,
        {
          type: 'Unload',
          unit: unitAt(boarded, 6, 4),
          path: [],
          drops: [{ cargo: infantry, to: tile(6, 5) }],
        },
      ],
      [onCity(), { type: 'Capture', unit: infantry, path: [] }],
      [onCity(5), { type: 'Capture', unit: infantry, path: [] }],
    ];
  }

  it('skips to the same end as playing through: settled, hidden and captured', () => {
    for (const [state, action] of actions()) {
      const played = play(state, action).playback;
      const total = played.tweens.reduce((sum, tween) => sum + tween.duration, 0);
      expect(played.update(total + 1)).toBe(false);

      for (const skipAt of [0, total / 3, total - 1]) {
        const skipped = play(state, action).playback;
        skipped.update(skipAt);
        skipped.finish();
        expect(skipped.active, action.type).toBe(false);
        expect(skipped.current).toBeNull();
        expect([...skipped.settled], action.type).toEqual([...played.settled]);
        expect([...skipped.hidden], action.type).toEqual([...played.hidden]);
        expect([...skipped.claimed], action.type).toEqual([...played.claimed]);
      }
    }
  });

  it('plays nothing when animation is off', () => {
    for (const [state, action] of actions()) {
      const { playback } = play(state, action, { scale: 0 });
      expect(playback.active).toBe(false);
      expect(playback.tweens).toHaveLength(0);
    }
  });

  it('halves every duration when fast', () => {
    for (const [state, action] of actions()) {
      const normal = play(state, action).playback.tweens;
      const fast = play(state, action, { scale: 0.5 }).playback.tweens;
      expect(kinds(fast)).toEqual(kinds(normal));
      fast.forEach((tween, i) => expect(tween.duration).toBeCloseTo(normal[i]!.duration / 2, 9));
    }
  });

  it('plays reduced motion square round bends, with no bob, settle, hop or burst', () => {
    const { playback } = play(start, reconMove(), { scale: 0.5, flourish: false });
    expect(kinds(playback.tweens)).toEqual(['slide', 'dim']);
    const slide = playback.tweens[0]!;
    if (slide.kind !== 'slide') return;
    // Four steps on the grid, with no corner cut.
    expect(slide.path.length).toBe(5);
    expect(slide.style).toMatchObject({ corner: 0, bob: 0 });

    const infantry = unitAt(onCity(5), 6, 7);
    const captured = play(
      onCity(5),
      { type: 'Capture', unit: infantry, path: [] },
      {
        flourish: false,
      },
    ).playback.tweens;
    expect(captured[0]).toMatchObject({ kind: 'capture', hop: 0 });
    expect(captured[1]).toMatchObject({ kind: 'claim', burst: false });
  });
});
