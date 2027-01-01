/**
 * The interface icons, by name. Each is the sprite `icon.<name>`, authored like
 * any other sprite (`packages/sprites/src/svg/icon`), so replacing one is
 * replacing its SVG.
 */
export const ICON_NAMES = [
  'ammo',
  'attack',
  'capture',
  'close',
  'computer',
  'continue',
  'day',
  'defence',
  'delete',
  'dive',
  'done',
  'edit',
  'endTurn',
  'export',
  'fuel',
  'funds',
  'hp',
  'human',
  'import',
  'join',
  'load',
  'mainMenu',
  'moon',
  'motionFast',
  'motionNormal',
  'motionOff',
  'move',
  'newGame',
  'open',
  'pan',
  'power',
  'range',
  'redo',
  'removeUnit',
  'resign',
  'save',
  'settings',
  'star',
  'starEmpty',
  'supply',
  'surface',
  'theme',
  'trophy',
  'undo',
  'units',
  'wait',
  'warning',
  'zoomIn',
  'zoomOut',
] as const;

export type IconName = (typeof ICON_NAMES)[number];

export function iconSprite(name: IconName): string {
  return `icon.${name}`;
}
