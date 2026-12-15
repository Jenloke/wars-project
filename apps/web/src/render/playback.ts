import { MOTION_TIMING, unitVisual, type MotionStyle } from '@tactics/content';
import {
  NO_UNIT,
  type CompiledRuleset,
  type GameEvent,
  type GameState,
  type TileIndex,
  type UnitId,
} from '@tactics/engine';
import { GRID } from '@tactics/sprites';
import { BUMP_MS, HOP_MS, PUFF_MS, SlidePath, travel, type Travel } from './motion';

export type Tween =
  | {
      readonly kind: 'slide';
      readonly unit: UnitId;
      /** The line it follows, through the tiles it visits. */
      readonly path: SlidePath;
      readonly travel: Travel;
      /** How the unit moves: its bob and stride. */
      readonly style: MotionStyle;
      /** The tile it ends on. */
      readonly to: TileIndex;
      readonly duration: number;
    }
  | {
      readonly kind: 'bump';
      readonly unit: UnitId;
      readonly from: TileIndex;
      readonly toward: TileIndex;
      readonly duration: number;
    }
  | { readonly kind: 'hop'; readonly unit: UnitId; readonly duration: number }
  | {
      readonly kind: 'puff';
      readonly unit: UnitId;
      readonly at: TileIndex;
      readonly duration: number;
    };

/** How an action is played. */
export interface PlayOptions {
  readonly ruleset: CompiledRuleset;
  /** Multiplies every duration: 1 at normal speed, 0.5 fast. 0 plays nothing. */
  readonly scale?: number | undefined;
  /** Curves at bends and bobbing; off for reduced motion. */
  readonly flourish?: boolean | undefined;
}

/** Each unit type's motion style, worked out once per ruleset. */
const stylesByRuleset = new WeakMap<CompiledRuleset, readonly MotionStyle[]>();

function motionStyles(ruleset: CompiledRuleset): readonly MotionStyle[] {
  let styles = stylesByRuleset.get(ruleset);
  if (styles === undefined) {
    styles = ruleset.units.map(
      (unit) => unitVisual(unit.id, ruleset.moveTypes[unit.moveType]!).motion,
    );
    stylesByRuleset.set(ruleset, styles);
  }
  return styles;
}

/** What tweens are made from: the states either side of the action, and how to play it. */
interface Plan {
  readonly previous: GameState;
  readonly next: GameState;
  readonly styles: readonly MotionStyle[];
  readonly scale: number;
  readonly flourish: boolean;
}

/** A slide through `tiles`, starting with the tile the unit leaves. */
function slide(plan: Plan, unit: UnitId, tiles: readonly TileIndex[]): Tween | null {
  const mover = plan.previous.units[unit] ?? plan.next.units[unit];
  if (mover === undefined || tiles.length < 2) return null;
  // Reduced motion takes bends square and glides without bobbing.
  const style = plan.flourish
    ? plan.styles[mover.type]!
    : { ...plan.styles[mover.type]!, corner: 0, bob: 0 };
  const radius = style.corner / GRID;
  const path = new SlidePath(tiles, plan.next.width, radius);
  const motion = travel(path.length, style.speed, MOTION_TIMING, plan.scale);
  return {
    kind: 'slide',
    unit,
    path,
    travel: motion,
    style,
    to: tiles[tiles.length - 1]!,
    duration: motion.duration,
  };
}

function tweensFor(plan: Plan, events: readonly GameEvent[]): Tween[] {
  const { next, scale } = plan;
  const tweens: Tween[] = [];
  const add = (tween: Tween | null) => {
    if (tween !== null) tweens.push(tween);
  };
  for (const event of events) {
    switch (event.type) {
      case 'UnitMoved':
        add(slide(plan, event.unit, [event.from, ...event.path]));
        break;
      case 'Unloaded': {
        const carrier = next.units[event.from];
        if (carrier !== undefined) add(slide(plan, event.unit, [carrier.pos, event.to]));
        break;
      }
      case 'Attacked':
        add({
          kind: 'bump',
          unit: event.attacker,
          from: event.from,
          toward: event.target,
          duration: BUMP_MS * scale,
        });
        break;
      case 'CaptureProgress':
        add({ kind: 'hop', unit: event.unit, duration: HOP_MS * scale });
        break;
      case 'Captured': {
        const unit = next.occupant[event.at];
        if (unit !== undefined && unit !== NO_UNIT) {
          add({ kind: 'hop', unit, duration: HOP_MS * scale });
        }
        break;
      }
      case 'UnitDestroyed':
        add({ kind: 'puff', unit: event.unit, at: event.at, duration: PUFF_MS * scale });
        break;
      default:
        break;
    }
  }
  return tweens;
}

/**
 * Transient animation state for the action that was just applied. While it plays,
 * the renderer draws the state from *before* the action, adjusted by what has
 * played so far (`settled`, `hidden`) and the tween in progress. It is never part
 * of game state and can be dropped at any time without affecting the game.
 */
export class Playback {
  /** State to draw while playing: the one before the action. */
  base: GameState | null = null;
  /** Units that have finished moving, and the tile they now stand on. */
  readonly settled = new Map<UnitId, TileIndex>();
  /** Units that have been destroyed so far. */
  readonly hidden = new Set<UnitId>();
  current: Tween | null = null;
  /** Progress of `current`, 0..1. */
  progress = 0;

  private queue: Tween[] = [];
  private index = 0;
  private startedAt = 0;

  get active(): boolean {
    return this.base !== null;
  }

  play(
    previous: GameState,
    next: GameState,
    events: readonly GameEvent[],
    now: number,
    options: PlayOptions,
  ): void {
    this.stop();
    const scale = options.scale ?? 1;
    if (!(scale > 0)) return;
    const plan: Plan = {
      previous,
      next,
      styles: motionStyles(options.ruleset),
      scale,
      flourish: options.flourish ?? true,
    };
    const tweens = tweensFor(plan, events);
    if (tweens.length === 0) return;
    this.base = previous;
    this.queue = tweens;
    this.begin(0, now);
  }

  stop(): void {
    this.base = null;
    this.current = null;
    this.queue = [];
    this.settled.clear();
    this.hidden.clear();
  }

  /** Advances to `now`. Returns true while there is still something to draw. */
  update(now: number): boolean {
    while (this.current !== null) {
      const elapsed = now - this.startedAt;
      if (elapsed < this.current.duration) {
        this.progress = elapsed / this.current.duration;
        return true;
      }
      this.finish(this.current);
      if (this.index + 1 >= this.queue.length) {
        this.stop();
        return false;
      }
      this.begin(this.index + 1, this.startedAt + this.current.duration);
    }
    return false;
  }

  /** Milliseconds into the tween in progress. */
  get elapsed(): number {
    return this.current === null ? 0 : this.progress * this.current.duration;
  }

  private begin(index: number, now: number): void {
    this.index = index;
    this.current = this.queue[index]!;
    this.startedAt = now;
    this.progress = 0;
    if (this.current.kind === 'puff') this.hidden.add(this.current.unit);
  }

  private finish(tween: Tween): void {
    if (tween.kind === 'slide') this.settled.set(tween.unit, tween.to);
  }
}

export const playback = new Playback();
