import {
  GRID,
  NEUTRAL_VARIANT,
  sprites,
  TEAM_RAMPS,
  type Sprite,
  type TeamRamp,
} from '@tactics/sprites';
import { iconSprite, type IconName } from './icons';

/** A sprite's polygons, ready to write as SVG. */
interface Shape {
  readonly points: string;
  readonly fill: string;
  /** Index into a team ramp, or -1. */
  readonly team: number;
  /** Opacity in single-colour mode: lighter shades are more opaque. */
  readonly tone: number;
}

/** Per sprite, the shapes of each frame worked out so far. */
const shapes = new WeakMap<Sprite, (readonly Shape[] | undefined)[]>();

function luminance(rgb: number): number {
  return 0.2126 * ((rgb >> 16) & 255) + 0.7152 * ((rgb >> 8) & 255) + 0.0722 * (rgb & 255);
}

/** The shapes of one frame, or of frame 0 if the sprite has no such frame. */
function shapesOf(sprite: Sprite, frame = 0): readonly Shape[] {
  const index = frame < sprite.frames.length ? frame : 0;
  let frames = shapes.get(sprite);
  if (frames === undefined) {
    frames = [];
    shapes.set(sprite, frames);
  }
  const cached = frames[index];
  if (cached !== undefined) return cached;
  const polygons = sprite.frames[index]!.polygons;
  const lights = polygons.map((polygon) => luminance(polygon.rgb));
  const darkest = Math.min(...lights);
  const span = Math.max(...lights) - darkest;
  const made = polygons.map((polygon, i) => ({
    points: polygon.points.join(' '),
    fill: `#${polygon.rgb.toString(16).padStart(6, '0')}`,
    team: polygon.team,
    tone: span === 0 ? 1 : 0.45 + (0.55 * (lights[i]! - darkest)) / span,
  }));
  frames[index] = made;
  return made;
}

interface SpriteShapesProps {
  readonly sprite: Sprite;
  /** Which frame to draw. Defaults to the first. */
  readonly frame?: number | undefined;
  /** Team colours for team-coloured surfaces. Neutral if omitted. */
  readonly ramp?: TeamRamp | undefined;
  /** Draws every polygon in the current text colour, shaded by its lightness. */
  readonly mono?: boolean | undefined;
}

/**
 * A sprite's polygons on its 48-unit grid, without an `<svg>` of their own, so
 * several sprites can be placed in one larger picture.
 */
export function SpriteShapes({ sprite, frame, ramp, mono }: SpriteShapesProps) {
  const colours = ramp ?? TEAM_RAMPS[NEUTRAL_VARIANT]!;
  return shapesOf(sprite, frame).map((shape, i) => (
    <polygon
      key={i}
      points={shape.points}
      fill={mono ? 'currentColor' : shape.team >= 0 ? colours[shape.team] : shape.fill}
      fillOpacity={mono && shape.tone < 1 ? shape.tone : undefined}
    />
  ));
}

interface SpriteSvgProps {
  /** Sprite IDs to try in order; the first with art is drawn. */
  readonly sprite: string | readonly string[];
  /** Team colours for team-coloured surfaces. Neutral if omitted. */
  readonly ramp?: TeamRamp | undefined;
  /** CSS size. Defaults to 1em, so it scales with the text around it. */
  readonly size?: number | string | undefined;
  /** Draws every polygon in the current text colour, shaded by its lightness. */
  readonly mono?: boolean | undefined;
  /** Mirrors it, as the map does for units facing left. */
  readonly flip?: boolean | undefined;
  /**
   * Draws a thin edge round the whole sprite in the theme's contrast colour
   * (`--icon-edge`), so its light parts show on a light panel and its dark
   * parts on a dark one, without changing the colours that say what it is.
   */
  readonly edge?: boolean | undefined;
  /** Accessible name. Omit when the sprite is beside text that says the same. */
  readonly label?: string | undefined;
  readonly className?: string | undefined;
}

/**
 * A sprite drawn in the page as vector SVG: the same art as the map, sharp at
 * any size. Draws nothing if none of the IDs has art.
 */
export function SpriteSvg({
  sprite,
  ramp,
  size = '1em',
  mono,
  flip,
  edge,
  label,
  className,
}: SpriteSvgProps) {
  const art = sprites.resolve(typeof sprite === 'string' ? [sprite] : sprite);
  if (art === undefined) return null;
  return (
    <svg
      className={className === undefined ? 'sprite' : `sprite ${className}`}
      viewBox={`0 0 ${GRID} ${GRID}`}
      width={size}
      height={size}
      role={label === undefined ? undefined : 'img'}
      aria-label={label}
      aria-hidden={label === undefined ? true : undefined}
      focusable="false"
    >
      <g transform={flip ? `matrix(-1 0 0 1 ${GRID} 0)` : undefined}>
        {edge && (
          // The silhouette, stroked wider than the art; only its rim shows.
          <g className="sprite-edge">
            {shapesOf(art).map((shape, i) => (
              <polygon key={i} points={shape.points} />
            ))}
          </g>
        )}
        <SpriteShapes sprite={art} ramp={ramp} mono={mono} />
      </g>
    </svg>
  );
}

interface SpriteStackProps {
  /** Sprites drawn one over another, bottom first; for each, IDs to try in order. */
  readonly layers: readonly (readonly string[])[];
  /** Team colours for team-coloured surfaces. Neutral if omitted. */
  readonly ramp?: TeamRamp | undefined;
  /** CSS size. Defaults to 1em, so it scales with the text around it. */
  readonly size?: number | string | undefined;
  /** Accessible name. Omit when the art is beside text that says the same. */
  readonly label?: string | undefined;
  readonly className?: string | undefined;
}

/**
 * Sprites drawn one over another in one square, such as a terrain's ground and
 * the object on it. Each stands on the bottom of the square, so a tall one
 * reaches above it; then the whole stack is scaled to fit. Layers with no art
 * are left out, and nothing is drawn if none has any.
 */
export function SpriteStack({ layers, ramp, size = '1em', label, className }: SpriteStackProps) {
  const arts = layers
    .map((ids) => sprites.resolve(ids))
    .filter((art): art is Sprite => art !== undefined);
  if (arts.length === 0) return null;
  const tallest = Math.max(...arts.map((art) => art.frames[0]!.height));
  return (
    <svg
      className={className === undefined ? 'sprite' : `sprite ${className}`}
      viewBox={`0 ${GRID - tallest} ${GRID} ${tallest}`}
      preserveAspectRatio="xMidYMax meet"
      width={size}
      height={size}
      role={label === undefined ? undefined : 'img'}
      aria-label={label}
      aria-hidden={label === undefined ? true : undefined}
      focusable="false"
    >
      {arts.map((art, i) => {
        const rise = art.frames[0]!.height - GRID;
        return (
          <g key={i} transform={rise === 0 ? undefined : `translate(0 ${-rise})`}>
            <SpriteShapes sprite={art} ramp={ramp} />
          </g>
        );
      })}
    </svg>
  );
}

interface IconProps extends Omit<SpriteSvgProps, 'sprite'> {
  readonly name: IconName;
}

/**
 * An interface icon (see `icons.ts`). It has an edge in the theme's contrast
 * colour unless it is drawn `mono` in the text colour.
 */
export function Icon({ name, edge, ...props }: IconProps) {
  return <SpriteSvg sprite={iconSprite(name)} edge={edge ?? !props.mono} {...props} />;
}
