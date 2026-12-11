/** A rectangle of the view, in device pixels. */
export interface Strip {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * The parts of a `width` x `height` layer left uncovered when its picture is
 * moved by (dx, dy) pixels: a strip down the side it moved away from, and one
 * across the top or bottom, not counting the corner the first already covers.
 * None when it did not move; null when it moved too far for anything to be
 * kept, so the whole layer must be drawn again.
 */
export function uncoveredStrips(
  dx: number,
  dy: number,
  width: number,
  height: number,
): Strip[] | null {
  if (Math.abs(dx) >= width || Math.abs(dy) >= height) return null;
  const strips: Strip[] = [];
  if (dx > 0) strips.push({ x: 0, y: 0, width: dx, height });
  else if (dx < 0) strips.push({ x: width + dx, y: 0, width: -dx, height });
  const left = Math.max(0, dx);
  const across = width - Math.abs(dx);
  if (dy > 0) strips.push({ x: left, y: 0, width: across, height: dy });
  else if (dy < 0) strips.push({ x: left, y: height + dy, width: across, height: -dy });
  return strips;
}
