import { MOTION_TIMING, unitVisual, type MotionStyle } from '@tactics/content';
import {
  NO_TILE,
  NO_UNIT,
  type CompiledRuleset,
  type GameEvent,
  type GameState,
  type PlayerIndex,
  type TileIndex,
  type UnitId,
} from '@tactics/engine';
import { GRID } from '@tactics/sprites';
import { glideCamera, type Camera } from './camera';
import {
  BUMP_MS,
  pathPoint,
  PUFF_MS,
  sideFacing,
  SlidePath,
  travel,
  travelFacing,
  type Travel,
} from './motion';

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
      /** True when it comes out of a transport, fading in as it goes. */
      readonly fadeIn: boolean;
      readonly duration: number;
    }
  | {
      readonly kind: 'bump';
      readonly unit: UnitId;
      readonly from: TileIndex;
      readonly toward: TileIndex;
      readonly duration: number;
    }
  | {
      /** A unit that has arrived dips and rises, turning back to its side's facing. */
      readonly kind: 'settle';
      readonly unit: UnitId;
      readonly at: TileIndex;
      /** The way it faced as it arrived. */
      readonly facing: number;
      readonly duration: number;
    }
  | {
      /** A unit fades onto a transport or into a unit it joins, which dips under it. */
      readonly kind: 'fadeInto';
      readonly unit: UnitId;
      readonly into: UnitId;
      readonly at: TileIndex;
      /** The way it faces as it fades. */
      readonly facing: number;
      readonly duration: number;
    }
  | {
      /** A capturer hops twice as the gauge over its building fills. */
      readonly kind: 'capture';
      readonly unit: UnitId;
      readonly at: TileIndex;
      /** Capture points remaining before and after, out of the ruleset's `capturePoints`. */
      readonly from: number;
      readonly to: number;
      /** The capturer's owner, whose colours the gauge fills in. */
      readonly owner: PlayerIndex;
      /** Height of the hops, in grid units; 0 with reduced motion. */
      readonly hop: number;
      readonly duration: number;
    }
  | {
      /** A captured building's colours wipe from its old owner to its new one. */
      readonly kind: 'claim';
      readonly at: TileIndex;
      readonly from: PlayerIndex;
      readonly to: PlayerIndex;
      /** True for a burst over the building; off with reduced motion. */
      readonly burst: boolean;
      readonly duration: number;
    }
  | {
      /** Units that have acted fade into the acted shade, all at once. */
      readonly kind: 'dim';
      readonly units: readonly UnitId[];
      /** Where each stands, in the same order. */
      readonly tiles: readonly TileIndex[];
      readonly duration: number;
    }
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
  /** Curves at bends, bobbing, hops and the capture burst; off for reduced motion. */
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
function slide(
  plan: Plan,
  unit: UnitId,
  tiles: readonly TileIndex[],
  fadeIn = false,
): Tween | null {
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
    fadeIn,
    duration: motion.duration,
  };
}

/** How high a capturer hops, in grid units. */
const HOP_HEIGHT = 10;

/**
 * A capturer at `at` hops as the gauge fills from the points the building had
 * left before the action to the `remaining` points after it.
 */
function capture(plan: Plan, unit: UnitId, at: TileIndex, remaining: number): Tween | null {
  const capturer = plan.next.units[unit] ?? plan.previous.units[unit];
  if (capturer === undefined) return null;
  return {
    kind: 'capture',
    unit,
    at,
    from: plan.previous.capture[at]!,
    to: remaining,
    owner: capturer.owner,
    hop: plan.flourish ? HOP_HEIGHT : 0,
    duration: MOTION_TIMING.captureGauge * plan.scale,
  };
}

/** The way a unit faces as it arrives at the end of `arrival`. */
function arrivalFacing(plan: Plan, arrival: Extract<Tween, { kind: 'slide' }>): number {
  const owner = (plan.previous.units[arrival.unit] ?? plan.next.units[arrival.unit])!.owner;
  return travelFacing(arrival.path.pointAt(arrival.path.length, pathPoint()).facing, owner);
}

/** A unit that has just arrived settles where it stopped, unless motion is reduced. */
function settle(plan: Plan, arrival: Tween | null): Tween | null {
  if (arrival?.kind !== 'slide' || !plan.flourish) return null;
  const facing = arrivalFacing(plan, arrival);
  const duration = MOTION_TIMING.settle * plan.scale;
  return { kind: 'settle', unit: arrival.unit, at: arrival.to, facing, duration };
}

/**
 * The units that acted in this action and are still on the map: they had not
 * moved before it and have after it. They fade into the acted shade together.
 */
function dim(plan: Plan): Tween | null {
  const { previous, next } = plan;
  const units: UnitId[] = [];
  const tiles: TileIndex[] = [];
  for (const key in next.units) {
    const unit = next.units[key as unknown as UnitId]!;
    const before = previous.units[unit.id];
    if (!unit.moved || before === undefined || before.moved) continue;
    if (unit.pos === NO_TILE || unit.owner !== next.activePlayer) continue;
    units.push(unit.id);
    tiles.push(unit.pos);
  }
  if (units.length === 0) return null;
  return { kind: 'dim', units, tiles, duration: MOTION_TIMING.dim * plan.scale };
}

function tweensFor(plan: Plan, events: readonly GameEvent[]): Tween[] {
  const { next, scale } = plan;
  const tweens: Tween[] = [];
  const add = (tween: Tween | null) => {
    if (tween !== null) tweens.push(tween);
  };
  // A unit that boards a transport or joins a unit fades into it instead of settling.
  const absorbed = new Set<UnitId>();
  for (const event of events) {
    if (event.type === 'Loaded' || event.type === 'Joined') absorbed.add(event.unit);
  }
  for (const event of events) {
    switch (event.type) {
      case 'UnitMoved': {
        const arrival = slide(plan, event.unit, [event.from, ...event.path]);
        add(arrival);
        if (!absorbed.has(event.unit)) add(settle(plan, arrival));
        break;
      }
      case 'Unloaded': {
        const carrier = next.units[event.from];
        if (carrier === undefined) break;
        const arrival = slide(plan, event.unit, [carrier.pos, event.to], true);
        add(arrival);
        add(settle(plan, arrival));
        break;
      }
      case 'Loaded':
      case 'Joined': {
        const host = next.units[event.into];
        if (host === undefined || host.pos === NO_TILE) break;
        // It keeps facing the way it arrived, if it moved to get there.
        let arrival: Tween | undefined;
        for (const tween of tweens) {
          if (tween.kind === 'slide' && tween.unit === event.unit) arrival = tween;
        }
        const mover = plan.previous.units[event.unit];
        const facing =
          arrival?.kind === 'slide'
            ? arrivalFacing(plan, arrival)
            : sideFacing(mover?.owner ?? host.owner);
        add({
          kind: 'fadeInto',
          unit: event.unit,
          into: event.into,
          at: host.pos,
          facing,
          duration: MOTION_TIMING.fade * scale,
        });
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
        add(capture(plan, event.unit, event.at, event.remaining));
        break;
      case 'Captured': {
        const unit = next.occupant[event.at];
        if (unit !== undefined && unit !== NO_UNIT) add(capture(plan, unit, event.at, 0));
        add({
          kind: 'claim',
          at: event.at,
          from: plan.previous.owner[event.at]!,
          to: event.by,
          burst: plan.flourish,
          duration: MOTION_TIMING.colourWipe * scale,
        });
        break;
      }
      case 'UnitDestroyed':
        add({ kind: 'puff', unit: event.unit, at: event.at, duration: PUFF_MS * scale });
        break;
      default:
        break;
    }
  }
  add(dim(plan));
  return tweens;
}

/**
 * Transient animation state for the action that was just applied. While it plays,
 * the renderer draws the state from *before* the action, adjusted by what has
 * played so far (`settled`, `hidden`, `claimed`) and the tween in progress. It is
 * never part of game state and can be dropped at any time without affecting the
 * game. It also holds the camera glide, which outlives any one action.
 */
export class Playback {
  /** State to draw while playing: the one before the action. */
  base: GameState | null = null;
  /** Units that have finished moving, and the tile they now stand on. */
  readonly settled = new Map<UnitId, TileIndex>();
  /** Units that have been destroyed, or have boarded or joined another, so far. */
  readonly hidden = new Set<UnitId>();
  /** Buildings captured so far, and their new owners. */
  readonly claimed = new Map<TileIndex, PlayerIndex>();
  current: Tween | null = null;
  /** Progress of `current`, 0..1. */
  progress = 0;

  private queue: Tween[] = [];
  private index = 0;
  private startedAt = 0;

  /**
   * The camera glide in progress: where it came from, when it started and how
   * long it takes. The store holds where it is going, so it changes once.
   */
  private glideFrom: Camera | null = null;
  private glideStart = 0;
  private glideTime = 0;

  /** Starts a glide from `from`, the camera as drawn now, to wherever the store's camera is. */
  startGlide(from: Camera, now: number, duration: number): void {
    if (duration > 0) {
      this.glideFrom = from;
      this.glideStart = now;
      this.glideTime = duration;
    } else {
      this.glideFrom = null;
    }
  }

  /** Ends any glide at once: the camera is then where the store says. */
  stopGlide(): void {
    this.glideFrom = null;
  }

  /** True while a glide is under way at `now`. */
  gliding(now: number): boolean {
    return this.glideFrom !== null && now - this.glideStart < this.glideTime;
  }

  /** The camera to draw at `now`, gliding toward `target`, the store's camera. */
  cameraAt(target: Camera, now: number): Camera {
    if (this.glideFrom === null) return target;
    const progress = (now - this.glideStart) / this.glideTime;
    if (progress >= 1) {
      this.glideFrom = null;
      return target;
    }
    return glideCamera(this.glideFrom, target, progress);
  }

  get active(): boolean {
    return this.base !== null;
  }

  /** Everything the action plays, in order. */
  get tweens(): readonly Tween[] {
    return this.queue;
  }

  /** True if the tween in progress draws unit `id`, so it is not drawn where it stands. */
  draws(id: UnitId): boolean {
    const current = this.current;
    if (current === null) return false;
    switch (current.kind) {
      case 'puff':
      case 'claim':
        return false;
      case 'dim':
        return current.units.includes(id);
      case 'fadeInto':
        return current.unit === id || current.into === id;
      default:
        return current.unit === id;
    }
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

  /** Stops at once and forgets what played. */
  stop(): void {
    this.end();
    this.queue = [];
    this.settled.clear();
    this.hidden.clear();
    this.claimed.clear();
  }

  /** Stops drawing, keeping what played until the next action. */
  private end(): void {
    this.base = null;
    this.current = null;
  }

  /** Advances to `now`. Returns true while there is still something to draw. */
  update(now: number): boolean {
    while (this.current !== null) {
      const elapsed = now - this.startedAt;
      if (elapsed < this.current.duration) {
        this.progress = elapsed / this.current.duration;
        return true;
      }
      this.complete(this.current);
      if (this.index + 1 >= this.queue.length) {
        this.end();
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

  /**
   * Skips to the end: applies what every tween still to play leaves behind
   * (units settled where they stop, units gone, buildings in new colours), as
   * playing to the end would, and stops drawing. The glide ends too.
   */
  finish(): void {
    this.glideFrom = null;
    if (this.current === null) return;
    for (let i = this.index; i < this.queue.length; i++) {
      const tween = this.queue[i]!;
      if (tween.kind === 'puff') this.hidden.add(tween.unit);
      this.complete(tween);
    }
    this.end();
  }

  /** What a tween leaves behind once it has played. */
  private complete(tween: Tween): void {
    if (tween.kind === 'slide') this.settled.set(tween.unit, tween.to);
    else if (tween.kind === 'fadeInto') this.hidden.add(tween.unit);
    else if (tween.kind === 'claim') this.claimed.set(tween.at, tween.to);
  }
}

export const playback = new Playback();
