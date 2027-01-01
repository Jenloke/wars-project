import { maps } from '@tactics/content';
import type { GameState } from '@tactics/engine';
import { sprites, type TeamRamp } from '@tactics/sprites';
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { prepareEditor } from '../editor/editorStore';
import { openLoadDialog, openNewGameDialog } from '../input/interaction';
import { SAVE_KIND_LABELS, type SaveSummary } from '../saves/saveStore';
import { armiesFor, PORTRAIT_FALLBACK } from '../session/armies';
import {
  continueGame,
  continueTarget,
  defaultCommanders,
  isGameSetAside,
  ruleset,
  savesPersist,
  session,
} from '../session/game';
import { newGameRecord } from '../session/gameSession';
import { useUiStore } from '../store/uiStore';
import { armyStyle } from './armyStyle';
import type { IconName } from './icons';
import { mapScene, musterAtBuildings, unitsOnMap, type MapScene } from './mapScene';
import { MapSvg } from './MapSvg';
import { describeProgress, formatSavedAt, summaryArmies } from './saveSummary';
import { Icon, SpriteSvg } from './SpriteSvg';
import { MotionButton } from './MotionButton';
import { ThemeButton } from './ThemeButton';

interface Backdrop {
  readonly scene: MapScene;
  readonly ramps: readonly TeamRamp[];
}

/**
 * The map behind the menu: the game left for it, as it stands, or else one of
 * the maps at the start, each side's units mustered at its buildings.
 */
function chooseBackdrop(): Backdrop {
  let state: GameState;
  let units;
  if (isGameSetAside()) {
    state = session.getState();
    units = unitsOnMap(state);
  } else {
    const list = maps.list();
    const map = list[Math.floor(Math.random() * list.length)]!;
    state = newGameRecord(ruleset, map, 0, [], defaultCommanders(map.players.length)).state;
    units = musterAtBuildings(ruleset, state);
  }
  const armies = armiesFor(
    ruleset,
    state.players.map((player) => player.commander),
  );
  return {
    scene: mapScene(ruleset, sprites, state, units),
    ramps: armies.map((army) => army.ramp),
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The commanders of a saved game's sides, the side to move in front. */
function SavedSides({ summary }: { summary: SaveSummary }) {
  const armies = summaryArmies(summary);
  if (armies.length === 0) return null;
  return (
    <span className="title-sides" aria-hidden="true">
      {armies.map((army) => (
        <span
          key={army.seat}
          className={
            army.seat === summary.activePlayer ? 'title-portrait to-move' : 'title-portrait'
          }
          style={armyStyle(army.color)}
        >
          <SpriteSvg sprite={[army.portrait, PORTRAIT_FALLBACK]} ramp={army.ramp} size="100%" />
        </span>
      ))}
    </span>
  );
}

interface ItemProps {
  readonly icon: IconName;
  readonly label: string;
  readonly detail: ReactNode;
  readonly aside?: ReactNode;
  readonly disabled?: boolean;
  readonly onSelect: () => void;
}

function Item({ icon, label, detail, aside, disabled, onSelect }: ItemProps) {
  return (
    <button type="button" className="title-item" disabled={disabled} onClick={onSelect}>
      <span className="title-icon">
        <Icon name={icon} />
      </span>
      <span className="title-text">
        <span className="title-label">{label}</span>
        {detail}
      </span>
      {aside}
    </button>
  );
}

function openEditor(): void {
  prepareEditor();
  useUiStore.setState({ screen: 'editor' });
}

/**
 * The main menu the page opens on: continue the game in progress, start a new
 * one, load a save or open the map editor. Its panels float over a map drawn from the game's own
 * sprites, the way the HUD floats over the board. Arrow keys move between the
 * items; Enter picks.
 */
export function TitleScreen() {
  const menuRef = useRef<HTMLElement>(null);
  const [backdrop] = useState(chooseBackdrop);
  const [error, setError] = useState<string | null>(null);
  // Subscribed so the menu is read again when a dialog closes, since the
  // dialog may have deleted or imported saves.
  useUiStore((ui) => ui.dialogOpen);
  const target = continueTarget();

  useEffect(() => {
    menuRef.current?.querySelector<HTMLButtonElement>('.title-item:not(:disabled)')?.focus();
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const buttons = [
      ...(menuRef.current?.querySelectorAll<HTMLButtonElement>('.title-item:not(:disabled)') ?? []),
    ];
    if (buttons.length === 0) return;
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const step = event.key === 'ArrowDown' ? 1 : -1;
    buttons[(index + step + buttons.length) % buttons.length]!.focus();
  };

  const resume = () => {
    setError(null);
    try {
      continueGame();
    } catch (reason) {
      setError(errorMessage(reason));
    }
  };

  return (
    <div className="title-screen">
      <div className="title-backdrop">
        <MapSvg scene={backdrop.scene} ramps={backdrop.ramps} />
      </div>

      <div className="hud-panel tool-group title-tools" role="toolbar" aria-label="Settings">
        <ThemeButton />
        <MotionButton />
      </div>

      <main className="title-column">
        <header className="title-head">
          <SpriteSvg sprite="title.emblem" className="title-emblem" edge />
          <h1 className="title-name">
            <span className="title-name-main">Twin Fords</span>
            <span className="title-name-sub">Tactics</span>
          </h1>
        </header>

        <nav
          ref={menuRef}
          className="hud-panel title-menu"
          aria-label="Main menu"
          onKeyDown={onKeyDown}
        >
          <Item
            icon="continue"
            label="Continue"
            disabled={target === undefined}
            onSelect={resume}
            detail={
              target === undefined ? (
                <span className="title-detail">No game in progress</span>
              ) : (
                <>
                  <span className="title-detail title-progress">{describeProgress(target)}</span>
                  <span className="title-detail">
                    {SAVE_KIND_LABELS[target.kind]} · {formatSavedAt(target.savedAt)}
                  </span>
                </>
              )
            }
            aside={target !== undefined && <SavedSides summary={target} />}
          />
          <Item
            icon="newGame"
            label="New game"
            onSelect={openNewGameDialog}
            detail={
              <span className="title-detail">Pick a map, the sides and their commanders</span>
            }
          />
          <Item
            icon="open"
            label="Load game"
            onSelect={openLoadDialog}
            detail={<span className="title-detail">From your saves or a file</span>}
          />
          <Item
            icon="edit"
            label="Map editor"
            onSelect={openEditor}
            detail={<span className="title-detail">Draw your own maps and play on them</span>}
          />
        </nav>

        <p className="title-status" role="status" data-tone={error === null ? undefined : 'error'}>
          {error ??
            (savesPersist
              ? null
              : 'This browser is blocking storage, so games and maps are kept only until the page closes.')}
        </p>
      </main>

      <p className="title-hint" aria-hidden="true">
        <span className="hud-hint-pill">
          <kbd>↑</kbd>
          <kbd>↓</kbd>
          to choose
          <kbd>Enter</kbd>
          to select
        </span>
      </p>
    </div>
  );
}
