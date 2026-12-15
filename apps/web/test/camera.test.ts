import { NO_TILE } from '@tactics/engine';
import { describe, expect, it } from 'vitest';
import {
  clampCamera,
  followMove,
  glideCamera,
  panToTile,
  tileAtPoint,
  tileSize,
} from '../src/render/camera';
import { Playback } from '../src/render/playback';

const camera = { x: 0, y: 0, zoom: 1 };
const view = (dpr: number) => ({ width: 800, height: 600, dpr });

describe('camera', () => {
  it('sizes tiles in whole device pixels at any display scaling', () => {
    expect(tileSize(camera, view(1))).toBe(48);
    expect(tileSize(camera, view(1.25))).toBe(60);
    expect(tileSize(camera, view(1.5))).toBe(72);
    expect(tileSize(camera, view(1.1))).toBe(53);
    expect(tileSize({ ...camera, zoom: 2 }, view(1.5))).toBe(144);
    expect(tileSize(camera, view(0.001))).toBe(1);
  });

  it('centres a map that fits in the part of the view the HUD leaves open', () => {
    const viewport = { ...view(1), insets: { top: 60, right: 0, bottom: 20, left: 100 } };
    // 10 x 5 tiles of 48 px: 480 x 240 in an open area of 700 x 520.
    expect(clampCamera(camera, viewport, 10, 5)).toEqual({ zoom: 1, x: -210, y: -200 });
    expect(clampCamera(camera, view(1), 10, 5)).toEqual({ zoom: 1, x: -160, y: -180 });
  });

  it('lets a large map scroll its edges clear of the HUD, and no further', () => {
    const viewport = { ...view(1), insets: { top: 60, right: 0, bottom: 0, left: 0 } };
    // 40 x 30 tiles: 1920 x 1440.
    expect(clampCamera({ ...camera, x: -500, y: -500 }, viewport, 40, 30)).toMatchObject({
      x: 0,
      y: -60,
    });
    expect(clampCamera({ ...camera, x: 5000, y: 5000 }, viewport, 40, 30)).toMatchObject({
      x: 1120,
      y: 840,
    });
  });

  it('scrolls the cursor out from under the HUD', () => {
    const viewport = { ...view(1), insets: { top: 60, right: 0, bottom: 100, left: 0 } };
    // Row 1 starts at 48 px, under the 60 px top panel.
    expect(panToTile({ ...camera, y: 0 }, viewport, 40 + 3, 40)).toMatchObject({ y: -12 });
    // Row 10 ends at 528 px, under the bottom panel that starts at 500 px.
    expect(panToTile({ ...camera, y: 0 }, viewport, 400 + 3, 40)).toMatchObject({ y: 28 });
    // A tile already in the open part of the view does not scroll.
    expect(panToTile({ ...camera, y: 0 }, viewport, 200 + 3, 40)).toMatchObject({ y: 0 });
  });

  it('finds the tile under a point at fractional scaling', () => {
    const viewport = view(1.25); // 60-pixel tiles
    expect(tileAtPoint(camera, viewport, 59, 0, 10, 10)).toBe(0);
    expect(tileAtPoint(camera, viewport, 60, 0, 10, 10)).toBe(1);
    expect(tileAtPoint({ ...camera, x: 30, y: 60 }, viewport, 30, 0, 10, 10)).toBe(11);
    expect(tileAtPoint(camera, viewport, 600, 0, 10, 10)).toBe(NO_TILE);
  });

  it('glides with an ease in and out, and ends exactly on the target', () => {
    const from = { x: 0, y: 100, zoom: 1 };
    const to = { x: 400, y: -100, zoom: 1 };
    expect(glideCamera(from, to, 0)).toEqual(from);
    expect(glideCamera(from, to, 0.5)).toEqual({
      x: expect.closeTo(200, 9),
      y: expect.closeTo(0, 9),
      zoom: 1,
    });
    // Slow at the start and end, fast in the middle.
    expect(glideCamera(from, to, 0.1).x).toBeLessThan(40);
    expect(glideCamera(from, to, 0.9).x).toBeGreaterThan(360);
    expect(glideCamera(from, to, 1)).toBe(to);
    expect(glideCamera(from, to, 1.5)).toBe(to);
    // A zoom change is not glided.
    expect(glideCamera(from, { ...to, zoom: 2 }, 0.5)).toEqual({ ...to, zoom: 2 });
  });

  it('draws the glide from where it started to the store’s camera, then stops', () => {
    const playback = new Playback();
    const from = { x: 0, y: 0, zoom: 1 };
    const to = { x: 300, y: 0, zoom: 1 };
    expect(playback.cameraAt(to, 0)).toBe(to);
    playback.startGlide(from, 1000, 250);
    expect(playback.gliding(1100)).toBe(true);
    expect(playback.cameraAt(to, 1125)).toEqual({ x: expect.closeTo(150, 9), y: 0, zoom: 1 });
    expect(playback.cameraAt(to, 1250)).toBe(to);
    expect(playback.gliding(1250)).toBe(false);
    // Stopping, as dragging does, puts the camera on the target at once.
    playback.startGlide(from, 2000, 250);
    playback.stopGlide();
    expect(playback.cameraAt(to, 2100)).toBe(to);
  });

  it('follows a move, framing both ends when they fit, else its end', () => {
    const viewport = { ...view(1), insets: { top: 60, right: 0, bottom: 0, left: 0 } };
    const at = (x: number, y: number) => y * 40 + x;
    // Both ends already in view: no scroll at all.
    expect(followMove(camera, viewport, at(2, 3), at(6, 3), 40)).toBe(camera);
    // From (10, 5) to (20, 5): the view, 800 wide, slides just far enough to show (20, 5).
    const right = followMove(camera, viewport, at(10, 5), at(20, 5), 40);
    expect(right).toEqual({ ...camera, x: 21 * 48 - 800 });
    expect(right.x).toBeLessThanOrEqual(10 * 48);
    // Coming from off the left: both ends shown, the left end at the left edge.
    const back = followMove({ ...camera, x: 1000 }, viewport, at(18, 5), at(24, 5), 40);
    expect(back.x).toBe(18 * 48);
    // Too far apart to show both: the end is brought into view.
    const far = followMove(camera, viewport, at(0, 5), at(30, 5), 40);
    expect(far).toEqual(panToTile(camera, viewport, at(30, 5), 40));
  });
});
