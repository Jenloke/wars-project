import type { TileIndex } from '@tactics/engine';

/**
 * How things move on the map, as pure functions of time and distance: the path
 * a sliding unit follows and how fast it goes along it. The playback decides
 * what moves; the renderer asks these where it is.
 */

/** How long a slide takes per tile. */
export const SLIDE_MS_PER_TILE = 70;
/** An attacker lunges at its target and back. */
export const BUMP_MS = 180;
/** A capturer hops on its building. */
export const HOP_MS = 260;
/** A destroyed unit goes up in smoke. */
export const PUFF_MS = 320;

/** A point on a path, in tiles from the map's top-left corner, and the way it is heading. */
export interface PathPoint {
  /** Where a unit there is drawn: the top-left corner of the tile it would fill. */
  x: number;
  y: number;
  /** Direction of travel, a unit vector. */
  dx: number;
  dy: number;
  /**
   * The way a unit there faces: 1 right, -1 left, the way it last moved sideways;
   * 0 if it has only moved up or down so far, when it keeps its own facing.
   */
  facing: number;
}

export function pathPoint(): PathPoint {
  return { x: 0, y: 0, dx: 0, dy: 0, facing: 0 };
}

// One row of the segment table: a straight line, or a quarter circle at a bend.
const KIND = 0;
/** Line: its start. Arc: the centre of its bend tile. */
const AX = 1;
const AY = 2;
/** Line: its direction. Arc: the direction it enters by. */
const UX = 3;
const UY = 4;
/** Arc: the direction it leaves by. */
const VX = 5;
const VY = 6;
/** Arc: its radius, in tiles. */
const RADIUS = 7;
/** Distance along the path to the segment's start, and the segment's length, in tiles. */
const START = 8;
const LENGTH = 9;
/** Facing on reaching the segment (see `PathPoint.facing`). */
const FACING = 10;
const STRIDE = 11;

const LINE = 0;
const ARC = 1;

/**
 * The line a sliding unit follows through the centres of its tiles, with each
 * bend replaced by a quarter circle of radius `radius` tiles. The radius is at
 * most half a tile, so a curve stays inside its bend tile and never crosses a
 * tile that is not on the path. Made once per slide, as a small table.
 */
export class SlidePath {
  /** Total length, in tiles. */
  readonly length: number;
  private readonly table: Float32Array;
  private readonly count: number;
  private readonly endX: number;
  private readonly endY: number;
  /** Segment the last point was found in, where the next search starts. */
  private hint = 0;

  /**
   * `tiles` are the tiles visited in order, starting with the one the unit
   * leaves, on a map `width` tiles wide; `radius` is in tiles, 0 to 0.5.
   */
  constructor(tiles: readonly TileIndex[], width: number, radius: number) {
    const r = Math.max(0, Math.min(0.5, radius));
    const n = tiles.length;
    const table = new Float32Array(Math.max(1, 2 * n - 1) * STRIDE);
    let count = 0;
    let facing = 0;
    const x = (i: number) => tiles[i]! % width;
    const y = (i: number) => Math.floor(tiles[i]! / width);
    const push = (
      kind: number,
      ax: number,
      ay: number,
      ux: number,
      uy: number,
      vx: number,
      vy: number,
      radius: number,
      length: number,
    ) => {
      if (length <= 0) return;
      const row = count * STRIDE;
      const start = count === 0 ? 0 : table[row - STRIDE + START]! + table[row - STRIDE + LENGTH]!;
      table.set([kind, ax, ay, ux, uy, vx, vy, radius, start, length, facing], row);
      count++;
      // The facing a unit has on leaving the segment: the way it last moved sideways.
      if (vx !== 0) facing = Math.sign(vx);
      else if (ux !== 0) facing = Math.sign(ux);
    };

    this.endX = n > 0 ? x(n - 1) : 0;
    this.endY = n > 0 ? y(n - 1) : 0;
    // The current straight run starts at (lineX, lineY).
    let lineX = this.endX;
    let lineY = this.endY;
    if (n > 0) {
      lineX = x(0);
      lineY = y(0);
    }
    for (let i = 1; i < n; i++) {
      const ux = x(i) - x(i - 1);
      const uy = y(i) - y(i - 1);
      const last = i === n - 1;
      const vx = last ? 0 : x(i + 1) - x(i);
      const vy = last ? 0 : y(i + 1) - y(i);
      if (!last && vx === ux && vy === uy) continue; // straight on
      // A bend turns a quarter; going back the way it came turns on the spot.
      const turn = !last && vx * ux + vy * uy === 0 ? r : 0;
      const endX = x(i) - ux * turn;
      const endY = y(i) - uy * turn;
      push(LINE, lineX, lineY, ux, uy, ux, uy, 0, Math.abs(endX - lineX) + Math.abs(endY - lineY));
      if (turn > 0) push(ARC, x(i), y(i), ux, uy, vx, vy, turn, (Math.PI / 2) * turn);
      lineX = x(i) + vx * turn;
      lineY = y(i) + vy * turn;
    }
    this.table = table;
    this.count = count;
    this.length =
      count === 0
        ? 0
        : table[(count - 1) * STRIDE + START]! + table[(count - 1) * STRIDE + LENGTH]!;
  }

  /** The point `distance` tiles along the path, written into `out`. */
  pointAt(distance: number, out: PathPoint): PathPoint {
    const table = this.table;
    if (this.count === 0) {
      out.x = this.endX;
      out.y = this.endY;
      out.dx = 0;
      out.dy = 0;
      out.facing = 0;
      return out;
    }
    if (distance >= this.length) {
      // Exactly on the last tile, whatever rounding the table holds.
      const row = (this.count - 1) * STRIDE;
      out.x = this.endX;
      out.y = this.endY;
      out.dx = table[row + VX]!;
      out.dy = table[row + VY]!;
      out.facing = out.dx !== 0 ? Math.sign(out.dx) : table[row + FACING]!;
      return out;
    }
    const along = Math.max(0, distance);
    let i = this.hint;
    if (i >= this.count || table[i * STRIDE + START]! > along) i = 0;
    while (
      i < this.count - 1 &&
      table[i * STRIDE + START]! + table[i * STRIDE + LENGTH]! <= along
    ) {
      i++;
    }
    this.hint = i;
    const row = i * STRIDE;
    const s = along - table[row + START]!;
    const ax = table[row + AX]!;
    const ay = table[row + AY]!;
    const ux = table[row + UX]!;
    const uy = table[row + UY]!;
    if (table[row + KIND] === LINE) {
      out.x = ax + ux * s;
      out.y = ay + uy * s;
      out.dx = ux;
      out.dy = uy;
    } else {
      // From (centre - r·u) round to (centre + r·v), about the corner between them.
      const r = table[row + RADIUS]!;
      const vx = table[row + VX]!;
      const vy = table[row + VY]!;
      const angle = s / r;
      const sin = Math.sin(angle);
      const cos = Math.cos(angle);
      out.x = ax + r * (ux * (sin - 1) + vx * (1 - cos));
      out.y = ay + r * (uy * (sin - 1) + vy * (1 - cos));
      out.dx = ux * cos + vx * sin;
      out.dy = uy * cos + vy * sin;
    }
    out.facing = Math.abs(out.dx) > 1e-6 ? Math.sign(out.dx) : table[row + FACING]!;
    return out;
  }
}

/** How far along its path a slide is over time. */
export interface Travel {
  /** How long it takes, in milliseconds. */
  readonly duration: number;
  /** Distance travelled after `time` milliseconds, in tiles: 0 to the path's length. */
  distanceAt(time: number): number;
}

/** A slide at one steady speed, `msPerTile` milliseconds a tile. */
export function steadyTravel(length: number, msPerTile: number): Travel {
  const duration = length * msPerTile;
  return {
    duration,
    distanceAt: (time) => (time >= duration ? length : Math.max(0, time / msPerTile)),
  };
}
