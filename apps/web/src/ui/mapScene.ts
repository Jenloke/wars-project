import { unitVisual } from '@tactics/content';
import {
  NO_OWNER,
  NO_TILE,
  type CompiledRuleset,
  type GameState,
  type PlayerIndex,
  type TileIndex,
} from '@tactics/engine';
import { GRID, type Sprite, type SpriteLibrary } from '@tactics/sprites';
import { compileSurfaces, planSurfaces } from '../render/surfacePlan';
import { compileTerrainLooks, planTerrain } from '../render/terrainLayer';

/** A sprite placed on the map. */
export interface Placed {
  readonly sprite: Sprite;
  /**
   * Its top-left corner, in tiles. Surface pieces sit half a tile up and left
   * of a tile, and a tall object stands on its tile and reaches above it.
   */
  readonly x: number;
  readonly y: number;
  /** Seat whose colours it takes, or `NO_OWNER` for neutral. */
  readonly owner: number;
  /** Mirrored: units of odd seats face left, as on the board. */
  readonly flip: boolean;
  /** Height above the tile in grid units (48 to a tile). */
  readonly lift: number;
  /** Drawn on the ground under a unit, at this opacity; none for terrain and ships. */
  readonly shadow?: { readonly sprite: Sprite; readonly alpha: number } | undefined;
}

/** A map laid out as sprites, ready to draw as one picture. */
export interface MapScene {
  readonly width: number;
  readonly height: number;
  /** Surface pieces on the corner grid (water, sand, grass, canopy), in drawing order. */
  readonly surfaces: readonly Placed[];
  /**
   * Objects on the tiles (roads, buildings, peaks, terrain with no ground), top row
   * first, each after what joins its tile to the next: the end of a road, or a pier.
   */
  readonly objects: readonly Placed[];
  /** Units, from the top row down, so lower ones overlap the ones above. */
  readonly units: readonly Placed[];
}

/** A unit to show in a scene: its type, side and tile. */
export interface SceneUnit {
  readonly type: number;
  readonly owner: PlayerIndex;
  readonly pos: TileIndex;
}

/** The units standing on the map, leaving out those carried in transports. */
export function unitsOnMap(state: GameState): SceneUnit[] {
  return Object.values(state.units).filter((unit) => unit.pos !== NO_TILE);
}

/**
 * Units mustered for show on a map nobody has played yet: one on each building
 * a side owns that builds units, of a type that building builds. Each side's
 * buildings take turns down the build lists, so the sides show a mix of units.
 */
export function musterAtBuildings(ruleset: CompiledRuleset, state: GameState): SceneUnit[] {
  const units: SceneUnit[] = [];
  const mustered = new Map<number, number>();
  for (let pos = 0; pos < state.terrain.length; pos++) {
    const owner = state.owner[pos] ?? NO_OWNER;
    const builds = ruleset.terrain[state.terrain[pos]!]!.builds;
    if (owner === NO_OWNER || builds.length === 0) continue;
    const count = mustered.get(owner) ?? 0;
    mustered.set(owner, count + 1);
    units.push({ type: builds[count % builds.length]!, owner, pos });
  }
  return units;
}

/**
 * Lays out `state`'s terrain and buildings, the way the board draws them, with
 * `units` on top: surfaces on the corner grid from the same plan, then objects
 * row by row from the top, tall ones included. Sprites are found by the same
 * visual data the renderer uses, so new content appears here as soon as it has
 * art. The picture's edges clip what reaches past the map, as on the board.
 */
export function mapScene(
  ruleset: CompiledRuleset,
  library: SpriteLibrary,
  state: GameState,
  units: readonly SceneUnit[],
): MapScene {
  const { width, height } = state;
  const surfaceLooks = compileSurfaces(ruleset, library);
  const surfacePlan = planSurfaces(state, surfaceLooks);
  const surfaces: Placed[] = [];
  for (let cy = 0; cy < surfacePlan.height; cy++) {
    for (let cx = 0; cx < surfacePlan.width; cx++) {
      const cell = cy * surfacePlan.width + cx;
      for (let i = surfacePlan.start[cell]!; i < surfaceLooks.layers.length; i++) {
        const mask = surfacePlan.masks[i]![cell]!;
        const sprite = surfaceLooks.layers[i]!.pieces[mask]![surfacePlan.variants[i]![cell]!];
        if (mask === 0 || sprite === undefined) continue;
        surfaces.push({ sprite, x: cx - 0.5, y: cy - 0.5, owner: NO_OWNER, flip: false, lift: 0 });
      }
    }
  }

  const plan = planTerrain(state, compileTerrainLooks(ruleset, library));
  const objects: Placed[] = [];
  for (let tile = 0; tile < state.terrain.length; tile++) {
    const x = tile % width;
    const y = (tile / width) | 0;
    const owner = plan.owner[tile] ?? NO_OWNER;
    for (const piece of plan.under[tile]!) {
      objects.push({ sprite: piece, x, y, owner: NO_OWNER, flip: false, lift: 0 });
    }
    const sprite = plan.object[tile];
    if (sprite === undefined) continue;
    const top = y + 1 - sprite.frames[0]!.height / GRID;
    objects.push({ sprite, x, y: top, owner, flip: false, lift: 0 });
  }

  const placed: Placed[] = [];
  for (const unit of [...units].sort((a, b) => a.pos - b.pos)) {
    const type = ruleset.units[unit.type];
    if (type === undefined || unit.pos < 0 || unit.pos >= state.terrain.length) continue;
    const visual = unitVisual(type.id, ruleset.moveTypes[type.moveType]!);
    const sprite = library.resolve([visual.sprite, visual.fallback]);
    if (sprite === undefined) continue;
    const shadow = visual.shadow && library.find(visual.shadow.sprite);
    placed.push({
      sprite,
      x: unit.pos % width,
      y: (unit.pos / width) | 0,
      owner: unit.owner,
      flip: unit.owner % 2 === 1,
      lift: visual.lift,
      shadow: shadow && { sprite: shadow, alpha: visual.shadow!.alpha },
    });
  }
  return { width, height, surfaces, objects, units: placed };
}
