import type { GameState } from '@tactics/engine';
import { sprites } from '@tactics/sprites';
import { useEffect, useRef, useState } from 'react';
import { draftState, type MapDraft } from '../editor/draft';
import {
  endStroke,
  panEditor,
  pickAt,
  pointAt,
  setViewport,
  strokeTo,
  useEditorStore,
  zoomEditor,
} from '../editor/editorStore';
import { tileAtPoint } from '../render/camera';
import { Playback } from '../render/playback';
import { createRenderer, idleFrameAt, type Renderer } from '../render/renderer';
import { ruleset } from '../session/game';
import { IDLE_SELECTION, useUiStore } from '../store/uiStore';
import { canvasPoint, DRAG_THRESHOLD, fitCanvas, type PointerPosition } from './canvasView';

/** What a press on the map is doing until it is let go. */
type Press = 'draw' | 'pan' | null;

/**
 * The map being edited, drawn by the game's own renderer as a game at its
 * start. The left button draws with the brush, the right or middle one moves
 * the view, and a right click takes up what is under it as the brush.
 */
export function EditorCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState<string | null>(null);
  const panning = useEditorStore((editor) => editor.brush.kind === 'pan');

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null) return;
    let dirty = true;
    const resize = () => setViewport(fitCanvas(canvas, useEditorStore.getState().insets));
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();
    const stopEditor = useEditorStore.subscribe((editor, previous) => {
      dirty = true;
      // A panel changed size: the open part of the view moved.
      if (editor.insets !== previous.insets) resize();
    });
    const stopUi = useUiStore.subscribe(() => {
      dirty = true; // the theme, say
    });

    let renderer: Renderer | null = null;
    try {
      renderer = createRenderer(canvas, ruleset, sprites);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }

    // The draft as a game, made again only when the draft changes.
    let drawn: MapDraft | null = null;
    let state: GameState | null = null;
    const playback = new Playback(); // never plays: nothing moves in the editor
    let lastIdleFrame = -1;
    let handle = 0;
    const frame = (time: number) => {
      const idleFrame = idleFrameAt(time);
      if (dirty || idleFrame !== lastIdleFrame) {
        dirty = false;
        lastIdleFrame = idleFrame;
        const { draft, camera, viewport, cursor } = useEditorStore.getState();
        if (state === null || draft !== drawn) {
          state = draftState(draft, ruleset);
          drawn = draft;
        }
        const ui = { ...useUiStore.getState(), ...IDLE_SELECTION, camera, viewport, cursor };
        renderer?.render({ state, ui, playback, camera, time });
      }
      handle = requestAnimationFrame(frame);
    };
    if (renderer !== null) handle = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(handle);
      observer.disconnect();
      stopEditor();
      stopUi();
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null) return;
    const tileUnder = (event: PointerPosition) => {
      const point = canvasPoint(canvas, event);
      const { camera, viewport, draft } = useEditorStore.getState();
      return tileAtPoint(camera, viewport, point.x, point.y, draft.width, draft.height);
    };

    let press: Press = null;
    let pointer = -1;
    let button = 0;
    let moved = false;
    let startX = 0;
    let startY = 0;
    let lastX = 0;
    let lastY = 0;

    const onPointerDown = (event: PointerEvent) => {
      if (press !== null) return; // a second finger or button while one is down
      pointer = event.pointerId;
      button = event.button;
      moved = false;
      startX = lastX = event.clientX;
      startY = lastY = event.clientY;
      canvas.setPointerCapture(event.pointerId);
      const draws = button === 0 && useEditorStore.getState().brush.kind !== 'pan';
      press = draws ? 'draw' : 'pan';
      pointAt(tileUnder(event));
      if (draws) strokeTo(tileUnder(event));
    };
    const onPointerMove = (event: PointerEvent) => {
      if (press === null) {
        if (event.pointerType === 'mouse') pointAt(tileUnder(event));
        return;
      }
      if (event.pointerId !== pointer) return;
      if (press === 'draw') {
        const tile = tileUnder(event);
        pointAt(tile);
        strokeTo(tile);
        return;
      }
      const travel = Math.abs(event.clientX - startX) + Math.abs(event.clientY - startY);
      if (!moved && travel < DRAG_THRESHOLD) return;
      moved = true;
      const { ratio } = canvasPoint(canvas, event);
      panEditor((lastX - event.clientX) * ratio, (lastY - event.clientY) * ratio);
      lastX = event.clientX;
      lastY = event.clientY;
    };
    const release = (event: PointerEvent) => {
      if (press === null || event.pointerId !== pointer) return;
      if (press === 'draw') endStroke();
      else if (!moved && button === 2 && event.type === 'pointerup') pickAt(tileUnder(event));
      press = null;
    };
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const point = canvasPoint(canvas, event);
      zoomEditor(event.deltaY < 0 ? 1 : -1, point.x, point.y);
    };
    const onContextMenu = (event: MouseEvent) => event.preventDefault();

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('contextmenu', onContextMenu);
    return () => {
      endStroke(); // leaving mid-stroke keeps what was drawn, as one step
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', release);
      canvas.removeEventListener('pointercancel', release);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('contextmenu', onContextMenu);
    };
  }, []);

  return (
    <>
      <canvas
        ref={canvasRef}
        className={panning ? 'game-canvas editor-canvas panning' : 'game-canvas editor-canvas'}
        aria-label="Map being edited"
      />
      {error !== null && <p className="load-error">{error}</p>}
    </>
  );
}
