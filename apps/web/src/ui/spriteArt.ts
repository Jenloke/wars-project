import {
  MASK_EAST,
  MASK_WEST,
  surfaceLayers,
  terrainVisual,
  unitVisual,
  type TerrainVisual,
} from '@tactics/content';
import type { CompiledRuleset } from '@tactics/engine';

/**
 * Which sprite shows a unit or a terrain type in the interface, with its
 * fallbacks, by the same visual data the renderer uses. A new unit or building
 * appears in menus and info cards as soon as it has art, and as a placeholder
 * until then.
 */

/** A road or bridge running east to west: how autotiled terrain is shown on its own. */
const SAMPLE_MASK = MASK_EAST | MASK_WEST;

export function unitArt(ruleset: CompiledRuleset, unitType: number): readonly string[] {
  const unit = ruleset.units[unitType]!;
  const visual = unitVisual(unit.id, ruleset.moveTypes[unit.moveType]!);
  return [visual.sprite, visual.fallback];
}

/** Art drawn one sprite over another, bottom first; each is a list of IDs to try in order. */
export type ArtStack = readonly (readonly string[])[];

/**
 * A terrain type's art on its own, as on the board: its ground's whole piece,
 * its cover's whole piece, then its object. Terrain with no ground is its one
 * opaque sprite, as before surfaces existed.
 */
export function terrainArt(
  ruleset: CompiledRuleset,
  terrainType: number,
  visualOf: (id: string, isProperty: boolean) => TerrainVisual = terrainVisual,
): ArtStack {
  const terrain = ruleset.terrain[terrainType]!;
  const visual = visualOf(terrain.id, terrain.isProperty);
  const stack: (readonly string[])[] = [];
  for (const surface of [visual.ground, visual.cover]) {
    const layer = surfaceLayers.find((candidate) => candidate.id === surface);
    if (layer !== undefined) stack.push([`${layer.sprite}.15`]);
  }
  if (visual.object === false) return stack;
  const object =
    visual.autotile === undefined
      ? visual.sprite
      : (visual.autotile.variants?.[SAMPLE_MASK] ?? `${visual.sprite}.${SAMPLE_MASK}`);
  stack.push([object, visual.fallback]);
  return stack;
}
