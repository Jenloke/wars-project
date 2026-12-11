import { variantId, type Sprite, type SpriteLibrary } from './library';
import { GRID, type SpriteFrame } from './svg';

/**
 * Pieces of a surface drawn on the corner grid: a grid offset from the tiles by
 * half a tile, so each cell has the centres of four tiles at its corners. A
 * cell's piece is picked by a mask of which corners lie in the surface.
 */
export const CORNER_NW = 1;
export const CORNER_NE = 2;
export const CORNER_SE = 4;
export const CORNER_SW = 8;

/** Number of corner masks, 0 (no corner in the surface) to 15 (all four). */
export const MASK_COUNT = 16;

/** The mask of a piece after a quarter turn clockwise: each corner moves to the next. */
export function rotateMask(mask: number): number {
  return ((mask << 1) | (mask >> 3)) & 15;
}

/**
 * A frame turned `turns` quarter turns clockwise about the middle of its
 * square: each turn takes point (x, y) to (48 - y, x), so the top-left corner
 * goes to the top right.
 */
export function rotateFrame(frame: SpriteFrame, turns: number): SpriteFrame {
  if (frame.height !== GRID) throw new Error('Only a square frame can be turned');
  let polygons = frame.polygons;
  for (let turn = 0; turn < ((turns % 4) + 4) % 4; turn++) {
    polygons = polygons.map((polygon) => {
      const points: number[] = [];
      for (let i = 0; i < polygon.points.length; i += 2) {
        points.push(GRID - polygon.points[i + 1]!, polygon.points[i]!);
      }
      return { ...polygon, points };
    });
  }
  return { ...frame, polygons };
}

/** One frame painting `under`'s polygons, then `over`'s. */
export function unionFrames(under: SpriteFrame, over: SpriteFrame): SpriteFrame {
  return { ...under, polygons: [...under.polygons, ...over.polygons] };
}

/** True if `id` is drawn art, not a piece made from other art. */
function drawn(library: SpriteLibrary, id: string): boolean {
  return library.has(id) && !library.isDerived(id);
}

/**
 * Every piece of the surface whose pieces are `<prefix>.<mask>`, such as
 * `ground.grass.7`: for each of the 16 masks, its variants, variant 0 first.
 * A mask with no art is made from one that has some:
 *
 * - by turning it, the fewest quarter turns that give the mask, variants and
 *   all, so only masks 1, 3, 7 and 15 must be drawn;
 * - masks 5 and 10 (opposite corners), if no drawn piece turns into them, by
 *   laying their two single-corner pieces together.
 *
 * Drawn art always wins over a made piece, so a mask is drawn out by hand when
 * turning would move its highlights away from the light. Made pieces are added
 * to the library (`SpriteLibrary.derive`) once. Mask 0 has no piece, and a mask
 * nothing can be made for has an empty list.
 */
export function cornerPieces(library: SpriteLibrary, prefix: string): (readonly Sprite[])[] {
  const pieces: (readonly Sprite[])[] = [[]];
  const idOf = (mask: number) => `${prefix}.${mask}`;

  const turned = (mask: number): readonly Sprite[] => {
    if (drawn(library, idOf(mask))) return library.variants(idOf(mask));
    let from = mask;
    for (let turns = 1; turns < 4; turns++) {
      // Turning `from` clockwise `turns` times gives `mask`.
      from = rotateMask(rotateMask(rotateMask(from)));
      if (!drawn(library, idOf(from))) continue;
      return library.variants(idOf(from)).map((source, variant) =>
        library.derive(
          variantId(idOf(mask), variant),
          source.frames.map((frame) => rotateFrame(frame, turns)),
        ),
      );
    }
    return [];
  };

  for (let mask = 1; mask < MASK_COUNT; mask++) pieces.push(turned(mask));
  for (const [mask, a, b] of [
    [CORNER_NW | CORNER_SE, CORNER_NW, CORNER_SE],
    [CORNER_NE | CORNER_SW, CORNER_NE, CORNER_SW],
  ] as const) {
    const first = pieces[a]![0];
    const second = pieces[b]![0];
    if (pieces[mask]!.length > 0 || first === undefined || second === undefined) continue;
    const frames = first.frames.map((frame, i) =>
      unionFrames(frame, second.frames[i % second.frames.length]!),
    );
    pieces[mask] = [library.derive(idOf(mask), frames)];
  }
  return pieces;
}
