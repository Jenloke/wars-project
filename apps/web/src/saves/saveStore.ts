import type { SaveData } from '@tactics/engine';

/**
 * An autosave follows one game as it is played; a saved game keeps the game as
 * it stood when the player saved it.
 */
export type SaveKind = 'auto' | 'manual';

export const SAVE_KIND_LABELS: Readonly<Record<SaveKind, string>> = {
  auto: 'Autosave',
  manual: 'Saved game',
};

/**
 * How many autosaves are kept, one for each game played. A new one beyond this
 * drops the autosave saved longest ago, finished games first. Saved games are
 * only ever deleted by the player.
 */
export const AUTOSAVE_LIMIT = 10;

/** What the save list shows about a save, without loading it. */
export interface SaveSummary {
  /** Names the save in storage. It also gives the kind, so a lost index can be rebuilt. */
  readonly id: string;
  readonly kind: SaveKind;
  readonly mapName: string;
  readonly day: number;
  readonly activePlayer: number;
  /** Winning player, or null while the game is in progress. */
  readonly winner: number | null;
  /** Commander ID of each side, '' for the default commander. Empty if unknown. */
  readonly commanders: readonly string[];
  readonly actionCount: number;
  readonly savedAt: string;
}

/** The part of the Web Storage API the store uses, so tests can pass a fake. */
export type KeyValueStorage = Pick<
  Storage,
  'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'
>;

/** A storage operation the browser refused. The message is written for players. */
export class SaveStoreError extends Error {
  override readonly name = 'SaveStoreError';
}

const KEY_PREFIX = 'tactics.saves.';
const INDEX_ID = 'index';
const PROBE_ID = 'probe';
const INDEX_KEY = `${KEY_PREFIX}${INDEX_ID}`;

/**
 * Save IDs. Autosaves are `auto-…` and saved games `save-…`. Builds with fixed
 * slots stored their autosave as `auto` and their saved games as `slot1` to
 * `slot3`; those IDs are still read, so older saves stay where they were.
 */
const ID_PATTERN = /^[A-Za-z0-9-]{1,40}$/;
const AUTO_PREFIX = 'auto';
const MANUAL_PREFIX = 'save';

function saveKey(id: string): string {
  return `${KEY_PREFIX}${id}`;
}

function isSaveId(value: unknown): value is string {
  return (
    typeof value === 'string' && ID_PATTERN.test(value) && value !== INDEX_ID && value !== PROBE_ID
  );
}

/** The kind of save an ID names. */
export function kindOf(id: string): SaveKind {
  return id === AUTO_PREFIX || id.startsWith(`${AUTO_PREFIX}-`) ? 'auto' : 'manual';
}

/** A fresh ID for a save of `kind`, unique in practice and checked by the store. */
function newSaveId(kind: SaveKind): string {
  const stamp = Date.now().toString(36);
  const random = Math.floor(Math.random() * 36 ** 4)
    .toString(36)
    .padStart(4, '0');
  return `${kind === 'auto' ? AUTO_PREFIX : MANUAL_PREFIX}-${stamp}${random}`;
}

function field(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)[key]
    : undefined;
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function stringOr(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback;
}

/** Commander IDs from a list of setup players or stored IDs, without trusting either. */
function commanderIds(players: unknown, read: (entry: unknown) => unknown): string[] {
  return Array.isArray(players) ? players.map((entry) => stringOr(read(entry), '')) : [];
}

/**
 * Reads display fields from a save, or from any JSON that might be one, without
 * trusting its shape. Loading is what validates a save; the list only shows it.
 */
export function summarize(id: string, document: unknown): SaveSummary {
  const state = field(document, 'state');
  const status = field(state, 'status');
  const actions = field(document, 'actions');
  return {
    id,
    kind: kindOf(id),
    mapName: stringOr(field(field(document, 'map'), 'name'), 'Unknown map'),
    day: numberOr(field(state, 'day'), 0),
    activePlayer: numberOr(field(state, 'activePlayer'), 0),
    winner: field(status, 'kind') === 'won' ? numberOr(field(status, 'winner'), 0) : null,
    commanders: commanderIds(field(field(document, 'setup'), 'players'), (player) =>
      field(player, 'commander'),
    ),
    actionCount: Array.isArray(actions) ? actions.length : 0,
    savedAt: stringOr(field(document, 'savedAt'), ''),
  };
}

/** When a save was written, with an unreadable time before every real one. */
function savedTime(summary: SaveSummary): number {
  const time = Date.parse(summary.savedAt);
  return Number.isNaN(time) ? -Infinity : time;
}

/**
 * Sorts saves newest first. Saves with the same time put the autosave first,
 * since it is the one that goes on with its game, then go by ID.
 */
export function compareNewestFirst(a: SaveSummary, b: SaveSummary): number {
  const timeA = savedTime(a);
  const timeB = savedTime(b);
  if (timeA !== timeB) return timeA > timeB ? -1 : 1;
  if (a.kind !== b.kind) return a.kind === 'auto' ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * The newest save of a game still in progress: the one the main menu continues.
 * Finished games are passed over, as are saves too damaged to have a day.
 */
export function latestInProgress(summaries: readonly SaveSummary[]): SaveSummary | undefined {
  let latest: SaveSummary | undefined;
  for (const summary of summaries) {
    if (summary.winner !== null || summary.day < 1) continue;
    if (latest === undefined || compareNewestFirst(summary, latest) < 0) latest = summary;
  }
  return latest;
}

/** Reads an index entry (a stored `SaveSummary`) without trusting its shape. */
function summaryFromIndex(id: string, entry: unknown): SaveSummary {
  const winner = field(entry, 'winner');
  return {
    id,
    kind: kindOf(id),
    mapName: stringOr(field(entry, 'mapName'), 'Unknown map'),
    day: numberOr(field(entry, 'day'), 0),
    activePlayer: numberOr(field(entry, 'activePlayer'), 0),
    winner: typeof winner === 'number' ? winner : null,
    commanders: commanderIds(field(entry, 'commanders'), (id) => id),
    actionCount: numberOr(field(entry, 'actionCount'), 0),
    savedAt: stringOr(field(entry, 'savedAt'), ''),
  };
}

/** The order autosaves are dropped in: finished games first, then the oldest. */
function compareDropFirst(a: SaveSummary, b: SaveSummary): number {
  const finishedA = a.winner !== null;
  if (finishedA !== (b.winner !== null)) return finishedA ? -1 : 1;
  return -compareNewestFirst(a, b);
}

export function isQuotaError(error: unknown): boolean {
  return (
    error instanceof DOMException &&
    (error.name === 'QuotaExceededError' || error.name === 'NS_ERROR_DOM_QUOTA_REACHED')
  );
}

type Index = Map<string, SaveSummary>;

/**
 * Any number of saves in key-value storage. Each save is stored under its own
 * key, and a small index of summaries is kept beside them, so listing the saves
 * reads one short value instead of parsing every save.
 *
 * The index is read from storage for every call rather than kept in memory, so
 * pages open in two tabs see each other's saves and never write them out of
 * the index. Saves the index lost all the same, and entries whose save has
 * gone, are put right when a store is opened.
 */
export class SaveStore {
  constructor(private readonly storage: KeyValueStorage) {
    this.reconcile();
  }

  /** Summaries of every save, newest first. */
  list(): SaveSummary[] {
    return [...this.index().values()].sort(compareNewestFirst);
  }

  /** The saved text, or null if there is no such save. */
  read(id: string): string | null {
    const text = isSaveId(id) ? this.storage.getItem(saveKey(id)) : null;
    if (text === null) {
      const index = this.index();
      if (index.delete(id)) this.tryWriteIndex(index);
    }
    return text;
  }

  /** Stores `save` as a new save of `kind`. */
  create(kind: SaveKind, save: SaveData): SaveSummary {
    let id = newSaveId(kind);
    while (this.storage.getItem(saveKey(id)) !== null) id = newSaveId(kind);
    return this.write(id, save);
  }

  /**
   * Stores `save` under `id`, replacing what was there. A new autosave beyond
   * `AUTOSAVE_LIMIT` drops the old ones that come first in `compareDropFirst`.
   */
  write(id: string, save: SaveData): SaveSummary {
    if (!isSaveId(id)) throw new Error(`"${id}" cannot name a save.`);
    // The save is stored before the index, so a failed write leaves both intact.
    this.setItem(saveKey(id), JSON.stringify(save));
    const summary = summarize(id, save);
    const index = this.index();
    const added = !index.has(id);
    index.set(id, summary);
    if (added && summary.kind === 'auto') this.dropOldAutosaves(index, id);
    this.writeIndex(index);
    return summary;
  }

  remove(id: string): void {
    if (!isSaveId(id)) return;
    this.storage.removeItem(saveKey(id));
    const index = this.index();
    if (index.delete(id)) this.writeIndex(index);
  }

  /** The stored index, or one rebuilt from the saves if it is missing or damaged. */
  private index(): Index {
    return this.readIndex() ?? this.rebuildIndex();
  }

  /** Reads the stored index. Returns null if it is missing or unreadable. */
  private readIndex(): Index | null {
    const text = this.storage.getItem(INDEX_KEY);
    if (text === null) return null;
    let entries: unknown;
    try {
      entries = JSON.parse(text);
    } catch {
      return null;
    }
    if (!Array.isArray(entries)) return null;
    const index: Index = new Map();
    for (const entry of entries) {
      // Builds with fixed slots named each entry's save by its `slot`.
      const id = field(entry, 'id') ?? field(entry, 'slot');
      if (isSaveId(id)) index.set(id, summaryFromIndex(id, entry));
    }
    return index;
  }

  /** Recovers the index from the saves themselves, if it was lost or damaged. */
  private rebuildIndex(): Index {
    const index: Index = new Map();
    for (const id of this.storedIds()) index.set(id, this.summarizeStored(id));
    if (index.size > 0) this.tryWriteIndex(index);
    return index;
  }

  /** Adds saves the index has lost, and drops entries whose save has gone. */
  private reconcile(): void {
    const index = this.readIndex();
    if (index === null) {
      this.rebuildIndex();
      return;
    }
    const stored = new Set(this.storedIds());
    let changed = false;
    for (const id of index.keys()) {
      if (stored.has(id)) continue;
      index.delete(id);
      changed = true;
    }
    for (const id of stored) {
      if (index.has(id)) continue;
      index.set(id, this.summarizeStored(id));
      changed = true;
    }
    if (changed) this.tryWriteIndex(index);
  }

  /** The IDs of every save in storage, found by key. */
  private storedIds(): string[] {
    const ids: string[] = [];
    for (let i = 0; i < this.storage.length; i++) {
      const key = this.storage.key(i);
      if (key === null || !key.startsWith(KEY_PREFIX)) continue;
      const id = key.slice(KEY_PREFIX.length);
      if (isSaveId(id)) ids.push(id);
    }
    return ids;
  }

  private summarizeStored(id: string): SaveSummary {
    let document: unknown = null;
    try {
      document = JSON.parse(this.storage.getItem(saveKey(id)) ?? 'null');
    } catch {
      // Still listed, so the player can see it and delete it.
    }
    return summarize(id, document);
  }

  private dropOldAutosaves(index: Index, keep: string): void {
    const others = [...index.values()].filter(
      (summary) => summary.kind === 'auto' && summary.id !== keep,
    );
    const excess = others.length + 1 - AUTOSAVE_LIMIT;
    if (excess <= 0) return;
    for (const summary of others.sort(compareDropFirst).slice(0, excess)) {
      this.storage.removeItem(saveKey(summary.id));
      index.delete(summary.id);
    }
  }

  private writeIndex(index: Index): void {
    // Each summary records the save it describes. Rebuilt on load if lost.
    this.setItem(INDEX_KEY, JSON.stringify([...index.values()].sort(compareNewestFirst)));
  }

  /** Writes the index when only tidying it, where a refusal changes nothing that matters. */
  private tryWriteIndex(index: Index): void {
    try {
      this.writeIndex(index);
    } catch {
      // The saves are intact; the index is put right the next time it is read.
    }
  }

  private setItem(key: string, value: string): void {
    try {
      this.storage.setItem(key, value);
    } catch (error) {
      throw new SaveStoreError(
        isQuotaError(error)
          ? 'Browser storage is full. Delete a save or export the game to a file.'
          : 'The browser refused to store the save.',
        { cause: error },
      );
    }
  }
}

/** Storage held in memory, for tests and for browsers that block local storage. */
export class MemoryStorage implements KeyValueStorage {
  private readonly items = new Map<string, string>();

  get length(): number {
    return this.items.size;
  }

  key(index: number): string | null {
    return [...this.items.keys()][index] ?? null;
  }

  getItem(key: string): string | null {
    return this.items.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.items.set(key, String(value));
  }

  removeItem(key: string): void {
    this.items.delete(key);
  }
}

/**
 * The browser's local storage, or null if it is unavailable (disabled, or
 * blocked in a private window), checked with a real write.
 */
export function openBrowserStorage(): KeyValueStorage | null {
  try {
    const storage = globalThis.localStorage;
    const probe = saveKey(PROBE_ID);
    storage.setItem(probe, probe);
    storage.removeItem(probe);
    return storage;
  } catch {
    return null;
  }
}
