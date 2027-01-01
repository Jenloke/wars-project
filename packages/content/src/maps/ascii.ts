import type { MapData } from '@tactics/engine';

export interface AsciiLegendEntry {
  readonly terrain: string;
  /**
   * Present for properties: the owning player slot, or null for neutral.
   * Absent for ordinary terrain.
   */
  readonly owner?: number | null;
}

export type AsciiLegend = Readonly<Record<string, AsciiLegendEntry>>;

/** The standard legend. Maps may supply their own. */
export const defaultLegend: AsciiLegend = {
  '~': { terrain: 'sea' },
  '.': { terrain: 'plains' },
  '=': { terrain: 'road' },
  F: { terrain: 'forest' },
  M: { terrain: 'mountain' },
  B: { terrain: 'bridge' },
  C: { terrain: 'city', owner: null },
  H: { terrain: 'hq', owner: 0 },
  R: { terrain: 'base', owner: 0 },
  h: { terrain: 'hq', owner: 1 },
  b: { terrain: 'base', owner: 1 },
  ':': { terrain: 'shoal' },
  '*': { terrain: 'reef' },
  Q: { terrain: 'port', owner: null },
  P: { terrain: 'port', owner: 0 },
  p: { terrain: 'port', owner: 1 },
  T: { terrain: 'airport', owner: null },
  A: { terrain: 'airport', owner: 0 },
  a: { terrain: 'airport', owner: 1 },
};

export interface AsciiMapMeta {
  readonly id: string;
  readonly name: string;
  readonly author: string;
  readonly playerCount: number;
  readonly startingFunds: number;
  readonly incomePerProperty: number;
}

/**
 * Converts a compact ASCII map into the JSON map format. Each non-blank line is a
 * row and each character a tile. Surrounding whitespace is ignored, so maps can be
 * indented in source. Throws with the row number on any malformed input.
 */
export function asciiToMap(text: string, meta: AsciiMapMeta, legend = defaultLegend): MapData {
  const rows = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  if (rows.length === 0) throw new Error(`Map "${meta.id}" is empty`);

  const width = rows[0]!.length;
  const tiles: string[] = [];
  const properties: { x: number; y: number; owner: number | null }[] = [];

  rows.forEach((row, y) => {
    if (row.length !== width) {
      throw new Error(`Map "${meta.id}" row ${y} has ${row.length} tiles, expected ${width}`);
    }
    for (let x = 0; x < width; x++) {
      const char = row[x]!;
      const entry = legend[char];
      if (entry === undefined) {
        throw new Error(`Map "${meta.id}" row ${y} has unknown character "${char}"`);
      }
      tiles.push(entry.terrain);
      if (entry.owner !== undefined) properties.push({ x, y, owner: entry.owner });
    }
  });

  return {
    formatVersion: 1,
    id: meta.id,
    name: meta.name,
    author: meta.author,
    width,
    height: rows.length,
    tiles,
    properties,
    units: [],
    players: Array.from({ length: meta.playerCount }, (_unused, slot) => ({
      slot,
      startingFunds: meta.startingFunds,
    })),
    rules: { incomePerProperty: meta.incomePerProperty },
  };
}

/**
 * Writes a map's tiles as ASCII, one line per row, so that `asciiToMap` with the
 * same legend reads them back. ASCII holds only terrain and who owns each
 * property: names, units and rules are left out. Throws if a tile has no
 * character in the legend, such as a building of a third player.
 */
export function mapToAscii(map: MapData, legend = defaultLegend): string {
  const charOf = new Map<string, string>();
  for (const [char, entry] of Object.entries(legend)) {
    const key = `${entry.terrain} ${entry.owner}`;
    if (!charOf.has(key)) charOf.set(key, char);
  }
  const owners = new Map(map.properties.map((p) => [p.y * map.width + p.x, p.owner]));
  const rows: string[] = [];
  for (let y = 0; y < map.height; y++) {
    let row = '';
    for (let x = 0; x < map.width; x++) {
      const tile = y * map.width + x;
      const owner = owners.get(tile);
      const char = charOf.get(`${map.tiles[tile]} ${owner}`);
      if (char === undefined) {
        const whose =
          owner === undefined ? '' : owner === null ? 'neutral ' : `player ${owner + 1} `;
        throw new Error(
          `The text format has no character for the ${whose}${map.tiles[tile]} at (${x},${y})`,
        );
      }
      row += char;
    }
    rows.push(row);
  }
  return `${rows.join('\n')}\n`;
}
