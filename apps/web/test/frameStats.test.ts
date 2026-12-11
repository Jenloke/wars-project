import { describe, expect, it } from 'vitest';
import { FrameStats, STATS_WINDOW_MS } from '../src/render/frameStats';

describe('frame statistics', () => {
  it('averages and takes the worst draw time over the frames drawn', () => {
    const stats = new FrameStats();
    stats.frame(0, true, 2);
    stats.frame(16, false);
    stats.frame(32, true, 6);
    stats.frame(48, true, 4);
    const summary = stats.summary(50);
    expect(summary.frames).toBe(3);
    expect(summary.drawAverage).toBe(4);
    expect(summary.drawWorst).toBe(6);
  });

  it('measures gaps only between frames drawn one after the other', () => {
    const stats = new FrameStats();
    stats.frame(0, true, 1);
    stats.frame(17, true, 1);
    // An idle board draws nothing; the pause is not a slow frame.
    stats.frame(34, false);
    stats.frame(900, true, 1);
    stats.frame(933, true, 1);
    expect(stats.summary(950).gapWorst).toBe(33);
  });

  it('forgets what is older than the window', () => {
    const stats = new FrameStats();
    stats.frame(0, true, 9);
    stats.layer(0, 12);
    stats.frame(500, true, 3);
    stats.layer(500, 4);
    const later = stats.summary(STATS_WINDOW_MS + 100);
    expect(later.frames).toBe(1);
    expect(later.drawWorst).toBe(3);
    expect(later.layerRedraws).toBe(1);
    expect(later.layerWorst).toBe(4);
    expect(stats.summary(10 * STATS_WINDOW_MS)).toEqual({
      frames: 0,
      drawAverage: 0,
      drawWorst: 0,
      gapWorst: 0,
      layerRedraws: 0,
      layerWorst: 0,
    });
  });
});
