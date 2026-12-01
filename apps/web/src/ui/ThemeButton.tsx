import { useUiStore } from '../store/uiStore';
import type { IconName } from './icons';
import { Icon } from './SpriteSvg';
import { cycleTheme, THEME_LABELS, type ThemeChoice } from './theme';

const THEME_ICONS = {
  system: 'theme',
  light: 'day',
  dark: 'moon',
} as const satisfies Record<ThemeChoice, IconName>;

/** The theme switch: a tool button stepping through system, light and dark. */
export function ThemeButton() {
  const themeChoice = useUiStore((ui) => ui.themeChoice);
  return (
    <button
      type="button"
      className="tool"
      onClick={cycleTheme}
      aria-label={THEME_LABELS[themeChoice]}
      title={`${THEME_LABELS[themeChoice]} (click to change)`}
    >
      <Icon name={THEME_ICONS[themeChoice]} />
    </button>
  );
}
