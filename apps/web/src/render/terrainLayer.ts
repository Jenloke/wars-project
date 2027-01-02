import {
  MASK_EAST,
  MASK_NORTH,
  MASK_SOUTH,
  MASK_WEST,
  terrainVisual,
  type ApproachRule,
  type AutotileRule,
} from '@tactics/content';
import { NO_OWNER, type CompiledRuleset, type GameState } from '@tactics/engine';
import { GRID, type Sprite, type SpriteLibrary } from '@tactics/sprites';
import type { SpriteCache } from './spriteCache';
import { variantAt, type SurfaceLooks, type SurfacePlan } from './surfacePlan';

/**
 * The terrain layer is drawn in two passes. First the surfaces (water, sand,
 * grass, canopy) on the corner grid, from `surfacePlan.ts`. Then one object per
 * tile, row by row from the top: a road, a bridge, a building, a peak, or for
 * terrain with no ground the whole opaque tile as before surfaces existed.
 * Under the object come the pieces that join the tile to its neighbours, such as
 * the end of a road that runs up to a building.
 */

/** Variant salt for objects, apart from every surface layer's. */
const OBJECT_SALT = 1000;

interface Autotile {
  /** Per terrain index: 1 if a neighbour of that terrain counts as connected. */
  readonly connects: Uint8Array;
  /** Per terrain index: 1 if a piece short of a connection may end on it. */
  readonly endsOn: Uint8Array;
  /** Per 4-bit neighbour mask: the piece's variants, variant 0 first; empty draws nothing. */
  readonly pieces: readonly (readonly Sprite[])[];
}

/** Pieces drawn under a tile's object where its neighbours connect. */
interface Approach {
  /** Per terrain index: 1 if a neighbour of that terrain counts as connected. */
  readonly connects: Uint8Array;
  /** Per 4-bit neighbour mask: the pieces drawn, in order, each as its variants. */
  readonly pieces: readonly (readonly (readonly Sprite[])[])[];
}

/** How one terrain type is drawn, with its sprites resolved. */
export interface TerrainLook {
  /**
   * The object on the tile when the terrain does not autotile, in its variants;
   * empty for none. Without a ground it is opaque and covers the whole tile.
   */
  readonly object: readonly Sprite[];
  readonly autotile: Autotile | undefined;
  /** What joins the tile to its neighbours, in drawing order. */
  readonly approaches: readonly Approach[];
}

/** Per terrain index: 1 if its ID is one of `ids`. */
function terrainFlags(ruleset: CompiledRuleset, ids: readonly string[]): Uint8Array {
  const out = new Uint8Array(ruleset.terrainCount);
  for (const id of ids) {
    const index = ruleset.terrainIndex.get(id);
    if (index !== undefined) out[index] = 1;
  }
  return out;
}

function compileAutotile(
  ruleset: CompiledRuleset,
  library: SpriteLibrary,
  sprite: string,
  rule: AutotileRule,
): Autotile {
  const pieces: (readonly Sprite[])[] = [];
  for (let mask = 0; mask < 16; mask++) {
    const id = rule.variants === undefined ? `${sprite}.${mask}` : rule.variants[mask];
    pieces.push(id === undefined ? [] : library.variants(id));
  }
  return {
    connects: terrainFlags(ruleset, rule.connectsTo),
    endsOn: terrainFlags(ruleset, rule.endsOn ?? []),
    pieces,
  };
}

function compileApproach(
  ruleset: CompiledRuleset,
  library: SpriteLibrary,
  rule: ApproachRule,
): Approach {
  const pieces: (readonly Sprite[])[][] = [];
  for (let mask = 0; mask < 16; mask++) {
    pieces.push((rule.pieces[mask] ?? []).map((id) => library.variants(id)));
  }
  return { connects: terrainFlags(ruleset, rule.connectsTo), pieces };
}

/** Resolves the content's visual data to sprites, once per ruleset. */
export function compileTerrainLooks(
  ruleset: CompiledRuleset,
  library: SpriteLibrary,
): TerrainLook[] {
  return ruleset.terrain.map((terrain) => {
    const visual = terrainVisual(terrain.id, terrain.isProperty);
    let autotile =
      visual.object !== false && visual.autotile
        ? compileAutotile(ruleset, library, visual.sprite, visual.autotile)
        : undefined;
    // Autotiled terrain with no art at all yet falls back like any other.
    if (autotile?.pieces.every((pieces) => pieces.length === 0)) autotile = undefined;
    let object: readonly Sprite[] = [];
    if (visual.object !== false && autotile === undefined) {
      object = library.variants(visual.sprite);
      if (object.length === 0) object = library.variants(visual.fallback);
    }
    const approaches = (visual.approaches ?? []).map((rule) =>
      compileApproach(ruleset, library, rule),
    );
    return { object, autotile, approaches };
  });
}

/** Generic autotiling: which of the four neighbours connect, as a bit mask. */
function neighbourMask(state: GameState, tile: number, connects: Uint8Array): number {
  const { width, height, terrain } = state;
  const x = tile % width;
  const y = (tile / width) | 0;
  let mask = 0;
  if (y > 0 && connects[terrain[tile - width]!] === 1) mask |= MASK_NORTH;
  if (x < width - 1 && connects[terrain[tile + 1]!] === 1) mask |= MASK_EAST;
  if (y < height - 1 && connects[terrain[tile + width]!] === 1) mask |= MASK_SOUTH;
  if (x > 0 && connects[terrain[tile - 1]!] === 1) mask |= MASK_WEST;
  return mask;
}

/** The two straight lines through a tile, east to west first. */
const LINES = [MASK_EAST | MASK_WEST, MASK_NORTH | MASK_SOUTH] as const;

/**
 * Which piece of an autotiled terrain a tile shows, as a mask of its connected
 * sides. With fewer than two, the sides it may end on give it its missing ends:
 * straight across if that makes a line, else to the side, which makes a bend.
 */
function pieceMask(state: GameState, tile: number, { connects, endsOn }: Autotile): number {
  const mask = neighbourMask(state, tile, connects);
  if ((mask & (mask - 1)) !== 0) return mask;
  const reached = mask | neighbourMask(state, tile, endsOn);
  for (const line of LINES) {
    if ((reached & line) === line && (mask & line) === mask) return line;
  }
  return reached;
}

/** The objects on every tile, worked out once per terrain and ownership change. */
export interface TerrainPlan {
  readonly width: number;
  readonly object: readonly (Sprite | undefined)[];
  /** Per tile: what is drawn under the object, in order, such as the end of a road. */
  readonly under: readonly (readonly Sprite[])[];
  /** Per tile: owner whose colours a building is drawn in, `NO_OWNER` for neutral. */
  readonly owner: readonly number[];
  /** Height of the tallest object, in grid units: how far objects reach up. */
  readonly tallest: number;
}

/** One of `variants`, picked by the tile's position. */
function pick(variants: readonly Sprite[], tile: number, width: number): Sprite | undefined {
  return variants[variantAt(tile % width, (tile / width) | 0, OBJECT_SALT, variants.length)];
}

/** The pieces that join a tile to its neighbours, in drawing order. */
function piecesUnder(state: GameState, tile: number, approaches: readonly Approach[]): Sprite[] {
  return approaches.flatMap(({ connects, pieces }) =>
    pieces[neighbourMask(state, tile, connects)]!.flatMap(
      (variants) => pick(variants, tile, state.width) ?? [],
    ),
  );
}

export function planTerrain(state: GameState, looks: readonly TerrainLook[]): TerrainPlan {
  const { width } = state;
  const count = state.terrain.length;
  const object: (Sprite | undefined)[] = new Array<Sprite | undefined>(count);
  const under: (readonly Sprite[])[] = [];
  let tallest = GRID;
  for (let tile = 0; tile < count; tile++) {
    const look = looks[state.terrain[tile]!]!;
    const sprite = look.autotile
      ? pick(look.autotile.pieces[pieceMask(state, tile, look.autotile)]!, tile, width)
      : pick(look.object, tile, width);
    object[tile] = sprite;
    under.push(piecesUnder(state, tile, look.approaches));
    if (sprite !== undefined) tallest = Math.max(tallest, sprite.frames[0]!.height);
  }
  return { width, object, under, owner: state.owner, tallest };
}

/** Tiles of the map inside the view. */
export interface TileBounds {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/**
 * Draws the tiles in columns `x0..x1` and rows `y0..y1`, with the map's top-left
 * corner at `(originX, originY)` and tiles `cache.tileSize` wide, clipped to the
 * map. Surfaces first, on the corner grid; then objects one row at a time from
 * the top, each standing on the bottom of its tile, so a tall one reaches up
 * over the row above. Rows below the view are drawn too when an object from
 * there could reach up into it.
 */
export function drawTerrain(
  ctx: CanvasRenderingContext2D,
  plan: TerrainPlan,
  surfaces: SurfaceLooks,
  surfacePlan: SurfacePlan,
  cache: SpriteCache,
  bounds: TileBounds,
  originX: number,
  originY: number,
): void {
  const tile = cache.tileSize;
  const mapWidth = plan.width;
  const mapHeight = surfacePlan.height - 1;
  ctx.save();
  ctx.beginPath();
  ctx.rect(originX, originY, mapWidth * tile, mapHeight * tile);
  ctx.clip();

  // Surfaces: cell (cx, cy) has its corners at the centres of the four tiles
  // around it, so it sits half a tile up and left of tile (cx, cy). Every cell
  // lands on whole pixels, odd tile sizes included.
  const half = tile - Math.floor(tile / 2);
  const { layers } = surfaces;
  const { masks, variants, start } = surfacePlan;
  for (let cy = bounds.y0; cy <= bounds.y1 + 1; cy++) {
    const py = originY + cy * tile - half;
    for (let cx = bounds.x0; cx <= bounds.x1 + 1; cx++) {
      const cell = cy * surfacePlan.width + cx;
      const px = originX + cx * tile - half;
      for (let i = start[cell]!; i < layers.length; i++) {
        const mask = masks[i]![cell]!;
        if (mask === 0) continue;
        const piece = layers[i]!.pieces[mask]![variants[i]![cell]!];
        if (piece !== undefined) ctx.drawImage(cache.get(piece, 0, NO_OWNER), px, py);
      }
    }
  }

  // Objects, top row first, so nearer rows overlap farther ones.
  const below = Math.ceil((plan.tallest - GRID) / GRID);
  const lastRow = Math.min(mapHeight - 1, bounds.y1 + below);
  for (let y = bounds.y0; y <= lastRow; y++) {
    const bottom = originY + (y + 1) * tile;
    for (let x = bounds.x0; x <= bounds.x1; x++) {
      const at = y * mapWidth + x;
      const owner = plan.owner[at] ?? NO_OWNER;
      const px = originX + x * tile;
      for (const piece of plan.under[at]!) {
        ctx.drawImage(cache.get(piece, 0, NO_OWNER), px, bottom - tile);
      }
      const object = plan.object[at];
      if (object !== undefined) {
        const image = cache.get(object, 0, owner);
        ctx.drawImage(image, px, bottom - image.height);
      }
    }
  }
  ctx.restore();
}
