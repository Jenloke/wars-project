import type { MapData, RawRuleset } from '@tactics/engine';
import { mapSchema } from '../schemas';

/** What is wrong with a map, for code that acts on problems rather than printing them. */
export type MapProblemKind =
  | 'unknownTerrain'
  | 'notProperty'
  | 'duplicateProperty'
  | 'propertyOwner'
  | 'missingProperty'
  | 'hqCount'
  | 'unknownUnit'
  | 'unitOwner'
  | 'stackedUnits'
  | 'unitTerrain';

export interface MapProblem {
  readonly kind: MapProblemKind;
  /** For developers and file errors. The editor writes its own from the other fields. */
  readonly message: string;
  /** Flat tile index the problem is at, if it is at one. */
  readonly tile?: number;
  /** Player slot the problem is about, for `hqCount`. */
  readonly player?: number;
  /** How many HQs that player has, for `hqCount`. */
  readonly count?: number;
}

/**
 * Checks a map against a ruleset beyond what the schema can express. An empty
 * list means the map is playable.
 */
export function checkMap(map: MapData, ruleset: RawRuleset): MapProblem[] {
  const problems: MapProblem[] = [];
  const terrainById = new Map(ruleset.terrain.map((t) => [t.id, t]));
  const unitById = new Map(ruleset.units.map((u) => [u.id, u]));

  map.tiles.forEach((id, tile) => {
    if (!terrainById.has(id)) {
      const message = `Tile ${tile} uses unknown terrain "${id}"`;
      problems.push({ kind: 'unknownTerrain', message, tile });
    }
  });

  const listed = new Set<number>();
  const hqCount = new Array<number>(map.players.length).fill(0);
  for (const property of map.properties) {
    const tile = property.y * map.width + property.x;
    const at = `(${property.x},${property.y})`;
    const def = terrainById.get(map.tiles[tile] ?? '');
    if (def?.property === undefined) {
      const message = `Property at ${at} is not on property terrain`;
      problems.push({ kind: 'notProperty', message, tile });
      continue;
    }
    if (listed.has(tile)) {
      const message = `Property at ${at} is listed twice`;
      problems.push({ kind: 'duplicateProperty', message, tile });
    }
    listed.add(tile);
    if (property.owner !== null) {
      if (property.owner >= map.players.length) {
        const message = `Property at ${at} has no such owner`;
        problems.push({ kind: 'propertyOwner', message, tile });
      } else if (def.property.isHq) {
        hqCount[property.owner] = (hqCount[property.owner] ?? 0) + 1;
      }
    }
  }

  map.tiles.forEach((id, tile) => {
    if (terrainById.get(id)?.property !== undefined && !listed.has(tile)) {
      const message = `Property terrain at tile ${tile} is missing from the property list`;
      problems.push({ kind: 'missingProperty', message, tile });
    }
  });
  hqCount.forEach((count, player) => {
    if (count !== 1) {
      const message = `Player ${player} has ${count} HQs, expected exactly 1`;
      problems.push({ kind: 'hqCount', message, player, count });
    }
  });

  const occupied = new Set<number>();
  for (const unit of map.units) {
    const tile = unit.y * map.width + unit.x;
    const def = unitById.get(unit.type);
    if (def === undefined) {
      problems.push({ kind: 'unknownUnit', message: `Unknown unit type "${unit.type}"`, tile });
    }
    if (unit.owner >= map.players.length) {
      const message = `Unit at tile ${tile} has no such owner`;
      problems.push({ kind: 'unitOwner', message, tile });
    }
    if (occupied.has(tile)) {
      problems.push({ kind: 'stackedUnits', message: `Two units share tile ${tile}`, tile });
    }
    occupied.add(tile);
    const terrain = terrainById.get(map.tiles[tile] ?? '');
    if (
      def !== undefined &&
      terrain !== undefined &&
      terrain.moveCosts[def.moveType] === undefined
    ) {
      const message = `${def.name} at tile ${tile} cannot stand on ${terrain.name}`;
      problems.push({ kind: 'unitTerrain', message, tile });
    }
  }
  return problems;
}

/** The problems `checkMap` finds, as messages. */
export function validateMap(map: MapData, ruleset: RawRuleset): string[] {
  return checkMap(map, ruleset).map((problem) => problem.message);
}

/** Holds every loadable map. Maps of any size can be registered at runtime. */
export class MapRegistry {
  private readonly maps = new Map<string, MapData>();

  constructor(private readonly ruleset: RawRuleset) {}

  /** Validates and adds a map. Accepts untrusted JSON (imports, the editor). */
  register(candidate: unknown): MapData {
    const map: MapData = mapSchema.parse(candidate);
    const problems = validateMap(map, this.ruleset);
    if (problems.length > 0) {
      throw new Error(`Map "${map.id}" is invalid:\n- ${problems.join('\n- ')}`);
    }
    this.maps.set(map.id, map);
    return map;
  }

  /** Takes a map out, such as one the player deleted. Does nothing if it is not there. */
  remove(id: string): void {
    this.maps.delete(id);
  }

  has(id: string): boolean {
    return this.maps.has(id);
  }

  get(id: string): MapData {
    const map = this.maps.get(id);
    if (map === undefined) throw new Error(`Unknown map "${id}"`);
    return map;
  }

  list(): MapData[] {
    return [...this.maps.values()];
  }
}
