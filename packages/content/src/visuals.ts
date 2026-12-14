/**
 * How content is drawn, as data. The renderer knows nothing about specific units
 * or terrain: it asks `unitVisual` and `terrainVisual`, which follow a naming
 * convention unless an entry below says otherwise. A new unit or building is
 * drawn as soon as its SVG exists under the conventional ID, and with a generic
 * placeholder until then, with no renderer change.
 */

/** Neighbour mask bits used by autotiling. */
export const MASK_NORTH = 1;
export const MASK_EAST = 2;
export const MASK_SOUTH = 4;
export const MASK_WEST = 8;

export interface AutotileRule {
  /** Terrain IDs that count as a connection. */
  readonly connectsTo: readonly string[];
  /**
   * Sprite ID per 4-bit neighbour mask. When omitted the sprite is
   * `<sprite>.<mask>`. A mask with no entry draws nothing.
   */
  readonly variants?: Readonly<Record<number, string>> | undefined;
}

/**
 * A surface drawn on the corner grid, a grid offset from the tiles by half a
 * tile: a ground (water, sand, grass) or a cover over it (forest canopy). Where
 * tiles of a surface meet tiles that are not, its pieces draw the edge between
 * them, so neighbouring tiles of one surface run together as one.
 */
export interface SurfaceLayer {
  readonly id: string;
  /** Piece prefix: pieces are `<sprite>.<mask>`, such as `ground.grass.7`. */
  readonly sprite: string;
  /** Drawing order, lowest first. The lowest layer lies under every cell. */
  readonly order: number;
  /**
   * Where outlines cross a cell side, in grid units from the inside tile's centre:
   * 24 is on the tile edge, less stays inside the tile, more spills into its neighbour.
   */
  readonly reach: number;
  /** A layer this one is laid over: its tiles count as that layer's too. */
  readonly over?: string | undefined;
}

/**
 * The surfaces, lowest first. Grass is laid over sand, so wherever grass meets
 * water the sand edge, just past the tile edge, shows from under the grass edge,
 * just inside it: every coast gets a beach with no extra pieces.
 */
export const surfaceLayers: readonly SurfaceLayer[] = [
  { id: 'water', sprite: 'ground.water', order: 0, reach: 24 },
  { id: 'sand', sprite: 'ground.sand', order: 1, reach: 27 },
  { id: 'grass', sprite: 'ground.grass', order: 2, reach: 21, over: 'sand' },
  { id: 'rock', sprite: 'cover.rock', order: 10, reach: 20 },
  { id: 'canopy', sprite: 'cover.canopy', order: 11, reach: 20 },
];

export interface TerrainVisual {
  /** Sprite ID, or the prefix for autotiled sprites. Owned properties use team colours. */
  readonly sprite: string;
  /** Drawn when `sprite` has no art yet. */
  readonly fallback: string;
  readonly autotile?: AutotileRule | undefined;
  /**
   * Surface the tile lies on. With one, `sprite` is an object standing on that
   * ground, transparent around it. Without one, the tile is drawn as before
   * surfaces existed: one opaque sprite over the whole tile.
   */
  readonly ground?: string | undefined;
  /** A surface over the ground that merges with its neighbours, such as forest canopy. */
  readonly cover?: string | undefined;
  /** False when the surfaces are the whole look (plains, sea, shoal): no object sprite. */
  readonly object?: boolean | undefined;
}

/** A shadow drawn on the ground under a unit, so it stands on the map. */
export interface UnitShadow {
  readonly sprite: string;
  /** Opacity, 0 to 1. */
  readonly alpha: number;
}

export interface UnitVisual {
  /** Sprite ID. Units are authored facing right; the renderer mirrors them. */
  readonly sprite: string;
  /** Drawn when `sprite` has no art yet, so a new unit is playable before it has any. */
  readonly fallback: string;
  /** Height above its tile, in sprite grid units (48 to a tile). */
  readonly lift: number;
  /** Drawn on the ground under the unit, lifted or not. None for ships. */
  readonly shadow?: UnitShadow | undefined;
}

/** Placeholder art for content that has none yet. */
export const FALLBACK_SPRITES = {
  unit: 'unit.unknown',
  building: 'building.unknown',
  terrain: 'terrain.unknown',
} as const;

const ROAD_NETWORK = ['road', 'bridge', 'city', 'base', 'hq', 'port', 'airport'];

/** A bridge runs north-south only when it has no east or west connection. */
function bridgeVariants(): Record<number, string> {
  const variants: Record<number, string> = {};
  for (let mask = 0; mask < 16; mask++) {
    const horizontal = (mask & (MASK_EAST | MASK_WEST)) !== 0 || mask === 0;
    variants[mask] = horizontal ? 'terrain.bridge.h' : 'terrain.bridge.v';
  }
  return variants;
}

/**
 * Terrain drawn other than by convention. By convention terrain `x` is sprite
 * `terrain.x`, and a property `x` is `building.x` in its owner's colours.
 *
 * Every shipped terrain lies on a ground, so the map is one continuous surface:
 * coasts, beaches and the edges of fields are drawn where grounds meet. Its
 * sprite is then an object standing on that ground, or nothing where the
 * ground is the whole look.
 */
export const terrainVisuals: Readonly<Record<string, Partial<TerrainVisual>>> = {
  plains: { ground: 'grass', object: false },
  road: { ground: 'grass', autotile: { connectsTo: ROAD_NETWORK } },
  bridge: {
    ground: 'water',
    autotile: { connectsTo: ROAD_NETWORK, variants: bridgeVariants() },
  },
  forest: { ground: 'grass', cover: 'canopy' },
  mountain: { ground: 'grass', cover: 'rock' },
  sea: { ground: 'water', object: false },
  city: { ground: 'grass' },
  base: { ground: 'grass' },
  hq: { ground: 'grass' },
  shoal: { ground: 'sand', object: false },
  reef: { ground: 'water' },
  port: { ground: 'grass' },
  airport: { ground: 'grass' },
};

/** How terrain `id` is drawn. `isProperty` picks the building convention. */
export function terrainVisual(id: string, isProperty: boolean): TerrainVisual {
  const kind = isProperty ? 'building' : 'terrain';
  return { sprite: `${kind}.${id}`, fallback: FALLBACK_SPRITES[kind], ...terrainVisuals[id] };
}

/** How high units of each move type are drawn above their tile. */
const LIFT_BY_MOVE_TYPE: Readonly<Record<string, number>> = { air: 5 };

/** A contact shadow, so ground units stand on the map rather than float over it. */
const GROUND_SHADOW: UnitShadow = { sprite: 'ui.groundShadow', alpha: 0.3 };

/**
 * The shadow under units of each move type. Aircraft cast theirs on the ground
 * below their lift; ships sit in the water and cast none, as does any move type
 * not listed.
 */
const SHADOW_BY_MOVE_TYPE: Readonly<Record<string, UnitShadow>> = {
  foot: GROUND_SHADOW,
  mech: GROUND_SHADOW,
  tire: GROUND_SHADOW,
  tread: GROUND_SHADOW,
  air: { sprite: 'ui.shadow', alpha: 0.3 },
};

/**
 * Units drawn other than by convention. By convention unit `x` is sprite
 * `unit.x`, lifted and shadowed according to its move type.
 */
export const unitVisuals: Readonly<Record<string, Partial<UnitVisual>>> = {};

/** How a unit of type `id` with move type `moveType` is drawn. */
export function unitVisual(id: string, moveType: string): UnitVisual {
  return {
    sprite: `unit.${id}`,
    fallback: FALLBACK_SPRITES.unit,
    lift: LIFT_BY_MOVE_TYPE[moveType] ?? 0,
    shadow: SHADOW_BY_MOVE_TYPE[moveType],
    ...unitVisuals[id],
  };
}
