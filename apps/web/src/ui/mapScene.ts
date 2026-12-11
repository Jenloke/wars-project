import { unitVisual } from '@tactics/content';
import {
  NO_OWNER,
  NO_TILE,
  type CompiledRuleset,
  type GameState,
  type PlayerIndex,
  type TileIndex,
} from '@tactics/engine';
import type { Sprite, SpriteLibrary } from '@tactics/sprites';
import { compileTerrainLooks, planTerrain } from '../render/terrainLayer';

/** A sprite placed on a tile of the map. */
export interface Placed {
  readonly sprite: Sprite;
  readonly x: number;
  readonly y: number;
  /** Seat whose colours it takes, or `NO_OWNER` for neutral. */
  readonly owner: number;
  /** Mirrored: units of odd seats face left, as on the board. */
  readonly flip: boolean;
  /** Height above the tile in grid units (48 to a tile); lifted units cast a shadow. */
  readonly lift: number;
}

/** A map laid out as sprites, ready to draw as one picture. */
export interface MapScene {
  readonly width: number;
  readonly height: number;
  /** Terrain, buildings and overlays such as coasts, in drawing order. */
  readonly terrain: readonly Placed[];
  /** Units, from the top row down, so lower ones overlap the ones above. */
  readonly units: readonly Placed[];
  /** Drawn under lifted units, if there is art for it. */
  readonly shadow: Sprite | undefined;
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
 * `units` on top. Sprites are found by the same visual data the renderer uses,
 * so new content appears here as soon as it has art.
 */
export function mapScene(
  ruleset: CompiledRuleset,
  library: SpriteLibrary,
  state: GameState,
  units: readonly SceneUnit[],
): MapScene {
  const { width, height } = state;
  const plan = planTerrain(state, compileTerrainLooks(ruleset, library));
  const terrain: Placed[] = [];
  for (let tile = 0; tile < state.terrain.length; tile++) {
    const x = tile % width;
    const y = (tile / width) | 0;
    const owner = plan.owner[tile] ?? NO_OWNER;
    for (const sprite of [plan.object[tile], plan.overlay[tile]]) {
      if (sprite !== undefined) terrain.push({ sprite, x, y, owner, flip: false, lift: 0 });
    }
  }

  const placed: Placed[] = [];
  for (const unit of [...units].sort((a, b) => a.pos - b.pos)) {
    const type = ruleset.units[unit.type];
    if (type === undefined || unit.pos < 0 || unit.pos >= state.terrain.length) continue;
    const visual = unitVisual(type.id, ruleset.moveTypes[type.moveType]!);
    const sprite = library.resolve([visual.sprite, visual.fallback]);
    if (sprite === undefined) continue;
    placed.push({
      sprite,
      x: unit.pos % width,
      y: (unit.pos / width) | 0,
      owner: unit.owner,
      flip: unit.owner % 2 === 1,
      lift: visual.lift,
    });
  }
  return { width, height, terrain, units: placed, shadow: library.find('ui.shadow') };
}
