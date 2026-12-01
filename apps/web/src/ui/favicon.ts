import {
  GRID,
  NEUTRAL_VARIANT,
  sprites,
  TEAM_RAMPS,
  type Sprite,
  type TeamRamp,
} from '@tactics/sprites';

/** The sprite the browser tab shows: the main menu's emblem. */
export const FAVICON_SPRITE = 'title.emblem';

/**
 * A sprite's first frame as an SVG document of its own, team-coloured surfaces
 * in `ramp` (neutral if omitted). Unlike the map it is not drawn with crisp
 * edges, so it stays smooth at the 16-pixel size of a tab icon.
 */
export function spriteDocument(sprite: Sprite, ramp?: TeamRamp): string {
  const colours = ramp ?? TEAM_RAMPS[NEUTRAL_VARIANT]!;
  const polygons = sprite.frames[0]!.polygons.map((polygon) => {
    const fill =
      polygon.team >= 0 ? colours[polygon.team]! : `#${polygon.rgb.toString(16).padStart(6, '0')}`;
    return `<polygon points="${polygon.points.join(' ')}" fill="${fill}"/>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${GRID} ${GRID}">${polygons.join('')}</svg>`;
}

/** An SVG document as a URL an `<img>` or `<link>` can load. */
export function svgDataUrl(svg: string): string {
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/**
 * Shows the emblem as the page's icon in the browser tab. It is drawn from the
 * sprite at startup, so replacing `title.emblem` changes the tab icon too.
 */
export function startFavicon(): void {
  const sprite = sprites.find(FAVICON_SPRITE);
  if (sprite === undefined) return;
  let link = document.head.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (link === null) {
    link = document.createElement('link');
    link.rel = 'icon';
    document.head.append(link);
  }
  link.type = 'image/svg+xml';
  link.href = svgDataUrl(spriteDocument(sprite));
}
