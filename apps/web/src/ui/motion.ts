import { openBrowserStorage, type KeyValueStorage } from '../saves/saveStore';
import { useUiStore } from '../store/uiStore';

/** How fast the map animates: as designed, twice as fast, or not at all. */
export type MotionChoice = 'normal' | 'fast' | 'off';

/** The order the setting steps through. */
export const MOTION_CHOICES: readonly MotionChoice[] = ['normal', 'fast', 'off'];

export const MOTION_LABELS: Readonly<Record<MotionChoice, string>> = {
  normal: 'Animation: normal',
  fast: 'Animation: fast',
  off: 'Animation: off',
};

/** How the setting plays animations. */
export interface MotionSettings {
  /** Multiplies every animation's duration and the computer's pause: 0 plays none. */
  readonly scale: number;
  /** Curves at bends, bobbing, hops, the camera glide and the capture burst. */
  readonly flourish: boolean;
}

const STORAGE_KEY = 'tactics.motion';

/** The setting when the player has not chosen one: Fast for those who prefer reduced motion. */
export function defaultMotion(reducedMotion: boolean): MotionChoice {
  return reducedMotion ? 'fast' : 'normal';
}

/** A stored choice, or the default for anything else (nothing stored, or junk). */
export function parseMotionChoice(value: string | null, reducedMotion: boolean): MotionChoice {
  return MOTION_CHOICES.find((choice) => choice === value) ?? defaultMotion(reducedMotion);
}

export function nextMotionChoice(choice: MotionChoice): MotionChoice {
  return MOTION_CHOICES[(MOTION_CHOICES.indexOf(choice) + 1) % MOTION_CHOICES.length]!;
}

/**
 * What a choice means for the animations. With reduced motion, moves run at
 * Fast speed, square round bends and with no bob, hop, glide or burst; the
 * player can still turn them off.
 */
export function motionSettings(choice: MotionChoice, reducedMotion: boolean): MotionSettings {
  if (choice === 'off') return { scale: 0, flourish: false };
  if (reducedMotion) return { scale: 0.5, flourish: false };
  return { scale: choice === 'fast' ? 0.5 : 1, flourish: true };
}

/** The settings in effect now. */
export function currentMotion(): MotionSettings {
  const { motion, reducedMotion } = useUiStore.getState();
  return motionSettings(motion, reducedMotion);
}

function readChoice(storage: KeyValueStorage | null): string | null {
  try {
    return storage?.getItem(STORAGE_KEY) ?? null;
  } catch {
    return null;
  }
}

function writeChoice(storage: KeyValueStorage | null, choice: MotionChoice): void {
  try {
    storage?.setItem(STORAGE_KEY, choice);
  } catch {
    // The choice then lasts until the page closes.
  }
}

/** True once the player has picked a setting, here or in an earlier visit. */
let chosen = false;

/**
 * Reads the saved setting, or the default for the system's reduced-motion
 * preference, and keeps it up to date as the player steps it or, until they
 * do, as the preference changes.
 */
export function startMotion(): void {
  const storage = openBrowserStorage();
  const query = window.matchMedia('(prefers-reduced-motion: reduce)');
  const stored = readChoice(storage);
  chosen = MOTION_CHOICES.some((choice) => choice === stored);
  useUiStore.setState({
    reducedMotion: query.matches,
    motion: parseMotionChoice(stored, query.matches),
  });
  query.addEventListener('change', () => {
    const reducedMotion = query.matches;
    useUiStore.setState(
      chosen ? { reducedMotion } : { reducedMotion, motion: defaultMotion(reducedMotion) },
    );
  });
  useUiStore.subscribe((ui, previous) => {
    if (chosen && ui.motion !== previous.motion) writeChoice(storage, ui.motion);
  });
}

/** Steps the setting: normal, fast, off, and round again. */
export function cycleMotion(): void {
  chosen = true;
  useUiStore.setState({ motion: nextMotionChoice(useUiStore.getState().motion) });
}
