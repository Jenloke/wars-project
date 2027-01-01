import { readSave, ruleset as rawRuleset, twinFords } from '@tactics/content';
import { compileRuleset } from '@tactics/engine';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startAutosave, type Autosave } from '../src/saves/autosave';
import { MemoryStorage, SaveStore, type KeyValueStorage } from '../src/saves/saveStore';
import { GameSession, newGameRecord } from '../src/session/gameSession';
import { LocalController } from '../src/session/localController';

const ruleset = compileRuleset(rawRuleset);
const DELAY_MS = 400;

/** A fresh game with both sides played on this device, so tests give every order. */
function newGame(seed = 1) {
  return newGameRecord(ruleset, twinFords, seed, ['local', 'local']);
}

/** Ends the active player's turn and lets the session apply it. */
async function endTurn(session: GameSession): Promise<void> {
  expect(session.submit({ type: 'EndTurn' })).toBe(true);
  await vi.advanceTimersByTimeAsync(0);
}

/** Storage that refuses writes while `refusing` is set, as a full one does. */
class RefusingStorage extends MemoryStorage {
  refusing = false;

  override setItem(key: string, value: string): void {
    if (this.refusing) throw new DOMException('Quota exceeded', 'QuotaExceededError');
    super.setItem(key, value);
  }
}

interface Fixture {
  readonly session: GameSession;
  readonly store: SaveStore;
  readonly autosave: Autosave;
}

const running: Autosave[] = [];

function start(storage: KeyValueStorage = new MemoryStorage()): Fixture {
  const session = new GameSession(ruleset, newGame(), () => new LocalController());
  const store = new SaveStore(storage);
  const autosave = startAutosave(session, store, DELAY_MS);
  running.push(autosave);
  return { session, store, autosave };
}

const autosaves = (store: SaveStore) => store.list().filter((save) => save.kind === 'auto');

beforeEach(() => {
  vi.useFakeTimers();
  // The autosave listens to the page; these stand in for it in Node.
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
});

afterEach(() => {
  for (const autosave of running.splice(0)) autosave.stop();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('autosave', () => {
  it('writes nothing for a game until a move, then keeps it in one autosave', async () => {
    const { session, store, autosave } = start();
    autosave.follow(null);
    session.load(newGame(2));
    await vi.advanceTimersByTimeAsync(DELAY_MS * 2);
    expect(store.list()).toEqual([]);
    expect(autosave.saveId).toBeNull();

    await endTurn(session);
    expect(autosave.unsaved).toBe(true);
    expect(store.list()).toEqual([]);
    await vi.advanceTimersByTimeAsync(DELAY_MS);
    expect(autosaves(store)).toEqual([
      expect.objectContaining({ id: autosave.saveId, actionCount: 1 }),
    ]);
    expect(autosave.unsaved).toBe(false);

    await endTurn(session);
    await vi.advanceTimersByTimeAsync(DELAY_MS);
    expect(autosaves(store)).toEqual([
      expect.objectContaining({ id: autosave.saveId, actionCount: 2 }),
    ]);
  });

  it('never writes a game that is not to be kept, and writes the next one again', async () => {
    const { session, store, autosave } = start();
    autosave.follow(null, false);
    session.load(newGame(2));
    await endTurn(session);
    await vi.advanceTimersByTimeAsync(DELAY_MS * 2);
    autosave.flush();
    expect([store.list(), autosave.unsaved, autosave.saveId]).toEqual([[], false, null]);

    autosave.follow(null);
    session.load(newGame(3));
    await endTurn(session);
    autosave.flush();
    expect(autosaves(store)).toHaveLength(1);
  });

  it('gives each game its own autosave, and goes on with the one a game was loaded from', async () => {
    const { session, store, autosave } = start();
    await endTurn(session);
    autosave.flush();
    const first = autosave.saveId!;

    // A new game leaves the first game's autosave as it was.
    autosave.follow(null);
    session.load(newGame(2));
    await endTurn(session);
    autosave.flush();
    const second = autosave.saveId!;
    expect(second).not.toBe(first);
    const counts = () => new Map(autosaves(store).map((save) => [save.id, save.actionCount]));
    expect(counts()).toEqual(
      new Map([
        [first, 1],
        [second, 1],
      ]),
    );

    // Loading the first game's autosave goes on writing to it.
    autosave.follow(first);
    session.load(readSave(store.read(first)!, ruleset));
    await endTurn(session);
    autosave.flush();
    expect(counts()).toEqual(
      new Map([
        [first, 2],
        [second, 1],
      ]),
    );

    // A game loaded from a saved game gets an autosave of its own, so the saved
    // game and every autosave stay as they were.
    const saved = store.create('manual', session.toSave(new Date().toISOString()));
    autosave.follow(null);
    session.load(readSave(store.read(saved.id)!, ruleset));
    await endTurn(session);
    autosave.flush();
    expect(autosave.saveId).not.toBe(first);
    expect(counts()).toEqual(
      new Map([
        [first, 2],
        [second, 1],
        [autosave.saveId!, 3],
      ]),
    );
    expect(store.list().find((save) => save.id === saved.id)?.actionCount).toBe(2);
  });

  it('writes waiting moves when the page is hidden or closed, and before following a game', async () => {
    const { session, store, autosave } = start();
    const actionCount = () => autosaves(store)[0]?.actionCount;

    await endTurn(session);
    Object.assign(document, { visibilityState: 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(actionCount()).toBe(1);

    await endTurn(session);
    window.dispatchEvent(new Event('pagehide'));
    expect(actionCount()).toBe(2);

    await endTurn(session);
    autosave.follow(null);
    expect(actionCount()).toBe(3);
    expect(autosave.saveId).toBeNull();
  });

  it('keeps moves the browser refused as unsaved, and writes them at the next chance', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const storage = new RefusingStorage();
    const { session, store, autosave } = start(storage);

    storage.refusing = true;
    await endTurn(session);
    await vi.advanceTimersByTimeAsync(DELAY_MS);
    expect(autosave.unsaved).toBe(true);
    expect(store.list()).toEqual([]);
    expect(console.warn).toHaveBeenCalledWith('Autosave failed', expect.anything());

    storage.refusing = false;
    autosave.flush();
    expect(autosave.unsaved).toBe(false);
    expect(autosaves(store)).toEqual([expect.objectContaining({ actionCount: 1 })]);
  });

  it('writes nothing more once stopped', async () => {
    const { session, store, autosave } = start();
    await endTurn(session);
    autosave.stop();
    expect(autosaves(store)[0]?.actionCount).toBe(1);

    await endTurn(session);
    await vi.advanceTimersByTimeAsync(DELAY_MS);
    window.dispatchEvent(new Event('pagehide'));
    expect(autosaves(store)[0]?.actionCount).toBe(1);
  });
});
