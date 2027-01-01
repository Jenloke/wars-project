import { asciiToMap, mapSchema } from '@tactics/content';
import type { MapData } from '@tactics/engine';
import { DEFAULT_INCOME, MAX_MAP_NAME } from './draft';

/**
 * Map files: the JSON map format, which holds everything, and the compact text
 * format (one character per tile), which holds only terrain and buildings.
 */

/** A file name without its folder and extension, as a name for a map that has none. */
function nameFromFile(fileName: string): string {
  const base = fileName
    .replace(/^.*[\\/]/, '')
    .replace(/(\.map)?\.[^.]*$/, '')
    .replace(/[-_]+/g, ' ')
    .trim();
  return (base === '' ? 'Imported map' : base).slice(0, MAX_MAP_NAME);
}

/**
 * Reads a map file: JSON if it starts like JSON, else text. Checks its shape
 * only; whether the map can be edited or played is for its reader to check.
 * Throws with a message written for players.
 */
export function parseMapFile(text: string, fileName: string): MapData {
  const body = text.trim();
  if (body === '') throw new Error('The file is empty.');
  if (!body.startsWith('{') && !body.startsWith('[')) return parseText(body, fileName);

  let document: unknown;
  try {
    document = JSON.parse(body);
  } catch {
    throw new Error('The file is not valid JSON.');
  }
  if (
    typeof document === 'object' &&
    document !== null &&
    'format' in document &&
    document.format === 'tactics-save'
  ) {
    throw new Error('This is a saved game, not a map. Open it from Load game.');
  }
  const parsed = mapSchema.safeParse(document);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue?.path.map(String).join('.') ?? '';
    const reason = `${where === '' ? '' : `${where}: `}${issue?.message ?? 'unknown problem'}`;
    throw new Error(`The file is not a map (${reason}).`);
  }
  return parsed.data;
}

function parseText(text: string, fileName: string): MapData {
  const name = nameFromFile(fileName);
  return asciiToMap(text, {
    id: 'imported',
    name,
    author: '',
    playerCount: 2,
    startingFunds: 0,
    incomePerProperty: DEFAULT_INCOME,
  });
}

/** A file name for a map, such as `green-isle.map.json`. */
export function mapFileName(name: string, kind: 'json' | 'text'): string {
  const slug = name
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/[\s_-]+/g, '-')
    .toLowerCase();
  return `${slug === '' ? 'map' : slug}.map.${kind === 'json' ? 'json' : 'txt'}`;
}
