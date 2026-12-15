import { describe, expect, it } from 'vitest';
import { pathPoint, SlidePath, steadyTravel, type PathPoint } from '../src/render/motion';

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

describe('steady travel', () => {
  it('covers the path at one speed and arrives exactly at its duration', () => {
    const travel = steadyTravel(4, 70);
    expect(travel.duration).toBe(280);
    expect(travel.distanceAt(0)).toBe(0);
    expect(travel.distanceAt(140)).toBe(2);
    expect(travel.distanceAt(280)).toBe(4);
    expect(travel.distanceAt(1000)).toBe(4);
  });
});
