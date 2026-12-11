import { describe, expect, it } from 'vitest';
import { uncoveredStrips, type Strip } from '../src/render/layerScroll';

/** Every pixel of a 20 x 10 view that the strips cover, with how often. */
function coverage(strips: readonly Strip[]): number[] {
  const hits = new Array<number>(20 * 10).fill(0);
  for (const strip of strips) {
    for (let y = strip.y; y < strip.y + strip.height; y++) {
      for (let x = strip.x; x < strip.x + strip.width; x++) hits[y * 20 + x]!++;
    }
  }
  return hits;
}

describe('scrolling the terrain layer', () => {
  it('redraws only the strip a pan uncovers', () => {
    expect(uncoveredStrips(3, 0, 20, 10)).toEqual([{ x: 0, y: 0, width: 3, height: 10 }]);
    expect(uncoveredStrips(-3, 0, 20, 10)).toEqual([{ x: 17, y: 0, width: 3, height: 10 }]);
    expect(uncoveredStrips(0, 2, 20, 10)).toEqual([{ x: 0, y: 0, width: 20, height: 2 }]);
    expect(uncoveredStrips(0, -2, 20, 10)).toEqual([{ x: 0, y: 8, width: 20, height: 2 }]);
    expect(uncoveredStrips(0, 0, 20, 10)).toEqual([]);
  });

  it('covers every uncovered pixel of a diagonal pan exactly once, and nothing kept', () => {
    for (const [dx, dy] of [
      [3, 2],
      [-3, 2],
      [3, -2],
      [-4, -5],
    ] as const) {
      const hits = coverage(uncoveredStrips(dx, dy, 20, 10)!);
      for (let y = 0; y < 10; y++) {
        for (let x = 0; x < 20; x++) {
          // A pixel keeps its picture if it came from somewhere inside the view.
          const kept = x - dx >= 0 && x - dx < 20 && y - dy >= 0 && y - dy < 10;
          expect(hits[y * 20 + x], `${dx},${dy} at ${x},${y}`).toBe(kept ? 0 : 1);
        }
      }
    }
  });

  it('draws everything again after a jump larger than the view', () => {
    expect(uncoveredStrips(20, 0, 20, 10)).toBeNull();
    expect(uncoveredStrips(0, -10, 20, 10)).toBeNull();
  });
});
