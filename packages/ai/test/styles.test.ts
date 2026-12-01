import { maps } from '@tactics/content';
import { applyAction, createGame, type GameState } from '@tactics/engine';
import { describe, expect, it } from 'vitest';
import { chooseAction } from '../src/chooseAction';
import { readBoard } from '../src/board';
import { makePlan } from '../src/plan';
import { findBuild } from '../src/production';
import { DEFAULT_PROFILE } from '../src/profile';
import { AI_STYLES, DEFAULT_STYLE_ID, profileFor, styleById } from '../src/styles';
import { apply, at, destination, makeGame, rules, unitType, type PlacedUnit } from './fixtures';

/** Everything a side playing `style` builds this turn, by unit id, and the funds it keeps. */
function shop(state: GameState, style: string): { built: string[]; kept: number } {
  const profile = profileFor(style);
  const built: string[] = [];
  for (;;) {
    const board = readBoard(rules, state, profile);
    const action = findBuild(board, makePlan(board));
    if (action?.type !== 'Build') return { built, kept: state.players[0]!.funds };
    built.push(rules.units[action.unitType]!.id);
    state = apply(state, action);
  }
}

const def = (id: string) => rules.units[unitType(id)]!;
const count = (ids: readonly string[], test: (id: string) => boolean) => ids.filter(test).length;
const isAir = (id: string) => def(id).tags.includes('air') && def(id).maxRange > 0;
const isIndirect = (id: string) => def(id).maxRange > 1;
const isDirect = (id: string) => def(id).maxRange === 1 && !def(id).canCapture;

/** An enemy army on the right of a 12-wide map: a tank, infantry and a mech. */
const enemies: PlacedUnit[] = [
  { x: 11, y: 0, type: 'tank', owner: 1 },
  { x: 11, y: 1, type: 'infantry', owner: 1 },
  { x: 10, y: 1, type: 'mech', owner: 1 },
];
/** Four tanks of ours, enough for the army's mix to count. */
const ourTanks: PlacedUnit[] = [0, 1, 2, 3].map((y) => ({ x: 3, y, type: 'tank', owner: 0 }));
const rows = (first: string) => [first, '............', '............', '............'];

describe('the catalogue', () => {
  it('lists styles with distinct ids, names and summaries, balanced first', () => {
    const ids = AI_STYLES.map((style) => style.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(AI_STYLES.map((style) => style.name)).size).toBe(ids.length);
    for (const style of AI_STYLES) expect(style.summary.length).toBeGreaterThan(10);
    expect(ids[0]).toBe(DEFAULT_STYLE_ID);
    expect(profileFor(DEFAULT_STYLE_ID)).toEqual(DEFAULT_PROFILE);
  });

  it('includes the playstyles players asked for', () => {
    const ids = AI_STYLES.map((style) => style.id);
    for (const id of ['balanced', 'aggressive', 'defensive', 'income', 'saving', 'indirect']) {
      expect(ids).toContain(id);
    }
    for (const id of ['direct', 'air', 'sea', 'land']) expect(ids).toContain(id);
  });

  it('falls back to balanced for an unknown style or none', () => {
    expect(styleById('dragon').id).toBe(DEFAULT_STYLE_ID);
    expect(styleById(undefined).id).toBe(DEFAULT_STYLE_ID);
    expect(profileFor('dragon')).toEqual(DEFAULT_PROFILE);
  });

  it('keeps a weight for every role in every style', () => {
    for (const style of AI_STYLES) {
      for (const role of Object.keys(DEFAULT_PROFILE.progress)) {
        expect(style.profile.progress[role as keyof typeof DEFAULT_PROFILE.progress]).toBeTypeOf(
          'number',
        );
        expect(style.profile.danger[role as keyof typeof DEFAULT_PROFILE.danger]).toBeTypeOf(
          'number',
        );
      }
    }
  });
});

describe('what each style builds', () => {
  it('air spends on aircraft and land on ground units, where balanced does both', () => {
    const army = [...ourTanks, ...enemies, { x: 10, y: 0, type: 'antiAir', owner: 1 }];
    const state = makeGame(rows('AAR.........'), army, [45000, 0]);
    const air = shop(state, 'air').built;
    const balanced = shop(state, 'balanced').built;
    const land = shop(state, 'land').built;
    expect(air.length).toBeGreaterThan(0);
    expect(count(air, isAir)).toBe(air.length);
    expect(count(balanced, isAir)).toBeGreaterThan(0);
    expect(count(balanced, isAir)).toBeLessThan(balanced.length);
    expect(land.length).toBeGreaterThan(0);
    expect(count(land, isAir)).toBe(0);
  });

  it('air and sea take the buildings that make their units before a nearer base', () => {
    const target = (row: string, style: string) => {
      const state = makeGame([row], [{ x: 4, y: 0, type: 'infantry', owner: 0 }]);
      const plan = makePlan(readBoard(rules, state, profileFor(style)));
      return plan.captureTargets.get(state.occupant[at(state, 4, 0)]!);
    };
    expect(target('N...........T', 'balanced')).toBe(0);
    expect(target('N...........T', 'air')).toBe(12);
    expect(target('N...........Q~~', 'balanced')).toBe(0);
    expect(target('N...........Q~~', 'sea')).toBe(12);
  });

  it('plays like balanced when the map has nothing of the class it favours', () => {
    // No airports or ports: the air and sea styles still build an army.
    const state = makeGame(rows('RR..........'), [...ourTanks, ...enemies], [20000, 0]);
    expect(shop(state, 'air').built.length).toBeGreaterThan(0);
    expect(shop(state, 'sea').built.length).toBeGreaterThan(0);
  });

  it('indirect builds guns where direct builds tanks', () => {
    const state = makeGame(rows('RR..........'), [...ourTanks, ...enemies], [14000, 0]);
    const indirect = shop(state, 'indirect').built;
    const direct = shop(state, 'direct').built;
    expect(count(indirect, isIndirect)).toBeGreaterThan(count(direct, isIndirect));
    expect(count(direct, isDirect)).toBeGreaterThan(count(indirect, isDirect));
  });

  it('saving keeps funds for later where swarm spends them on many cheap units', () => {
    const state = makeGame(rows('RRR.........'), [...ourTanks, ...enemies], [12000, 0]);
    const saving = shop(state, 'saving');
    const swarm = shop(state, 'swarm');
    expect(saving.kept).toBeGreaterThan(swarm.kept);
    expect(swarm.built.length).toBeGreaterThan(saving.built.length);
  });

  it('income keeps buying capturers after balanced has enough', () => {
    const capturers = [1, 2, 3].flatMap((x) => [
      { x, y: 1, type: 'infantry', owner: 0 },
      { x, y: 2, type: 'infantry', owner: 0 },
    ]);
    const state = makeGame(
      ['RRR.C.C.C.C.', '....C.C.C.C.', '............'],
      [...capturers, { x: 11, y: 2, type: 'tank', owner: 1 }],
      [3000, 0],
    );
    const canCapture = (id: string) => def(id).canCapture;
    expect(count(shop(state, 'income').built, canCapture)).toBeGreaterThan(
      count(shop(state, 'balanced').built, canCapture),
    );
  });

  it('blitz builds faster units than balanced', () => {
    const infantry = [0, 1, 2, 3].map((y) => ({ x: 11, y, type: 'infantry', owner: 1 }));
    const army = [...ourTanks, ...infantry, { x: 10, y: 0, type: 'mech', owner: 1 }];
    const state = makeGame(rows('RRRR........'), army, [24000, 0]);
    const pace = (ids: readonly string[]) =>
      ids.reduce((sum, id) => sum + def(id).movePoints, 0) / Math.max(1, ids.length);
    expect(pace(shop(state, 'blitz').built)).toBeGreaterThan(pace(shop(state, 'balanced').built));
  });
});

describe('how each style fights', () => {
  it('aggressive takes a trade balanced turns down', () => {
    const state = makeGame(
      ['........', '........', '........'],
      [
        { x: 2, y: 1, type: 'tank', owner: 0 },
        { x: 5, y: 1, type: 'tank', owner: 1 },
        { x: 7, y: 1, type: 'tank', owner: 1 },
      ],
    );
    expect(chooseAction(rules, state, profileFor('balanced')).type).not.toBe('Attack');
    expect(chooseAction(rules, state, profileFor('aggressive')).type).toBe('Attack');
  });

  it('defensive waits by its buildings for an enemy balanced would go after', () => {
    const state = makeGame(
      ['R...............'],
      [
        { x: 4, y: 0, type: 'tank', owner: 0 },
        { x: 15, y: 0, type: 'infantry', owner: 1 },
      ],
    );
    const forward = chooseAction(rules, state, profileFor('balanced'));
    expect(destination(state, forward)).toBeGreaterThan(at(state, 4, 0));
    const held = chooseAction(rules, state, profileFor('defensive'));
    expect(destination(state, held)).toBeLessThan(at(state, 4, 0));
  });
});

describe('every style in play', () => {
  it('plays ten days of Tern Reach legally against balanced', { timeout: 60_000 }, () => {
    for (const style of AI_STYLES) {
      let state = createGame(rules, maps.get('ternReach'), {
        seed: 2,
        players: [{ controller: 'ai' }, { controller: 'ai' }],
      });
      const profiles = [style.profile, DEFAULT_PROFILE];
      let built = 0;
      while (state.status.kind === 'playing' && state.day <= 10) {
        const action = chooseAction(rules, state, profiles[state.activePlayer]);
        const result = applyAction(rules, state, action);
        expect(result.ok, `${style.id}: ${JSON.stringify(action)}`).toBe(true);
        if (!result.ok) return;
        if (action.type === 'Build' && state.activePlayer === 0) built++;
        state = result.state;
      }
      expect(built, `${style.id} builds`).toBeGreaterThan(3);
    }
  });
});
