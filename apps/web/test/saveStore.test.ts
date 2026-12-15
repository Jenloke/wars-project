import { readSave, ruleset as rawRuleset, twinFords } from '@tactics/content';
import { compileRuleset, createSave, type SaveData } from '@tactics/engine';
import { describe, expect, it } from 'vitest';
import { newGameRecord } from '../src/session/gameSession';
import {
  AUTOSAVE_LIMIT,
  kindOf,
  latestInProgress,
  MemoryStorage,
  SaveStore,
  SaveStoreError,
  summarize,
  type KeyValueStorage,
  type SaveSummary,
} from '../src/saves/saveStore';

const ruleset = compileRuleset(rawRuleset);
const SAVED_AT = '2026-11-12T09:30:00.000Z';
const INDEX_KEY = 'tactics.saves.index';

function newSave(seed = 1, savedAt = SAVED_AT): SaveData {
  return createSave(ruleset, newGameRecord(ruleset, twinFords, seed), savedAt);
}

function wonSave(savedAt = SAVED_AT): SaveData {
  const save = newSave(1, savedAt);
  return { ...save, state: { ...save.state, status: { kind: 'won', winner: 1, reason: 'hq' } } };
}

/** An ISO time `minutes` after nine on the test day. */
function at(minutes: number): string {
  return new Date(Date.UTC(2026, 10, 12, 9, minutes)).toISOString();
}

/** Counts reads, so tests can check what listing costs. */
class CountingStorage extends MemoryStorage {
  reads: string[] = [];

  override getItem(key: string): string | null {
    this.reads.push(key);
    return super.getItem(key);
  }
}

describe('SaveStore', () => {
  it('creates, lists, reads and removes saves of both kinds', () => {
    const store = new SaveStore(new MemoryStorage());
    expect(store.list()).toEqual([]);

    const saved = store.create('manual', newSave(1, at(0)));
    expect(saved).toEqual({
      id: expect.stringMatching(/^save-/),
      kind: 'manual',
      mapName: 'Twin Fords',
      day: 1,
      activePlayer: 0,
      winner: null,
      commanders: ['', ''],
      actionCount: 0,
      savedAt: at(0),
    });
    const auto = store.create('auto', newSave(2, at(5)));
    expect(auto).toMatchObject({ id: expect.stringMatching(/^auto-/), kind: 'auto' });
    expect(store.list().map((s) => s.id)).toEqual([auto.id, saved.id]);

    const text = store.read(saved.id);
    expect(text).not.toBeNull();
    expect(readSave(text!, ruleset).state).toEqual(newSave().state);

    store.remove(saved.id);
    expect(store.read(saved.id)).toBeNull();
    expect(store.list().map((s) => s.id)).toEqual([auto.id]);
  });

  it('keeps any number of saved games, newest first', () => {
    const store = new SaveStore(new MemoryStorage());
    const ids = Array.from(
      { length: 25 },
      (_unused, i) => store.create('manual', newSave(1, at(i))).id,
    );
    expect(new Set(ids).size).toBe(25);
    expect(store.list().map((s) => s.id)).toEqual(ids.reverse());
  });

  it('writes over a save under the same ID', () => {
    const store = new SaveStore(new MemoryStorage());
    const { id } = store.create('manual', newSave(1, at(0)));
    store.create('manual', newSave(1, at(1)));
    expect(store.write(id, wonSave(at(2)))).toMatchObject({ id, winner: 1, savedAt: at(2) });
    expect(store.list()).toHaveLength(2);
    expect(store.list()[0]).toMatchObject({ id, winner: 1 });
  });

  it('keeps saves across store instances and lists them without reading any save', () => {
    const storage = new CountingStorage();
    const original = new SaveStore(storage);
    original.create('manual', newSave(1, at(0)));
    original.create('auto', wonSave(at(1)));

    storage.reads = [];
    const reopened = new SaveStore(storage);
    expect(reopened.list()).toEqual(original.list());
    expect(reopened.list()[0]).toMatchObject({ kind: 'auto', mapName: 'Twin Fords', winner: 1 });
    expect(new Set(storage.reads)).toEqual(new Set([INDEX_KEY]));
  });

  it('rebuilds a missing or damaged index from the saves, kinds included', () => {
    const storage = new MemoryStorage();
    const store = new SaveStore(storage);
    const auto = store.create('auto', newSave(1, at(1)));
    const saved = store.create('manual', newSave(1, at(0)));

    storage.setItem(INDEX_KEY, '{not json');
    expect(new SaveStore(storage).list()).toEqual(store.list());

    storage.removeItem(INDEX_KEY);
    storage.setItem('tactics.saves.save-garbage', 'garbage');
    const rebuilt = new SaveStore(storage).list();
    expect(rebuilt.map((s) => [s.id, s.kind, s.mapName])).toEqual([
      [auto.id, 'auto', 'Twin Fords'],
      [saved.id, 'manual', 'Twin Fords'],
      ['save-garbage', 'manual', 'Unknown map'],
    ]);
    expect(storage.getItem(INDEX_KEY)).not.toBeNull();
  });

  it('finds saves the index lost, and drops entries whose save has gone', () => {
    const storage = new MemoryStorage();
    const store = new SaveStore(storage);
    const kept = store.create('manual', newSave(1, at(0)));
    const gone = store.create('manual', newSave(1, at(1)));
    storage.setItem('tactics.saves.auto-lost', JSON.stringify(newSave(1, at(2))));
    storage.removeItem(`tactics.saves.${gone.id}`);

    const reopened = new SaveStore(storage);
    expect(reopened.list().map((s) => [s.id, s.kind])).toEqual([
      ['auto-lost', 'auto'],
      [kept.id, 'manual'],
    ]);
    // Other settings sharing the storage are not saves.
    storage.setItem('tactics.theme', 'dark');
    expect(new SaveStore(storage).list()).toHaveLength(2);
  });

  it('drops a save from the list when it vanishes while the store is open', () => {
    const storage = new MemoryStorage();
    const store = new SaveStore(storage);
    const { id } = store.create('manual', newSave());
    storage.removeItem(`tactics.saves.${id}`);
    expect(store.read(id)).toBeNull();
    expect(store.list()).toEqual([]);
  });

  it('reads the saves of builds with fixed slots where they were', () => {
    const storage = new MemoryStorage();
    const auto = newSave(1, at(1));
    const slot2 = wonSave(at(0));
    storage.setItem('tactics.saves.auto', JSON.stringify(auto));
    storage.setItem('tactics.saves.slot2', JSON.stringify(slot2));
    storage.setItem(
      INDEX_KEY,
      JSON.stringify([
        { ...summarize('auto', auto), id: undefined, kind: undefined, slot: 'auto' },
        { ...summarize('slot2', slot2), id: undefined, kind: undefined, slot: 'slot2' },
      ]),
    );

    const store = new SaveStore(storage);
    expect(store.list().map((s) => [s.id, s.kind, s.winner])).toEqual([
      ['auto', 'auto', null],
      ['slot2', 'manual', 1],
    ]);
    expect(JSON.parse(store.read('slot2')!)).toEqual(slot2);
    expect(readSave(store.read('auto')!, ruleset).state).toEqual(auto.state);
    // The old autosave goes on with its game under the same ID.
    store.write('auto', newSave(1, at(2)));
    expect(store.list().map((s) => s.id)).toEqual(['auto', 'slot2']);
  });

  it('lets two pages on one storage keep each other’s saves', () => {
    const storage = new MemoryStorage();
    const first = new SaveStore(storage);
    const second = new SaveStore(storage);
    const a = first.create('auto', newSave(1, at(0)));
    const b = second.create('auto', newSave(2, at(1)));
    expect(first.list().map((s) => s.id)).toEqual([b.id, a.id]);
    second.remove(a.id);
    expect(first.list().map((s) => s.id)).toEqual([b.id]);
  });

  it(`keeps ${AUTOSAVE_LIMIT} autosaves, dropping finished games and then the oldest`, () => {
    const store = new SaveStore(new MemoryStorage());
    const saved = store.create('manual', newSave(1, at(0)));
    const autos = Array.from({ length: AUTOSAVE_LIMIT }, (_unused, i) =>
      store.create('auto', i === 5 ? wonSave(at(10 + i)) : newSave(1, at(10 + i))),
    );
    const ids = () => store.list().map((s) => s.id);
    expect(ids()).toHaveLength(AUTOSAVE_LIMIT + 1);

    // Going on with a game writes over its autosave and drops nothing.
    store.write(autos[0]!.id, newSave(1, at(30)));
    expect(ids()).toHaveLength(AUTOSAVE_LIMIT + 1);

    const next = store.create('auto', newSave(1, at(31)));
    expect(ids()).not.toContain(autos[5]!.id);
    expect(ids()).toContain(next.id);
    expect(store.read(autos[5]!.id)).toBeNull();

    // Then the autosave saved longest ago, now the second: the first was just written.
    store.create('auto', newSave(1, at(32)));
    expect(ids()).not.toContain(autos[1]!.id);
    expect(ids()).toContain(autos[0]!.id);
    expect(ids()).toContain(saved.id);
    expect(store.list().filter((s) => s.kind === 'auto')).toHaveLength(AUTOSAVE_LIMIT);
  });

  it('refuses IDs that cannot name a save', () => {
    const store = new SaveStore(new MemoryStorage());
    expect(() => store.write('index', newSave())).toThrow();
    expect(() => store.write('../escape', newSave())).toThrow();
    expect(store.read('index')).toBeNull();
    expect(store.list()).toEqual([]);
  });

  it('reports a full storage and leaves the previous save in place', () => {
    const storage = new MemoryStorage();
    const store = new SaveStore(storage);
    const { id } = store.create('manual', newSave(1));
    const before = storage.getItem(`tactics.saves.${id}`);

    const full: KeyValueStorage = {
      get length() {
        return storage.length;
      },
      key: (index) => storage.key(index),
      getItem: (key) => storage.getItem(key),
      removeItem: (key) => storage.removeItem(key),
      setItem: () => {
        throw new DOMException('Quota exceeded', 'QuotaExceededError');
      },
    };
    const fullStore = new SaveStore(full);
    expect(() => fullStore.write(id, newSave(2))).toThrow(SaveStoreError);
    expect(() => fullStore.create('manual', newSave(2))).toThrow(/storage is full/);
    expect(storage.getItem(`tactics.saves.${id}`)).toBe(before);
    expect(fullStore.list()).toEqual(store.list());
  });
});

describe('summarize', () => {
  it('describes finished games and tolerates junk', () => {
    expect(summarize('auto-1', wonSave())).toMatchObject({ kind: 'auto', winner: 1 });
    expect(summarize('save-1', null)).toEqual({
      id: 'save-1',
      kind: 'manual',
      mapName: 'Unknown map',
      day: 0,
      activePlayer: 0,
      winner: null,
      commanders: [],
      actionCount: 0,
      savedAt: '',
    });
  });

  it('tells the kind of save from its ID', () => {
    expect(['auto', 'auto-k3x9', 'save-k3x9', 'slot1', 'autumn'].map(kindOf)).toEqual([
      'auto',
      'auto',
      'manual',
      'manual',
      'manual',
    ]);
  });

  it('names the commander of each side, and keeps them through the index', () => {
    const save = newSave();
    const led = {
      ...save,
      setup: { ...save.setup, players: [{ controller: 'local', commander: 'odile' }, 7] },
    };
    expect(summarize('auto', led).commanders).toEqual(['odile', '']);

    const storage = new MemoryStorage();
    new SaveStore(storage).create('manual', {
      ...save,
      setup: {
        ...save.setup,
        players: [{ controller: 'local', commander: 'pip' }, { controller: 'ai' }],
      },
    });
    expect(new SaveStore(storage).list()[0]!.commanders).toEqual(['pip', '']);
  });
});

describe('latestInProgress', () => {
  /** A summary of a game in progress saved at `savedAt`, with any field overridden. */
  function save(id: string, savedAt: string, fields: Partial<SaveSummary> = {}): SaveSummary {
    return { ...summarize(id, newSave()), savedAt, ...fields };
  }

  it('picks the newest save of a game in progress, of either kind', () => {
    const older = save('auto-a', at(0));
    const newer = save('save-b', at(60));
    expect(latestInProgress([older, newer])).toBe(newer);
    expect(latestInProgress([newer, older])).toBe(newer);
  });

  it('passes over finished games and saves too damaged to have a day', () => {
    const playing = save('save-a', at(0));
    const won = save('auto-b', at(120), { winner: 0 });
    const damaged = summarize('save-c', null);
    expect(latestInProgress([won, playing, damaged])).toBe(playing);
    expect(latestInProgress([won, damaged])).toBeUndefined();
    expect(latestInProgress([])).toBeUndefined();
  });

  it('gives a tie to the autosave, and ranks an unreadable time last', () => {
    const auto = save('auto-z', SAVED_AT);
    const manual = save('save-a', SAVED_AT);
    expect(latestInProgress([manual, auto])).toBe(auto);
    expect(latestInProgress([auto, manual])).toBe(auto);
    const timeless = save('auto-y', 'yesterday');
    expect(latestInProgress([timeless, manual])).toBe(manual);
    expect(latestInProgress([timeless])).toBe(timeless);
  });
});
