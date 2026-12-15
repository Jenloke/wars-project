import { useUiStore } from '../store/uiStore';
import type { IconName } from './icons';
import { cycleMotion, MOTION_LABELS, type MotionChoice } from './motion';
import { Icon } from './SpriteSvg';

export const MOTION_ICONS = {
  normal: 'motionNormal',
  fast: 'motionFast',
  off: 'motionOff',
} as const satisfies Record<MotionChoice, IconName>;

/**
 * The animation speed switch: a tool button stepping through normal, fast and
 * off. It is in the toolbar so it can be changed while the computer plays.
 */
export function MotionButton() {
  const motion = useUiStore((ui) => ui.motion);
  return (
    <button
      type="button"
      className="tool"
      onClick={cycleMotion}
      aria-label={MOTION_LABELS[motion]}
      title={`${MOTION_LABELS[motion]} (click to change)`}
    >
      <Icon name={MOTION_ICONS[motion]} />
    </button>
  );
}
