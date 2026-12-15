import { factions } from '@tactics/content';
import { SAVE_KIND_LABELS, type SaveSummary } from '../saves/saveStore';
import { armiesFor, type Army } from '../session/armies';
import { ruleset } from '../session/game';

const savedAtFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short',
});

/** The armies of a saved game's sides. Saves from before commanders have none. */
export function summaryArmies(summary: SaveSummary): Army[] {
  const commanders = summary.commanders.map((id) =>
    Math.max(
      0,
      ruleset.commanders.findIndex((commander) => commander.id === id),
    ),
  );
  return armiesFor(ruleset, commanders);
}

/** Where a saved game stands, such as `Twin Fords · Day 4 · Tidewatch to move`. */
export function describeProgress(summary: SaveSummary): string {
  const names = summaryArmies(summary).map((army) => army.name);
  const name = (seat: number) => names[seat] ?? factions[seat]?.name ?? `Player ${seat + 1}`;
  const progress =
    summary.winner === null
      ? `${name(summary.activePlayer)} to move`
      : `${name(summary.winner)} won`;
  return `${summary.mapName} · Day ${summary.day} · ${progress}`;
}

export function formatSavedAt(savedAt: string): string {
  const time = Date.parse(savedAt);
  return Number.isNaN(time) ? 'Unknown time' : savedAtFormat.format(time);
}

/** Names a save in a sentence, such as `the autosave from 15 Dec 2026, 16:27`. */
export function describeSave(summary: SaveSummary): string {
  return `the ${SAVE_KIND_LABELS[summary.kind].toLowerCase()} from ${formatSavedAt(summary.savedAt)}`;
}
