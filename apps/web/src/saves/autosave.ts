import type { GameSession } from '../session/gameSession';
import type { SaveStore } from './saveStore';

/** Quiet time after the last action before the autosave is written. */
const AUTOSAVE_DELAY_MS = 400;

export interface Autosave {
  /** The autosave the game on screen writes to, or null until its first move. */
  readonly saveId: string | null;
  /**
   * True while the game has moves no save holds: waiting to be written, or
   * refused by the browser (they are tried again at the next write).
   */
  readonly unsaved: boolean;
  /** Writes the game's unsaved moves now. Does nothing if there are none. */
  flush(): void;
  /**
   * Writes the game on screen, then follows the next one: into the autosave
   * `saveId`, or with null into a new autosave made at its first move. Call it
   * before the session loads that game. A game not to be `kept`, such as a
   * playtest of a map being edited, is never written.
   */
  follow(saveId: string | null, kept?: boolean): void;
  stop(): void;
}

/**
 * Keeps each game in an autosave of its own, so starting or loading another
 * never overwrites it. Only moves are written, never loads: a game loaded and
 * left alone already has a save. Writes are debounced, so a burst of actions
 * costs one serialization, and flushed when the page is hidden or closed, so a
 * refresh or closed tab never loses a move.
 */
export function startAutosave(
  session: GameSession,
  store: SaveStore,
  delayMs: number = AUTOSAVE_DELAY_MS,
): Autosave {
  let saveId: string | null = null;
  let unsaved = false;
  let keeping = true;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const flush = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    if (!unsaved) return;
    try {
      const save = session.toSave(new Date().toISOString());
      saveId = (saveId === null ? store.create('auto', save) : store.write(saveId, save)).id;
      unsaved = false;
    } catch (error) {
      // Play goes on; the save dialog reports storage problems when used, and
      // replacing the game asks first while its moves are unsaved.
      console.warn('Autosave failed', error);
    }
  };
  const schedule = () => {
    if (!keeping) return;
    unsaved = true;
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(flush, delayMs);
  };
  const onVisibilityChange = () => {
    if (document.visibilityState === 'hidden') flush();
  };

  const unsubscribe = session.onEvents(schedule);
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', onVisibilityChange);

  return {
    get saveId() {
      return saveId;
    },
    get unsaved() {
      return unsaved;
    },
    flush,
    follow(next, kept = true) {
      flush();
      saveId = next;
      keeping = kept;
      unsaved = false;
    },
    stop() {
      flush();
      unsubscribe();
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    },
  };
}
