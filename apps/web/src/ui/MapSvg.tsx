import { GRID, type Sprite, type TeamRamp } from '@tactics/sprites';
import { useId, useMemo, type ReactNode } from 'react';
import type { MapScene, Placed } from './mapScene';
import { SpriteShapes } from './SpriteSvg';

/** How far, in grid units, each terrain piece is drawn past its edges. */
const BLEED = 0.3;

interface SymbolDef {
  readonly id: string;
  readonly sprite: Sprite;
  readonly frame: number;
  readonly ramp: TeamRamp | undefined;
}

interface MapSvgProps {
  readonly scene: MapScene;
  /** Each seat's team colours, in seat order. */
  readonly ramps: readonly TeamRamp[];
  readonly className?: string | undefined;
}

/**
 * A whole map drawn as one vector picture, from the same sprites as the board.
 * Each sprite is written once per frame and colours as a `<symbol>`, and every
 * tile places one, so even a large map stays a small document. It covers its
 * box, cropping the map's edges rather than leaving bars. Units show their idle
 * frames in turn, unless motion is reduced (see `.map-svg` in styles.css).
 */
export function MapSvg({ scene, ramps, className }: MapSvgProps) {
  // Symbol IDs must be unique in the page and plain enough for a URL fragment.
  const prefix = `map${useId().replace(/[^a-zA-Z0-9]/g, '')}`;

  const { symbols, surfaces, objects, units } = useMemo(() => {
    const defined = new Map<string, SymbolDef>();
    const symbolFor = (sprite: Sprite, frame: number, owner: number): string => {
      const ramp = sprite.team && owner >= 0 ? ramps[owner % ramps.length] : undefined;
      const key = `${sprite.id}|${frame}|${ramp?.join(',') ?? ''}`;
      let symbol = defined.get(key);
      if (symbol === undefined) {
        symbol = { id: `${prefix}-${defined.size}`, sprite, frame, ramp };
        defined.set(key, symbol);
      }
      return `#${symbol.id}`;
    };
    const at = (placed: Placed) => `translate(${placed.x * GRID} ${placed.y * GRID})`;
    // Terrain pieces are drawn a hair larger than their place, so neighbours
    // overlap and no hairline of the page shows between them where both are
    // smoothed at their shared edge.
    const place = (placed: Placed, i: number) => {
      const height = placed.sprite.frames[0]!.height;
      return (
        <use
          key={i}
          href={symbolFor(placed.sprite, 0, placed.owner)}
          x={placed.x * GRID - BLEED}
          y={placed.y * GRID - (BLEED * height) / GRID}
          width={GRID + 2 * BLEED}
          height={height + (2 * BLEED * height) / GRID}
        />
      );
    };

    const unitUses = scene.units.map((placed, i) => {
      const frames: ReactNode[] = [];
      const count = Math.min(placed.sprite.frames.length, 2);
      for (let frame = 0; frame < count; frame++) {
        frames.push(
          <use
            key={frame}
            className={count > 1 ? `idle-frame-${frame}` : undefined}
            href={symbolFor(placed.sprite, frame, placed.owner)}
            y={-placed.lift}
            width={GRID}
            height={GRID}
            transform={placed.flip ? `matrix(-1 0 0 1 ${GRID} 0)` : undefined}
          />,
        );
      }
      return (
        <g key={i} transform={at(placed)}>
          {placed.lift > 0 && scene.shadow !== undefined && (
            <use
              className="map-shadow"
              href={symbolFor(scene.shadow, 0, -1)}
              width={GRID}
              height={GRID}
            />
          )}
          {frames}
        </g>
      );
    });

    const surfaceUses = scene.surfaces.map(place);
    const objectUses = scene.objects.map(place);
    // Listed last: placing sprites is what defines their symbols.
    return {
      symbols: [...defined.values()],
      surfaces: surfaceUses,
      objects: objectUses,
      units: unitUses,
    };
  }, [scene, ramps, prefix]);

  return (
    <svg
      className={className === undefined ? 'map-svg' : `map-svg ${className}`}
      viewBox={`0 0 ${scene.width * GRID} ${scene.height * GRID}`}
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        {symbols.map((symbol) => (
          <symbol
            key={symbol.id}
            id={symbol.id}
            viewBox={`0 0 ${GRID} ${symbol.sprite.frames[0]!.height}`}
          >
            <SpriteShapes sprite={symbol.sprite} frame={symbol.frame} ramp={symbol.ramp} />
          </symbol>
        ))}
      </defs>
      <g>{surfaces}</g>
      <g>{objects}</g>
      <g>{units}</g>
    </svg>
  );
}
