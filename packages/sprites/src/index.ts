/** Public API of the sprites package. */
export {
  FACTION_COUNT,
  NEUTRAL_VARIANT,
  TEAM_PLACEHOLDERS,
  TEAM_RAMPS,
  palette,
  teamRamp,
  type TeamRamp,
} from './palette';
export { SpriteLibrary, spriteIdOf, variantId, type Sprite } from './library';
export {
  CORNER_NE,
  CORNER_NW,
  CORNER_SE,
  CORNER_SW,
  cornerPieces,
  MASK_COUNT,
  rotateFrame,
  rotateMask,
  unionFrames,
} from './pieces';
export { rasterHeight, rasterize, type RasterOptions } from './raster';
export { sprites } from './sources';
export { GRID, hexToRgb, MAX_HEIGHT, parseSpriteSvg, type Polygon, type SpriteFrame } from './svg';
