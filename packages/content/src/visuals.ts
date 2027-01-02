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
   * Terrain IDs a piece may end on: they count as a connection only where fewer
   * than two sides connect already, to give the piece its missing ends. One
   * straight across is taken before one to the side, so a bridge keeps its line
   * onto open ground and turns only where it must.
   */
  readonly endsOn?: readonly string[] | undefined;
  /**
   * Sprite ID per 4-bit neighbour mask. When omitted the sprite is
   * `<sprite>.<mask>`. A mask with no entry draws nothing.
   */
  readonly variants?: Readonly<Record<number, string>> | undefined;
}

/**
 * Pieces that join a tile to its neighbours, drawn on its ground under any object:
 * the end of a road that runs up to a building, or a pier from a port to the sea.
 */
export interface ApproachRule {
  /** Terrain IDs that count as a connection. */
  readonly connectsTo: readonly string[];
  /** Sprite IDs per 4-bit neighbour mask, in drawing order. No entry draws nothing. */
  readonly pieces: Readonly<Record<number, readonly string[]>>;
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
  /** What joins the tile to its neighbours, drawn in this order under the object. */
  readonly approaches?: readonly ApproachRule[] | undefined;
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

/** How a unit moves across the map. */
export interface MotionStyle {
  /** Cruising speed, in tiles per second. */
  readonly speed: number;
  /** Radius of the curve at a bend, in grid units (0 to 24; 0 turns on the spot). */
  readonly corner: number;
  /** Height of the bob while moving, in grid units. */
  readonly bob: number;
  /** Distance per step, in tiles: one bob and one idle-frame swap. */
  readonly stride: number;
}

/** The largest `corner`: half a tile, so a bend's curve stays inside its tile. */
export const MAX_CORNER = 24;

export interface UnitVisual {
  /** Sprite ID. Units are authored facing right; the renderer mirrors them. */
  readonly sprite: string;
  /** Drawn when `sprite` has no art yet, so a new unit is playable before it has any. */
  readonly fallback: string;
  /**
   * Frames drawn while the unit moves, in place of its idle frames, if this sprite
   * has art. None is shipped: by convention it is `<sprite>.move`.
   */
  readonly moving: string;
  /** Height above its tile, in sprite grid units (48 to a tile). */
  readonly lift: number;
  /** Drawn on the ground under the unit, lifted or not. None for ships. */
  readonly shadow?: UnitShadow | undefined;
  readonly motion: MotionStyle;
}

/** An entry in `unitVisuals`: any part of a unit's visual, and any part of its motion. */
export type UnitVisualOverride = Partial<Omit<UnitVisual, 'motion'>> & {
  readonly motion?: Partial<MotionStyle> | undefined;
};

/** Placeholder art for content that has none yet. */
export const FALLBACK_SPRITES = {
  unit: 'unit.unknown',
  building: 'building.unknown',
  terrain: 'terrain.unknown',
} as const;

const ROAD_NETWORK = ['road', 'bridge', 'city', 'base', 'hq', 'port', 'airport'];

/** An approach whose pieces for each neighbour mask, 1 to 15, are `piecesOf(mask)`. */
function approach(
  connectsTo: readonly string[],
  piecesOf: (mask: number) => readonly string[],
): ApproachRule {
  const pieces: Record<number, readonly string[]> = {};
  for (let mask = 1; mask < 16; mask++) pieces[mask] = piecesOf(mask);
  return { connectsTo, pieces };
}

/** One piece for every connected side: `<sprite>.<side>`, by its mask bit. */
function perSide(sprite: string, mask: number): string[] {
  return [MASK_NORTH, MASK_EAST, MASK_SOUTH, MASK_WEST]
    .filter((side) => (mask & side) !== 0)
    .map((side) => `${sprite}.${side}`);
}

/**
 * Roads and bridges end at the edge of a building's tile, and the building stands
 * back from it. So the road runs on under the building, from every side that one
 * comes in by. From above, or from both sides, it passes behind the building as a
 * whole road piece. Otherwise it stops short, out of sight, so that its end does
 * not show beyond the walls.
 */
const ROAD_TO_BUILDING = approach(['road', 'bridge'], (mask) => {
  const sides = MASK_EAST | MASK_WEST;
  const passes = (mask & MASK_NORTH) !== 0 || (mask & sides) === sides;
  return passes ? [`terrain.road.${mask}`] : perSide('terrain.roadEnd', mask);
});

/** A port has a pier on every side with open water, over the beach to the edge of its tile. */
const PIER = approach(['sea', 'reef'], (mask) => perSide('terrain.pier', mask));

/** The rest of the pier, standing in the water beside the port. */
const PIER_END = approach(['port'], (mask) => perSide('terrain.pierEnd', mask));

/** Open ground a bridge may land on where no road meets it. */
const BRIDGEHEADS = ['plains', 'forest', 'mountain', 'shoal'];

/**
 * A bridge bends, forks and crosses like a road, with a piece for each of those
 * shapes. It always spans its whole tile, so with one connection or none it is a
 * straight piece, running east to west unless its one connection is north or south.
 */
function bridgeVariants(): Record<number, string> {
  const variants: Record<number, string> = {};
  for (let mask = 0; mask < 16; mask++) {
    let piece = mask;
    if ((mask & (MASK_NORTH | MASK_SOUTH)) === mask) piece = MASK_NORTH | MASK_SOUTH;
    if ((mask & (MASK_EAST | MASK_WEST)) === mask) piece = MASK_EAST | MASK_WEST;
    variants[mask] = `terrain.bridge.${piece}`;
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
    autotile: { connectsTo: ROAD_NETWORK, endsOn: BRIDGEHEADS, variants: bridgeVariants() },
  },
  forest: { ground: 'grass', cover: 'canopy' },
  mountain: { ground: 'grass', cover: 'rock' },
  sea: { ground: 'water', object: false, approaches: [PIER_END] },
  city: { ground: 'grass', approaches: [ROAD_TO_BUILDING] },
  base: { ground: 'grass', approaches: [ROAD_TO_BUILDING] },
  hq: { ground: 'grass', approaches: [ROAD_TO_BUILDING] },
  shoal: { ground: 'sand', object: false },
  reef: { ground: 'water', approaches: [PIER_END] },
  port: { ground: 'grass', approaches: [PIER, ROAD_TO_BUILDING] },
  airport: { ground: 'grass', approaches: [ROAD_TO_BUILDING] },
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

/** How units of a move type not listed below move. */
export const DEFAULT_MOTION: MotionStyle = { speed: 12, corner: 12, bob: 0.5, stride: 0.5 };

const ON_FOOT: MotionStyle = { speed: 10, corner: 8, bob: 1.5, stride: 0.5 };
const AFLOAT: MotionStyle = { speed: 11, corner: 20, bob: 1, stride: 1.5 };

/**
 * How units of each move type move. Soldiers step, with a short stride and a
 * tight turn; vehicles roll, humming with a small quick bob; ships and aircraft
 * sweep round wide bends and rise and fall slowly.
 */
export const motionByMoveType: Readonly<Record<string, MotionStyle>> = {
  foot: ON_FOOT,
  mech: ON_FOOT,
  tire: { speed: 14, corner: 14, bob: 0.5, stride: 0.25 },
  tread: { speed: 12, corner: 12, bob: 0.5, stride: 0.25 },
  air: { speed: 14, corner: 20, bob: 1, stride: 1.5 },
  sea: AFLOAT,
  lander: AFLOAT,
};

/**
 * Timing shared by every animation on the map, in milliseconds unless it says
 * otherwise. The speed setting scales all of it.
 */
export const MOTION_TIMING = {
  /** Longest a slide may take: a longer path is driven faster to fit. */
  longestSlide: 850,
  /** Distance a unit takes to reach its cruising speed, in tiles. */
  speedUp: 0.35,
  /** Distance a unit takes to come to rest, in tiles. */
  slowDown: 0.5,
  /** A unit dips and rises as it stops. */
  settle: 120,
  /** A unit that has acted fades into the acted shade. */
  dim: 150,
  /** A capture gauge fills. */
  captureGauge: 450,
  /** A captured building's colours wipe from the old owner to the new. */
  colourWipe: 350,
  /** A unit fades onto a transport or into a unit it joins, or out of a transport. */
  fade: 150,
  /** The camera glides to where it is going. */
  glide: 250,
} as const;

/**
 * Units drawn other than by convention. By convention unit `x` is sprite
 * `unit.x`, lifted, shadowed and moved according to its move type. An entry
 * may give part of a motion style, such as a faster `speed`.
 */
export const unitVisuals: Readonly<Record<string, UnitVisualOverride>> = {};

/**
 * How a unit of type `id` with move type `moveType` is drawn. `overrides` are
 * the shipped `unitVisuals` unless given.
 */
export function unitVisual(
  id: string,
  moveType: string,
  overrides: Readonly<Record<string, UnitVisualOverride>> = unitVisuals,
): UnitVisual {
  const { motion, ...override } = overrides[id] ?? {};
  const sprite = override.sprite ?? `unit.${id}`;
  return {
    sprite,
    fallback: FALLBACK_SPRITES.unit,
    moving: `${sprite}.move`,
    lift: LIFT_BY_MOVE_TYPE[moveType] ?? 0,
    shadow: SHADOW_BY_MOVE_TYPE[moveType],
    ...override,
    motion: { ...(motionByMoveType[moveType] ?? DEFAULT_MOTION), ...motion },
  };
}
