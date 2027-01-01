import { maps } from '@tactics/content';
import { NO_TILE } from '@tactics/engine';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { draftToMap, newDraft, type MapDraft } from '../src/editor/draft';
import {
  commitDraft,
  deleteMap,
  endStroke,
  flushMap,
  lookAt,
  openDraft,
  pickAt,
  redo,
  setBrush,
  setOwner,
  stepEditorCursor,
  strokeTo,
  undo,
  useEditorStore,
} from '../src/editor/editorStore';
import {
  autosave,
  mapStore,
  ruleset,
  saveStore,
  session,
  startPlaytest,
  syncPlayerMaps,
} from '../src/session/game';
import { useUiStore } from '../src/store/uiStore';

// The session's autosave listens to the page as it is imported; these stand in
// for the page in Node, hoisted above the imports.
vi.hoisted(() => {
  const page = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  Object.assign(globalThis, { window: new EventTarget(), document: page });
});

const get = useEditorStore.getState;
let serial = 0;

function open(keep = false): MapDraft {
  const id = `map-t${++serial}`;
  openDraft(newDraft({ id, name: id, width: 10, height: 8, fill: 'plains' }), keep);
  return get().draft;
}

/** Draws a stroke through `tiles` with the brush in hand. */
function stroke(...tiles: number[]): void {
  for (const tile of tiles) strokeTo(tile);
  endStroke();
}

beforeEach(() => {
  vi.useFakeTimers();
  for (const { id } of mapStore.list()) mapStore.remove(id);
  open();
  setBrush({ kind: 'terrain', terrain: 'forest' });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('strokes and undo', () => {
  it('make a whole drag one step, with no gaps in it', () => {
    const before = get().draft;
    stroke(0, 4, 34);
    const after = get().draft;
    expect(after.tiles.slice(0, 5)).toEqual(new Array(5).fill('forest'));
    expect([after.tiles[14], after.tiles[24], after.tiles[34]]).toEqual(
      new Array(3).fill('forest'),
    );
    expect(get().past).toHaveLength(1);
    undo();
    expect(get().draft).toBe(before);
    redo();
    expect(get().draft).toBe(after);
  });

  it('do not join up across a stretch off the map', () => {
    stroke(0, NO_TILE, 9);
    expect(
      get()
        .draft.tiles.slice(0, 10)
        .filter((id) => id === 'forest'),
    ).toHaveLength(2);
  });

  it('leave no step when nothing changed, and drop what was undone after a new one', () => {
    stroke(5);
    stroke(5);
    expect(get().past).toHaveLength(1);
    undo();
    expect(get().future).toHaveLength(1);
    stroke(6);
    expect(get().future).toHaveLength(0);
    redo();
    expect(get().draft.tiles[5]).toBe('plains');
  });

  it('keep the cursor on a map made smaller by undo', () => {
    commitDraft({
      ...newDraft({ id: 'map-big', name: 'Big', width: 20, height: 20, fill: 'sea' }),
    });
    lookAt(399);
    undo();
    expect(get().cursor).toBeLessThan(get().draft.tiles.length);
  });
});

describe('brushes and sides', () => {
  it('say why a unit cannot be placed, until the cursor moves', () => {
    setBrush({ kind: 'terrain', terrain: 'sea' });
    stroke(3);
    setBrush({ kind: 'unit', unit: 'tank' });
    stroke(3);
    expect(get().notice).toBe('Tank cannot stand on sea');
    expect(get().past).toHaveLength(1);
    lookAt(4);
    expect(get().notice).toBeNull();
  });

  it('never leave units or an HQ without a side', () => {
    setOwner(null);
    expect(get().owner).toBeNull();
    setBrush({ kind: 'unit', unit: 'mech' });
    expect(get().owner).toBe(0);
    setOwner(null);
    expect(get().owner).toBe(0);
    setBrush({ kind: 'terrain', terrain: 'city' });
    setOwner(null);
    setBrush({ kind: 'terrain', terrain: 'hq' });
    expect(get().owner).toBe(0);
  });

  it('pick up a building with its owner, and plain ground without changing the side', () => {
    setBrush({ kind: 'terrain', terrain: 'port' });
    setOwner(1);
    stroke(7);
    setOwner(0);
    pickAt(7);
    expect([get().brush, get().owner]).toEqual([{ kind: 'terrain', terrain: 'port' }, 1]);
    pickAt(20);
    expect([get().brush, get().owner]).toEqual([{ kind: 'terrain', terrain: 'plains' }, 1]);
  });

  it('go back to the first side when the next map has no such side', () => {
    const two = get().draft;
    openDraft({ ...two, id: 'map-four', funds: [0, 0, 0, 0] });
    setBrush({ kind: 'unit', unit: 'tank' });
    setOwner(3);
    open();
    expect(get().owner).toBe(0);
    stroke(5);
    expect(get().draft.units[5]?.owner).toBe(0);
    setBrush({ kind: 'terrain', terrain: 'city' });
    setOwner(null);
    open();
    expect(get().owner).toBeNull();
  });

  it('keep the keyboard cursor on the map', () => {
    lookAt(0);
    stepEditorCursor(-1, -1);
    expect(get().cursor).toBe(0);
    stepEditorCursor(1, 1);
    expect(get().cursor).toBe(11);
  });
});

describe('saving', () => {
  it('waits for a pause after a change, and leaves an untouched map unsaved', () => {
    vi.advanceTimersByTime(5000);
    expect(mapStore.list()).toEqual([]);
    stroke(1);
    vi.advanceTimersByTime(300);
    stroke(2);
    vi.advanceTimersByTime(300);
    expect(mapStore.list()).toEqual([]);
    vi.advanceTimersByTime(200);
    expect(mapStore.list().map((stored) => stored.id)).toEqual([get().draft.id]);
    expect(mapStore.read(get().draft.id)?.map?.tiles[2]).toBe('forest');
  });

  it('writes the map being left when another is opened, and a copy at once', () => {
    const first = get().draft.id;
    stroke(1);
    const copy = open(true).id;
    expect(mapStore.read(first)?.map?.tiles[1]).toBe('forest');
    expect(mapStore.read(copy)).not.toBeNull();
    expect(get().past).toEqual([]);
  });

  it('keeps a change the browser refused, says so, and tries again', () => {
    const write = vi.spyOn(mapStore, 'write').mockImplementation(() => {
      throw new Error('Full.');
    });
    stroke(1);
    expect(flushMap()).toBe(false);
    expect(get().saveError).toBe('Full.');
    write.mockRestore();
    expect(flushMap()).toBe(true);
    expect(get().saveError).toBeNull();
  });

  it('deletes the map being edited for good, leaving a blank one', () => {
    stroke(1);
    flushMap();
    const { id } = get().draft;
    stroke(2); // not written yet
    deleteMap(id);
    vi.advanceTimersByTime(5000);
    expect(mapStore.list()).toEqual([]);
    expect(get().draft.id).not.toBe(id);
  });
});

describe('playing the player’s maps', () => {
  const finish = () => {
    setBrush({ kind: 'terrain', terrain: 'hq' });
    setOwner(0);
    stroke(0);
    setOwner(1);
    stroke(79);
    flushMap();
  };

  it('offers only the playable ones for a new game, as they are now', () => {
    const { id } = get().draft;
    stroke(1);
    flushMap();
    syncPlayerMaps();
    expect(maps.has(id)).toBe(false);
    finish();
    syncPlayerMaps();
    expect(maps.get(id).tiles[0]).toBe('hq');
    deleteMap(id);
    syncPlayerMaps();
    expect(maps.has(id)).toBe(false);
    expect(maps.list().map((map) => map.id)).toEqual(['twinFords', 'ternReach']);
  });

  it('starts a playtest that is not autosaved', async () => {
    finish();
    startPlaytest(draftToMap(get().draft, ruleset), ['local', 'local'], [], []);
    expect(useUiStore.getState()).toMatchObject({ screen: 'game', playtest: true });
    expect(session.map.id).toBe(get().draft.id);
    expect(session.submit({ type: 'EndTurn' })).toBe(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(session.actionCount).toBe(1);
    expect([autosave.unsaved, saveStore.list()]).toEqual([false, []]);
  });
});
