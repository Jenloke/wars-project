import { autosave, session } from '../session/game';

/**
 * Asks before replacing a game in progress whose latest moves no save holds,
 * because the browser refused its autosave. Any other game is kept in its own
 * autosave, so replacing it loses nothing and nothing is asked.
 */
export function confirmReplace(): boolean {
  autosave.flush();
  return (
    !autosave.unsaved ||
    session.getState().status.kind !== 'playing' ||
    window.confirm(
      'Replace the game in progress? Its latest moves could not be saved and will be lost.',
    )
  );
}
