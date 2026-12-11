import { describe, expect, it } from 'vitest';
import {
  cornerPieces,
  GRID,
  hexToRgb,
  MASK_COUNT,
  palette,
  parseSpriteSvg,
  rasterHeight,
  rasterize,
  rotateFrame,
  rotateMask,
  SpriteLibrary,
  spriteIdOf,
  sprites,
  TEAM_PLACEHOLDERS,
  teamRamp,
  unionFrames,
  type SpriteFrame,
} from '../src/index';

function svg(...polygons: string[]): string {
  return tall(48, ...polygons);
}

function tall(height: number, ...polygons: string[]): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 ${height}">${polygons.join('')}</svg>`;
}

function polygon(points: string, fill: string = palette.grass): string {
  return `<polygon points="${points}" fill="${fill}"/>`;
}

/** Number of opaque pixels in a raster. */
function painted(pixels: Uint8ClampedArray): number {
  let count = 0;
  for (let i = 3; i < pixels.length; i += 4) if (pixels[i] === 255) count++;
  return count;
}

function pixelAt(pixels: Uint8ClampedArray, size: number, x: number, y: number): number {
  const at = (y * size + x) * 4;
  return (pixels[at]! << 16) | (pixels[at + 1]! << 8) | pixels[at + 2]!;
}

function alphaAt(pixels: Uint8ClampedArray, size: number, x: number, y: number): number {
  return pixels[(y * size + x) * 4 + 3]!;
}

describe('the shipped sprites', () => {
  it('all pass the art rules and load at startup', () => {
    expect(sprites.ids().length).toBeGreaterThan(50);
    for (const id of ['unit.tank', 'building.base', 'terrain.road.5', 'ui.cursor', 'fx.puff']) {
      expect(sprites.has(id)).toBe(true);
    }
  });

  it('keep units, icons, interface art and surface pieces one tile tall', () => {
    // Only objects on the map, terrain and buildings, may reach into the tile above.
    for (const id of sprites.ids()) {
      if (id.startsWith('terrain.') || id.startsWith('building.')) continue;
      for (const frame of sprites.get(id).frames) expect(frame.height, id).toBe(GRID);
    }
  });

  it('give units two idle frames and team colours', () => {
    const tank = sprites.get('unit.tank');
    expect(tank.frames).toHaveLength(2);
    expect(tank.team).toBe(true);
    expect(sprites.get('terrain.forest').team).toBe(false);
  });
});

describe('parsing', () => {
  it('reads polygons, fills and team placeholders', () => {
    const frame = parseSpriteSvg(
      svg(polygon('0,0 48,0 48,48'), polygon('1 2, 3 4, 5 6', TEAM_PLACEHOLDERS[2])),
      'test.svg',
    );
    expect(frame.polygons).toEqual([
      { points: [0, 0, 48, 0, 48, 48], rgb: hexToRgb(palette.grass), team: -1 },
      { points: [1, 2, 3, 4, 5, 6], rgb: hexToRgb(TEAM_PLACEHOLDERS[2]), team: 2 },
    ]);
    expect(frame.height).toBe(48);
  });

  it('reads tall sprites up to two tiles high, in steps of a quarter tile', () => {
    for (const height of [60, 72, 96]) {
      expect(parseSpriteSvg(tall(height, polygon('0,0 48,0 48,60')), 'peak.svg').height).toBe(
        height,
      );
    }
    for (const height of [36, 50, 108]) {
      expect(() => parseSpriteSvg(tall(height, polygon('0,0 1,0 1,1')), 'peak.svg')).toThrow(
        /viewBox/,
      );
    }
    const wide = svg(polygon('0,0 1,0 1,1')).replace('0 0 48 48', '0 0 60 72');
    expect(() => parseSpriteSvg(wide, 'wide.svg')).toThrow(/viewBox/);
  });

  it('enforces the art rules', () => {
    const bad = (source: string) => () => parseSpriteSvg(source, 'bad.svg');
    expect(bad(svg('<circle r="4" fill="#ffffff"/>'))).toThrow(/bad.svg: <circle> is not allowed/);
    expect(bad(svg(polygon('0,0 1,0 1,1', '#123456')))).toThrow(/not in the palette/);
    expect(bad(svg('<polygon points="0,0 1,0 1,1" fill="#ffffff" stroke="#000000"/>'))).toThrow(
      /strokes/,
    );
    expect(bad(svg(polygon('0,0 1,0')))).toThrow(/three x,y pairs/);
    expect(bad(svg())).toThrow(/no polygons/);
    expect(bad(svg(polygon('0,0 1,0 1,1')).replace('0 0 48 48', '0 0 32 32'))).toThrow(/viewBox/);
  });
});

describe('sprite IDs and frames', () => {
  it('derive the ID from the path and the frame from an .fN suffix', () => {
    expect(spriteIdOf('unit/tank.f1.svg')).toEqual({ id: 'unit.tank', frame: 1 });
    expect(spriteIdOf('terrain/coast.12.svg')).toEqual({ id: 'terrain.coast.12', frame: 0 });
    expect(spriteIdOf('unit/naval/sub.svg')).toEqual({ id: 'unit.naval.sub', frame: 0 });
  });

  it('refuses frame numbering with gaps', () => {
    const source = svg(polygon('0,0 1,0 1,1'));
    expect(() =>
      SpriteLibrary.fromSources({ 'unit/a.f0.svg': source, 'unit/a.f2.svg': source }),
    ).toThrow(/without gaps/);
  });

  it('resolves the first sprite that has art, and accepts sprites added at runtime', () => {
    const library = SpriteLibrary.fromSources({ 'unit/unknown.svg': svg(polygon('0,0 1,0 1,1')) });
    expect(library.resolve(['unit.custom', 'unit.unknown'])?.id).toBe('unit.unknown');
    const frame: SpriteFrame = {
      polygons: [{ points: [0, 0, 9, 0, 9, 9], rgb: 0, team: 0 }],
      height: GRID,
    };
    expect(library.add('unit.custom', [frame]).team).toBe(true);
    expect(library.resolve(['unit.custom', 'unit.unknown'])?.id).toBe('unit.custom');
    expect(() => library.get('unit.missing')).toThrow(/Missing sprite "unit.missing"/);
  });

  it('refuses frames of different heights in one sprite', () => {
    const source = svg(polygon('0,0 1,0 1,1'));
    expect(() =>
      SpriteLibrary.fromSources({
        'a.f0.svg': source,
        'a.f1.svg': tall(72, polygon('0,0 1,0 1,1')),
      }),
    ).toThrow(/same height/);
  });
});

describe('variants', () => {
  const source = svg(polygon('0,0 1,0 1,1'));

  it('are found as .v<n> after the sprite itself, in order', () => {
    const library = SpriteLibrary.fromSources({
      'terrain/forest.svg': source,
      'terrain/forest.v1.svg': source,
      'terrain/forest.v2.svg': source,
    });
    expect(library.variants('terrain.forest').map((sprite) => sprite.id)).toEqual([
      'terrain.forest',
      'terrain.forest.v1',
      'terrain.forest.v2',
    ]);
    expect(library.variants('terrain.missing')).toEqual([]);
    // Animation frames keep their own suffix.
    expect(spriteIdOf('unit/tank.v1.f1.svg')).toEqual({ id: 'unit.tank.v1', frame: 1 });
  });

  it('refuses gaps, and a variant without the sprite itself', () => {
    expect(() => SpriteLibrary.fromSources({ 'a.svg': source, 'a.v2.svg': source })).toThrow(
      /a.v2: variants must be numbered from v1 without gaps/,
    );
    expect(() => SpriteLibrary.fromSources({ 'a.v1.svg': source })).toThrow(/after a$/);
  });
});

describe('corner pieces', () => {
  /** A triangle in the top-left corner of the cell, and pieces drawn for masks 1, 3, 7, 15. */
  const corner = '0,0 24,0 0,24';
  const drawnMasks = (): Record<string, string> => ({
    'ground/test.1.svg': svg(polygon(corner)),
    'ground/test.1.v1.svg': svg(polygon(corner, palette.grassDark)),
    'ground/test.3.svg': svg(polygon('0,0 48,0 48,24 0,24')),
    'ground/test.7.svg': svg(polygon('0,0 48,0 48,48 24,48 0,24')),
    'ground/test.15.svg': svg(polygon('0,0 48,0 48,48 0,48')),
  });

  it('turn a quarter turn clockwise: (0, 0) goes to (48, 0), corner 1 to corner 2', () => {
    const frame = parseSpriteSvg(svg(polygon('0,0 10,0 0,10')), 'corner.svg');
    expect(rotateFrame(frame, 1).polygons[0]!.points).toEqual([48, 0, 48, 10, 38, 0]);
    expect(rotateFrame(frame, 4)).toEqual(frame);
    const peak = parseSpriteSvg(tall(72, polygon('0,0 10,0 0,10')), 'peak.svg');
    expect(() => rotateFrame(peak, 1)).toThrow(/square/);
    expect([1, 2, 4, 8, 3, 9].map(rotateMask)).toEqual([2, 4, 8, 1, 6, 3]);
  });

  it('make every missing mask by turning a drawn one, variants and all', () => {
    const library = SpriteLibrary.fromSources(drawnMasks());
    const pieces = cornerPieces(library, 'ground.test');
    expect(pieces).toHaveLength(MASK_COUNT);
    expect(pieces[0]).toEqual([]);
    for (let mask = 1; mask < MASK_COUNT; mask++) {
      expect(pieces[mask]!.length, `mask ${mask}`).toBeGreaterThan(0);
    }
    // Mask 2 is mask 1 turned once, and keeps its variant; mask 8 is three turns.
    const one = library.get('ground.test.1').frames[0]!;
    expect(pieces[2]!.map((sprite) => sprite.id)).toEqual(['ground.test.2', 'ground.test.2.v1']);
    expect(pieces[2]![0]!.frames[0]).toEqual(rotateFrame(one, 1));
    expect(pieces[8]![0]!.frames[0]).toEqual(rotateFrame(one, 3));
    expect(pieces[12]![0]!.frames[0]).toEqual(
      rotateFrame(library.get('ground.test.3').frames[0]!, 2),
    );
    expect(library.isDerived('ground.test.2')).toBe(true);
    expect(library.isDerived('ground.test.1')).toBe(false);
  });

  it('lay the two single corners together for opposite corners', () => {
    const library = SpriteLibrary.fromSources(drawnMasks());
    const pieces = cornerPieces(library, 'ground.test');
    const [nw, se] = [pieces[1]![0]!, pieces[4]![0]!];
    expect(pieces[5]![0]!.frames[0]).toEqual(unionFrames(nw.frames[0]!, se.frames[0]!));
    expect(pieces[10]![0]!.frames[0]!.polygons).toHaveLength(2);
  });

  it('use drawn art over a made piece, and make each piece once', () => {
    const sources = drawnMasks();
    sources['ground/test.2.svg'] = svg(polygon('24,0 48,0 48,24', palette.sand));
    const library = SpriteLibrary.fromSources(sources);
    const pieces = cornerPieces(library, 'ground.test');
    expect(pieces[2]).toEqual([library.get('ground.test.2')]);
    // Mask 4 turns the nearest drawn piece, mask 2, once.
    expect(pieces[4]![0]!.frames[0]!.polygons[0]!.rgb).toBe(hexToRgb(palette.sand));
    // Deriving never replaces drawn art, and asking again gives the same sprites.
    expect(library.derive('ground.test.2', [])).toBe(library.get('ground.test.2'));
    expect(cornerPieces(library, 'ground.test')).toEqual(pieces);
    expect(cornerPieces(library, 'ground.test')[4]![0]).toBe(pieces[4]![0]);
  });
});

describe('rasterizing', () => {
  const quadrant = parseSpriteSvg(svg(polygon('0,0 24,0 24,24 0,24')), 'quadrant.svg');

  it('fills exactly the pixels whose centres lie inside, at any size', () => {
    expect(painted(rasterize(quadrant, 48))).toBe(24 * 24);
    expect(painted(rasterize(quadrant, 96))).toBe(48 * 48);
    expect(painted(rasterize(quadrant, 100))).toBe(50 * 50);
    // 61 px: the edge at 30.5 px leaves column and row 30 outside.
    expect(painted(rasterize(quadrant, 61))).toBe(30 * 30);
  });

  it('paints later polygons over earlier ones', () => {
    const frame = parseSpriteSvg(
      svg(
        polygon('0,0 48,0 48,48 0,48', palette.sea),
        polygon('0,0 48,0 48,24 0,24', palette.sand),
      ),
      'layers.svg',
    );
    const pixels = rasterize(frame, 48);
    expect(painted(pixels)).toBe(48 * 48);
    expect(pixelAt(pixels, 48, 10, 10)).toBe(hexToRgb(palette.sand));
    expect(pixelAt(pixels, 48, 10, 40)).toBe(hexToRgb(palette.sea));
  });

  it('smooths edges by how much of each pixel the art covers', () => {
    const left = parseSpriteSvg(svg(polygon('0,0 24,0 24,48 0,48')), 'left.svg');
    // At 47 px the edge lands at 23.5 px: column 23 is half covered.
    const pixels = rasterize(left, 47, { smooth: true });
    expect(alphaAt(pixels, 47, 23, 10)).toBe(128);
    expect(alphaAt(pixels, 47, 10, 10)).toBe(255);
    expect(alphaAt(pixels, 47, 30, 10)).toBe(0);
    // An edge pixel keeps the art's colour; only its alpha changes.
    expect(pixelAt(pixels, 47, 23, 10)).toBe(hexToRgb(palette.grass));
    // On whole pixels a smooth edge is as sharp as a crisp one.
    expect(rasterize(left, 48, { smooth: true })).toEqual(rasterize(left, 48));
  });

  it('leaves no seam where polygons meet inside a sprite', () => {
    const halves = parseSpriteSvg(
      svg(polygon('0,0 48,0 0,48', palette.sea), polygon('48,0 48,48 0,48', palette.sand)),
      'halves.svg',
    );
    for (const size of [37, 48, 61]) {
      expect(painted(rasterize(halves, size, { smooth: true })), `${size} px`).toBe(size * size);
    }
    // A pixel on the diagonal mixes both colours.
    const pixels = rasterize(halves, 37, { smooth: true });
    const mixed = pixelAt(pixels, 37, 18, 18);
    expect(mixed).not.toBe(hexToRgb(palette.sea));
    expect(mixed).not.toBe(hexToRgb(palette.sand));
  });

  it('rasterises a tall sprite as wide as asked and as high as it scales to', () => {
    const peak = parseSpriteSvg(tall(72, polygon('0,0 48,0 48,72 0,72')), 'peak.svg');
    expect(rasterHeight(peak, 96)).toBe(144);
    expect(rasterHeight(peak, 47)).toBe(71);
    const pixels = rasterize(peak, 96, { smooth: true });
    expect(pixels.length).toBe(96 * 144 * 4);
    expect(painted(pixels)).toBe(96 * 144);
  });

  it('recolours team placeholders and shades every painted pixel', () => {
    const frame = parseSpriteSvg(
      svg(polygon('0,0 48,0 48,48 0,48', TEAM_PLACEHOLDERS[1])),
      'team.svg',
    );
    const ramp = teamRamp(1).map(hexToRgb);
    expect(pixelAt(rasterize(frame, 8, { ramp }), 8, 3, 3)).toBe(ramp[1]);
    expect(pixelAt(rasterize(frame, 8), 8, 3, 3)).toBe(hexToRgb(TEAM_PLACEHOLDERS[1]));
    const shaded = rasterize(frame, 8, { ramp, shade: { rgb: 0x000000, amount: 0.5 } });
    const half = ((ramp[1]! >> 16) & 255) / 2;
    expect((pixelAt(shaded, 8, 3, 3) >> 16) & 255).toBe(Math.round(half));
    expect(teamRamp(-1)).not.toEqual(teamRamp(0));
  });
});
