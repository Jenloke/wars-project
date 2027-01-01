import { readSave } from '@tactics/content';
import type { RestoredGame } from '@tactics/engine';
import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { closeDialog, openNewGameDialog } from '../input/interaction';
import { downloadSave, readTextFile } from '../saves/saveFiles';
import { SAVE_KIND_LABELS, type SaveSummary } from '../saves/saveStore';
import { autosave, playGame, ruleset, saveStore, savesPersist, session } from '../session/game';
import { confirmReplace } from './confirmReplace';
import { describeProgress, describeSave, formatSavedAt } from './saveSummary';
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
   * game, from a save or a file, for the main menu where no game is on screen.
   */
  readonly mode: 'saves' | 'load';
}

/**
 * Every save, newest first, with a new save, file export and import, and new
 * game. A native modal `<dialog>`, so the browser traps focus, closes it on
 * Escape and makes the map inert behind it.
 */
export function GameDialog({ mode }: GameDialogProps) {
  const saving = mode === 'saves';
  const dialogRef = useRef<HTMLDialogElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [saves, setSaves] = useState<readonly SaveSummary[]>(() => saveStore.list());
  const [status, setStatus] = useState<Status | null>(null);
  // Play waits while the dialog is open, so the game's autosave cannot change.
  const thisGame = saving ? autosave.saveId : null;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog !== null && !dialog.open) dialog.showModal();
  }, []);

  const close = () => dialogRef.current?.close();
  const refresh = () => setSaves(saveStore.list());
  const report = (tone: Status['tone'], text: string) => setStatus({ tone, text });

  /** Puts `game` in play, from a save or (with no `from`) a file. */
  const replaceGame = (game: RestoredGame, from?: SaveSummary) => {
    if (!confirmReplace()) return;
    playGame(game, from);
    close();
  };

  const saveNew = () => {
    try {
      saveStore.create('manual', session.toSave(now()));
      refresh();
      report('info', 'Saved the game as a new save.');
    } catch (error) {
      report('error', errorMessage(error));
    }
  };

  const saveOver = (summary: SaveSummary) => {
    const name = describeSave(summary);
    if (!window.confirm(`Save over ${name}?`)) return;
    try {
      saveStore.write(summary.id, session.toSave(now()));
      refresh();
      report('info', `Saved over ${name}.`);
    } catch (error) {
      report('error', errorMessage(error));
    }
  };

  const loadFrom = (summary: SaveSummary) => {
    const name = describeSave(summary);
    const text = saveStore.read(summary.id);
    if (text === null) {
      refresh();
      report('error', `Could not find ${name}.`);
      return;
    }
    let game: RestoredGame;
    try {
      game = readSave(text, ruleset);
    } catch (error) {
      report('error', `Could not load ${name}. ${errorMessage(error)}`);
      return;
    }
    replaceGame(game, summary);
  };

  const remove = (summary: SaveSummary) => {
    const name = describeSave(summary);
    if (!window.confirm(`Delete ${name}? This cannot be undone.`)) return;
    saveStore.remove(summary.id);
    refresh();
    report('info', `Deleted ${name}.`);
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
      game = readSave(await readTextFile(file, 'a save'), ruleset);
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
          This browser is blocking storage, so saves last only until the page closes. Export to a
          file to keep a game.
        </p>
      )}

      {saving && (
        <div className="slot slot-new">
          <div className="slot-info">
            <span className="slot-name">New save</span>
            <span className="muted">Keeps the game as it stands, beside your other saves</span>
          </div>
          <div className="slot-actions">
            <button
              type="button"
              className="with-icon"
              onClick={saveNew}
              aria-label="Save as a new save"
            >
              <Icon name="save" />
              Save
            </button>
          </div>
        </div>
      )}

      {saves.length === 0 ? (
        <p className="slot-empty muted">No saves yet.</p>
      ) : (
        <ul className="slot-list" aria-label="Saves">
          {saves.map((summary) => {
            const name = describeSave(summary);
            return (
              <li key={summary.id} className="slot">
                <div className="slot-info">
                  <span className="slot-name">
                    {SAVE_KIND_LABELS[summary.kind]}
                    {summary.id === thisGame && <span className="slot-tag">This game</span>}
                  </span>
                  <span>{describeProgress(summary)}</span>
                  <span className="muted slot-time">{formatSavedAt(summary.savedAt)}</span>
                </div>
                <div className="slot-actions">
                  {saving && summary.kind === 'manual' && (
                    <button
                      type="button"
                      className="with-icon"
                      onClick={() => saveOver(summary)}
                      aria-label={`Save over ${name}`}
                    >
                      <Icon name="save" />
                      Save
                    </button>
                  )}
                  <button
                    type="button"
                    className="with-icon"
                    onClick={() => loadFrom(summary)}
                    aria-label={`Load ${name}`}
                  >
                    <Icon name="open" />
                    Load
                  </button>
                  <button
                    type="button"
                    className="icon-button danger"
                    onClick={() => remove(summary)}
                    aria-label={`Delete ${name}`}
                    title="Delete"
                  >
                    <Icon name="delete" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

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
