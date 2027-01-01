import { ruleset as rawRuleset } from '@tactics/content';
import { NO_TILE, type PlayerIndex, type TileIndex } from '@tactics/engine';
import { create } from 'zustand';
import {
  clampCamera,
  NO_INSETS,
  panToTile,
  zoomAt,
  type Camera,
  type Insets,
  type Viewport,
} from '../render/camera';
import { newMapId } from '../saves/mapStore';
import { mapStore, ruleset } from '../session/game';
import {
  applyBrush,
  canStand,
  draftToMap,
  mapToDraft,
  newDraft,
  pickBrush,
  tileLine,
  type Brush,
  type MapDraft,
} from './draft';

/** Steps that can be undone. Drafts share the arrays that did not change between them. */
const HISTORY_LIMIT = 100;
/** Quiet time after the last change before the map is saved. */
const SAVE_DELAY_MS = 400;

/** What a map nobody has set up yet starts as. */
export const NEW_MAP = { name: 'Untitled map', width: 20, height: 14, fill: 'plains' } as const;

/**
 * The map editor: the map being edited with its undo history, the brush, and
 * the view of it. Kept apart from the game on screen, so editing a map never
 * touches the game left for the main menu, or its camera and cursor.
 */
export interface EditorState {
  readonly draft: MapDraft;
  /** Earlier drafts, oldest first, and ones undone, next to redo last. */
  readonly past: readonly MapDraft[];
  readonly future: readonly MapDraft[];
  readonly brush: Brush;
  /** Side that buildings and units are placed for; null for neutral buildings. */
  readonly owner: PlayerIndex | null;
  readonly cursor: TileIndex;
  readonly camera: Camera;
  readonly viewport: Viewport;
  /** Edges of the board covered by the editor's panels, in CSS pixels. */
  readonly insets: Insets;
  /** Why the last brush stroke did nothing, until the cursor moves on. */
  readonly notice: string | null;
  /** Why the map could not be saved, or null while it is. */
  readonly saveError: string | null;
}

function blankDraft(): MapDraft {
  return newDraft({ id: newMapId(), ...NEW_MAP });
}

export const useEditorStore = create<EditorState>(() => ({
  draft: blankDraft(),
  past: [],
  future: [],
  brush: { kind: 'terrain', terrain: 'sea' },
  owner: 0,
  cursor: 0,
  camera: { x: 0, y: 0, zoom: 1 },
  viewport: { width: 1, height: 1, dpr: 1 },
  insets: NO_INSETS,
  notice: null,
  saveError: null,
}));

const get = useEditorStore.getState;
const set = useEditorStore.setState;

/**
 * The draft as last saved, or as opened, so a map opened and left alone is not
 * saved again. Null if the map has never been saved and should be.
 */
let savedDraft: MapDraft | null = get().draft;
let saveTimer: ReturnType<typeof setTimeout> | undefined;
/** Whether the editor has been opened since the page loaded. */
let opened = false;

/** Saves the map now if it has changed. Returns false if the browser refused it. */
export function flushMap(): boolean {
  clearTimeout(saveTimer);
  const { draft } = get();
  if (draft === savedDraft) return true;
  try {
    mapStore.write(draftToMap(draft, ruleset), new Date().toISOString());
    savedDraft = draft;
    if (get().saveError !== null) set({ saveError: null });
    return true;
  } catch (error) {
    set({ saveError: error instanceof Error ? error.message : String(error) });
    return false;
  }
}

function scheduleSave(): void {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushMap, SAVE_DELAY_MS);
}

/** Saves waiting changes when the page is hidden or closed. Returns a function that stops it. */
export function saveMapOnHide(): () => void {
  const onVisibilityChange = () => {
    if (document.visibilityState === 'hidden') flushMap();
  };
  window.addEventListener('pagehide', flushMap);
  document.addEventListener('visibilitychange', onVisibilityChange);
  return () => {
    window.removeEventListener('pagehide', flushMap);
    document.removeEventListener('visibilitychange', onVisibilityChange);
  };
}

/** The camera kept within the map, and the cursor on it, after the map or view changed. */
function fitted(draft: MapDraft, camera: Camera, viewport: Viewport, cursor: TileIndex) {
  return {
    camera: clampCamera(camera, viewport, draft.width, draft.height),
    cursor: cursor < draft.tiles.length ? cursor : 0,
  };
}

/** Puts `draft` in the editor with its view fitted, and saves it shortly. */
function show(draft: MapDraft, history: Pick<EditorState, 'past' | 'future'>): void {
  const { camera, viewport, cursor } = get();
  set({ draft, ...history, notice: null, ...fitted(draft, camera, viewport, cursor) });
  scheduleSave();
}

/** Makes one change that can be undone. Does nothing if the draft is the same. */
export function commitDraft(draft: MapDraft): void {
  const current = get();
  if (draft === current.draft) return;
  show(draft, { past: [...current.past, current.draft].slice(-HISTORY_LIMIT), future: [] });
}

/**
 * Opens another map, with no history, saving the one before it. The new one is
 * saved at its first change, or at once with `keep`: a copy or an import is
 * worth keeping before it is changed.
 */
export function openDraft(draft: MapDraft, keep = false): void {
  endStroke();
  flushMap();
  opened = true;
  savedDraft = keep ? null : draft;
  const { camera, viewport, owner: side } = get();
  const view = fitted(draft, { x: 0, y: 0, zoom: camera.zoom }, viewport, 0);
  // The side picked on a map with more sides may not be on this one.
  const owner = side !== null && side >= draft.funds.length ? 0 : side;
  set({ draft, owner, past: [], future: [], notice: null, saveError: null, ...view });
  flushMap();
}

/** Deletes a stored map. If it is the one being edited, a blank one takes its place. */
export function deleteMap(id: string): void {
  if (id === get().draft.id) {
    endStroke();
    savedDraft = get().draft; // so opening the blank map does not write it back
    openDraft(blankDraft());
  }
  mapStore.remove(id);
}

/** Opens a new blank map. It is saved at its first change. */
export function openBlankDraft(): void {
  openDraft(blankDraft());
}

/**
 * Gets the editor ready to be shown: with the map it was left with, or the
 * first time, the map saved last, or a blank one if there is none.
 */
export function prepareEditor(): void {
  if (opened) return;
  opened = true;
  for (const { map } of mapStore.list()) {
    if (map === null) continue;
    try {
      openDraft(mapToDraft(map, rawRuleset));
      return;
    } catch {
      // Stored by a build with other terrain or units. The maps dialog says why.
    }
  }
}

// ---- Undo -------------------------------------------------------------------

export function undo(): void {
  endStroke();
  const { draft, past, future } = get();
  const previous = past[past.length - 1];
  if (previous !== undefined) {
    show(previous, { past: past.slice(0, -1), future: [...future, draft] });
  }
}

export function redo(): void {
  endStroke();
  const { draft, past, future } = get();
  const next = future[future.length - 1];
  if (next !== undefined) show(next, { past: [...past, draft], future: future.slice(0, -1) });
}

// ---- Brushes ----------------------------------------------------------------

export function setBrush(brush: Brush): void {
  const { owner } = get();
  set({ brush, owner: needsSide(brush) ? (owner ?? 0) : owner, notice: null });
}

/** True for brushes that only draw for a side: units and HQs are never neutral. */
export function needsSide(brush: Brush): boolean {
  if (brush.kind === 'unit') return true;
  if (brush.kind !== 'terrain') return false;
  return ruleset.terrain[ruleset.terrainIndex.get(brush.terrain) ?? -1]?.isHq ?? false;
}

export function setOwner(owner: PlayerIndex | null): void {
  if (owner !== null || !needsSide(get().brush)) set({ owner });
}

/** Takes up what is on a tile as the brush. */
export function pickAt(tile: TileIndex): void {
  const { draft, owner } = get();
  const picked = pickBrush(draft, tile);
  if (picked === null) return;
  const { brush } = picked;
  const isProperty =
    brush.kind === 'terrain' &&
    (ruleset.terrain[ruleset.terrainIndex.get(brush.terrain) ?? -1]?.isProperty ?? false);
  // Plain ground has no owner, so picking it keeps the side chosen before.
  set({ owner: brush.kind === 'unit' || isProperty ? picked.owner : owner });
  setBrush(brush);
}

/** The draft before the stroke being drawn, or null between strokes. */
let strokeStart: MapDraft | null = null;
let strokeTile: TileIndex = NO_TILE;

/** Draws with the brush from the stroke's last tile to `tile`, starting a stroke if none is. */
export function strokeTo(tile: TileIndex): void {
  const { draft, brush, owner } = get();
  if (brush.kind === 'pan') return;
  strokeStart ??= draft;
  if (tile === NO_TILE) {
    // Off the map: coming back on elsewhere must not draw a line across it.
    strokeTile = NO_TILE;
    return;
  }
  let next = draft;
  for (const at of tileLine(strokeTile, tile, draft.width)) {
    next = applyBrush(next, ruleset, at, brush, owner);
  }
  strokeTile = tile;
  const terrain = next.tiles[tile]!;
  const notice =
    brush.kind === 'unit' && !canStand(ruleset, brush.unit, terrain)
      ? `${nameOfUnit(brush.unit)} cannot stand on ${nameOfTerrain(terrain).toLowerCase()}`
      : null;
  if (next !== draft || notice !== get().notice) set({ draft: next, notice });
}

/** Ends the stroke, as one step to undo. */
export function endStroke(): void {
  const before = strokeStart;
  strokeStart = null;
  strokeTile = NO_TILE;
  const { draft, past } = get();
  if (before === null || before === draft) return;
  set({ past: [...past, before].slice(-HISTORY_LIMIT), future: [] });
  scheduleSave();
}

export function nameOfUnit(id: string): string {
  return ruleset.units[ruleset.unitIndex.get(id) ?? -1]?.name ?? id;
}

export function nameOfTerrain(id: string): string {
  return ruleset.terrain[ruleset.terrainIndex.get(id) ?? -1]?.name ?? id;
}

// ---- View -------------------------------------------------------------------

export function setViewport(viewport: Viewport): void {
  const { draft, camera, cursor } = get();
  set({ viewport, ...fitted(draft, camera, viewport, cursor) });
}

export function pointAt(tile: TileIndex): void {
  const { cursor } = get();
  if (tile !== NO_TILE && tile !== cursor) set({ cursor: tile, notice: null });
}

/** Moves the cursor to `tile` and scrolls it into view. */
export function lookAt(tile: TileIndex): void {
  const { draft, camera, viewport } = get();
  if (tile < 0 || tile >= draft.tiles.length) return;
  pointAt(tile);
  const panned = panToTile(camera, viewport, tile, draft.width);
  if (panned !== camera) set({ camera: clampCamera(panned, viewport, draft.width, draft.height) });
}

/** Keyboard cursor movement, staying on the map. */
export function stepEditorCursor(dx: number, dy: number): void {
  const { draft, cursor } = get();
  const x = Math.max(0, Math.min(draft.width - 1, (cursor % draft.width) + dx));
  const y = Math.max(0, Math.min(draft.height - 1, Math.floor(cursor / draft.width) + dy));
  lookAt(y * draft.width + x);
}

export function panEditor(dx: number, dy: number): void {
  const { draft, camera, viewport } = get();
  const next = { ...camera, x: camera.x + dx, y: camera.y + dy };
  set({ camera: clampCamera(next, viewport, draft.width, draft.height) });
}

/** Zooms by whole steps around a point in canvas device pixels (default: centre). */
export function zoomEditor(delta: number, anchorX?: number, anchorY?: number): void {
  const { draft, camera, viewport } = get();
  const next = zoomAt(
    camera,
    camera.zoom + delta,
    anchorX ?? viewport.width / 2,
    anchorY ?? viewport.height / 2,
  );
  set({ camera: clampCamera(next, viewport, draft.width, draft.height) });
}
