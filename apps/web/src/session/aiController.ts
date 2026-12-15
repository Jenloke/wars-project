import { chooseAction, DEFAULT_PROFILE, type AiProfile } from '@tactics/ai';
import type { Action, CompiledRuleset, GameState, PlayerController } from '@tactics/engine';

/** Pause before each computer action, so a watching player can follow the moves. */
const THINK_MS = 250;

export interface AiControllerOptions {
  /**
   * Resolves when the screen is ready for the next action: the last one has
   * finished animating and no dialog is in the way. Defaults to always ready.
   */
  readonly ready?: () => Promise<void>;
  /** Pause before each action, in milliseconds. */
  readonly delayMs?: number;
  /**
   * Multiplies the pause, read before each action: the animation speed
   * setting, so faster animation means a shorter pause. Defaults to 1.
   */
  readonly pace?: () => number;
  /**
   * True while someone can see the board. The pause is only there to let a
   * player follow the moves, so it is skipped while nobody can, as when the
   * page is in a background tab. Defaults to always watched.
   */
  readonly watched?: () => boolean;
  /** How it plays: the profile of its playstyle. Defaults to the balanced one. */
  readonly profile?: AiProfile;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Resolves in a task of its own, so the page can handle its events first.
 * Unlike a timer, a message is not slowed down while the page is hidden.
 */
function nextTask(): Promise<void> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(null);
  });
}

/**
 * A computer player. It waits until the board is ready to show another move,
 * pauses briefly if someone is watching, then asks the AI for the move. It plays through the same
 * pipeline as a person: the session applies, logs and saves its actions.
 */
export class AiController implements PlayerController {
  readonly kind = 'ai';
  /** How it plays. */
  readonly profile: AiProfile;
  /** Set when the engine refused our last action; the next request ends the turn. */
  private refused = false;

  constructor(private readonly options: AiControllerOptions = {}) {
    this.profile = options.profile ?? DEFAULT_PROFILE;
  }

  async requestAction(state: GameState, ruleset: CompiledRuleset): Promise<Action> {
    const { ready, delayMs = THINK_MS, watched, pace } = this.options;
    await ready?.();
    // Unwatched, or with no pause, it still waits a task, so a long run of
    // computer moves never holds up the page.
    const delay = delayMs * (pace?.() ?? 1);
    if (watched?.() === false || !(delay > 0)) await nextTask();
    else await sleep(delay);
    // A dialog may have opened during the pause.
    await ready?.();
    if (this.refused) {
      // The AI checks its moves with the reducer, so this means a bug. Ending the
      // turn keeps the game going instead of retrying the same move forever.
      this.refused = false;
      return { type: 'EndTurn' };
    }
    return chooseAction(ruleset, state, this.profile);
  }

  onRejected(error: string): void {
    console.error(`The computer player made an illegal move: ${error}`);
    this.refused = true;
  }
}
