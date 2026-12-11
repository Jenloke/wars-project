import { FrameStats } from './frameStats';
import type { Renderer } from './renderer';

/** How often the shown numbers are refreshed, in milliseconds. */
const REFRESH_MS = 250;
const MEGABYTE = 1024 * 1024;

/** Kept across remounts, so leaving for the menu and back keeps it open. */
let shown = false;

export interface DevOverlay {
  /** Reports one animation frame at `at`: whether it drew, and how long that took. */
  frame(at: number, drew: boolean, drawMs: number): void;
  dispose(): void;
}

function fixed(value: number, width: number, digits = 1): string {
  return value.toFixed(digits).padStart(width);
}

/**
 * The developer overlay, toggled with the backquote key: frame times over the
 * last second, what the sprite cache holds, and how often the terrain layer is
 * redrawn whole or scrolled. Only started where `DEV_TOOLS` is set. It is
 * plain DOM text beside the canvas, so showing it costs the map nothing.
 */
export function startDevOverlay(renderer: Renderer): DevOverlay {
  const stats = new FrameStats();
  let { layerRedraws: redraws, layerScrolls: scrolls } = renderer.stats();

  const panel = document.createElement('pre');
  panel.className = 'dev-overlay';
  panel.setAttribute('aria-hidden', 'true');
  Object.assign(panel.style, {
    position: 'fixed',
    left: '8px',
    top: '50%',
    transform: 'translateY(-50%)',
    zIndex: '1000',
    margin: '0',
    padding: '6px 8px',
    borderRadius: '6px',
    background: 'rgb(0 0 0 / 72%)',
    color: '#e8edf3',
    font: '11px/1.45 ui-monospace, SFMono-Regular, Consolas, monospace',
    pointerEvents: 'none',
  });
  document.body.append(panel);

  const refresh = () => {
    const now = performance.now();
    const frames = stats.summary(now);
    const { cache } = renderer.stats();
    panel.textContent = [
      `draw  ${fixed(frames.drawAverage, 5)} ms avg ${fixed(frames.drawWorst, 6)} worst`,
      `gap   ${fixed(frames.gapWorst, 5)} ms worst ${String(frames.frames).padStart(4)} fps`,
      `cache ${String(cache.canvases).padStart(5)} canvases ${fixed(cache.bytes / MEGABYTE, 5, 2)} MB`,
      `layer ${String(frames.layerRedraws).padStart(5)} /s  ${fixed(frames.layerWorst, 6)} ms worst`,
      `scroll${String(frames.scrolls).padStart(5)} /s  ${fixed(frames.scrollWorst, 6)} ms worst`,
    ].join('\n');
  };

  let timer = 0;
  const show = (visible: boolean) => {
    shown = visible;
    panel.hidden = !visible;
    window.clearInterval(timer);
    if (visible) {
      refresh();
      timer = window.setInterval(refresh, REFRESH_MS);
    }
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.code !== 'Backquote' || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    show(!shown);
  };
  window.addEventListener('keydown', onKeyDown);
  show(shown);

  return {
    frame(at, drew, drawMs) {
      stats.frame(at, drew, drawMs);
      if (!drew) return;
      const now = renderer.stats();
      if (now.layerRedraws !== redraws) {
        redraws = now.layerRedraws;
        stats.layer(at, now.layerMs);
      }
      if (now.layerScrolls !== scrolls) {
        scrolls = now.layerScrolls;
        stats.scroll(at, now.scrollMs);
      }
    },
    dispose() {
      window.clearInterval(timer);
      window.removeEventListener('keydown', onKeyDown);
      panel.remove();
    },
  };
}
