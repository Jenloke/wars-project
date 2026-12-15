import { NO_TILE, type GameEvent, type TileIndex } from '@tactics/engine';
import { sprites } from '@tactics/sprites';
import { useEffect, useRef, useState } from 'react';
import { DEV_TOOLS } from '../devTools';
import {
  cancel,
  clickTile,
  glideTo,
  moveCursor,
  panBy,
  skipAnimation,
  zoomBy,
} from '../input/interaction';
import { clampCamera, followMove, tileAtPoint } from '../render/camera';
import { startDevOverlay } from '../render/devOverlay';
import { playback } from '../render/playback';
import { createRenderer, idleFrameAt, type Renderer } from '../render/renderer';
import { ruleset, session } from '../session/game';
import { IDLE_SELECTION, useUiStore } from '../store/uiStore';
import { currentMotion } from './motion';

/** Pointer travel, in CSS pixels, before a press becomes a pan instead of a click. */
const DRAG_THRESHOLD = 6;

/** The two ends of an action, to frame on screen: a move's start and end, or an attacker and its target. */
function endsOf(events: readonly GameEvent[], focus: TileIndex): readonly [TileIndex, TileIndex] {
  for (const event of events) {
    if (event.type === 'UnitMoved')
      return [event.from, event.path[event.path.length - 1] ?? event.from];
    if (event.type === 'Attacked') return [event.from, event.target];
  }
  return [focus, focus];
}

/** Where an action happened: where its unit ended up, or what it hit or built. */
function focusOf(events: readonly GameEvent[]): TileIndex {
  for (const event of events) {
    switch (event.type) {
      case 'UnitMoved':
        return event.path[event.path.length - 1] ?? event.from;
      case 'Attacked':
        return event.target;
      case 'UnitBuilt':
      case 'CaptureProgress':
      case 'Captured':
        return event.at;
      case 'Unloaded':
        return event.to;
      default:
        break;
    }
  }
  return NO_TILE;
}

/**
 * The map canvas. React only mounts it; drawing runs in a `requestAnimationFrame`
 * loop that redraws when something changed, so an idle board costs nothing.
 */
export function GameCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null) return;
    let frameHandle = 0;
    let dirty = true;
    const markDirty = () => {
      dirty = true;
    };

    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      const width = Math.max(1, Math.round(canvas.clientWidth * dpr));
      const height = Math.max(1, Math.round(canvas.clientHeight * dpr));
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      const { hudInsets, camera } = useUiStore.getState();
      const insets = {
        top: Math.round(hudInsets.top * dpr),
        right: Math.round(hudInsets.right * dpr),
        bottom: Math.round(hudInsets.bottom * dpr),
        left: Math.round(hudInsets.left * dpr),
      };
      const viewport = { width, height, dpr, insets };
      const state = session.getState();
      useUiStore.setState({
        viewport,
        camera: clampCamera(camera, viewport, state.width, state.height),
      });
    };
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();

    const unsubscribeUi = useUiStore.subscribe((ui, previous) => {
      // The HUD changed size: the open part of the view moved.
      if (ui.hudInsets !== previous.hudInsets) resize();
      markDirty();
    });
    const unsubscribeState = session.subscribe(() => {
      // Any applied action or new game invalidates the current selection.
      const state = session.getState();
      const { camera, viewport, mode } = useUiStore.getState();
      useUiStore.setState({
        ...(mode === 'idle' ? null : IDLE_SELECTION),
        camera: clampCamera(camera, viewport, state.width, state.height),
      });
      markDirty();
    });
    // The selection and cursor are reset for a new game in session/game.ts,
    // which hears it even while the canvas is not mounted.
    const unsubscribeReset = session.onReset(() => playback.stop());
    // A page in a background tab draws no frames, so an animation there would
    // never end, and the computer, which waits for it, would stop playing.
    // Nobody can see it anyway, so it is skipped, or cut short when the page
    // is hidden mid-move.
    const pageVisible = () => document.visibilityState === 'visible';
    const onVisibilityChange = () => {
      if (pageVisible() || !playback.active) return;
      playback.stop();
      useUiStore.setState({ animating: false });
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    const unsubscribeEvents = session.onEvents((previous, next, events) => {
      if (pageVisible()) {
        playback.play(previous, next, events, performance.now(), { ruleset, ...currentMotion() });
        if (playback.active) useUiStore.setState({ animating: true });
      }

      // Follow the computer's moves: glide to show each, both ends if they fit,
      // and point the cursor at it, so the info panel shows the unit that acted.
      if (previous.players[previous.activePlayer]!.controller !== 'ai') return;
      const tile = focusOf(events);
      if (tile === NO_TILE) return;
      const { camera, viewport } = useUiStore.getState();
      const [from, to] = endsOf(events, tile);
      const followed = followMove(camera, viewport, from, to, next.width);
      useUiStore.setState({ cursor: tile });
      if (followed !== camera) glideTo(clampCamera(followed, viewport, next.width, next.height));
    });

    // Sprites are vector art bundled with the code, so drawing can start at once.
    let renderer: Renderer | null = null;
    try {
      renderer = createRenderer(canvas, ruleset, sprites);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
    const overlay = DEV_TOOLS && renderer !== null ? startDevOverlay(renderer) : null;
    let lastIdleFrame = -1;
    let wasGliding = false;
    const frame = (time: number) => {
      const wasAnimating = playback.active;
      const animating = playback.update(time);
      if (wasAnimating && !animating) useUiStore.setState({ animating: false });
      const idleFrame = idleFrameAt(time);
      // A glide draws every frame until it has arrived, and once more on arrival.
      const gliding = playback.gliding(time);
      const drew =
        dirty || animating || wasAnimating || gliding || wasGliding || idleFrame !== lastIdleFrame;
      wasGliding = gliding;
      let drawMs = 0;
      if (drew) {
        dirty = false;
        lastIdleFrame = idleFrame;
        const started = performance.now();
        const ui = useUiStore.getState();
        const camera = playback.cameraAt(ui.camera, time);
        renderer?.render({ state: session.getState(), ui, playback, camera, time });
        drawMs = performance.now() - started;
      }
      overlay?.frame(time, drew, drawMs);
      frameHandle = requestAnimationFrame(frame);
    };
    if (renderer !== null) frameHandle = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(frameHandle);
      overlay?.dispose();
      observer.disconnect();
      unsubscribeUi();
      unsubscribeState();
      unsubscribeReset();
      unsubscribeEvents();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      // Leaving for the main menu mid-animation must not leave input blocked
      // and the computer waiting for an animation that will never finish.
      playback.stop();
      useUiStore.setState({ animating: false });
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null) return;

    /** Converts a pointer position to canvas device pixels. */
    const toCanvas = (event: { clientX: number; clientY: number }) => {
      const rect = canvas.getBoundingClientRect();
      const ratio = canvas.width / rect.width;
      return {
        x: (event.clientX - rect.left) * ratio,
        y: (event.clientY - rect.top) * ratio,
        ratio,
      };
    };
    const tileUnder = (event: { clientX: number; clientY: number }) => {
      const point = toCanvas(event);
      const { camera, viewport } = useUiStore.getState();
      const state = session.getState();
      return tileAtPoint(camera, viewport, point.x, point.y, state.width, state.height);
    };

    let pressed = false;
    let dragging = false;
    let startX = 0;
    let startY = 0;
    let lastX = 0;
    let lastY = 0;

    const onPointerDown = (event: PointerEvent) => {
      pressed = true;
      dragging = false;
      startX = lastX = event.clientX;
      startY = lastY = event.clientY;
      canvas.setPointerCapture(event.pointerId);
    };
    const onPointerMove = (event: PointerEvent) => {
      if (!pressed) {
        if (event.pointerType === 'mouse') moveCursor(tileUnder(event));
        return;
      }
      if (!dragging) {
        const travel = Math.abs(event.clientX - startX) + Math.abs(event.clientY - startY);
        if (travel < DRAG_THRESHOLD) return;
        dragging = true;
      }
      const { ratio } = toCanvas(event);
      panBy((lastX - event.clientX) * ratio, (lastY - event.clientY) * ratio);
      lastX = event.clientX;
      lastY = event.clientY;
    };
    const onPointerUp = (event: PointerEvent) => {
      if (!pressed) return;
      pressed = false;
      canvas.releasePointerCapture(event.pointerId);
      if (dragging) return;
      // A click while an action plays skips to its end.
      if (useUiStore.getState().animating) skipAnimation();
      else if (event.button === 2) cancel();
      else if (event.button === 0) clickTile(tileUnder(event));
    };
    const onPointerCancel = () => {
      pressed = false;
    };
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const point = toCanvas(event);
      zoomBy(event.deltaY < 0 ? 1 : -1, point.x, point.y);
    };
    const onContextMenu = (event: MouseEvent) => event.preventDefault();

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerCancel);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('contextmenu', onContextMenu);
    return () => {
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerCancel);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('contextmenu', onContextMenu);
    };
  }, []);

  return (
    <>
      <canvas ref={canvasRef} className="game-canvas" aria-label="Game map" />
      {error !== null && <p className="load-error">{error}</p>}
    </>
  );
}
