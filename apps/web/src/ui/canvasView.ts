import type { Insets, Viewport } from '../render/camera';

/** What the game's and the map editor's canvases share: sizing and pointer positions. */

/** Pointer travel, in CSS pixels, before a press becomes a pan instead of a click. */
export const DRAG_THRESHOLD = 6;

/**
 * Sizes the canvas to the device pixels it covers on the page, and returns the
 * view of it, with the edges covered by panels (`insets`, in CSS pixels).
 */
export function fitCanvas(canvas: HTMLCanvasElement, insets: Insets): Viewport {
  const dpr = window.devicePixelRatio || 1;
  const width = Math.max(1, Math.round(canvas.clientWidth * dpr));
  const height = Math.max(1, Math.round(canvas.clientHeight * dpr));
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  return {
    width,
    height,
    dpr,
    insets: {
      top: Math.round(insets.top * dpr),
      right: Math.round(insets.right * dpr),
      bottom: Math.round(insets.bottom * dpr),
      left: Math.round(insets.left * dpr),
    },
  };
}

/** Where a pointer event is on the page. */
export interface PointerPosition {
  readonly clientX: number;
  readonly clientY: number;
}

/** A pointer position in the canvas's device pixels, and how many make a CSS pixel. */
export function canvasPoint(canvas: HTMLCanvasElement, at: PointerPosition) {
  const rect = canvas.getBoundingClientRect();
  const ratio = canvas.width / rect.width;
  return { x: (at.clientX - rect.left) * ratio, y: (at.clientY - rect.top) * ratio, ratio };
}
