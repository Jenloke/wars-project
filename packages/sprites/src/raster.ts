import { GRID, type Polygon, type SpriteFrame } from './svg';

export interface RasterOptions {
  /** Colours for the team placeholders (light, mid, dark, deep), as 0xRRGGBB. */
  readonly ramp?: readonly number[] | undefined;
  /** Blends every painted pixel toward `rgb` by `amount` (0..1), e.g. to dim a unit. */
  readonly shade?: { readonly rgb: number; readonly amount: number } | undefined;
  /**
   * Smooth edges: each pixel takes 4 x 4 samples, so an edge pixel is as opaque
   * as the share of it the art covers. Off, a pixel is painted only when its
   * centre is inside, which gives hard edges.
   */
  readonly smooth?: boolean | undefined;
}

/**
 * Samples per pixel along each axis when rasterising smooth. The check for a
 * pixel wholly inside one polygon in `fillSmooth` is written out for 4.
 */
const SUB = 4;
const SAMPLES = SUB * SUB;

/** Crossing points of one scanline, reused between calls. */
const crossings: number[] = [];
/** One row of samples for smooth rasterising: polygon index, -1 where none. Grown as needed. */
let samples = new Int16Array(0);

/**
 * Where the scanline at height `y` (in pixels) crosses the edges of a polygon,
 * in pixels, left to right, into `crossings`. The test is half open, so a vertex
 * on the scanline is counted once and polygons sharing an edge never overlap.
 */
function scan(points: readonly number[], scale: number, y: number): void {
  crossings.length = 0;
  const count = points.length / 2;
  for (let i = 0, j = count - 1; i < count; j = i++) {
    const yi = points[2 * i + 1]! * scale;
    const yj = points[2 * j + 1]! * scale;
    if (yi <= y === yj <= y) continue;
    const xi = points[2 * i]! * scale;
    const xj = points[2 * j]! * scale;
    crossings.push(xi + ((y - yi) * (xj - xi)) / (yj - yi));
  }
  crossings.sort((left, right) => left - right);
}

/** Top and bottom of a polygon, in pixels. */
function extent(polygon: Polygon, scale: number): readonly [number, number] {
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 1; i < polygon.points.length; i += 2) {
    const y = polygon.points[i]! * scale;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return [minY, maxY];
}

/** Paints the pixels whose centres lie inside `polygon` with `rgb`, fully opaque. */
function fillCrisp(
  out: Uint8ClampedArray,
  width: number,
  height: number,
  polygon: Polygon,
  scale: number,
  rgb: number,
): void {
  const [minY, maxY] = extent(polygon, scale);
  const r = (rgb >> 16) & 255;
  const g = (rgb >> 8) & 255;
  const b = rgb & 255;
  // Rows whose pixel centres lie between the polygon's top and bottom.
  const firstRow = Math.max(0, Math.ceil(minY - 0.5));
  const lastRow = Math.min(height - 1, Math.floor(maxY - 0.5));
  for (let row = firstRow; row <= lastRow; row++) {
    scan(polygon.points, scale, row + 0.5);
    for (let k = 0; k + 1 < crossings.length; k += 2) {
      // Pixels whose centre x + 0.5 lies in [left, right).
      const from = Math.max(0, Math.ceil(crossings[k]! - 0.5));
      const to = Math.min(width - 1, Math.ceil(crossings[k + 1]! - 0.5) - 1);
      for (let col = from; col <= to; col++) {
        const at = (row * width + col) * 4;
        out[at] = r;
        out[at + 1] = g;
        out[at + 2] = b;
        out[at + 3] = 255;
      }
    }
  }
}

/**
 * Paints all polygons with 4 x 4 samples per pixel, one row of pixels at a
 * time. Each sample takes the colour of the last polygon covering it, as
 * painting in order would, so polygons that meet inside the sprite leave no
 * seam. A pixel's alpha is the share of its samples covered and its colour the
 * mean of theirs. Only one row of samples is held, a few kilobytes.
 */
function fillSmooth(
  out: Uint8ClampedArray,
  width: number,
  height: number,
  polygons: readonly Polygon[],
  scale: number,
  colours: readonly number[],
): void {
  const across = width * SUB;
  const rowSamples = across * SUB;
  if (samples.length < rowSamples) samples = new Int16Array(rowSamples);
  const extents = polygons.map((polygon) => extent(polygon, scale));

  for (let row = 0; row < height; row++) {
    let painted = false;
    for (let p = 0; p < polygons.length; p++) {
      const [top, bottom] = extents[p]!;
      if (bottom <= row || top >= row + 1) continue;
      if (!painted) {
        samples.fill(-1, 0, rowSamples);
        painted = true;
      }
      for (let sub = 0; sub < SUB; sub++) {
        scan(polygons[p]!.points, scale, row + (sub + 0.5) / SUB);
        const start = sub * across;
        for (let k = 0; k + 1 < crossings.length; k += 2) {
          // Samples whose centre lies in [left, right), on a grid SUB times finer.
          const from = Math.max(0, Math.ceil(crossings[k]! * SUB - 0.5));
          const to = Math.min(across, Math.ceil(crossings[k + 1]! * SUB - 0.5));
          if (to > from) samples.fill(p, start + from, start + to);
        }
      }
    }
    if (!painted) continue;

    const rowAt = row * width * 4;
    for (let col = 0; col < width; col++) {
      // Most pixels lie wholly inside one polygon, or outside them all.
      const c = col * SUB;
      const first = samples[c]!;
      if (
        samples[c + 1] === first &&
        samples[c + 2] === first &&
        samples[c + 3] === first &&
        samples[across + c] === first &&
        samples[across + c + 1] === first &&
        samples[across + c + 2] === first &&
        samples[across + c + 3] === first &&
        samples[2 * across + c] === first &&
        samples[2 * across + c + 1] === first &&
        samples[2 * across + c + 2] === first &&
        samples[2 * across + c + 3] === first &&
        samples[3 * across + c] === first &&
        samples[3 * across + c + 1] === first &&
        samples[3 * across + c + 2] === first &&
        samples[3 * across + c + 3] === first
      ) {
        if (first < 0) continue;
        const rgb = colours[first]!;
        const at = rowAt + col * 4;
        out[at] = (rgb >> 16) & 255;
        out[at + 1] = (rgb >> 8) & 255;
        out[at + 2] = rgb & 255;
        out[at + 3] = 255;
        continue;
      }
      let covered = 0;
      let r = 0;
      let g = 0;
      let b = 0;
      for (let sub = 0; sub < SUB; sub++) {
        const start = sub * across + col * SUB;
        for (let k = 0; k < SUB; k++) {
          const p = samples[start + k]!;
          if (p < 0) continue;
          const rgb = colours[p]!;
          covered++;
          r += (rgb >> 16) & 255;
          g += (rgb >> 8) & 255;
          b += rgb & 255;
        }
      }
      if (covered === 0) continue;
      const at = (row * width + col) * 4;
      out[at] = Math.round(r / covered);
      out[at + 1] = Math.round(g / covered);
      out[at + 2] = Math.round(b / covered);
      out[at + 3] = Math.round((covered * 255) / SAMPLES);
    }
  }
}

function mix(rgb: number, toward: number, amount: number): number {
  let out = 0;
  for (let shift = 16; shift >= 0; shift -= 8) {
    const from = (rgb >> shift) & 255;
    const to = (toward >> shift) & 255;
    out |= Math.round(from + (to - from) * amount) << shift;
  }
  return out;
}

/** Height in pixels of `frame` rasterised `size` pixels wide. */
export function rasterHeight(frame: SpriteFrame, size: number): number {
  return Math.round((size * frame.height) / GRID);
}

/**
 * Paints a sprite frame into a new RGBA buffer `size` pixels wide and, for a
 * sprite one tile tall, as many high; a taller one is scaled to match
 * (`rasterHeight`). Polygons are painted in order.
 * By default edges are hard: a pixel takes a polygon's colour when its centre
 * lies inside it, the same rule as SVG `shape-rendering="crispEdges"`. With
 * `smooth`, edges are anti-aliased (see `fillSmooth`). Because sprites are vector
 * polygons, either way the art is drawn fresh at any size, not scaled.
 */
export function rasterize(
  frame: SpriteFrame,
  size: number,
  options: RasterOptions = {},
): Uint8ClampedArray<ArrayBuffer> {
  if (!Number.isInteger(size) || size <= 0) throw new Error(`Invalid sprite size ${size}`);
  const width = size;
  const height = rasterHeight(frame, size);
  const out = new Uint8ClampedArray(width * height * 4);
  const scale = size / GRID;
  const { ramp, shade } = options;
  const colours = frame.polygons.map((polygon) => {
    const rgb = polygon.team >= 0 && ramp !== undefined ? ramp[polygon.team]! : polygon.rgb;
    return shade === undefined ? rgb : mix(rgb, shade.rgb, shade.amount);
  });
  if (options.smooth === true) {
    fillSmooth(out, width, height, frame.polygons, scale, colours);
  } else {
    frame.polygons.forEach((polygon, i) => {
      fillCrisp(out, width, height, polygon, scale, colours[i]!);
    });
  }
  return out;
}
