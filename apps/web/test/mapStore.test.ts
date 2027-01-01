import { twinFords } from '@tactics/content';
import type { MapData } from '@tactics/engine';
import { describe, expect, it } from 'vitest';
import { isPlayerMapId, MapStore, newMapId } from '../src/saves/mapStore';
import { MemoryStorage, SaveStore } from '../src/saves/saveStore';

const named = (id: string, name = id): MapData => ({ ...twinFords, id, name });

describe('the player’s maps', () => {
  it('come back as stored, last saved first', () => {
    const store = new MapStore(new MemoryStorage());
    store.write(named('map-a'), '2026-12-01T10:00:00.000Z');
    store.write(named('map-b'), '2026-12-03T10:00:00.000Z');
    store.write(named('map-c'), '2026-12-02T10:00:00.000Z');
    expect(store.list().map((stored) => stored.id)).toEqual(['map-b', 'map-c', 'map-a']);
    expect(store.read('map-a')?.map).toEqual(named('map-a'));
    store.write(named('map-a', 'Renamed'), '2026-12-04T10:00:00.000Z');
    expect(store.list().map((stored) => stored.map?.name)).toEqual(['Renamed', 'map-b', 'map-c']);
    store.remove('map-b');
    expect(store.list().map((stored) => stored.id)).toEqual(['map-a', 'map-c']);
    expect(store.read('map-b')).toBeNull();
  });

  it('have IDs no shipped map has, and only those are stored', () => {
    expect(isPlayerMapId(newMapId())).toBe(true);
    expect(newMapId()).not.toBe(newMapId());
    expect(isPlayerMapId(twinFords.id)).toBe(false);
    const store = new MapStore(new MemoryStorage());
    expect(() => store.write(twinFords, '')).toThrow(/cannot name/);
  });

  it('are listed even when unreadable, so they can be deleted', () => {
    const storage = new MemoryStorage();
    storage.setItem('tactics.maps.map-bad', '{');
    storage.setItem('tactics.maps.map-odd', JSON.stringify({ savedAt: 'x', map: { tiles: 1 } }));
    const store = new MapStore(storage);
    expect(store.list()).toEqual([
      { id: 'map-odd', savedAt: 'x', map: null },
      { id: 'map-bad', savedAt: '', map: null },
    ]);
    store.remove('map-bad');
    expect(store.list()).toHaveLength(1);
  });

  it('take the ID they are stored under, whatever the text inside says', () => {
    const storage = new MemoryStorage();
    storage.setItem('tactics.maps.map-x', JSON.stringify({ savedAt: '', map: twinFords }));
    expect(new MapStore(storage).read('map-x')?.map?.id).toBe('map-x');
  });

  it('share storage with saves without either listing the other', () => {
    const storage = new MemoryStorage();
    new MapStore(storage).write(named('map-a'), '');
    expect(new SaveStore(storage).list()).toEqual([]);
    expect(new MapStore(storage).list()).toHaveLength(1);
  });

  it('say so in the player’s words when storage is full', () => {
    const storage = new MemoryStorage();
    storage.setItem = () => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    };
    expect(() => new MapStore(storage).write(named('map-a'), '')).toThrow(/storage is full/);
  });
});
