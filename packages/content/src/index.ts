/** Public API of the content package. All data is validated once at import. */
import { MapRegistry } from './maps/registry';
import { ternReach } from './maps/ternReach';
import { twinFords } from './maps/twinFords';
import { ruleset } from './ruleset';

export { ruleset } from './ruleset';

export const maps = new MapRegistry(ruleset);
maps.register(twinFords);
maps.register(ternReach);

export const DEFAULT_MAP_ID = twinFords.id;

export {
  commanderProfile,
  commanderProfiles,
  type CommanderProfile,
  type TeamColors,
} from './commanders';
export {
  describeCommander,
  REFERENCE_CHARGE,
  type ChargeLine,
  type ChargePace,
  type ChargeSource,
  type CommanderSummary,
  type PowerSummary,
} from './commanderText';
export { factions, type Faction } from './factions';
export {
  checkMap,
  MapRegistry,
  validateMap,
  type MapProblem,
  type MapProblemKind,
} from './maps/registry';
export {
  asciiToMap,
  defaultLegend,
  mapToAscii,
  type AsciiLegend,
  type AsciiLegendEntry,
  type AsciiMapMeta,
} from './maps/ascii';
export { TWIN_FORDS_ASCII, twinFords } from './maps/twinFords';
export { TERN_REACH_ASCII, ternReach } from './maps/ternReach';
export { mapSchema, rulesetSchema } from './schemas';
export {
  DEFAULT_MOTION,
  FALLBACK_SPRITES,
  MASK_EAST,
  MASK_NORTH,
  MASK_SOUTH,
  MASK_WEST,
  MAX_CORNER,
  MOTION_TIMING,
  motionByMoveType,
  surfaceLayers,
  terrainVisual,
  terrainVisuals,
  unitVisual,
  unitVisuals,
  type ApproachRule,
  type AutotileRule,
  type MotionStyle,
  type SurfaceLayer,
  type TerrainVisual,
  type UnitShadow,
  type UnitVisual,
  type UnitVisualOverride,
} from './visuals';
export { actionSchema, readSave, saveSchema } from './saves';
