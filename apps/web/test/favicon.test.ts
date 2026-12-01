import {
  NEUTRAL_VARIANT,
  parseSpriteSvg,
  sprites,
  TEAM_PLACEHOLDERS,
  TEAM_RAMPS,
} from '@tactics/sprites';
import { describe, expect, it } from 'vitest';
import { FAVICON_SPRITE, spriteDocument, svgDataUrl } from '../src/ui/favicon';

describe('tab icon', () => {
  it('is drawn from a sprite that has art', () => {
    expect(sprites.has(FAVICON_SPRITE)).toBe(true);
  });

  it('draws every polygon of the sprite, in order, in its own colours', () => {
    const sprite = sprites.get(FAVICON_SPRITE);
    const svg = spriteDocument(sprite);
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 48 48">/);
    expect(svg).not.toContain('crispEdges');
    expect(parseSpriteSvg(svg, 'favicon')).toEqual(sprite.frames[0]);
  });

  it('draws team-coloured surfaces in the given colours, neutral by default', () => {
    const sprite = sprites.get('icon.capture');
    expect(sprite.team).toBe(true);
    const neutral = spriteDocument(sprite);
    for (const placeholder of TEAM_PLACEHOLDERS) expect(neutral).not.toContain(placeholder);
    expect(neutral).toContain(TEAM_RAMPS[NEUTRAL_VARIANT]![0]);
    expect(spriteDocument(sprite, TEAM_RAMPS[1])).toContain(TEAM_RAMPS[1]![0]);
  });

  it('makes a data URL that holds the document unchanged', () => {
    const svg = spriteDocument(sprites.get(FAVICON_SPRITE));
    const url = svgDataUrl(svg);
    expect(url.startsWith('data:image/svg+xml,')).toBe(true);
    expect(url).not.toMatch(/[<>"#\s]/);
    expect(decodeURIComponent(url.slice('data:image/svg+xml,'.length))).toBe(svg);
  });
});
