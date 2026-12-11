import {
  FACTION_COUNT,
  hexToRgb,
  NEUTRAL_VARIANT,
  rasterHeight,
  rasterize,
  TEAM_RAMPS,
  type Sprite,
  type TeamRamp,
} from '@tactics/sprites';

/** Units that have acted this turn are drawn half-way toward this dark blue. */
const ACTED_SHADE = { rgb: 0x101420, amount: 0.5 } as const;

const NEUTRAL_RAMP = TEAM_RAMPS[NEUTRAL_VARIANT]!.map(hexToRgb);

/** What the cache holds: canvases, and the bytes of pixels they keep (4 per pixel). */
export interface CacheStats {
  readonly canvases: number;
  readonly bytes: number;
}

/**
 * Canvas copies of sprites at the current tile size, rasterized from the vector
 * source the first time each is drawn. A copy is a tile wide, and as tall as the
 * sprite scales to: a tile, or more for a tall object. Changing the size (zoom,
 * display scale) drops them, so every size is rendered from the source rather
 * than scaled.
 */
export class SpriteCache {
  private size = 0;
  private readonly copies = new Map<Sprite, (HTMLCanvasElement | undefined)[]>();
  /** Ramps as numbers, one per variant: neutral, then one per seat. */
  private ramps: (readonly number[])[] = [
    NEUTRAL_RAMP,
    ...TEAM_RAMPS.slice(0, FACTION_COUNT).map((ramp) => ramp.map(hexToRgb)),
  ];
  private teamsKey = '';

  get tileSize(): number {
    return this.size;
  }

  /**
   * Sets the colours each seat is drawn in, dropping copies made in other colours.
   * Returns true if they changed. Until it is called, seats use the faction ramps.
   */
  setTeams(teams: readonly TeamRamp[]): boolean {
    const key = teams.map((ramp) => ramp.join()).join(';');
    if (key === this.teamsKey) return false;
    this.teamsKey = key;
    this.ramps = [NEUTRAL_RAMP, ...teams.map((ramp) => ramp.map(hexToRgb))];
    this.copies.clear();
    return true;
  }

  /** Sets the pixel size sprites are drawn at, dropping copies made at another size. */
  resize(size: number): void {
    if (size === this.size) return;
    this.size = size;
    this.copies.clear();
  }

  /**
   * `frame` of `sprite` (wrapping, so any frame counter works) in `owner`'s colours,
   * neutral below 0, and darkened when `acted`. Sprites without team colours look
   * the same for every owner.
   */
  get(sprite: Sprite, frame: number, owner: number, acted = false): HTMLCanvasElement {
    const f = frame % sprite.frames.length;
    const variant = this.variantOf(sprite, owner);
    const slot = (f * this.ramps.length + variant) * 2 + (acted ? 1 : 0);
    let copies = this.copies.get(sprite);
    if (copies === undefined) {
      copies = [];
      this.copies.set(sprite, copies);
    }
    let canvas = copies[slot];
    if (canvas === undefined) {
      canvas = this.paint(sprite, f, variant, acted);
      copies[slot] = canvas;
    }
    return canvas;
  }

  /** How many canvases are held and how much pixel memory they take. */
  stats(): CacheStats {
    let canvases = 0;
    let bytes = 0;
    for (const copies of this.copies.values()) {
      for (const canvas of copies) {
        if (canvas === undefined) continue;
        canvases++;
        bytes += canvas.width * canvas.height * 4;
      }
    }
    return { canvases, bytes };
  }

  /** Colour variant of a sprite for an owner: 0 for neutral, then one per seat. */
  private variantOf(sprite: Sprite, owner: number): number {
    if (!sprite.team || owner < 0) return 0;
    return (owner % (this.ramps.length - 1)) + 1;
  }

  private paint(sprite: Sprite, frame: number, variant: number, acted: boolean): HTMLCanvasElement {
    const size = this.size;
    const height = rasterHeight(sprite.frames[frame]!, size);
    // Smooth edges, like the interface's SVG art. Sprites are still placed on
    // whole pixels, and art that fills its square still fills every pixel of it.
    const pixels = rasterize(sprite.frames[frame]!, size, {
      ramp: sprite.team ? this.ramps[variant] : undefined,
      shade: acted ? ACTED_SHADE : undefined,
      smooth: true,
    });
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (ctx === null) throw new Error('Canvas 2D is not available');
    ctx.putImageData(new ImageData(pixels, size, height), 0, 0);
    return canvas;
  }
}
