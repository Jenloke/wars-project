import { FALLBACK_SPRITES, ruleset as rawRuleset, ternReach, twinFords } from '@tactics/content';
import { compileRuleset, NO_OWNER, NO_TILE, type GameState, type Unit } from '@tactics/engine';
import { sprites } from '@tactics/sprites';
import { describe, expect, it } from 'vitest';
import { newGameRecord } from '../src/session/gameSession';
import { mapScene, musterAtBuildings, unitsOnMap, type SceneUnit } from '../src/ui/mapScene';

const ruleset = compileRuleset(rawRuleset);
const fresh = newGameRecord(ruleset, ternReach, 1).state;

function unitOf(type: string, owner: number, pos: number): SceneUnit {
  return { type: ruleset.units.findIndex((unit) => unit.id === type), owner, pos };
}

describe('mapScene', () => {
  it('lays a sprite on every tile, with buildings in their owner’s colours', () => {
    const scene = mapScene(ruleset, sprites, fresh, []);
    expect([scene.width, scene.height]).toEqual([ternReach.width, ternReach.height]);
    const tiles = new Set(scene.terrain.map((placed) => placed.y * scene.width + placed.x));
    expect(tiles.size).toBe(ternReach.width * ternReach.height);

    const hq = ternReach.properties.find((property) => property.owner === 1)!;
    const onHq = scene.terrain.filter((placed) => placed.x === hq.x && placed.y === hq.y);
    expect(onHq.map((placed) => placed.owner)).toContain(1);
    // Coasts are drawn over the sea, as on the board.
    expect(scene.terrain.some((placed) => placed.sprite.id.startsWith('terrain.coast'))).toBe(true);
    expect(scene.terrain.every((placed) => !placed.flip && placed.lift === 0)).toBe(true);
  });

  it('faces odd seats left, lifts aircraft over a shadow, and draws the top row first', () => {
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
    expect(scene.shadow?.id).toBe('ui.shadow');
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
