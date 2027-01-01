import { mapSchema } from '@tactics/content';
import type { MapData } from '@tactics/engine';
import { isQuotaError, SaveStoreError, type KeyValueStorage } from './saveStore';

/** A map the player made, as it was last saved. It may not be playable yet. */
export interface StoredMap {
  readonly id: string;
  /** When it was saved, as an ISO time; empty if unknown. */
  readonly savedAt: string;
  /** Null if what is stored cannot be read; it is listed so it can be deleted. */
  readonly map: MapData | null;
}

const KEY_PREFIX = 'tactics.maps.';
const ID_PATTERN = /^map-[a-z0-9]{1,40}$/;

/**
 * IDs of the player's maps start with `map-`, which no shipped map's ID does, so
 * one never stands in for the other.
 */
export function isPlayerMapId(id: string): boolean {
  return ID_PATTERN.test(id);
}

/** A fresh ID for a player's map, unique in practice. */
export function newMapId(): string {
  const random = Math.floor(Math.random() * 36 ** 4)
    .toString(36)
    .padStart(4, '0');
  return `map-${Date.now().toString(36)}${random}`;
}

/**
 * The player's maps in key-value storage, one key each. They are few and small
 * (about 25 KB at the largest size), so there is no index: listing reads them.
 */
export class MapStore {
  constructor(private readonly storage: KeyValueStorage) {}

  /** Every stored map, last saved first. */
  list(): StoredMap[] {
    const maps: StoredMap[] = [];
    for (let i = 0; i < this.storage.length; i++) {
      const key = this.storage.key(i);
      if (key === null || !key.startsWith(KEY_PREFIX)) continue;
      const stored = this.read(key.slice(KEY_PREFIX.length));
      if (stored !== null) maps.push(stored);
    }
    return maps.sort((a, b) =>
      a.savedAt !== b.savedAt ? (a.savedAt > b.savedAt ? -1 : 1) : a.id < b.id ? -1 : 1,
    );
  }

  /** One stored map, or null if there is none with this ID. */
  read(id: string): StoredMap | null {
    const text = isPlayerMapId(id) ? this.storage.getItem(KEY_PREFIX + id) : null;
    if (text === null) return null;
    try {
      const document = JSON.parse(text) as { savedAt?: unknown; map?: unknown } | null;
      const savedAt = typeof document?.savedAt === 'string' ? document.savedAt : '';
      const parsed = mapSchema.safeParse(document?.map);
      // The key names the map, whatever is written inside it.
      return { id, savedAt, map: parsed.success ? { ...parsed.data, id } : null };
    } catch {
      return { id, savedAt: '', map: null };
    }
  }

  /** Stores `map` under its ID, replacing what was there. */
  write(map: MapData, savedAt: string): void {
    if (!isPlayerMapId(map.id)) throw new Error(`"${map.id}" cannot name a player's map.`);
    try {
      this.storage.setItem(KEY_PREFIX + map.id, JSON.stringify({ savedAt, map }));
    } catch (error) {
      throw new SaveStoreError(
        isQuotaError(error)
          ? 'Browser storage is full. Delete a map or a save, or export the map to a file.'
          : 'The browser refused to store the map.',
        { cause: error },
      );
    }
  }

  remove(id: string): void {
    if (isPlayerMapId(id)) this.storage.removeItem(KEY_PREFIX + id);
  }
}
