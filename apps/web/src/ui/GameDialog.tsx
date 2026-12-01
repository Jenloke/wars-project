import { readSave } from '@tactics/content';
import type { RestoredGame } from '@tactics/engine';
import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { closeDialog, openNewGameDialog } from '../input/interaction';
import { downloadSave, readSaveFile } from '../saves/saveFiles';
import { SLOT_IDS, SLOT_LABELS, type SlotId, type SlotSummary } from '../saves/saveStore';
import { ruleset, saveStore, savesPersist, session } from '../session/game';
import { confirmReplace } from './confirmReplace';
import { describeProgress, formatSavedAt } from './saveSummary';
import { Icon } from './SpriteSvg';

interface Status {
  readonly tone: 'info' | 'error';
  readonly text: string;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function now(): string {
  return new Date().toISOString();
}

interface GameDialogProps {
  /**
   * `saves` saves, loads and exports the game on screen; `load` only loads a
   * game, from a slot or a file, for the main menu where no game is on screen.
   */
  readonly mode: 'saves' | 'load';
}

/**
 * Save slots, file export and import, and new game. A native modal `<dialog>`, so
 * the browser traps focus, closes it on Escape and makes the map inert behind it.
 */
export function GameDialog({ mode }: GameDialogProps) {
  const saving = mode === 'saves';
  const dialogRef = useRef<HTMLDialogElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [slots, setSlots] = useState<readonly SlotSummary[]>(() => saveStore.list());
  const [status, setStatus] = useState<Status | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog !== null && !dialog.open) dialog.showModal();
  }, []);

  const close = () => dialogRef.current?.close();
  const refresh = () => setSlots(saveStore.list());
  const report = (tone: Status['tone'], text: string) => setStatus({ tone, text });

  /** Puts `game` in play, from a slot or (with no `slot`) a file. */
  const replaceGame = (game: RestoredGame, slot?: SlotId) => {
    if (!confirmReplace(slot)) return;
    session.load(game);
    close();
  };

  const saveTo = (slot: SlotId) => {
    const occupied = slots.some((summary) => summary.slot === slot);
    if (occupied && !window.confirm(`Overwrite ${SLOT_LABELS[slot]}?`)) return;
    try {
      saveStore.write(slot, session.toSave(now()));
      refresh();
      report('info', `Saved to ${SLOT_LABELS[slot]}.`);
    } catch (error) {
      report('error', errorMessage(error));
    }
  };

  const loadFrom = (slot: SlotId) => {
    const text = saveStore.read(slot);
    if (text === null) {
      refresh();
      report('error', `${SLOT_LABELS[slot]} is empty.`);
      return;
    }
    let game: RestoredGame;
    try {
      game = readSave(text, ruleset);
    } catch (error) {
      report('error', `${SLOT_LABELS[slot]} could not be loaded. ${errorMessage(error)}`);
      return;
    }
    replaceGame(game, slot);
  };

  const remove = (slot: SlotId) => {
    if (!window.confirm(`Delete ${SLOT_LABELS[slot]}? This cannot be undone.`)) return;
    saveStore.remove(slot);
    refresh();
    report('info', `Deleted ${SLOT_LABELS[slot]}.`);
  };

  const exportFile = () => {
    try {
      report('info', `Exported ${downloadSave(session.toSave(now()))}.`);
    } catch (error) {
      report('error', errorMessage(error));
    }
  };

  const importFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = ''; // so picking the same file again still fires a change
    if (file === undefined) return;
    let game: RestoredGame;
    try {
      game = readSave(await readSaveFile(file), ruleset);
    } catch (error) {
      report('error', `"${file.name}" could not be loaded. ${errorMessage(error)}`);
      return;
    }
    replaceGame(game);
  };

  return (
    <dialog
      ref={dialogRef}
      className="game-dialog"
      aria-labelledby="game-dialog-title"
      onClose={() => closeDialog(mode)}
    >
      <header className="dialog-header">
        <h2 id="game-dialog-title">{saving ? 'Save and load' : 'Load game'}</h2>
        <button type="button" className="icon-button" onClick={close} aria-label="Close">
          <Icon name="close" mono />
        </button>
      </header>

      {!savesPersist && (
        <p className="dialog-notice">
          This browser is blocking storage, so slots last only until the page closes. Export to a
          file to keep a game.
        </p>
      )}

      <ul className="slot-list">
        {SLOT_IDS.map((slot) => {
          const summary = slots.find((candidate) => candidate.slot === slot);
          const label = SLOT_LABELS[slot];
          return (
            <li key={slot} className="slot">
              <div className="slot-info">
                <span className="slot-name">{label}</span>
                {summary === undefined ? (
                  <span className="muted">Empty</span>
                ) : (
                  <>
                    <span>{describeProgress(summary)}</span>
                    <span className="muted slot-time">{formatSavedAt(summary.savedAt)}</span>
                  </>
                )}
              </div>
              <div className="slot-actions">
                {saving && slot !== 'auto' && (
                  <button
                    type="button"
                    className="with-icon"
                    onClick={() => saveTo(slot)}
                    aria-label={`Save to ${label}`}
                  >
                    <Icon name="save" />
                    Save
                  </button>
                )}
                <button
                  type="button"
                  className="with-icon"
                  onClick={() => loadFrom(slot)}
                  disabled={summary === undefined}
                  aria-label={`Load ${label}`}
                >
                  <Icon name="open" />
                  Load
                </button>
                <button
                  type="button"
                  className="icon-button danger"
                  onClick={() => remove(slot)}
                  disabled={summary === undefined}
                  aria-label={`Delete ${label}`}
                  title="Delete"
                >
                  <Icon name="delete" />
                </button>
              </div>
            </li>
          );
        })}
      </ul>

      <p className="dialog-status" role="status" data-tone={status?.tone}>
        {status?.text}
      </p>

      <footer className="dialog-footer">
        {saving && (
          <button type="button" className="with-icon" onClick={exportFile}>
            <Icon name="export" />
            Export to file
          </button>
        )}
        <button type="button" className="with-icon" onClick={() => fileRef.current?.click()}>
          <Icon name="import" />
          Import file…
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(event) => void importFile(event)}
        />
        {saving && (
          <button type="button" className="primary with-icon" onClick={openNewGameDialog}>
            <Icon name="newGame" mono />
            New game…
          </button>
        )}
      </footer>
    </dialog>
  );
}
