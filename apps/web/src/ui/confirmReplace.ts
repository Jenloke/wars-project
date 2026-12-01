import type { SlotId } from '../saves/saveStore';
import { saveStore, session } from '../session/game';

/**
 * Asks before discarding a game in progress that has moves in it: the session's
 * game, or the autosaved one, which is what the main menu would continue after
 * a reload. A finished game, one nobody has moved in yet, or the autosave when
 * it is the save being `loading`, is replaced without asking.
 */
export function confirmReplace(loading?: SlotId): boolean {
  const current = session.actionCount > 0 && session.getState().status.kind === 'playing';
  const autosaved =
    loading !== 'auto' &&
    saveStore
      .list()
      .some((save) => save.slot === 'auto' && save.winner === null && save.actionCount > 0);
  return (
    (!current && !autosaved) ||
    window.confirm('Replace the game in progress? Moves not saved to a slot or file will be lost.')
  );
}
