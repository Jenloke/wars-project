import { NO_TILE, NO_UNIT, type TileIndex, type UnitId, type UnitOptions } from '@tactics/engine';
import { create } from 'zustand';
import { NO_INSETS, type Camera, type Insets, type Viewport } from '../render/camera';
import type { MotionChoice } from '../ui/motion';
import type { Theme, ThemeChoice } from '../ui/theme';

/**
 * Where the player is in the select -> move -> act flow.
 *
 * idle -> moving -> actionMenu -> (targeting | unloading) -> idle
 * idle -> buildMenu | mapMenu -> idle
 */
export type Mode =
  'idle' | 'moving' | 'actionMenu' | 'targeting' | 'unloading' | 'buildMenu' | 'mapMenu';

/** What fills the window: the main menu, the game with its HUD, or the map editor. */
export type Screen = 'title' | 'game' | 'editor';

/**
 * The modal dialogs. At most one is open at a time. `load` is the save dialog
 * without saving, for when no game is on screen. `maps`, `mapSettings` and
 * `playtest` belong to the map editor.
 */
export type DialogKind = 'saves' | 'load' | 'newGame' | 'maps' | 'mapSettings' | 'playtest';

/**
 * UI state only. The game itself lives in `GameSession`; nothing here is needed
 * to reproduce a game, and nothing here is saved.
 */
export interface UiState {
  /** The page opens on the main menu; starting or loading a game shows it. */
  readonly screen: Screen;
  /** True while the game in the session is a playtest, which leads back to the map editor. */
  readonly playtest: boolean;
  readonly mode: Mode;
  readonly cursor: TileIndex;
  readonly selectedUnit: UnitId;
  /** Per tile: move cost for the selected unit, or -1. Null when nothing is selected. */
  readonly reach: Int16Array | null;
  /** Tiles the selected unit will walk, excluding its own. */
  readonly path: readonly TileIndex[];
  readonly options: UnitOptions | null;
  /** Tiles to choose between while targeting or unloading. */
  readonly targets: readonly TileIndex[];
  /** Cargo being unloaded. */
  readonly cargo: UnitId;
  /** Tile a build or map menu was opened on. */
  readonly menuTile: TileIndex;
  /** True while an action's animation plays; input is ignored. */
  readonly animating: boolean;
  /** True while a modal dialog is open; map input is ignored and the computer waits. */
  readonly dialogOpen: boolean;
  /** Which dialog is open, while `dialogOpen`. */
  readonly dialog: DialogKind;
  readonly camera: Camera;
  readonly viewport: Viewport;
  /** Edges of the board covered by the HUD, in CSS pixels. */
  readonly hudInsets: Insets;
  /** The theme the player picked, and the one in effect once `system` is resolved. */
  readonly themeChoice: ThemeChoice;
  readonly theme: Theme;
  /** How fast the map animates. */
  readonly motion: MotionChoice;
  /** True when the system asks for reduced motion. */
  readonly reducedMotion: boolean;
}

export const IDLE_SELECTION = {
  mode: 'idle',
  selectedUnit: NO_UNIT,
  reach: null,
  path: [],
  options: null,
  targets: [],
  cargo: NO_UNIT,
  menuTile: NO_TILE,
} as const satisfies Partial<UiState>;

export const useUiStore = create<UiState>(() => ({
  ...IDLE_SELECTION,
  screen: 'title',
  playtest: false,
  cursor: 0,
  animating: false,
  dialogOpen: false,
  dialog: 'saves',
  camera: { x: 0, y: 0, zoom: 1 },
  viewport: { width: 1, height: 1, dpr: 1 },
  hudInsets: NO_INSETS,
  themeChoice: 'system',
  theme: 'dark',
  motion: 'normal',
  reducedMotion: false,
}));

/** True for modes where a DOM menu has keyboard focus. */
export function isMenuMode(mode: Mode): boolean {
  return mode === 'actionMenu' || mode === 'buildMenu' || mode === 'mapMenu';
}
