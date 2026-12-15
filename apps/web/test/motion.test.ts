import { describe, expect, it } from 'vitest';
import {
  bobAt,
  pathPoint,
  sideFacing,
  SlidePath,
  strideFrame,
  travel,
  travelFacing,
  type PathPoint,
  type Travel,
} from '../src/render/motion';

const WIDTH = 10;
const tile = (x: number, y: number) => y * WIDTH + x;
/** Tiles as (x, y) pairs, for reading paths in tests. */
const tiles = (...cells: [number, number][]) => cells.map(([x, y]) => tile(x, y));

function at(path: SlidePath, distance: number): PathPoint {
  return path.pointAt(distance, pathPoint());
}

/** Points every `step` tiles along the path, both ends included. */
function sample(path: SlidePath, step = 0.01): PathPoint[] {
  const points: PathPoint[] = [];
  for (let d = 0; d < path.length; d += step) points.push(at(path, d));
  points.push(at(path, path.length));
  return points;
}

/** North, then bends east, south and west. */
const WINDING = tiles([2, 2], [2, 1], [3, 1], [4, 1], [4, 2], [4, 3], [3, 3]);

describe('slide paths', () => {
  it('follow the grid exactly with no curve', () => {
    const path = new SlidePath(WINDING, WIDTH, 0);
    expect(path.length).toBe(WINDING.length - 1);
    WINDING.forEach((step, i) => {
      expect(at(path, i)).toMatchObject({ x: step % WIDTH, y: Math.floor(step / WIDTH) });
    });
    // Half-way between two tiles is on the line between them.
    expect(at(path, 1.5)).toMatchObject({ x: 2.5, y: 1, dx: 1, dy: 0 });
  });

  it('curve at bends without leaving the tiles of the path', () => {
    for (const radius of [0.1, 0.25, 0.5]) {
      const path = new SlidePath(WINDING, WIDTH, radius);
      for (const point of sample(path)) {
        const inside = WINDING.some((step) => {
          const x = step % WIDTH;
          const y = Math.floor(step / WIDTH);
          return Math.abs(point.x - x) <= 0.5 + 1e-6 && Math.abs(point.y - y) <= 0.5 + 1e-6;
        });
        expect(inside, `(${point.x}, ${point.y}) at radius ${radius}`).toBe(true);
      }
    }
  });

  it('pass through the centres of tiles on straight legs', () => {
    const path = new SlidePath(tiles([0, 0], [1, 0], [2, 0], [3, 0], [3, 1], [3, 2]), WIDTH, 0.5);
    // Straight on through (1, 0) and (2, 0); the curve starts half a tile before (3, 0).
    expect(at(path, 1)).toMatchObject({ x: 1, y: 0 });
    expect(at(path, 2)).toMatchObject({ x: 2, y: 0 });
    expect(at(path, 2.4).y).toBe(0);
    expect(at(path, path.length)).toMatchObject({ x: 3, y: 2 });
    for (const point of sample(path)) {
      if (point.x <= 2.5) expect(point.y).toBe(0);
    }
  });

  it('are as long as their segments, and continuous along them', () => {
    const radius = 0.3;
    const path = new SlidePath(WINDING, WIDTH, radius);
    // Six steps and three bends, each cutting a corner of 2r with a quarter circle.
    const expected = 6 - 3 * (2 * radius - (Math.PI / 2) * radius);
    expect(path.length).toBeCloseTo(expected, 5);
    const points = sample(path, 0.001);
    let walked = 0;
    for (let i = 1; i < points.length; i++) {
      const step = Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y);
      expect(step).toBeLessThan(0.0011);
      walked += step;
    }
    expect(walked).toBeCloseTo(path.length, 3);
    // Directions stay unit vectors through the curves.
    for (const point of points) expect(Math.hypot(point.dx, point.dy)).toBeCloseTo(1, 5);
  });

  it('end exactly on the last tile, and start on the first', () => {
    const path = new SlidePath(WINDING, WIDTH, 0.5);
    expect(at(path, path.length)).toMatchObject({ x: 3, y: 3 });
    expect(at(path, path.length + 5)).toMatchObject({ x: 3, y: 3 });
    expect(at(path, 0)).toMatchObject({ x: 2, y: 2 });
    expect(at(path, -1)).toMatchObject({ x: 2, y: 2 });
    // A path of one tile goes nowhere.
    const still = new SlidePath([tile(5, 5)], WIDTH, 0.5);
    expect(still.length).toBe(0);
    expect(at(still, 1)).toMatchObject({ x: 5, y: 5 });
  });

  it('turn on the spot to go back the way they came', () => {
    const path = new SlidePath(tiles([1, 1], [2, 1], [1, 1]), WIDTH, 0.5);
    expect(path.length).toBe(2);
    expect(at(path, 1)).toMatchObject({ x: 2, y: 1 });
    expect(at(path, 1.5)).toMatchObject({ x: 1.5, y: 1, dx: -1 });
  });

  it('face the way they last went sideways', () => {
    for (const radius of [0, 0.5]) {
      const path = new SlidePath(WINDING, WIDTH, radius);
      // North first: no sideways move yet, so the unit keeps its own facing.
      expect(at(path, 0.25).facing).toBe(0);
      // East.
      expect(at(path, 2).facing).toBe(1);
      // South keeps facing east.
      expect(at(path, 4).facing).toBe(1);
      // West.
      expect(at(path, path.length - 0.2).facing).toBe(-1);
      expect(at(path, path.length).facing).toBe(-1);
    }
  });
});

describe('facing', () => {
  it('is right on eastward legs, left on westward ones and unchanged on vertical ones', () => {
    const path = new SlidePath(WINDING, WIDTH, 0.5);
    for (const owner of [0, 1]) {
      // North first: the unit keeps its side's facing until it goes sideways.
      expect(travelFacing(at(path, 0.25).facing, owner)).toBe(sideFacing(owner));
      expect(travelFacing(at(path, 2).facing, owner)).toBe(1);
      expect(travelFacing(at(path, 4).facing, owner)).toBe(1);
      expect(travelFacing(at(path, path.length).facing, owner)).toBe(-1);
    }
  });

  it('is the side’s once settled: even seats face right and odd seats left', () => {
    expect([0, 1, 2, 3].map(sideFacing)).toEqual([1, -1, 1, -1]);
  });
});

const TIMING = { speedUp: 0.35, slowDown: 0.5, longestSlide: 850 };

/** Distance at every millisecond of a travel, its end included. */
function distances(motion: Travel): number[] {
  const out: number[] = [];
  for (let t = 0; t < motion.duration; t += 0.25) out.push(motion.distanceAt(t));
  out.push(motion.distanceAt(motion.duration));
  return out;
}

describe('the speed profile', () => {
  const cases: [length: number, speed: number][] = [
    [1, 10],
    [Math.PI / 4, 14],
    [2, 12],
    [3.6, 10],
    [6, 14],
    [9.5, 11],
    [30, 10],
  ];

  it('starts and ends at rest and arrives exactly at its duration', () => {
    for (const [length, speed] of cases) {
      const motion = travel(length, speed, TIMING);
      expect(motion.distanceAt(0)).toBe(0);
      expect(motion.paceAt(0)).toBe(0);
      expect(motion.paceAt(motion.duration)).toBe(0);
      expect(motion.distanceAt(motion.duration)).toBe(length);
      expect(motion.distanceAt(motion.duration + 100)).toBe(length);
      // Coming to rest: the last millisecond covers almost nothing.
      expect(length - motion.distanceAt(motion.duration - 1)).toBeLessThan(0.001);
      expect(motion.distanceAt(1)).toBeLessThan(0.001);
    }
  });

  it('never goes backwards and never beats its cruising speed', () => {
    for (const [length, speed] of cases) {
      const motion = travel(length, speed, TIMING);
      const points = distances(motion);
      for (let i = 1; i < points.length; i++) {
        const step = points[i]! - points[i - 1]!;
        expect(step).toBeGreaterThanOrEqual(0);
        expect(step / 0.25).toBeLessThanOrEqual(motion.cruise * 1.0001);
      }
      for (let t = 0; t <= motion.duration; t += 1) {
        expect(motion.paceAt(t)).toBeGreaterThanOrEqual(0);
        expect(motion.paceAt(t)).toBeLessThanOrEqual(1);
      }
    }
  });

  it('cruises at the unit’s speed between speeding up and slowing down', () => {
    const motion = travel(6, 12, TIMING);
    expect(motion.cruise).toBeCloseTo(12 / 1000, 9);
    // Speeding up over 0.35 tile and slowing over 0.5 take twice as long as cruising them.
    expect(motion.duration).toBeCloseTo(((6 + 0.35 + 0.5) / 12) * 1000, 6);
    const halfway = motion.duration / 2;
    expect(motion.paceAt(halfway)).toBe(1);
    expect(motion.paceAt(10)).toBeLessThan(1);
    expect(motion.paceAt(motion.duration - 10)).toBeLessThan(1);
  });

  it('drives a long path faster so no slide takes more than the longest', () => {
    const long = travel(30, 10, TIMING);
    expect(long.duration).toBe(850);
    expect(long.cruise).toBeGreaterThan(10 / 1000);
    expect(long.distanceAt(850)).toBe(30);
    expect(travel(3, 10, TIMING).duration).toBeLessThan(850);
  });

  it('eases a one-tile move as one curve that never reaches cruising speed', () => {
    for (const speed of [10, 14]) {
      const motion = travel(1, speed, TIMING);
      let fastest = 0;
      for (let t = 0; t <= motion.duration; t += 1) fastest = Math.max(fastest, motion.paceAt(t));
      expect(fastest).toBeGreaterThan(0.5);
      expect(fastest).toBeLessThan(1);
      // Symmetric: half-way through in time is half-way along.
      expect(motion.distanceAt(motion.duration / 2)).toBeCloseTo(0.5, 9);
    }
  });

  it('scales its time with the speed setting', () => {
    const normal = travel(5, 12, TIMING);
    const fast = travel(5, 12, TIMING, 0.5);
    expect(fast.duration).toBeCloseTo(normal.duration / 2, 9);
    expect(fast.distanceAt(fast.duration / 3)).toBeCloseTo(
      normal.distanceAt(normal.duration / 3),
      9,
    );
    expect(travel(30, 10, TIMING, 0.5).duration).toBe(425);
  });
});

describe('gait', () => {
  const style = { bob: 1.5, stride: 0.5 };

  it('swaps frames once per stride of distance', () => {
    expect(strideFrame(0, 0.5)).toBe(0);
    expect(strideFrame(0.49, 0.5)).toBe(0);
    expect(strideFrame(0.5, 0.5)).toBe(1);
    expect(strideFrame(1.2, 0.5)).toBe(2);
    expect(strideFrame(1.2, 1.5)).toBe(0);
    // Wheels turn twice as often as feet over the same ground.
    expect(strideFrame(2, 0.25)).toBe(2 * strideFrame(2, 0.5));
  });

  it('bobs once per stride at full speed, and not at all at rest', () => {
    expect(bobAt(0, 1, style)).toBe(0);
    expect(bobAt(0.25, 1, style)).toBeCloseTo(1.5, 9);
    expect(bobAt(0.5, 1, style)).toBeCloseTo(0, 9);
    expect(bobAt(0.25, 0.5, style)).toBeCloseTo(0.75, 9);
    for (const distance of [0, 0.1, 0.25, 0.7, 3.3]) expect(bobAt(distance, 0, style)).toBe(0);
    // A slide is at rest at both ends, so it neither starts nor stops in the air.
    const motion = travel(3.3, 10, TIMING);
    expect(bobAt(motion.distanceAt(motion.duration), motion.paceAt(motion.duration), style)).toBe(
      0,
    );
    for (let t = 0; t <= motion.duration; t += 5) {
      const bob = bobAt(motion.distanceAt(t), motion.paceAt(t), style);
      expect(bob).toBeGreaterThanOrEqual(0);
      expect(bob).toBeLessThanOrEqual(style.bob);
    }
  });
});
