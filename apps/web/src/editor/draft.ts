import { checkMap, type MapProblem } from '@tactics/content';
import {
  createGame,
  IMPASSABLE,
  NO_TILE,
  type CompiledRuleset,
  type GameState,
  type MapData,
  type PlayerIndex,
  type RawRuleset,
  type TileIndex,
} from '@tactics/engine';

/**
 * The map being edited, and everything that can be done to it. Pure functions:
 * each returns a new draft, or the same one if nothing changed, so undo is a
 * list of drafts and arrays that did not change are shared between them.
 */

/** A unit placed on the map. */
export interface DraftUnit {
  readonly type: string;
  readonly owner: PlayerIndex;
  /** Only from an imported map: a unit that does not start at full health. */
  readonly hp?: number | undefined;
}

/**
 * A map with its properties and units stored per tile, so a tile cannot hold
 * two units and a building cannot be left off the property list. What can still
 * be wrong with one, such as a missing HQ, is what `draftProblems` reports.
 */
export interface MapDraft {
  readonly id: string;
  readonly name: string;
  readonly author: string;
  readonly width: number;
  readonly height: number;
  /** Terrain ID per tile. */
  readonly tiles: readonly string[];
  /** Per tile: the side that owns the building there, or null for none or no building. */
  readonly owners: readonly (PlayerIndex | null)[];
  readonly units: readonly (DraftUnit | null)[];
  /** Starting funds of each side; its length is how many sides the map has. */
  readonly funds: readonly number[];
  readonly incomePerProperty: number;
}

/** Sizes the editor makes maps in, per side. */
export const MIN_MAP_SIDE = 5;
export const MAX_MAP_SIDE = 50;
export const MAX_MAP_NAME = 40;
/** The most starting funds or daily income the editor sets. */
export const MAX_FUNDS = 999_000;

export const DEFAULT_INCOME = 1000;
/** Maps made here have two sides. Imported maps keep as many as they came with. */
const NEW_MAP_SIDES = 2;

/** What a click on the map does. */
export type Brush =
  | { readonly kind: 'terrain'; readonly terrain: string }
  | { readonly kind: 'unit'; readonly unit: string }
  | { readonly kind: 'removeUnit' }
  | { readonly kind: 'pan' };

export function clampSide(side: number): number {
  return Math.max(MIN_MAP_SIDE, Math.min(MAX_MAP_SIDE, Math.round(side)));
}

export interface NewDraft {
  readonly id: string;
  readonly name: string;
  readonly width: number;
  readonly height: number;
  /** Terrain the whole map starts as. */
  readonly fill: string;
}

export function newDraft({ id, name, width, height, fill }: NewDraft): MapDraft {
  const w = clampSide(width);
  const h = clampSide(height);
  return {
    id,
    name,
    author: '',
    width: w,
    height: h,
    tiles: new Array<string>(w * h).fill(fill),
    owners: new Array<null>(w * h).fill(null),
    units: new Array<null>(w * h).fill(null),
    funds: new Array<number>(NEW_MAP_SIDES).fill(0),
    incomePerProperty: DEFAULT_INCOME,
  };
}

/** The terrain a tile is turned back into when what stood on it moves away. */
const CLEARED = 'plains';

/** True if a unit of this type can stand on this terrain. Unknown IDs cannot. */
export function canStand(ruleset: CompiledRuleset, unit: string, terrain: string): boolean {
  const def = ruleset.units[ruleset.unitIndex.get(unit) ?? -1];
  const at = ruleset.terrainIndex.get(terrain);
  if (def === undefined || at === undefined) return false;
  return ruleset.moveCost[def.moveType * ruleset.terrainCount + at]! < IMPASSABLE;
}

function replaced<T>(list: readonly T[], at: number, value: T): readonly T[] {
  if (list[at] === value) return list;
  const next = list.slice();
  next[at] = value;
  return next;
}

/**
 * Puts terrain, or a building owned by `owner` (null for neutral), on a tile. A
 * side has one HQ, so putting it somewhere new moves it, leaving plains behind;
 * it always has an owner, the first side if none is given. A unit that cannot
 * stand on the new terrain is removed.
 */
export function paintTerrain(
  draft: MapDraft,
  ruleset: CompiledRuleset,
  tile: TileIndex,
  terrain: string,
  owner: PlayerIndex | null,
): MapDraft {
  const def = ruleset.terrain[ruleset.terrainIndex.get(terrain) ?? -1];
  if (def === undefined || tile < 0 || tile >= draft.tiles.length) return draft;
  const side = !def.isProperty ? null : def.isHq ? (owner ?? 0) : owner;
  if (draft.tiles[tile] === terrain && draft.owners[tile] === side) return draft;

  const tiles = draft.tiles.slice();
  const owners = draft.owners.slice();
  let { units } = draft;
  const put = (at: TileIndex, id: string, to: PlayerIndex | null) => {
    tiles[at] = id;
    owners[at] = to;
    const unit = units[at] ?? null;
    if (unit !== null && !canStand(ruleset, unit.type, id)) units = replaced(units, at, null);
  };
  if (def.isHq) {
    for (let at = 0; at < tiles.length; at++) {
      const isHq = ruleset.terrain[ruleset.terrainIndex.get(tiles[at]!) ?? -1]?.isHq ?? false;
      if (at !== tile && isHq && owners[at] === side) put(at, CLEARED, null);
    }
  }
  put(tile, terrain, side);
  return { ...draft, tiles, owners, units };
}

/** Puts a unit on a tile, in place of any there. Refused where it cannot stand. */
export function placeUnit(
  draft: MapDraft,
  ruleset: CompiledRuleset,
  tile: TileIndex,
  type: string,
  owner: PlayerIndex,
): MapDraft {
  const terrain = draft.tiles[tile];
  if (terrain === undefined || !canStand(ruleset, type, terrain)) return draft;
  const there = draft.units[tile];
  if (there?.type === type && there.owner === owner && there.hp === undefined) return draft;
  return { ...draft, units: replaced(draft.units, tile, { type, owner }) };
}

export function removeUnit(draft: MapDraft, tile: TileIndex): MapDraft {
  if ((draft.units[tile] ?? null) === null) return draft;
  return { ...draft, units: replaced(draft.units, tile, null) };
}

/** Uses a brush on one tile, in the colours of `owner` (null for neutral). */
export function applyBrush(
  draft: MapDraft,
  ruleset: CompiledRuleset,
  tile: TileIndex,
  brush: Brush,
  owner: PlayerIndex | null,
): MapDraft {
  switch (brush.kind) {
    case 'terrain':
      return paintTerrain(draft, ruleset, tile, brush.terrain, owner);
    case 'unit':
      return placeUnit(draft, ruleset, tile, brush.unit, owner ?? 0);
    case 'removeUnit':
      return removeUnit(draft, tile);
    case 'pan':
      return draft;
  }
}

/** The brush that would draw what is on a tile: its unit if it has one, else its terrain. */
export function pickBrush(
  draft: MapDraft,
  tile: TileIndex,
): { readonly brush: Brush; readonly owner: PlayerIndex | null } | null {
  const terrain = draft.tiles[tile];
  if (terrain === undefined) return null;
  const unit = draft.units[tile] ?? null;
  if (unit !== null) return { brush: { kind: 'unit', unit: unit.type }, owner: unit.owner };
  return { brush: { kind: 'terrain', terrain }, owner: draft.owners[tile] ?? null };
}

/**
 * The tiles on a straight line from `from` to `to`, both included, each next to
 * the one before (corners included). A fast drag skips tiles between two pointer
 * events; painting the line between them leaves no gaps.
 */
export function tileLine(from: TileIndex, to: TileIndex, width: number): TileIndex[] {
  if (from === NO_TILE || to === NO_TILE) return to === NO_TILE ? [] : [to];
  const x0 = from % width;
  const y0 = Math.floor(from / width);
  const dx = (to % width) - x0;
  const dy = Math.floor(to / width) - y0;
  const steps = Math.max(Math.abs(dx), Math.abs(dy));
  const line = [from];
  for (let i = 1; i <= steps; i++) {
    line.push(Math.round(y0 + (dy * i) / steps) * width + Math.round(x0 + (dx * i) / steps));
  }
  return line;
}

export type DraftSettings = Pick<MapDraft, 'name' | 'author' | 'funds' | 'incomePerProperty'>;

/** Funds as a whole number within what the editor sets. */
function clampFunds(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.min(MAX_FUNDS, Math.round(value))) : 0;
}

/** Changes the map's name, author and funds. A name left empty stays as it was. */
export function changeSettings(draft: MapDraft, settings: DraftSettings): MapDraft {
  const name = settings.name.trim() === '' ? draft.name : settings.name.trim();
  const author = settings.author.trim();
  const funds = draft.funds.map((old, player) => clampFunds(settings.funds[player] ?? old));
  const incomePerProperty = clampFunds(settings.incomePerProperty);
  const same =
    name === draft.name &&
    author === draft.author &&
    incomePerProperty === draft.incomePerProperty &&
    funds.every((value, player) => value === draft.funds[player]);
  return same ? draft : { ...draft, name, author, funds, incomePerProperty };
}

/** Which part of the map stays put when it changes size: 0 for the start, 1 for the end. */
export type Anchor = 0 | 0.5 | 1;

/**
 * Changes the map's size. Rows and columns are added or cut at the sides away
 * from the anchor, half at each side for 0.5; new tiles are `fill`, and what
 * stood on tiles that are cut goes with them.
 */
export function resizeDraft(
  draft: MapDraft,
  width: number,
  height: number,
  anchorX: Anchor,
  anchorY: Anchor,
  fill: string,
): MapDraft {
  const w = clampSide(width);
  const h = clampSide(height);
  if (w === draft.width && h === draft.height) return draft;
  const left = Math.floor((w - draft.width) * anchorX);
  const top = Math.floor((h - draft.height) * anchorY);
  const moved = <T>(list: readonly T[], empty: T): T[] => {
    const next = new Array<T>(w * h).fill(empty);
    for (let y = Math.max(0, top); y < Math.min(h, top + draft.height); y++) {
      for (let x = Math.max(0, left); x < Math.min(w, left + draft.width); x++) {
        next[y * w + x] = list[(y - top) * draft.width + (x - left)]!;
      }
    }
    return next;
  };
  return {
    ...draft,
    width: w,
    height: h,
    tiles: moved(draft.tiles, fill),
    owners: moved(draft.owners, null),
    units: moved(draft.units, null),
  };
}

/** The draft in the map format, as it is saved, exported and played. */
export function draftToMap(draft: MapDraft, ruleset: CompiledRuleset): MapData {
  const { width } = draft;
  const properties: { x: number; y: number; owner: number | null }[] = [];
  const units: { x: number; y: number; type: string; owner: number; hp?: number }[] = [];
  draft.tiles.forEach((terrain, tile) => {
    const x = tile % width;
    const y = Math.floor(tile / width);
    if (ruleset.terrain[ruleset.terrainIndex.get(terrain) ?? -1]?.isProperty) {
      properties.push({ x, y, owner: draft.owners[tile] ?? null });
    }
    const unit = draft.units[tile] ?? null;
    if (unit !== null) {
      const placed = { x, y, type: unit.type, owner: unit.owner };
      units.push(unit.hp === undefined ? placed : { ...placed, hp: unit.hp });
    }
  });
  return {
    formatVersion: 1,
    id: draft.id,
    name: draft.name,
    author: draft.author,
    width,
    height: draft.height,
    tiles: draft.tiles,
    properties,
    units,
    players: draft.funds.map((startingFunds, slot) => ({ slot, startingFunds })),
    rules: { incomePerProperty: draft.incomePerProperty },
  };
}

/**
 * Opens a map for editing under `id`. The map must have passed the map schema.
 * Problems the editor can fix, a missing HQ say, come along; a map that does
 * not hold together (unknown terrain, two units on a tile) is refused, with the
 * first reason, as is one larger than the editor takes.
 */
export function mapToDraft(map: MapData, rules: RawRuleset, id: string = map.id): MapDraft {
  if (map.width > MAX_MAP_SIDE || map.height > MAX_MAP_SIDE) {
    throw new Error(
      `The map is ${map.width} × ${map.height}; the editor takes up to ${MAX_MAP_SIDE} × ${MAX_MAP_SIDE}.`,
    );
  }
  const fixable: readonly MapProblem['kind'][] = ['hqCount', 'unitTerrain'];
  const broken = checkMap(map, rules).find((problem) => !fixable.includes(problem.kind));
  if (broken !== undefined) throw new Error(`${broken.message}.`);

  const count = map.width * map.height;
  const owners = new Array<PlayerIndex | null>(count).fill(null);
  const units = new Array<DraftUnit | null>(count).fill(null);
  for (const { x, y, owner } of map.properties) owners[y * map.width + x] = owner;
  for (const { x, y, type, owner, hp } of map.units) {
    units[y * map.width + x] = hp === undefined ? { type, owner } : { type, owner, hp };
  }
  return {
    id,
    name: map.name,
    author: map.author,
    width: map.width,
    height: map.height,
    tiles: map.tiles,
    owners,
    units,
    funds: map.players.map((player) => player.startingFunds),
    incomePerProperty: map.rules.incomePerProperty,
  };
}

/** The draft as a game at its start, which is what the renderer draws. */
export function draftState(draft: MapDraft, ruleset: CompiledRuleset): GameState {
  return createGame(ruleset, draftToMap(draft, ruleset), {
    seed: 0,
    players: draft.funds.map(() => ({ controller: 'local' as const })),
  });
}

/** Something to tell the player about the map. */
export interface DraftProblem {
  /** `error` keeps the map from being played; `warning` only deserves a look. */
  readonly level: 'error' | 'warning';
  readonly text: string;
  /** Tile to look at, if the problem is at one. */
  readonly tile?: TileIndex | undefined;
}

/**
 * What is wrong with the map, in the player's words, errors first. `sides`
 * names each side. Besides what stops a game from starting, it points out a
 * side that could never do anything: no units, and no building to make them.
 */
export function draftProblems(
  draft: MapDraft,
  ruleset: CompiledRuleset,
  rules: RawRuleset,
  sides: readonly string[],
): DraftProblem[] {
  const nameOf = (player: number) => sides[player] ?? `Side ${player + 1}`;
  const problems: DraftProblem[] = [];
  for (const problem of checkMap(draftToMap(draft, ruleset), rules)) {
    if (problem.kind === 'hqCount') {
      const name = nameOf(problem.player ?? 0);
      const text =
        problem.count === 0
          ? `${name} needs an HQ`
          : `${name} has ${problem.count} HQs and can have only one`;
      problems.push({ level: 'error', text });
    } else if (problem.kind === 'unitTerrain') {
      const unit = ruleset.units[ruleset.unitIndex.get(draft.units[problem.tile!]!.type)!]!;
      const terrain = ruleset.terrain[ruleset.terrainIndex.get(draft.tiles[problem.tile!]!)!]!;
      const text = `${unit.name} cannot stand on ${terrain.name.toLowerCase()}`;
      problems.push({ level: 'error', text, tile: problem.tile });
    } else {
      problems.push({ level: 'error', text: problem.message, tile: problem.tile });
    }
  }
  draft.funds.forEach((_funds, player) => {
    if (draft.units.some((unit) => unit?.owner === player)) return;
    const builds = draft.tiles.some(
      (id, tile) =>
        draft.owners[tile] === player &&
        ruleset.terrain[ruleset.terrainIndex.get(id)!]!.builds.length > 0,
    );
    if (builds) return;
    const text = `${nameOf(player)} has no units and nothing to build them with`;
    problems.push({ level: 'warning', text });
  });
  return problems;
}
