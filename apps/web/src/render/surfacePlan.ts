import {
  surfaceLayers,
  terrainVisual,
  type SurfaceLayer,
  type TerrainVisual,
} from '@tactics/content';
import type { CompiledRuleset } from '@tactics/engine';
import {
  CORNER_NE,
  CORNER_NW,
  CORNER_SE,
  CORNER_SW,
  cornerPieces,
  type Sprite,
  type SpriteLibrary,
} from '@tactics/sprites';

/**
 * Surfaces (water, sand, grass, forest canopy) are drawn on the corner grid: a
 * grid offset from the tiles by half a tile, with one more cell across and down
 * than the map has tiles. Cell (cx, cy) has the centres of tiles (cx-1, cy-1),
 * (cx, cy-1), (cx, cy) and (cx-1, cy) at its corners, and each layer draws the
 * piece for the mask of those corners that lie in it. So where a surface ends,
 * its edge runs between tile centres, and inner corners, outer corners and
 * tiles that touch only at a corner all join up.
 */

/** A surface layer with its pieces found. */
export interface SurfaceLook {
  readonly id: string;
  readonly order: number;
  /** Per corner mask: the piece's variants, variant 0 first; empty for none. */
  readonly pieces: readonly (readonly Sprite[])[];
}

/** The surface layers, lowest first, and which of them each terrain type lies in. */
export interface SurfaceLooks {
  readonly layers: readonly SurfaceLook[];
  /** Per terrain index: bit `i` set if its tiles lie in `layers[i]`. */
  readonly membership: Uint32Array;
}

/**
 * Finds every layer's pieces, turning and combining drawn ones where needed,
 * and works out which layers each terrain type lies in: its ground and cover,
 * and every layer those are laid over. Every terrain lies in the lowest layer,
 * which is drawn under every cell so that no cell is ever left empty; terrain
 * with no ground lies in that one only. Done once per ruleset.
 */
export function compileSurfaces(
  ruleset: CompiledRuleset,
  library: SpriteLibrary,
  layers: readonly SurfaceLayer[] = surfaceLayers,
  visualOf: (id: string, isProperty: boolean) => TerrainVisual = terrainVisual,
): SurfaceLooks {
  const ordered = [...layers].sort((a, b) => a.order - b.order);
  if (ordered.length > 32) throw new Error('At most 32 surface layers');
  const indexOf = new Map(ordered.map((layer, i) => [layer.id, i]));

  /** The bit of `id` and of every layer it is laid over. */
  const bitsOf = (id: string | undefined): number => {
    let bits = 0;
    for (let next = id; next !== undefined;) {
      const index = indexOf.get(next);
      if (index === undefined || (bits & (1 << index)) !== 0) break;
      bits |= 1 << index;
      next = ordered[index]!.over;
    }
    return bits;
  };

  const membership = new Uint32Array(ruleset.terrainCount);
  ruleset.terrain.forEach((terrain, i) => {
    const visual = visualOf(terrain.id, terrain.isProperty);
    membership[i] = (1 | bitsOf(visual.ground) | bitsOf(visual.cover)) >>> 0;
  });
  return {
    layers: ordered.map((layer) => ({
      id: layer.id,
      order: layer.order,
      pieces: cornerPieces(library, layer.sprite),
    })),
    membership,
  };
}

/**
 * A fixed mix of a position and a salt into 32 bits. It never uses
 * `Math.random`, so the map looks the same on every load and every screen.
 */
export function positionHash(x: number, y: number, salt: number): number {
  let h =
    Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(salt + 1, 0x2545f491);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/** Which of `count` variants the cell or tile at (x, y) shows; `salt` varies it by layer. */
export function variantAt(x: number, y: number, salt: number, count: number): number {
  return count <= 1 ? 0 : positionHash(x, y, salt) % count;
}

/** The pieces on every cell of the corner grid, worked out once per terrain change. */
export interface SurfacePlan {
  /** Cells across and down: one more than the map's tiles. */
  readonly width: number;
  readonly height: number;
  /** Per layer, lowest first: each cell's corner mask, at `cy * width + cx`. */
  readonly masks: readonly Uint8Array[];
  /** Per layer: which variant of its piece each cell shows. */
  readonly variants: readonly Uint8Array[];
  /**
   * Per cell: the layer drawing starts from, the highest whose piece covers the
   * whole cell. Nothing under it would show.
   */
  readonly start: Uint8Array;
}

/** The map as the plan needs it. */
interface Terrain {
  readonly width: number;
  readonly height: number;
  readonly terrain: readonly number[];
}

/**
 * Plans the cells in columns `cx0..cx1` and rows `cy0..cy1`. Planning a few
 * cells this way is what a changed tile needs (its 3 x 3 cells), so a map
 * editor can re-plan one tile without re-planning the map.
 */
function planCells(
  plan: SurfacePlan,
  map: Terrain,
  looks: SurfaceLooks,
  cx0: number,
  cy0: number,
  cx1: number,
  cy1: number,
): void {
  const { width, height, terrain } = map;
  const { layers, membership } = looks;
  /** Layers of the tile at (x, y), with tiles off the map counting as the nearest one on it. */
  const at = (x: number, y: number) => {
    const tx = x < 0 ? 0 : x >= width ? width - 1 : x;
    const ty = y < 0 ? 0 : y >= height ? height - 1 : y;
    return membership[terrain[ty * width + tx]!]!;
  };
  for (let cy = cy0; cy <= cy1; cy++) {
    for (let cx = cx0; cx <= cx1; cx++) {
      const nw = at(cx - 1, cy - 1);
      const ne = at(cx, cy - 1);
      const se = at(cx, cy);
      const sw = at(cx - 1, cy);
      const cell = cy * plan.width + cx;
      let start = 0;
      for (let i = 0; i < layers.length; i++) {
        const mask =
          (((nw >>> i) & 1) * CORNER_NW) |
          (((ne >>> i) & 1) * CORNER_NE) |
          (((se >>> i) & 1) * CORNER_SE) |
          (((sw >>> i) & 1) * CORNER_SW);
        const layer = layers[i]!;
        plan.masks[i]![cell] = mask;
        plan.variants[i]![cell] = variantAt(cx, cy, layer.order, layer.pieces[mask]!.length);
        if (mask === 15) start = i;
      }
      plan.start[cell] = start;
    }
  }
}

/** Plans every cell of the corner grid for `map`. */
export function planSurfaces(map: Terrain, looks: SurfaceLooks): SurfacePlan {
  const width = map.width + 1;
  const height = map.height + 1;
  const cells = width * height;
  const plan: SurfacePlan = {
    width,
    height,
    masks: looks.layers.map(() => new Uint8Array(cells)),
    variants: looks.layers.map(() => new Uint8Array(cells)),
    start: new Uint8Array(cells),
  };
  planCells(plan, map, looks, 0, 0, width - 1, height - 1);
  return plan;
}
