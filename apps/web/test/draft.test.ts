import { maps, ruleset as rawRuleset, ternReach, twinFords, validateMap } from '@tactics/content';
import { compileRuleset, NO_TILE, type MapData } from '@tactics/engine';
import { describe, expect, it } from 'vitest';
import {
  applyBrush,
  canStand,
  changeSettings,
  draftProblems,
  draftState,
  draftToMap,
  MAX_FUNDS,
  MAX_MAP_SIDE,
  mapToDraft,
  MIN_MAP_SIDE,
  newDraft,
  paintTerrain,
  pickBrush,
  placeUnit,
  removeUnit,
  resizeDraft,
  tileLine,
  type MapDraft,
} from '../src/editor/draft';
import { SHOWCASE_MAP } from '../src/session/showcase';

const ruleset = compileRuleset(rawRuleset);
const SIDES = ['Red', 'Blue'];

const blank = (width = 6, height = 5, fill = 'plains') =>
  newDraft({ id: 'map-test', name: 'Test', width, height, fill });
const paint = (draft: MapDraft, tile: number, terrain: string, owner: number | null = null) =>
  paintTerrain(draft, ruleset, tile, terrain, owner);
const place = (draft: MapDraft, tile: number, type: string, owner = 0) =>
  placeUnit(draft, ruleset, tile, type, owner);
const problems = (draft: MapDraft) => draftProblems(draft, ruleset, rawRuleset, SIDES);

/** A small map both sides can play on. */
function playable(): MapDraft {
  let draft = paint(blank(), 0, 'hq', 0);
  draft = paint(draft, 1, 'base', 0);
  draft = paint(draft, 29, 'hq', 1);
  return paint(draft, 28, 'base', 1);
}

describe('a new map', () => {
  it('is filled with one terrain, for two sides, within the size limits', () => {
    const draft = blank(8, 6, 'sea');
    expect([draft.width, draft.height]).toEqual([8, 6]);
    expect(new Set(draft.tiles)).toEqual(new Set(['sea']));
    expect(draft.tiles).toHaveLength(48);
    expect(draft.funds).toEqual([0, 0]);
    const clamped = blank(1, 999);
    expect([clamped.width, clamped.height]).toEqual([MIN_MAP_SIDE, MAX_MAP_SIDE]);
  });
});

describe('painting terrain', () => {
  it('changes one tile and leaves the draft before it as it was', () => {
    const before = blank();
    const after = paint(before, 7, 'forest');
    expect(after.tiles[7]).toBe('forest');
    expect(before.tiles[7]).toBe('plains');
    expect(after.units).toBe(before.units);
  });

  it('returns the same draft when nothing would change', () => {
    const draft = paint(blank(), 3, 'city', 1);
    expect(paint(draft, 3, 'city', 1)).toBe(draft);
    expect(paint(draft, 4, 'plains', 1)).toBe(draft);
    expect(paint(draft, 99, 'forest')).toBe(draft);
    expect(paint(draft, 3, 'lava')).toBe(draft);
  });

  it('gives buildings their owner, and ordinary terrain none', () => {
    let draft = paint(blank(), 3, 'city', 1);
    expect(draft.owners[3]).toBe(1);
    draft = paint(draft, 3, 'city', null);
    expect(draft.owners[3]).toBeNull();
    draft = paint(paint(draft, 3, 'city', 1), 3, 'forest', 1);
    expect(draft.owners[3]).toBeNull();
  });

  it('moves a side’s HQ rather than adding a second, and never leaves one neutral', () => {
    let draft = paint(blank(), 2, 'hq', 1);
    draft = paint(draft, 9, 'hq', 0);
    draft = paint(draft, 20, 'hq', 1);
    expect([draft.tiles[2], draft.owners[2]]).toEqual(['plains', null]);
    expect([draft.owners[9], draft.owners[20]]).toEqual([0, 1]);
    expect(paint(blank(), 2, 'hq', null).owners[2]).toBe(0);
  });

  it('removes a unit that cannot stand on the new terrain, and keeps one that can', () => {
    const draft = place(blank(), 5, 'tank');
    expect(paint(draft, 5, 'forest').units[5]).toEqual({ type: 'tank', owner: 0 });
    expect(paint(draft, 5, 'sea').units[5]).toBeNull();
    const fighter = place(blank(), 5, 'fighter');
    expect(paint(fighter, 5, 'sea').units[5]?.type).toBe('fighter');
  });
});

describe('placing units', () => {
  it('refuses terrain the unit cannot enter', () => {
    const draft = blank(6, 5, 'sea');
    expect(canStand(ruleset, 'tank', 'sea')).toBe(false);
    expect(place(draft, 4, 'tank')).toBe(draft);
    expect(place(draft, 4, 'cruiser').units[4]).toEqual({ type: 'cruiser', owner: 0 });
    expect(place(draft, 4, 'dragon')).toBe(draft);
  });

  it('replaces the unit there, and removes one', () => {
    let draft = place(blank(), 4, 'tank', 0);
    expect(place(draft, 4, 'tank', 0)).toBe(draft);
    draft = place(draft, 4, 'recon', 1);
    expect(draft.units[4]).toEqual({ type: 'recon', owner: 1 });
    draft = removeUnit(draft, 4);
    expect(draft.units[4]).toBeNull();
    expect(removeUnit(draft, 4)).toBe(draft);
  });
});

describe('brushes', () => {
  it('draw terrain, units for the first side if none is picked, and nothing when moving the view', () => {
    const draft = blank();
    const use = (from: MapDraft, brush: Parameters<typeof applyBrush>[3]) =>
      applyBrush(from, ruleset, 8, brush, null);
    expect(use(draft, { kind: 'terrain', terrain: 'road' }).tiles[8]).toBe('road');
    const unit = use(draft, { kind: 'unit', unit: 'mech' });
    expect(unit.units[8]).toEqual({ type: 'mech', owner: 0 });
    expect(use(unit, { kind: 'removeUnit' }).units[8]).toBeNull();
    expect(use(draft, { kind: 'pan' })).toBe(draft);
  });

  it('are picked up from a tile: its unit first, then its terrain and owner', () => {
    let draft = paint(blank(), 6, 'base', 1);
    expect(pickBrush(draft, 6)).toEqual({ brush: { kind: 'terrain', terrain: 'base' }, owner: 1 });
    draft = place(draft, 6, 'apc', 0);
    expect(pickBrush(draft, 6)).toEqual({ brush: { kind: 'unit', unit: 'apc' }, owner: 0 });
    expect(pickBrush(draft, NO_TILE)).toBeNull();
  });

  it('leave no gaps between two points of a fast drag', () => {
    const width = 10;
    expect(tileLine(NO_TILE, 12, width)).toEqual([12]);
    expect(tileLine(12, NO_TILE, width)).toEqual([]);
    expect(tileLine(12, 12, width)).toEqual([12]);
    expect(tileLine(10, 14, width)).toEqual([10, 11, 12, 13, 14]);
    for (const [from, to] of [
      [0, 97],
      [93, 5],
      [49, 20],
    ] as const) {
      const line = tileLine(from, to, width);
      expect([line[0], line[line.length - 1]]).toEqual([from, to]);
      for (let i = 1; i < line.length; i++) {
        const dx = Math.abs((line[i]! % width) - (line[i - 1]! % width));
        const dy = Math.abs(Math.floor(line[i]! / width) - Math.floor(line[i - 1]! / width));
        expect(Math.max(dx, dy)).toBe(1);
      }
    }
  });
});

describe('resizing', () => {
  const draft = place(paint(blank(6, 5), 7, 'city', 1), 14, 'tank', 1); // (1, 1) and (2, 2)

  it('adds new tiles on the sides away from the anchor', () => {
    const grown = resizeDraft(draft, 8, 7, 0, 0, 'sea');
    expect([grown.tiles[1 * 8 + 1], grown.owners[1 * 8 + 1]]).toEqual(['city', 1]);
    expect(grown.units[2 * 8 + 2]).toEqual({ type: 'tank', owner: 1 });
    expect(grown.tiles.filter((id) => id === 'sea')).toHaveLength(8 * 7 - 6 * 5);
    const fromEnd = resizeDraft(draft, 8, 7, 1, 1, 'sea');
    expect(fromEnd.tiles[3 * 8 + 3]).toBe('city');
    const centred = resizeDraft(draft, 8, 7, 0.5, 0.5, 'sea');
    expect(centred.tiles[2 * 8 + 2]).toBe('city');
  });

  it('cuts tiles with what stands on them, and undoes its own growth', () => {
    const cut = resizeDraft(resizeDraft(draft, 7, 6, 1, 1, 'sea'), 5, 5, 1, 1, 'sea');
    expect(cut.tiles).toHaveLength(25);
    expect(cut.tiles[1 * 5 + 0]).toBe('city');
    const back = resizeDraft(resizeDraft(draft, 12, 11, 0.5, 0.5, 'sea'), 6, 5, 0.5, 0.5, 'sea');
    expect(back).toEqual(draft);
  });

  it('keeps to the limits and returns the same draft for the same size', () => {
    expect(resizeDraft(draft, 6, 5, 1, 1, 'sea')).toBe(draft);
    expect(resizeDraft(draft, 1, 1000, 0, 0, 'sea')).toMatchObject({
      width: MIN_MAP_SIDE,
      height: MAX_MAP_SIDE,
    });
  });
});

describe('settings', () => {
  it('keep a name when it is left empty, and funds to whole numbers in range', () => {
    const draft = blank();
    const next = changeSettings(draft, {
      name: '  ',
      author: ' Ana ',
      funds: [-5, MAX_FUNDS * 2],
      incomePerProperty: 1500.4,
    });
    expect(next).toMatchObject({ name: 'Test', author: 'Ana', funds: [0, MAX_FUNDS] });
    expect(next.incomePerProperty).toBe(1500);
    expect(changeSettings(next, { ...next })).toBe(next);
  });
});

describe('the map format', () => {
  it('round-trips every shipped map and the showcase, units included', () => {
    for (const map of [...maps.list(), SHOWCASE_MAP]) {
      const back = draftToMap(mapToDraft(map, rawRuleset), ruleset);
      const byTile = (a: { x: number; y: number }, b: { x: number; y: number }) =>
        a.y - b.y || a.x - b.x;
      expect({ ...back, units: [...back.units] }).toEqual({
        ...map,
        units: [...map.units].sort(byTile),
      });
    }
  });

  it('keeps a unit’s health, and takes a new ID for a copy', () => {
    const map: MapData = {
      ...twinFords,
      units: [{ x: 2, y: 2, type: 'tank', owner: 0, hp: 40 }],
    };
    const copy = mapToDraft(map, rawRuleset, 'map-copy');
    expect(copy.id).toBe('map-copy');
    expect(draftToMap(copy, ruleset).units).toEqual(map.units);
  });

  it('opens a map that is only unfinished, and refuses one that does not hold together', () => {
    const noHq = { ...twinFords, tiles: twinFords.tiles.map((id) => (id === 'hq' ? 'city' : id)) };
    expect(problems(mapToDraft(noHq, rawRuleset)).map((problem) => problem.text)).toEqual([
      'Red needs an HQ',
      'Blue needs an HQ',
    ]);
    const unknown = { ...twinFords, tiles: ['lava', ...twinFords.tiles.slice(1)] };
    expect(() => mapToDraft(unknown, rawRuleset)).toThrow(/unknown terrain "lava"/);
    const stacked = {
      ...twinFords,
      units: [
        { x: 2, y: 2, type: 'tank', owner: 0 },
        { x: 2, y: 2, type: 'mech', owner: 0 },
      ],
    };
    expect(() => mapToDraft(stacked, rawRuleset)).toThrow(/share tile/);
    const wide = MAX_MAP_SIDE + 1;
    const huge = { ...twinFords, width: wide, height: 1 };
    expect(() => mapToDraft(huge, rawRuleset)).toThrow(/up to 50 × 50/);
  });

  it('is a game at its start, so the renderer can draw it at any stage', () => {
    const state = draftState(place(paint(blank(), 3, 'city', 1), 4, 'tank', 1), ruleset);
    expect(state.owner[3]).toBe(1);
    expect(state.units[state.occupant[4]!]).toMatchObject({ owner: 1, pos: 4 });
    expect(draftState(mapToDraft(ternReach, rawRuleset), ruleset).terrain).toHaveLength(280);
  });
});

describe('the map check', () => {
  it('asks for an HQ per side, by name, and passes a map both can play', () => {
    expect(problems(paint(blank(), 0, 'hq', 0))).toContainEqual({
      level: 'error',
      text: 'Blue needs an HQ',
    });
    expect(problems(playable())).toEqual([]);
    expect(validateMap(draftToMap(playable(), ruleset), rawRuleset)).toEqual([]);
  });

  it('counts the HQs of an imported map that has too many', () => {
    const draft = playable();
    const two = { ...draft, tiles: draft.tiles.slice(), owners: draft.owners.slice() };
    two.tiles[10] = 'hq';
    two.owners[10] = 0;
    expect(problems(two)[0]?.text).toBe('Red has 2 HQs and can have only one');
  });

  it('warns about a side with nothing to play with, without blocking play', () => {
    const draft = paint(playable(), 28, 'city', 1);
    expect(problems(draft)).toEqual([
      { level: 'warning', text: 'Blue has no units and nothing to build them with' },
    ]);
    expect(problems(place(draft, 27, 'infantry', 1))).toEqual([]);
  });

  it('points at a unit on terrain it cannot stand on, from an imported map', () => {
    const map = draftToMap(paint(playable(), 15, 'sea'), ruleset);
    const draft = mapToDraft(
      { ...map, units: [{ x: 3, y: 2, type: 'tank', owner: 0 }] },
      rawRuleset,
    );
    expect(problems(draft)).toEqual([
      { level: 'error', text: 'Tank cannot stand on sea', tile: 15 },
    ]);
  });
});
