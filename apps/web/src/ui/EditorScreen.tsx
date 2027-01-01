import { ruleset as rawRuleset } from '@tactics/content';
import type { TeamRamp } from '@tactics/sprites';
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { draftProblems, type Brush, type DraftProblem, type MapDraft } from '../editor/draft';
import {
  endStroke,
  flushMap,
  lookAt,
  nameOfTerrain,
  nameOfUnit,
  needsSide,
  pickAt,
  redo,
  saveMapOnHide,
  setBrush,
  setOwner,
  stepEditorCursor,
  strokeTo,
  undo,
  useEditorStore,
  zoomEditor,
} from '../editor/editorStore';
import { openMapsDialog, openMapSettings, openPlaytestDialog } from '../input/interaction';
import { MAX_ZOOM, MIN_ZOOM } from '../render/camera';
import { armiesFor, type Army } from '../session/armies';
import { ruleset } from '../session/game';
import { useUiStore } from '../store/uiStore';
import { armyStyle } from './armyStyle';
import { EditorCanvas } from './EditorCanvas';
import { STEPS } from './hooks';
import { sidePanelInsets } from './hudLayout';
import type { IconName } from './icons';
import { terrainArt, unitArt } from './spriteArt';
import { Icon, SpriteStack, SpriteSvg } from './SpriteSvg';
import { ThemeButton } from './ThemeButton';

/** Each side as it is drawn in the editor: in its seat's colours, led by nobody yet. */
function useSides(count: number): readonly Army[] {
  return useMemo(() => armiesFor(ruleset, new Array<number>(count).fill(0)), [count]);
}

function leaveEditor(): void {
  endStroke();
  if (
    !flushMap() &&
    !window.confirm('Leave the editor? The latest changes to the map could not be saved.')
  ) {
    return;
  }
  useUiStore.setState({ screen: 'title' });
}

function openMaps(): void {
  endStroke();
  flushMap(); // so the list shows the map as it now is
  openMapsDialog();
}

/** True while typing in a form field, which keeps its own keys. */
function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLSelectElement ||
    target instanceof HTMLTextAreaElement
  );
}

/** Keyboard controls of the editor, matching the game's where both have them. */
function useEditorKeys(): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (useUiStore.getState().dialogOpen || isTyping(event.target)) return;
      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
      if ((event.ctrlKey || event.metaKey) && !event.altKey && (key === 'z' || key === 'y')) {
        event.preventDefault();
        if (key === 'y' || event.shiftKey) redo();
        else undo();
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const { cursor } = useEditorStore.getState();
      const step = STEPS[key];
      if (step !== undefined) {
        event.preventDefault();
        stepEditorCursor(step[0], step[1]);
      } else if (key === 'Enter' || key === ' ') {
        // A focused button handles Enter and Space itself.
        if (event.target instanceof HTMLButtonElement) return;
        event.preventDefault();
        strokeTo(cursor);
        endStroke();
      } else if (key === 'p') {
        pickAt(cursor);
      } else if (key === '+' || key === '=') {
        zoomEditor(1);
      } else if (key === '-') {
        zoomEditor(-1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}

/** Reports the edges of the map that the editor's panels cover, as they change size. */
function useEditorInsets(
  bar: RefObject<HTMLElement | null>,
  side: RefObject<HTMLElement | null>,
): void {
  useLayoutEffect(() => {
    const top = bar.current;
    const panel = side.current;
    const board = panel?.parentElement ?? null;
    if (top === null || panel === null || board === null) return;
    const report = () => {
      const next = sidePanelInsets(
        { width: panel.offsetWidth, height: panel.offsetHeight },
        { width: board.clientWidth, height: board.clientHeight },
        Math.ceil(top.offsetHeight),
      );
      const { insets } = useEditorStore.getState();
      if (
        next.top !== insets.top ||
        next.left !== insets.left ||
        next.bottom !== insets.bottom ||
        next.right !== insets.right
      ) {
        useEditorStore.setState({ insets: next });
      }
    };
    const observer = new ResizeObserver(report);
    observer.observe(top);
    observer.observe(panel);
    observer.observe(board);
    report();
    return () => observer.disconnect();
  }, [bar, side]);
}

interface ToolProps {
  readonly icon: IconName;
  readonly label: string;
  /** Key that does the same, shown in the tooltip. */
  readonly keys?: string;
  readonly disabled?: boolean;
  readonly onClick: () => void;
}

function Tool({ icon, label, keys, disabled, onClick }: ToolProps) {
  return (
    <button
      type="button"
      className="tool"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={keys === undefined ? label : `${label} (${keys})`}
    >
      <Icon name={icon} />
    </button>
  );
}

function EditorToolbar({ playable }: { playable: boolean }) {
  const canUndo = useEditorStore((editor) => editor.past.length > 0);
  const canRedo = useEditorStore((editor) => editor.future.length > 0);
  const zoom = useEditorStore((editor) => editor.camera.zoom);
  return (
    <div className="hud-tools" role="toolbar" aria-label="Map editor">
      <div className="hud-panel tool-group">
        <Tool icon="undo" label="Undo" keys="Ctrl+Z" disabled={!canUndo} onClick={undo} />
        <Tool icon="redo" label="Redo" keys="Ctrl+Y" disabled={!canRedo} onClick={redo} />
        <Tool
          icon="zoomOut"
          label="Zoom out"
          keys="−"
          disabled={zoom <= MIN_ZOOM}
          onClick={() => zoomEditor(-1)}
        />
        <Tool
          icon="zoomIn"
          label="Zoom in"
          keys="+"
          disabled={zoom >= MAX_ZOOM}
          onClick={() => zoomEditor(1)}
        />
        <ThemeButton />
        <Tool icon="settings" label="Map settings" onClick={openMapSettings} />
        <Tool icon="open" label="Maps: new, open, import, export" onClick={openMaps} />
        <Tool icon="mainMenu" label="Main menu" onClick={leaveEditor} />
      </div>
      <button
        type="button"
        className="primary end-turn"
        onClick={openPlaytestDialog}
        disabled={!playable}
        aria-label="Playtest"
        title={playable ? 'Play a game on this map' : 'Fix the problems in the map check first'}
      >
        <Icon name="continue" mono />
        <span className="end-turn-label">Playtest</span>
      </button>
    </div>
  );
}

/** What is on the tile under the cursor, such as "(4, 6) City, Tidewatch · Tank, Tidewatch". */
function describeTile(draft: MapDraft, tile: number, sides: readonly Army[]): string {
  const terrain = draft.tiles[tile];
  if (terrain === undefined) return '';
  const nameOf = (owner: number) => sides[owner]?.name ?? `Side ${owner + 1}`;
  const owner = draft.owners[tile] ?? null;
  const unit = draft.units[tile] ?? null;
  const place = `(${tile % draft.width}, ${Math.floor(tile / draft.width)})`;
  const ground = `${nameOfTerrain(terrain)}${owner === null ? '' : `, ${nameOf(owner)}`}`;
  const standing = unit === null ? '' : ` · ${nameOfUnit(unit.type)}, ${nameOf(unit.owner)}`;
  return `${place} ${ground}${standing}`;
}

function EditorHint({ sides }: { sides: readonly Army[] }) {
  const notice = useEditorStore((editor) => editor.notice);
  const tile = useEditorStore((editor) => describeTile(editor.draft, editor.cursor, sides));
  return (
    <p className="hud-hint" role="status">
      <span className="hud-hint-pill">
        {notice !== null && <Icon name="warning" />}
        {notice ?? tile}
      </span>
    </p>
  );
}

interface SwatchProps {
  readonly label: string;
  readonly pressed: boolean;
  readonly onPick: () => void;
  readonly children: ReactNode;
}

/** One brush in the palette, shown as what it draws. */
function Swatch({ label, pressed, onPick, children }: SwatchProps) {
  const pick = (event: MouseEvent<HTMLButtonElement>) => {
    onPick();
    // After a click the keyboard goes back to the map, so Enter draws there.
    if (event.detail > 0) event.currentTarget.blur();
  };
  return (
    <button
      type="button"
      className="swatch"
      aria-pressed={pressed}
      aria-label={label}
      title={label}
      onClick={pick}
    >
      {children}
    </button>
  );
}

/** The side picker: whose buildings and units the brush places. */
function SidePicker({ sides }: { sides: readonly Army[] }) {
  const owner = useEditorStore((editor) => editor.owner);
  const sideOnly = useEditorStore((editor) => needsSide(editor.brush));
  const choices: readonly { owner: number | null; name: string; ramp?: TeamRamp }[] = [
    { owner: null, name: 'Neutral' },
    ...sides.map((army) => ({ owner: army.seat, name: army.name, ramp: army.ramp })),
  ];
  return (
    <div className="segmented side-picker" role="radiogroup" aria-label="Place for">
      {choices.map((choice) => (
        <label key={choice.name} className="segment" title={choice.name}>
          <input
            type="radio"
            name="editor-side"
            checked={owner === choice.owner}
            disabled={choice.owner === null && sideOnly}
            onChange={() => setOwner(choice.owner)}
          />
          <span>
            <Icon name="capture" ramp={choice.ramp} label={choice.name} />
          </span>
        </label>
      ))}
    </div>
  );
}

const PAN: Brush = { kind: 'pan' };
const REMOVE_UNIT: Brush = { kind: 'removeUnit' };

/** The brush in words: what it draws and, for a building or unit, for whom. */
function describeBrush(brush: Brush, owner: number | null, sides: readonly Army[]): string {
  switch (brush.kind) {
    case 'pan':
      return 'Move the view';
    case 'removeUnit':
      return 'Remove units';
    case 'unit':
      return `${nameOfUnit(brush.unit)}, ${sides[owner ?? 0]?.name ?? ''}`;
    case 'terrain': {
      const type = ruleset.terrain[ruleset.terrainIndex.get(brush.terrain) ?? -1];
      if (!type?.isProperty) return nameOfTerrain(brush.terrain);
      return `${type.name}, ${owner === null ? 'neutral' : (sides[owner]?.name ?? '')}`;
    }
  }
}

/** Every brush: terrain and units as the ruleset lists them, so new content is offered at once. */
function Palette({ sides }: { sides: readonly Army[] }) {
  const brush = useEditorStore((editor) => editor.brush);
  const owner = useEditorStore((editor) => editor.owner);
  const ramp = owner === null ? undefined : sides[owner]?.ramp;

  const terrain = (property: boolean) =>
    ruleset.terrain.map(
      (type, index) =>
        type.isProperty === property && (
          <Swatch
            key={type.id}
            label={type.name}
            pressed={brush.kind === 'terrain' && brush.terrain === type.id}
            onPick={() => setBrush({ kind: 'terrain', terrain: type.id })}
          >
            <SpriteStack
              layers={terrainArt(ruleset, index)}
              ramp={type.isHq ? (ramp ?? sides[0]?.ramp) : ramp}
              size="100%"
            />
          </Swatch>
        ),
    );

  return (
    <section className="hud-panel palette" aria-label="Brushes">
      <p className="palette-brush">{describeBrush(brush, owner, sides)}</p>
      <div className="palette-tools">
        <SidePicker sides={sides} />
        <Swatch label="Move the view" pressed={brush.kind === 'pan'} onPick={() => setBrush(PAN)}>
          <Icon name="pan" size="70%" />
        </Swatch>
        <Swatch
          label="Remove units"
          pressed={brush.kind === 'removeUnit'}
          onPick={() => setBrush(REMOVE_UNIT)}
        >
          <Icon name="removeUnit" size="70%" />
        </Swatch>
      </div>
      <h2 className="palette-title">Terrain</h2>
      <div className="palette-grid">{terrain(false)}</div>
      <h2 className="palette-title">Buildings</h2>
      <div className="palette-grid">{terrain(true)}</div>
      <h2 className="palette-title">Units</h2>
      <div className="palette-grid">
        {ruleset.units.map((unit, type) => (
          <Swatch
            key={unit.id}
            label={unit.name}
            pressed={brush.kind === 'unit' && brush.unit === unit.id}
            onPick={() => setBrush({ kind: 'unit', unit: unit.id })}
          >
            <SpriteSvg
              sprite={unitArt(ruleset, type)}
              ramp={ramp ?? sides[0]?.ramp}
              flip={(owner ?? 0) % 2 === 1}
              size="100%"
            />
          </Swatch>
        ))}
      </div>
    </section>
  );
}

/** Whether the map can be played, and if not, what it still needs. */
function MapCheck({ problems }: { problems: readonly DraftProblem[] }) {
  const saveError = useEditorStore((editor) => editor.saveError);
  return (
    <section className="hud-panel map-check" aria-label="Map check" role="status">
      {problems.every((problem) => problem.level !== 'error') && (
        <p className="map-check-line">
          <Icon name="done" />
          Ready to play
        </p>
      )}
      {problems.map((problem) => (
        <p
          key={`${problem.text}-${problem.tile ?? ''}`}
          className={problem.level === 'error' ? 'map-check-line' : 'map-check-line muted'}
        >
          <Icon name="warning" />
          {problem.tile === undefined ? (
            problem.text
          ) : (
            <button type="button" className="map-check-go" onClick={() => lookAt(problem.tile!)}>
              {problem.text}
            </button>
          )}
        </p>
      ))}
      {saveError !== null && (
        <p className="map-check-line" data-tone="error">
          <Icon name="save" />
          Not saved. {saveError}
        </p>
      )}
    </section>
  );
}

/** The map's name and size, opening its settings. */
function MapCard({ sides }: { sides: readonly Army[] }) {
  const name = useEditorStore((editor) => editor.draft.name);
  const width = useEditorStore((editor) => editor.draft.width);
  const height = useEditorStore((editor) => editor.draft.height);
  return (
    <button
      type="button"
      className="hud-panel map-card"
      onClick={openMapSettings}
      title="Map settings"
      style={armyStyle(sides[0]!.color)}
    >
      <span className="map-card-name">{name}</span>
      <span className="muted">
        {width} × {height} · saved as you draw
      </span>
    </button>
  );
}

/**
 * The map editor: the map fills the window, as in the game, with its name and
 * tools along the top and the brushes beside it, or below it on a narrow
 * screen.
 */
export function EditorScreen() {
  const barRef = useRef<HTMLElement>(null);
  const sideRef = useRef<HTMLElement>(null);
  const draft = useEditorStore((editor) => editor.draft);
  const top = useEditorStore((editor) => editor.insets.top);
  const sides = useSides(draft.funds.length);
  const problems = useMemo(
    () =>
      draftProblems(
        draft,
        ruleset,
        rawRuleset,
        sides.map((army) => army.name),
      ),
    [draft, sides],
  );
  const playable = problems.every((problem) => problem.level !== 'error');

  useEditorKeys();
  useEditorInsets(barRef, sideRef);
  useEffect(saveMapOnHide, []);

  return (
    <>
      <header ref={barRef} className="hud-top">
        <div className="hud-sides">
          <MapCard sides={sides} />
        </div>
        <EditorHint sides={sides} />
        <EditorToolbar playable={playable} />
      </header>
      <main className="board">
        <EditorCanvas />
        <aside ref={sideRef} className="editor-side" style={{ top }}>
          <Palette sides={sides} />
          <MapCheck problems={problems} />
        </aside>
      </main>
    </>
  );
}
