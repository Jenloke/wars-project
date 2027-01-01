import {
  areAdjacent,
  canActivatePower,
  canStopAt,
  computeMoveField,
  createMoveField,
  getBuildOptions,
  getUnitOptions,
  IMPASSABLE,
  NO_TILE,
  NO_UNIT,
  pathTo,
  UNREACHABLE,
  type Action,
  type GameState,
  type MoveField,
  type TileIndex,
  type UnitId,
} from '@tactics/engine';
import { MOTION_TIMING } from '@tactics/content';
import { clampCamera, panToTile, zoomAt, type Camera } from '../render/camera';
import { playback } from '../render/playback';
import { autosave, ruleset, session, setGameAside } from '../session/game';
import { IDLE_SELECTION, useUiStore, type DialogKind } from '../store/uiStore';
import { currentMotion } from '../ui/motion';

/**
 * The select -> move -> act flow. Every function here reads the game state and
 * the UI store, and either updates the UI store or submits one engine action.
 * Nothing here changes game state directly.
 */

export type UnitCommand =
  'attack' | 'capture' | 'supply' | 'dive' | 'surface' | 'join' | 'load' | 'wait';

let field: MoveField = createMoveField(0);

function moveFieldFor(state: GameState, unit: UnitId): MoveField {
  const tiles = state.width * state.height;
  if (field.cost.length !== tiles) field = createMoveField(tiles);
  return computeMoveField(ruleset, state, unit, field);
}

function pathCost(state: GameState, unit: UnitId, path: readonly TileIndex[]): number {
  const row = ruleset.units[state.units[unit]!.type]!.moveType * ruleset.terrainCount;
  let cost = 0;
  for (const tile of path) cost += ruleset.moveCost[row + state.terrain[tile]!]!;
  return cost;
}

/** Tile the selected unit will end on: the end of the path, or where it stands. */
function destinationOf(state: GameState): TileIndex {
  const { path, selectedUnit } = useUiStore.getState();
  return path.length > 0 ? path[path.length - 1]! : state.units[selectedUnit]!.pos;
}

function isBusy(): boolean {
  const { animating, dialogOpen } = useUiStore.getState();
  return animating || dialogOpen || session.getState().status.kind !== 'playing';
}

/**
 * True if orders can be given now: nothing is in the way and the active player
 * plays on this device. During the computer's turn the cursor still moves, so
 * units can be inspected, but nothing can be ordered.
 */
function canCommand(): boolean {
  return !isBusy() && session.isLocalTurn();
}

function resetSelection(): void {
  useUiStore.setState(IDLE_SELECTION);
}

function submit(action: Action): void {
  resetSelection();
  session.submit(action);
}

/**
 * Grows the previewed path toward `tile` the way the player drew it: stepping
 * onto an adjacent tile extends the path, stepping back along it trims it, and
 * anything else (or running out of movement) falls back to the cheapest route.
 */
function extendPath(state: GameState, tile: TileIndex): void {
  const { path, selectedUnit } = useUiStore.getState();
  const origin = state.units[selectedUnit]!.pos;
  if (tile === origin) {
    useUiStore.setState({ path: [] });
    return;
  }
  if (field.cost[tile] === UNREACHABLE) return;

  const existing = path.indexOf(tile);
  if (existing >= 0) {
    useUiStore.setState({ path: path.slice(0, existing + 1) });
    return;
  }
  const last = path.length > 0 ? path[path.length - 1]! : origin;
  if (areAdjacent(last, tile, state.width)) {
    const extended = [...path, tile];
    const cost = pathCost(state, selectedUnit, extended);
    if (cost < IMPASSABLE && cost <= field.budget) {
      useUiStore.setState({ path: extended });
      return;
    }
  }
  useUiStore.setState({ path: pathTo(field, tile, []) });
}

/**
 * Moves the camera to `next`, gliding there from where it is drawn now. The
 * store holds `next` at once; the renderer eases toward it.
 */
export function glideTo(next: Camera): void {
  const { camera } = useUiStore.getState();
  if (next.x === camera.x && next.y === camera.y && next.zoom === camera.zoom) return;
  const now = performance.now();
  // Reduced motion and animation off move the camera straight there.
  const { scale, flourish } = currentMotion();
  const duration = flourish ? MOTION_TIMING.glide * scale : 0;
  playback.startGlide(playback.cameraAt(camera, now), now, duration);
  useUiStore.setState({ camera: next });
}

/**
 * Skips the action playing on the board to its end, and any glide, so the
 * board shows the game as it now stands and orders, or the computer, can go on.
 */
export function skipAnimation(): void {
  playback.finish();
  if (useUiStore.getState().animating) useUiStore.setState({ animating: false });
}

/** The camera as drawn now, ending any glide, for a drag or zoom to start from. */
function cameraNow(): Camera {
  const drawn = playback.cameraAt(useUiStore.getState().camera, performance.now());
  playback.stopGlide();
  return drawn;
}

/**
 * Moves the cursor to a tile, as far as the current mode allows, scrolling it
 * into view: gliding there if `glide`, as keyboard moves do.
 */
export function moveCursor(tile: TileIndex, glide = false): void {
  if (tile === NO_TILE || isBusy()) return;
  const ui = useUiStore.getState();
  if (tile === ui.cursor) return;
  const state = session.getState();

  switch (ui.mode) {
    case 'idle':
      useUiStore.setState({ cursor: tile });
      break;
    case 'moving':
      useUiStore.setState({ cursor: tile });
      extendPath(state, tile);
      break;
    case 'targeting':
    case 'unloading':
      if (ui.targets.includes(tile)) useUiStore.setState({ cursor: tile });
      break;
    default:
      return; // a menu is open
  }
  const { camera, viewport } = useUiStore.getState();
  const panned = panToTile(camera, viewport, useUiStore.getState().cursor, state.width);
  if (panned === camera) return;
  const next = clampCamera(panned, viewport, state.width, state.height);
  if (glide) glideTo(next);
  else useUiStore.setState({ camera: next });
}

/** Keyboard cursor movement. While choosing a target it cycles through targets. */
export function stepCursor(dx: number, dy: number): void {
  if (isBusy()) return;
  const ui = useUiStore.getState();
  const state = session.getState();
  if (ui.mode === 'targeting' || ui.mode === 'unloading') {
    const count = ui.targets.length;
    const index = ui.targets.indexOf(ui.cursor);
    const next = (index + (dx + dy > 0 ? 1 : -1) + count) % count;
    moveCursor(ui.targets[next]!);
    return;
  }
  const x = Math.max(0, Math.min(state.width - 1, (ui.cursor % state.width) + dx));
  const y = Math.max(0, Math.min(state.height - 1, Math.floor(ui.cursor / state.width) + dy));
  // Scrolling glides here; while targeting it stays direct, since the forecast
  // bubble is placed where the camera is going.
  moveCursor(y * state.width + x, true);
}

function confirmIdle(state: GameState, tile: TileIndex): void {
  const unitId = state.occupant[tile]!;
  const unit = unitId === NO_UNIT ? undefined : state.units[unitId];
  if (unit !== undefined && unit.owner === state.activePlayer && !unit.moved) {
    const reach = moveFieldFor(state, unitId).cost;
    useUiStore.setState({ mode: 'moving', selectedUnit: unitId, reach, path: [] });
    return;
  }
  const canBuild = unit === undefined && getBuildOptions(ruleset, state, tile).length > 0;
  useUiStore.setState({ mode: canBuild ? 'buildMenu' : 'mapMenu', menuTile: tile });
}

function confirmMove(state: GameState, tile: TileIndex): void {
  const { selectedUnit } = useUiStore.getState();
  const unit = state.units[selectedUnit]!;
  const destination = destinationOf(state);
  if (tile !== destination) {
    // Confirming somewhere the unit cannot go drops the selection.
    if (field.cost[tile] === UNREACHABLE) resetSelection();
    return;
  }
  if (!canStopAt(ruleset, state, unit, destination)) return;
  useUiStore.setState({
    mode: 'actionMenu',
    options: getUnitOptions(ruleset, state, selectedUnit, destination),
    menuTile: destination,
  });
}

/** Confirms at the cursor: select, pick a destination, or pick a target. */
export function confirm(): void {
  if (!canCommand()) return;
  const ui = useUiStore.getState();
  const state = session.getState();
  switch (ui.mode) {
    case 'idle':
      confirmIdle(state, ui.cursor);
      break;
    case 'moving':
      confirmMove(state, ui.cursor);
      break;
    case 'targeting':
      submit({ type: 'Attack', unit: ui.selectedUnit, path: ui.path, target: ui.cursor });
      break;
    case 'unloading':
      submit({
        type: 'Unload',
        unit: ui.selectedUnit,
        path: ui.path,
        drops: [{ cargo: ui.cargo, to: ui.cursor }],
      });
      break;
    default:
      break;
  }
}

/** A click or tap on a tile. Picking a target takes one click to aim, one to fire. */
export function clickTile(tile: TileIndex): void {
  if (tile === NO_TILE || isBusy()) return;
  const ui = useUiStore.getState();
  if (ui.mode === 'targeting' || ui.mode === 'unloading') {
    if (!ui.targets.includes(tile)) return;
    if (tile === ui.cursor) confirm();
    else moveCursor(tile);
    return;
  }
  if (ui.mode !== 'idle' && ui.mode !== 'moving') return;
  moveCursor(tile);
  confirm();
}

/** Steps back one stage of the flow. */
export function cancel(): void {
  const ui = useUiStore.getState();
  const state = session.getState();
  switch (ui.mode) {
    case 'targeting':
    case 'unloading':
      useUiStore.setState({ mode: 'actionMenu', targets: [], cursor: destinationOf(state) });
      break;
    case 'actionMenu':
      useUiStore.setState({ mode: 'moving', options: null });
      break;
    default:
      resetSelection();
  }
}

/** Runs a command chosen from the unit action menu. */
export function chooseCommand(command: UnitCommand): void {
  if (!canCommand()) return;
  const ui = useUiStore.getState();
  if (ui.mode !== 'actionMenu' || ui.options === null) return;
  const { selectedUnit: unit, path } = ui;
  switch (command) {
    case 'attack': {
      const targets = ui.options.attackTargets;
      if (targets.length === 0) return;
      useUiStore.setState({ mode: 'targeting', targets, cursor: targets[0]! });
      break;
    }
    case 'capture':
      submit({ type: 'Capture', unit, path });
      break;
    case 'supply':
      submit({ type: 'Supply', unit, path });
      break;
    case 'dive':
      submit({ type: 'Dive', unit, path });
      break;
    case 'surface':
      submit({ type: 'Surface', unit, path });
      break;
    case 'join':
      submit({ type: 'Join', unit, path });
      break;
    case 'load':
      submit({ type: 'Load', unit, path });
      break;
    case 'wait':
      submit({ type: 'Move', unit, path });
      break;
  }
}

/** Starts choosing where to drop one carried unit. */
export function chooseUnload(cargo: UnitId): void {
  if (!canCommand()) return;
  const ui = useUiStore.getState();
  const option = ui.options?.unloads.find((unload) => unload.cargo === cargo);
  if (ui.mode !== 'actionMenu' || option === undefined) return;
  useUiStore.setState({
    mode: 'unloading',
    cargo,
    targets: option.tiles,
    cursor: option.tiles[0]!,
  });
}

export function chooseBuild(unitType: number): void {
  if (!canCommand()) return;
  const { mode, menuTile } = useUiStore.getState();
  if (mode === 'buildMenu') submit({ type: 'Build', at: menuTile, unitType });
}

export function openMapMenu(): void {
  if (!canCommand()) return;
  const ui = useUiStore.getState();
  if (ui.mode === 'idle') useUiStore.setState({ mode: 'mapMenu', menuTile: ui.cursor });
}

function openDialog(dialog: DialogKind): void {
  // Write a pending autosave first, so the game's autosave shows the latest move.
  autosave.flush();
  useUiStore.setState({ ...IDLE_SELECTION, dialogOpen: true, dialog });
}

/** Opens the save and load dialog, dropping any half-finished order. */
export function openGameDialog(): void {
  openDialog('saves');
}

/** Opens the save dialog to load a game only, for the main menu. */
export function openLoadDialog(): void {
  openDialog('load');
}

/** Opens the new game setup, dropping any half-finished order. */
export function openNewGameDialog(): void {
  openDialog('newGame');
}

/**
 * Leaves the game for the main menu, dropping any half-finished order. The game
 * is autosaved on the way, and the menu's Continue picks it up as it was. A
 * playtest is dropped, and leads back to the map editor instead.
 */
export function openMainMenu(): void {
  if (useUiStore.getState().playtest) {
    useUiStore.setState({ ...IDLE_SELECTION, screen: 'editor' });
    return;
  }
  setGameAside();
  useUiStore.setState({ ...IDLE_SELECTION, screen: 'title' });
}

/** Opens the map editor's list of maps: to open, start, import or export one. */
export function openMapsDialog(): void {
  openDialog('maps');
}

/** Opens the settings of the map being edited: its name, size and funds. */
export function openMapSettings(): void {
  openDialog('mapSettings');
}

/** Opens the setup for a playtest of the map being edited. */
export function openPlaytestDialog(): void {
  openDialog('playtest');
}

/** Marks `dialog` closed, unless another dialog has replaced it meanwhile. */
export function closeDialog(dialog: DialogKind): void {
  const ui = useUiStore.getState();
  if (ui.dialogOpen && ui.dialog === dialog) useUiStore.setState({ dialogOpen: false });
}

export function endTurn(): void {
  if (canCommand()) submit({ type: 'EndTurn' });
}

/** Activates the active player's commander power, from the map or its menu. */
export function activatePower(): void {
  if (!canCommand()) return;
  const mode = useUiStore.getState().mode;
  if (mode !== 'idle' && mode !== 'mapMenu') return;
  if (canActivatePower(ruleset, session.getState())) submit({ type: 'ActivatePower' });
}

export function resign(): void {
  if (canCommand()) submit({ type: 'Resign' });
}

/** Zooms by whole steps around a point in canvas device pixels (default: centre). */
export function zoomBy(delta: number, anchorX?: number, anchorY?: number): void {
  const { viewport } = useUiStore.getState();
  const camera = cameraNow();
  const state = session.getState();
  const next = zoomAt(
    camera,
    camera.zoom + delta,
    anchorX ?? viewport.width / 2,
    anchorY ?? viewport.height / 2,
  );
  useUiStore.setState({ camera: clampCamera(next, viewport, state.width, state.height) });
}

export function panBy(dx: number, dy: number): void {
  const { viewport } = useUiStore.getState();
  const camera = cameraNow();
  const state = session.getState();
  const next = { ...camera, x: camera.x + dx, y: camera.y + dy };
  useUiStore.setState({ camera: clampCamera(next, viewport, state.width, state.height) });
}
