import { FALLBACK_SPRITES, ruleset as rawRuleset, ternReach, twinFords } from '@tactics/content';
import { compileRuleset, NO_OWNER, NO_TILE, type GameState, type Unit } from '@tactics/engine';
import { palette, parseSpriteSvg, SpriteLibrary, sprites } from '@tactics/sprites';
import { describe, expect, it } from 'vitest';
import { compileSurfaces, planSurfaces } from '../src/render/surfacePlan';
import { compileTerrainLooks, planTerrain } from '../src/render/terrainLayer';
import { newGameRecord } from '../src/session/gameSession';
import { mapScene, musterAtBuildings, unitsOnMap, type SceneUnit } from '../src/ui/mapScene';

const ruleset = compileRuleset(rawRuleset);
const fresh = newGameRecord(ruleset, ternReach, 1).state;

function unitOf(type: string, owner: number, pos: number): SceneUnit {
  return { type: ruleset.units.findIndex((unit) => unit.id === type), owner, pos };
}

/** The shipped sprites, a whole water piece and mountains one and a half tiles tall. */
function testArt(): SpriteLibrary {
  const library = SpriteLibrary.fromSources({});
  for (const id of sprites.ids()) library.add(id, sprites.get(id).frames);
  const square = `<polygon points="0,0 48,0 48,48 0,48" fill="${palette.sea}"/>`;
  library.add('ground.water.15', [parseSpriteSvg(`<svg viewBox="0 0 48 48">${square}</svg>`, 'w')]);
  const peak = `<polygon points="24,0 48,72 0,72" fill="${palette.rock}"/>`;
  for (const { id } of library.variants('terrain.mountain')) {
    library.add(id, [parseSpriteSvg(`<svg viewBox="0 0 48 72">${peak}</svg>`, id)]);
  }
  return library;
}

describe('mapScene', () => {
  it('lays out surfaces on the corner grid, as the board does', () => {
    const library = testArt();
    const scene = mapScene(ruleset, library, fresh, []);
    expect([scene.width, scene.height]).toEqual([ternReach.width, ternReach.height]);
    const plan = planSurfaces(fresh, compileSurfaces(ruleset, library));
    const starts: string[] = [];
    for (let cy = 0; cy < plan.height; cy++) {
      for (let cx = 0; cx < plan.width; cx++) starts.push(`${cx - 0.5},${cy - 0.5}`);
    }
    // Every cell has a piece, half a tile up and left of its tile; edges spill past the map.
    const placed = new Set(scene.surfaces.map((piece) => `${piece.x},${piece.y}`));
    expect(placed).toEqual(new Set(starts));
    expect(scene.surfaces.every((piece) => piece.owner === NO_OWNER && !piece.flip)).toBe(true);
  });

  it('places objects top row first, a tall one standing on its tile', () => {
    const scene = mapScene(ruleset, testArt(), fresh, []);
    const rows = scene.objects.map((placed) => Math.ceil(placed.y));
    expect(rows).toEqual([...rows].sort((a, b) => a - b));
    // Every peak is half a tile taller than its tile, so it reaches half into the row above.
    const mountain = ruleset.terrainIndex.get('mountain')!;
    const tiles = fresh.terrain.flatMap((terrain, tile) =>
      terrain === mountain ? [[tile % fresh.width, Math.floor(tile / fresh.width) - 0.5]] : [],
    );
    const peaks = scene.objects.filter((placed) => placed.sprite.id.startsWith('terrain.mountain'));
    expect(peaks.map((placed) => [placed.x, placed.y])).toEqual(tiles);
    expect(tiles.length).toBeGreaterThan(0);
  });

  it('draws buildings in their owner’s colours', () => {
    const scene = mapScene(ruleset, sprites, fresh, []);
    const hq = ternReach.properties.find((property) => property.owner === 1)!;
    const onHq = scene.objects.filter((placed) => placed.x === hq.x && placed.y === hq.y);
    expect(onHq.map((placed) => placed.owner)).toContain(1);
    expect(scene.objects.every((placed) => !placed.flip && placed.lift === 0)).toBe(true);
  });

  it('draws roads and piers that join a building just before it, in no one’s colours', () => {
    const { objects } = mapScene(ruleset, sprites, fresh, []);
    const plan = planTerrain(fresh, compileTerrainLooks(ruleset, sprites));
    const joined = plan.under.flatMap((under, tile) => (under.length > 0 ? [tile] : []));
    expect(joined.length).toBeGreaterThan(0);
    for (const tile of joined) {
      const x = tile % fresh.width;
      const y = Math.floor(tile / fresh.width);
      const here = objects.filter((placed) => placed.x === x && placed.y === y);
      const under = plan.under[tile]!;
      const object = plan.object[tile];
      expect(here.map((placed) => placed.sprite)).toEqual(
        object === undefined ? under : [...under, object],
      );
      expect(here.slice(0, under.length).every((placed) => placed.owner === NO_OWNER)).toBe(true);
    }
  });

  it('faces odd seats left, lifts aircraft, shadows them, and draws the top row first', () => {
    const scene = mapScene(ruleset, sprites, fresh, [
      unitOf('tank', 1, 40),
      unitOf('fighter', 0, 25),
    ]);
    expect(scene.units.map((placed) => [placed.sprite.id, placed.owner, placed.flip])).toEqual([
      ['unit.fighter', 0, false],
      ['unit.tank', 1, true],
    ]);
    expect(scene.units[0]!.lift).toBeGreaterThan(0);
    expect(scene.units[1]!.lift).toBe(0);
    // Aircraft cast their shadow below them, ground units stand on theirs, ships have none.
    expect(scene.units.map((placed) => placed.shadow?.sprite.id)).toEqual([
      'ui.shadow',
      'ui.groundShadow',
    ]);
    const ship = mapScene(ruleset, sprites, fresh, [unitOf('cruiser', 0, 0)]).units[0]!;
    expect(ship.shadow).toBeUndefined();
  });

  it('shows a unit without art as the placeholder, and skips what cannot be placed', () => {
    const custom = { ...ruleset, units: [{ ...ruleset.units[0]!, id: 'hovercraft' }] };
    const scene = mapScene(custom, sprites, fresh, [
      { type: 0, owner: 0, pos: 30 },
      { type: 7, owner: 0, pos: 31 },
      { type: 0, owner: 0, pos: NO_TILE },
    ]);
    expect(scene.units.map((placed) => placed.sprite.id)).toEqual([FALLBACK_SPRITES.unit]);
  });
});

describe('scene units', () => {
  it('leaves out units carried in transports', () => {
    const base = fresh.units;
    const standing = { id: 1, type: 0, owner: 0, pos: 30 } as Unit;
    const carried = { id: 2, type: 0, owner: 0, pos: NO_TILE } as Unit;
    const state: GameState = { ...fresh, units: { ...base, 1: standing, 2: carried } };
    expect(unitsOnMap(state).map((unit) => unit.pos)).toEqual([30]);
  });

  it('musters one unit on each owned building that builds, of a type it builds', () => {
    for (const map of [twinFords, ternReach]) {
      const state = newGameRecord(ruleset, map, 1).state;
      const mustered = musterAtBuildings(ruleset, state);
      const producing = state.terrain.flatMap((terrain, pos) =>
        state.owner[pos] !== NO_OWNER && ruleset.terrain[terrain]!.builds.length > 0 ? [pos] : [],
      );
      expect(mustered.map((unit) => unit.pos)).toEqual(producing);
      for (const unit of mustered) {
        expect(unit.owner).toBe(state.owner[unit.pos]);
        expect(ruleset.terrain[state.terrain[unit.pos]!]!.builds).toContain(unit.type);
      }
      // Both sides take part.
      expect(new Set(mustered.map((unit) => unit.owner))).toEqual(new Set([0, 1]));
    }
  });

  it('gives a side with several buildings a mix of units', () => {
    const mustered = musterAtBuildings(ruleset, fresh).filter((unit) => unit.owner === 0);
    expect(mustered.length).toBeGreaterThan(1);
    expect(new Set(mustered.map((unit) => unit.type)).size).toBe(mustered.length);
  });
});
