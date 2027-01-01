import { profileFor } from '@tactics/ai';
import {
  DEFAULT_MAP_ID,
  maps,
  readSave,
  ruleset as rawRuleset,
  validateMap,
} from '@tactics/content';
import {
  compileRuleset,
  type ControllerKind,
  type MapData,
  type RestoredGame,
} from '@tactics/engine';
import { startAutosave } from '../saves/autosave';
import { isPlayerMapId, MapStore } from '../saves/mapStore';
import {
  latestInProgress,
  MemoryStorage,
  openBrowserStorage,
  SAVE_KIND_LABELS,
  SaveStore,
  summarize,
  type SaveSummary,
} from '../saves/saveStore';
import { IDLE_SELECTION, useUiStore } from '../store/uiStore';
import { currentMotion } from '../ui/motion';
import { AiController } from './aiController';
import { GameSession, newGameRecord, type ControllerFactory } from './gameSession';
import { LocalController } from './localController';

function randomSeed(): number {
  return (Math.random() * 0x100000000) >>> 0;
}

export const ruleset = compileRuleset(rawRuleset);

/** Seats of a new game nobody has set up yet: you against the computer. */
export const DEFAULT_SEATS: readonly ControllerKind[] = ['local', 'ai'];

/** Commanders that can be chosen for a side: those with a power, then the default one. */
export const COMMANDER_CHOICES: readonly string[] = [
  ...ruleset.commanders.filter((commander) => commander.power !== null),
  ...ruleset.commanders.filter((commander) => commander.power === null),
].map((commander) => commander.id);

/** A different commander for each of `count` seats, in the order they are offered. */
export function defaultCommanders(count: number): string[] {
  return Array.from(
    { length: count },
    (_unused, i) => COMMANDER_CHOICES[i % COMMANDER_CHOICES.length]!,
  );
}

const browserStorage = openBrowserStorage();
const storage = browserStorage ?? new MemoryStorage();
/** False when saves only last until the page closes (storage blocked). */
export const savesPersist = browserStorage !== null;
export const saveStore = new SaveStore(storage);
/** The maps made in the map editor. */
export const mapStore = new MapStore(storage);

/**
 * Offers the player's maps for new games as they are now stored: those that can
 * be played are registered, last saved first, in place of any from before.
 */
export function syncPlayerMaps(): void {
  for (const { id } of maps.list()) if (isPlayerMapId(id)) maps.remove(id);
  for (const { map } of mapStore.list()) {
    if (map !== null && validateMap(map, rawRuleset).length === 0) maps.register(map);
  }
}

/**
 * Resolves once the board can show another computer move: the game is on
 * screen, the last action has finished animating and no dialog covers the map.
 */
function boardReady(): Promise<void> {
  const isReady = () => {
    const { screen, animating, dialogOpen } = useUiStore.getState();
    return screen === 'game' && !animating && !dialogOpen;
  };
  if (isReady()) return Promise.resolve();
  return new Promise((resolve) => {
    const unsubscribe = useUiStore.subscribe(() => {
      if (!isReady()) return;
      unsubscribe();
      resolve();
    });
  });
}

/** False while the page is in a background tab or minimised. */
function pageVisible(): boolean {
  return document.visibilityState === 'visible';
}

const controllers: ControllerFactory = (player) =>
  player.controller === 'ai'
    ? new AiController({
        ready: boardReady,
        watched: pageVisible,
        pace: () => currentMotion().scale,
        profile: profileFor(player.aiStyle),
      })
    : new LocalController();

/** A game for the session to hold until the main menu starts or loads one. */
function placeholderGame(): RestoredGame {
  const map = maps.get(DEFAULT_MAP_ID);
  return newGameRecord(
    ruleset,
    map,
    randomSeed(),
    DEFAULT_SEATS,
    defaultCommanders(map.players.length),
  );
}

/**
 * The single running game for this page. The page opens on the main menu, so
 * it starts with a placeholder that is never shown: its first seat is played
 * on this device, so it waits for orders, and it is never autosaved, since
 * only moves trigger the autosave.
 */
export const session = new GameSession(ruleset, placeholderGame(), controllers);
export const autosave = startAutosave(session, saveStore);

/**
 * Puts `game` on screen. A game loaded from an autosave goes on writing to it;
 * any other (a new game, a saved game or a file) gets an autosave of its own
 * at its first move. So every game keeps its own autosave, and none replaces
 * another's.
 */
export function playGame(game: RestoredGame, from?: SaveSummary): void {
  autosave.follow(from?.kind === 'auto' ? from.id : null);
  session.load(game);
}

/** When the game was left for the main menu while still in progress, else null. */
let setAsideAt: string | null = null;

// Starting or loading a game, from any menu or dialog, puts it on screen with
// nothing selected and the cursor on the new map.
session.onReset(() => {
  setAsideAt = null;
  const tiles = session.getState().terrain.length;
  useUiStore.setState({
    ...IDLE_SELECTION,
    screen: 'game',
    playtest: false,
    animating: false,
    cursor: Math.min(useUiStore.getState().cursor, tiles - 1),
  });
});

/** True while the main menu holds a game that was left in progress. */
export function isGameSetAside(): boolean {
  return setAsideAt !== null;
}

/**
 * Leaves the game on screen for the main menu. It is autosaved at once, so
 * nothing is lost if the page closes, and a game still in progress is kept for
 * Continue to pick up as it was.
 */
export function setGameAside(): void {
  autosave.flush();
  setAsideAt = session.getState().status.kind === 'playing' ? new Date().toISOString() : null;
}

/**
 * The game the main menu's Continue resumes: the one left for the menu, else
 * the newest save of a game in progress, autosave or saved game. Undefined if
 * none. A game left for the menu counts as autosaved, since leaving writes its
 * moves to its autosave.
 */
export function continueTarget(): SaveSummary | undefined {
  if (setAsideAt !== null) {
    return { ...summarize(autosave.saveId ?? '', session.toSave(setAsideAt)), kind: 'auto' };
  }
  return latestInProgress(saveStore.list());
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Resumes the game Continue offers. A game left for the menu comes back as it
 * was, even if its autosave could not be written; any other is loaded from its
 * save. Throws, with a message written for players, if that fails.
 */
export function continueGame(): void {
  if (setAsideAt !== null) {
    setAsideAt = null;
    useUiStore.setState({ screen: 'game' });
    return;
  }
  const target = latestInProgress(saveStore.list());
  if (target === undefined) throw new Error('There is no game in progress to continue.');
  const label = SAVE_KIND_LABELS[target.kind];
  const text = saveStore.read(target.id);
  if (text === null) throw new Error(`The ${label.toLowerCase()} is no longer there.`);
  let game: RestoredGame;
  try {
    game = readSave(text, ruleset);
  } catch (error) {
    throw new Error(`The ${label.toLowerCase()} could not be loaded. ${errorMessage(error)}`, {
      cause: error,
    });
  }
  playGame(game, target);
}

/**
 * Starts a new game on `mapId`, with `seats` saying who plays each player slot,
 * `commanders` who leads it and `styles` how each computer slot plays.
 */
export function startNewGame(
  seats: readonly ControllerKind[] = DEFAULT_SEATS,
  mapId: string = DEFAULT_MAP_ID,
  commanders?: readonly string[],
  styles: readonly string[] = [],
): void {
  const map = maps.get(mapId);
  const chosen = commanders ?? defaultCommanders(map.players.length);
  playGame(newGameRecord(ruleset, map, randomSeed(), seats, chosen, styles));
}

/**
 * Starts a game on `map`, the map open in the editor, to try it out. It is not
 * autosaved, and leaving it goes back to the editor. The player can still keep
 * it as a saved game, which then plays like any other.
 */
export function startPlaytest(
  map: MapData,
  seats: readonly ControllerKind[],
  commanders: readonly string[],
  styles: readonly string[],
): void {
  autosave.follow(null, false);
  session.load(newGameRecord(ruleset, map, randomSeed(), seats, commanders, styles));
  useUiStore.setState({ playtest: true });
}
