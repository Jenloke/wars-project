import {
  FALLBACK_SPRITES,
  ruleset as rawRuleset,
  terrainVisual,
  type TerrainVisual,
} from '@tactics/content';
import { compileRuleset } from '@tactics/engine';
import { sprites } from '@tactics/sprites';
import { describe, expect, it } from 'vitest';
import { ICON_NAMES, iconSprite } from '../src/ui/icons';
import { terrainArt, unitArt } from '../src/ui/spriteArt';

const ruleset = compileRuleset(rawRuleset);
const placeholders = new Set<string>(Object.values(FALLBACK_SPRITES));

/** The sprite the interface would draw: the first of `ids` that has art. */
function drawn(ids: readonly string[]): string | undefined {
  return sprites.resolve(ids)?.id;
}

describe('art in the interface', () => {
  it('has a sprite for every icon', () => {
    for (const name of ICON_NAMES) {
      expect(sprites.has(iconSprite(name)), `icon.${name}`).toBe(true);
    }
  });

  it('has the main menu’s emblem', () => {
    expect(sprites.has('title.emblem')).toBe(true);
  });

  it('shows the capture flag in its owner’s colours', () => {
    expect(sprites.get(iconSprite('capture')).team).toBe(true);
  });

  it('shows every unit by its own art in menus and info cards', () => {
    for (let type = 0; type < ruleset.units.length; type++) {
      const id = drawn(unitArt(ruleset, type));
      expect(id, ruleset.units[type]!.id).toBeDefined();
      expect(placeholders.has(id!), `${ruleset.units[type]!.id} shows a placeholder`).toBe(false);
    }
  });

  it('shows every terrain by its own art, autotiled terrain by a sample piece', () => {
    for (let type = 0; type < ruleset.terrain.length; type++) {
      const name = ruleset.terrain[type]!.id;
      const stack = terrainArt(ruleset, type);
      expect(stack.length, name).toBeGreaterThan(0);
      for (const layer of stack) {
        const id = drawn(layer);
        expect(id, `${name}: ${layer.join()}`).toBeDefined();
        expect(placeholders.has(id!), `${name} shows a placeholder`).toBe(false);
      }
    }
    const top = (id: string) => drawn(terrainArt(ruleset, ruleset.terrainIndex.get(id)!).at(-1)!);
    expect(top('road')).toBe('terrain.road.10');
    expect(top('bridge')).toBe('terrain.bridge.10');
  });

  it('stacks a terrain’s ground, cover and object in its card art', () => {
    const surfaces: Readonly<Record<string, Partial<TerrainVisual>>> = {
      forest: { ground: 'grass', cover: 'canopy' },
      plains: { ground: 'grass', object: false },
      road: { ground: 'grass' },
      city: { ground: undefined },
    };
    const visualOf = (id: string, isProperty: boolean) => ({
      ...terrainVisual(id, isProperty),
      ...surfaces[id],
    });
    const art = (id: string) => terrainArt(ruleset, ruleset.terrainIndex.get(id)!, visualOf);
    expect(art('forest')).toEqual([
      ['ground.grass.15'],
      ['cover.canopy.15'],
      ['terrain.forest', 'terrain.unknown'],
    ]);
    expect(art('plains')).toEqual([['ground.grass.15']]);
    expect(art('road')).toEqual([['ground.grass.15'], ['terrain.road.10', 'terrain.unknown']]);
    // Terrain with no ground is its one opaque sprite.
    expect(art('city')).toEqual([['building.city', 'building.unknown']]);
  });

  it('falls back to placeholder art for content without any', () => {
    const custom = { ...ruleset, units: [{ ...ruleset.units[0]!, id: 'hovercraft' }] };
    expect(drawn(unitArt(custom, 0))).toBe(FALLBACK_SPRITES.unit);
  });
});
