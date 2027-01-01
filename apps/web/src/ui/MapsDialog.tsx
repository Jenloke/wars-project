import { mapToAscii, maps, ruleset as rawRuleset, validateMap } from '@tactics/content';
import type { MapData } from '@tactics/engine';
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { draftToMap, mapToDraft, MAX_MAP_NAME, newDraft } from '../editor/draft';
import { deleteMap, flushMap, NEW_MAP, openDraft, useEditorStore } from '../editor/editorStore';
import { mapFileName, parseMapFile } from '../editor/mapFiles';
import { closeDialog } from '../input/interaction';
import { isPlayerMapId, newMapId, type StoredMap } from '../saves/mapStore';
import { downloadText, readTextFile } from '../saves/saveFiles';
import { mapStore, ruleset, savesPersist } from '../session/game';
import { FillField, SizeFields } from './mapFields';
import { formatSavedAt } from './saveSummary';
import { Icon } from './SpriteSvg';

interface Status {
  readonly tone: 'info' | 'error';
  readonly text: string;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Asks before leaving a map whose latest changes the browser refused to save. */
function canLeaveMap(): boolean {
  return (
    flushMap() ||
    window.confirm('Leave this map? Its latest changes could not be saved and will be lost.')
  );
}

function sizeOf(map: MapData): string {
  return `${map.width} × ${map.height}`;
}

/**
 * Every map the editor can open: start a new one, go back to one of the
 * player's, or take a copy of a shipped one; and the files maps are exported to
 * and imported from. A native modal `<dialog>`, like the save dialog.
 */
export function MapsDialog() {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const draft = useEditorStore((editor) => editor.draft);
  const [stored, setStored] = useState<readonly StoredMap[]>(() => mapStore.list());
  const [status, setStatus] = useState<Status | null>(null);
  const [name, setName] = useState('');
  const [width, setWidth] = useState(String(NEW_MAP.width));
  const [height, setHeight] = useState(String(NEW_MAP.height));
  const [fill, setFill] = useState<string>(NEW_MAP.fill);
  const shipped = maps.list().filter((map) => !isPlayerMapId(map.id));

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog !== null && !dialog.open) dialog.showModal();
  }, []);

  const close = () => dialogRef.current?.close();
  const report = (tone: Status['tone'], text: string) => setStatus({ tone, text });

  const create = (event: FormEvent) => {
    event.preventDefault();
    if (!canLeaveMap()) return;
    const title = name.trim() === '' ? NEW_MAP.name : name.trim();
    const size = { width: Number(width), height: Number(height) };
    openDraft(newDraft({ id: newMapId(), name: title, ...size, fill }), true);
    close();
  };

  const open = (map: MapData) => {
    if (!canLeaveMap()) return;
    try {
      openDraft(mapToDraft(map, rawRuleset));
      close();
    } catch (error) {
      report('error', `Could not open ${map.name}. ${errorMessage(error)}`);
    }
  };

  const openCopy = (map: MapData) => {
    if (!canLeaveMap()) return;
    const copy = mapToDraft(map, rawRuleset, newMapId());
    openDraft({ ...copy, name: `${map.name} copy`, author: '' }, true);
    close();
  };

  const remove = ({ id, map }: StoredMap) => {
    const title = map?.name ?? 'the unreadable map';
    if (!window.confirm(`Delete ${title}? This cannot be undone.`)) return;
    deleteMap(id);
    setStored(mapStore.list());
    report('info', `Deleted ${title}.`);
  };

  const exportJson = () => {
    const file = mapFileName(draft.name, 'json');
    downloadText(file, JSON.stringify(draftToMap(draft, ruleset)), 'application/json');
    report('info', `Exported ${file}.`);
  };

  const exportText = () => {
    try {
      const file = mapFileName(draft.name, 'text');
      downloadText(file, mapToAscii(draftToMap(draft, ruleset)), 'text/plain');
      const hasUnits = draft.units.some((unit) => unit !== null);
      const left = hasUnits ? 'units, name and funds' : 'name and funds';
      report('info', `Exported ${file}. A text map holds terrain and buildings, not its ${left}.`);
    } catch (error) {
      report('error', `${errorMessage(error)}. Export it as JSON instead.`);
    }
  };

  const importFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = ''; // so picking the same file again still fires a change
    if (file === undefined) return;
    try {
      const map = parseMapFile(await readTextFile(file, 'a map'), file.name);
      const imported = mapToDraft(map, rawRuleset, newMapId());
      if (!canLeaveMap()) return;
      openDraft(imported, true);
      close();
    } catch (error) {
      report('error', `"${file.name}" could not be imported. ${errorMessage(error)}`);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="game-dialog maps-dialog"
      aria-labelledby="maps-dialog-title"
      onClose={() => closeDialog('maps')}
    >
      <header className="dialog-header">
        <h2 id="maps-dialog-title">Maps</h2>
        <button type="button" className="icon-button" onClick={close} aria-label="Close">
          <Icon name="close" mono />
        </button>
      </header>

      {!savesPersist && (
        <p className="dialog-notice">
          This browser is blocking storage, so maps last only until the page closes. Export to a
          file to keep one.
        </p>
      )}

      <form className="slot slot-new map-new" onSubmit={create}>
        <label className="field map-new-name">
          <span>New map</span>
          <input
            type="text"
            value={name}
            maxLength={MAX_MAP_NAME}
            placeholder={NEW_MAP.name}
            onChange={(event) => setName(event.currentTarget.value)}
          />
        </label>
        <SizeFields width={width} height={height} onWidth={setWidth} onHeight={setHeight} />
        <FillField label="Filled with" value={fill} onChange={setFill} />
        <button type="submit" className="with-icon">
          <Icon name="newGame" />
          Create
        </button>
      </form>

      <ul className="slot-list" aria-label="Maps">
        {stored.map((entry) => {
          const { id, map, savedAt } = entry;
          const title = map?.name ?? 'Unreadable map';
          return (
            <li key={id} className="slot">
              <div className="slot-info">
                <span className="slot-name">
                  {title}
                  {id === draft.id && <span className="slot-tag">Open now</span>}
                </span>
                <span>
                  {map === null
                    ? 'This build cannot read it'
                    : `${sizeOf(map)}${validateMap(map, rawRuleset).length === 0 ? '' : ' · not playable yet'}`}
                </span>
                <span className="muted slot-time">{formatSavedAt(savedAt)}</span>
              </div>
              <div className="slot-actions">
                {map !== null && id !== draft.id && (
                  <button
                    type="button"
                    className="with-icon"
                    onClick={() => open(map)}
                    aria-label={`Open ${title}`}
                  >
                    <Icon name="open" />
                    Open
                  </button>
                )}
                <button
                  type="button"
                  className="icon-button danger"
                  onClick={() => remove(entry)}
                  aria-label={`Delete ${title}`}
                  title="Delete"
                >
                  <Icon name="delete" />
                </button>
              </div>
            </li>
          );
        })}
        {shipped.map((map) => (
          <li key={map.id} className="slot">
            <div className="slot-info">
              <span className="slot-name">{map.name}</span>
              <span className="muted">{sizeOf(map)} · comes with the game</span>
            </div>
            <div className="slot-actions">
              <button
                type="button"
                className="with-icon"
                onClick={() => openCopy(map)}
                aria-label={`Edit a copy of ${map.name}`}
              >
                <Icon name="edit" />
                Edit a copy
              </button>
            </div>
          </li>
        ))}
      </ul>

      <p className="dialog-status" role="status" data-tone={status?.tone}>
        {status?.text}
      </p>

      <footer className="dialog-footer">
        <button type="button" className="with-icon" onClick={exportJson}>
          <Icon name="export" />
          Export JSON
        </button>
        <button type="button" className="with-icon" onClick={exportText}>
          <Icon name="export" />
          Export text
        </button>
        <button type="button" className="with-icon" onClick={() => fileRef.current?.click()}>
          <Icon name="import" />
          Import file…
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".json,.txt,application/json,text/plain"
          hidden
          onChange={(event) => void importFile(event)}
        />
      </footer>
    </dialog>
  );
}
