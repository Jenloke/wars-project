import { useEffect, useRef, useState, type FormEvent } from 'react';
import { changeSettings, MAX_FUNDS, MAX_MAP_NAME, resizeDraft, type Anchor } from '../editor/draft';
import { commitDraft, NEW_MAP, useEditorStore } from '../editor/editorStore';
import { closeDialog } from '../input/interaction';
import { armiesFor } from '../session/armies';
import { ruleset } from '../session/game';
import { FillField, SizeFields } from './mapFields';
import { Icon } from './SpriteSvg';

const ANCHORS: readonly Anchor[] = [0, 0.5, 1];
const ROW_NAMES = ['Top', 'Middle', 'Bottom'];
const COLUMN_NAMES = ['left', 'centre', 'right'];

/**
 * The map's name, author, size and funds. All of it is applied as one change,
 * which can be undone like a brush stroke. A native modal `<dialog>`, like the
 * save dialog.
 */
export function MapSettingsDialog() {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [draft] = useState(() => useEditorStore.getState().draft);
  const [name, setName] = useState(draft.name);
  const [author, setAuthor] = useState(draft.author);
  const [width, setWidth] = useState(String(draft.width));
  const [height, setHeight] = useState(String(draft.height));
  const [anchor, setAnchor] = useState<readonly [Anchor, Anchor]>([0, 0]);
  const [fill, setFill] = useState<string>(NEW_MAP.fill);
  const [funds, setFunds] = useState(() => draft.funds.map(String));
  const [income, setIncome] = useState(String(draft.incomePerProperty));
  const [sides] = useState(() =>
    armiesFor(
      ruleset,
      draft.funds.map(() => 0),
    ),
  );
  const resized = Number(width) !== draft.width || Number(height) !== draft.height;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog !== null && !dialog.open) dialog.showModal();
  }, []);

  const close = () => dialogRef.current?.close();

  const apply = (event: FormEvent) => {
    event.preventDefault();
    const changed = changeSettings(draft, {
      name,
      author,
      funds: funds.map(Number),
      incomePerProperty: Number(income),
    });
    commitDraft(resizeDraft(changed, Number(width), Number(height), anchor[0], anchor[1], fill));
    close();
  };

  const money = { type: 'number', min: 0, max: MAX_FUNDS, step: 100, required: true };
  return (
    <dialog
      ref={dialogRef}
      className="game-dialog"
      aria-labelledby="map-settings-title"
      onClose={() => closeDialog('mapSettings')}
    >
      <header className="dialog-header">
        <h2 id="map-settings-title">Map settings</h2>
        <button type="button" className="icon-button" onClick={close} aria-label="Close">
          <Icon name="close" mono />
        </button>
      </header>

      <form onSubmit={apply}>
        <div className="dialog-body">
          <div className="field-row">
            <label className="field field-wide">
              <span>Name</span>
              <input
                type="text"
                value={name}
                maxLength={MAX_MAP_NAME}
                required
                onChange={(event) => setName(event.currentTarget.value)}
              />
            </label>
            <label className="field field-wide">
              <span>Author</span>
              <input
                type="text"
                value={author}
                maxLength={MAX_MAP_NAME}
                onChange={(event) => setAuthor(event.currentTarget.value)}
              />
            </label>
          </div>

          <div className="field-row">
            <SizeFields width={width} height={height} onWidth={setWidth} onHeight={setHeight} />
            <fieldset className="field anchor" disabled={!resized}>
              <legend>Keep in place</legend>
              <div className="anchor-grid">
                {ANCHORS.map((y, row) =>
                  ANCHORS.map((x, column) => (
                    <input
                      key={`${x}-${y}`}
                      type="radio"
                      name="anchor"
                      aria-label={`${ROW_NAMES[row]} ${COLUMN_NAMES[column]}`}
                      checked={anchor[0] === x && anchor[1] === y}
                      onChange={() => setAnchor([x, y])}
                    />
                  )),
                )}
              </div>
            </fieldset>
            {resized && <FillField label="New tiles are" value={fill} onChange={setFill} />}
          </div>

          <div className="field-row">
            {funds.map((value, player) => (
              <label key={player} className="field field-number">
                <span>{sides[player]!.name} starts with</span>
                <input
                  {...money}
                  value={value}
                  onChange={(event) => {
                    const typed = event.currentTarget.value;
                    setFunds((current) => current.map((old, i) => (i === player ? typed : old)));
                  }}
                />
              </label>
            ))}
            <label className="field field-number">
              <span>Income per property</span>
              <input
                {...money}
                value={income}
                onChange={(event) => setIncome(event.currentTarget.value)}
              />
            </label>
          </div>
        </div>

        <footer className="dialog-footer">
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button type="submit" className="primary with-icon">
            <Icon name="done" mono />
            Apply
          </button>
        </footer>
      </form>
    </dialog>
  );
}
