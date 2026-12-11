/** How far back the developer overlay looks, in milliseconds. */
export const STATS_WINDOW_MS = 1000;

/** What the last second of drawing looked like. Times are in milliseconds. */
export interface FrameSummary {
  /** Frames drawn. */
  readonly frames: number;
  /** Mean and longest time spent drawing one frame. */
  readonly drawAverage: number;
  readonly drawWorst: number;
  /**
   * Longest gap between two frames drawn one after the other: 16.7 at 60 fps.
   * Gaps across a pause in drawing (an idle board) are not counted.
   */
  readonly gapWorst: number;
  /** Whole terrain layer redraws, and the longest one. */
  readonly layerRedraws: number;
  readonly layerWorst: number;
  /** Terrain layer scrolls (only what came into view drawn), and the longest one. */
  readonly scrolls: number;
  readonly scrollWorst: number;
}

interface Sample {
  readonly at: number;
  readonly ms: number;
}

/** Drops samples older than the window. Samples arrive in time order. */
function prune(samples: Sample[], now: number): void {
  let drop = 0;
  while (drop < samples.length && samples[drop]!.at <= now - STATS_WINDOW_MS) drop++;
  if (drop > 0) samples.splice(0, drop);
}

function worst(samples: readonly Sample[]): number {
  let most = 0;
  for (const sample of samples) if (sample.ms > most) most = sample.ms;
  return most;
}

/**
 * Frame timing over the last second, for the developer overlay. The frame loop
 * reports every animation frame, whether it drew or not, so that a gap is only
 * measured between frames drawn back to back.
 */
export class FrameStats {
  private readonly draws: Sample[] = [];
  private readonly gaps: Sample[] = [];
  private readonly layers: Sample[] = [];
  private readonly scrolled: Sample[] = [];
  /** Time of the previous animation frame, if it drew. */
  private drewAt: number | null = null;

  /** One animation frame at `at`: whether it drew, and how long drawing took. */
  frame(at: number, drew: boolean, drawMs = 0): void {
    if (drew) {
      this.draws.push({ at, ms: drawMs });
      if (this.drewAt !== null) this.gaps.push({ at, ms: at - this.drewAt });
    }
    this.drewAt = drew ? at : null;
  }

  /** The whole terrain layer was redrawn at `at`, taking `ms`. */
  layer(at: number, ms: number): void {
    this.layers.push({ at, ms });
  }

  /** The terrain layer was scrolled at `at`, taking `ms`. */
  scroll(at: number, ms: number): void {
    this.scrolled.push({ at, ms });
  }

  summary(now: number): FrameSummary {
    prune(this.draws, now);
    prune(this.gaps, now);
    prune(this.layers, now);
    prune(this.scrolled, now);
    let total = 0;
    for (const sample of this.draws) total += sample.ms;
    return {
      frames: this.draws.length,
      drawAverage: this.draws.length === 0 ? 0 : total / this.draws.length,
      drawWorst: worst(this.draws),
      gapWorst: worst(this.gaps),
      layerRedraws: this.layers.length,
      layerWorst: worst(this.layers),
      scrolls: this.scrolled.length,
      scrollWorst: worst(this.scrolled),
    };
  }
}
