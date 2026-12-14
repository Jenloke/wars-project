import { autosave, defaultCommanders, ruleset, session } from './game';
import { newGameRecord } from './gameSession';
import { DEV_MAPS } from './showcase';

/**
 * Opens the developer map that `?devmap=<id>` names, if any, with both sides
 * played on this device so every unit can be moved and inspected. The autosave
 * is stopped first, so a developer map never replaces a real game's autosave;
 * reload without the parameter to play normally.
 */
export function openDevMapFromUrl(search: string): void {
  const id = new URLSearchParams(search).get('devmap');
  if (id === null) return;
  const map = DEV_MAPS[id];
  if (map === undefined) {
    console.warn(`Unknown dev map "${id}". Known: ${Object.keys(DEV_MAPS).join(', ')}`);
    return;
  }
  autosave.stop();
  session.load(
    newGameRecord(ruleset, map, 1, ['local', 'local'], defaultCommanders(map.players.length)),
  );
}
