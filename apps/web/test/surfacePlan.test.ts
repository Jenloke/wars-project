import { ruleset as rawRuleset, surfaceLayers, type TerrainVisual } from '@tactics/content';
import { compileRuleset } from '@tactics/engine';
import { palette, SpriteLibrary } from '@tactics/sprites';
import { describe, expect, it } from 'vitest';
import {
  compileSurfaces,
  planSurfaces,
  positionHash,
  variantAt,
  type SurfacePlan,
} from '../src/render/surfacePlan';

const ruleset = compileRuleset(rawRuleset);

/** Grounds and covers for the tests, independent of what the shipped content uses. */
const SURFACES: Readonly<Record<string, Partial<TerrainVisual>>> = {
  sea: { ground: 'water' },
  plains: { ground: 'grass' },
  shoal: { ground: 'sand' },
  forest: { ground: 'grass', cover: 'canopy' },
};
const visualOf = (id: string): TerrainVisual => ({
  sprite: `terrain.${id}`,
  fallback: 'terrain.unknown',
  ...SURFACES[id],
});

function svg(points: string): string {
  return `<svg viewBox="0 0 48 48"><polygon points="${points}" fill="${palette.grass}"/></svg>`;
}

/** Pieces 1, 3, 7 and 15 for every layer, and three variants of grass 15. */
function library(): SpriteLibrary {
  const sources: Record<string, string> = {};
  for (const layer of surfaceLayers) {
    const path = layer.sprite.replace('.', '/');
    sources[`${path}.1.svg`] = svg('0,0 24,0 0,24');
    sources[`${path}.3.svg`] = svg('0,0 48,0 48,24 0,24');
    sources[`${path}.7.svg`] = svg('0,0 48,0 48,48 24,48 0,24');
    sources[`${path}.15.svg`] = svg('0,0 48,0 48,48 0,48');
  }
  sources['ground/grass.15.v1.svg'] = svg('0,0 48,0 48,48 0,48');
  sources['ground/grass.15.v2.svg'] = svg('0,0 48,0 48,48 0,48');
  return SpriteLibrary.fromSources(sources);
}

const looks = compileSurfaces(ruleset, library(), surfaceLayers, visualOf);
const layer = (id: string) => looks.layers.findIndex((look) => look.id === id);

const LEGEND: Readonly<Record<string, string>> = {
  '~': 'sea',
  '.': 'plains',
  ':': 'shoal',
  F: 'forest',
  C: 'city',
};

function mapOf(...rows: string[]) {
  const terrain = rows.flatMap((row) =>
    [...row].map((char) => ruleset.terrainIndex.get(LEGEND[char]!)!),
  );
  return { width: rows[0]!.length, height: rows.length, terrain };
}

/** Each cell's mask in layer `id`, as rows of the corner grid. */
function masks(plan: SurfacePlan, id: string): number[][] {
  const out: number[][] = [];
  for (let cy = 0; cy < plan.height; cy++) {
    out.push([...plan.masks[layer(id)]!.slice(cy * plan.width, (cy + 1) * plan.width)]);
  }
  return out;
}

describe('corner masks', () => {
  it('give a lone tile 4, 8, 1 and 2 at its four corners', () => {
    const plan = planSurfaces(mapOf('~~~', '~.~', '~~~'), looks);
    expect([plan.width, plan.height]).toEqual([4, 4]);
    expect(masks(plan, 'grass')).toEqual([
      [0, 0, 0, 0],
      [0, 4, 8, 0],
      [0, 2, 1, 0],
      [0, 0, 0, 0],
    ]);
  });

  it('give an inner corner three corners, and tiles meeting at a corner opposite ones', () => {
    expect(masks(planSurfaces(mapOf('...', '..~', '...'), looks), 'grass')[1]).toEqual([
      15, 15, 11, 3,
    ]);
    expect(masks(planSurfaces(mapOf('.~', '~.'), looks), 'grass')[1]).toEqual([3, 5, 12]);
    expect(masks(planSurfaces(mapOf('~.', '.~'), looks), 'grass')[1]).toEqual([12, 10, 3]);
  });

  it('carry a surface off the edge of the map instead of drawing a shore there', () => {
    const plan = planSurfaces(mapOf('..~', '..~'), looks);
    expect(masks(plan, 'grass')).toEqual([
      [15, 15, 9, 0],
      [15, 15, 9, 0],
      [15, 15, 9, 0],
    ]);
  });

  it('count a tile in every layer its ground is laid over, and its cover', () => {
    // Grass is laid over sand, so a shoal beside grass is sand all through.
    const plan = planSurfaces(mapOf(':.', ':F'), looks);
    expect(masks(plan, 'sand')[1]).toEqual([15, 15, 15]);
    expect(masks(plan, 'grass')[1]).toEqual([0, 6, 15]);
    expect(masks(plan, 'canopy')[1]).toEqual([0, 4, 12]);
  });

  it('lay the lowest layer under every cell, alone under terrain with no ground', () => {
    const plan = planSurfaces(mapOf('C.', 'CC'), looks);
    expect(
      masks(plan, 'water')
        .flat()
        .every((mask) => mask === 15),
    ).toBe(true);
    expect(masks(plan, 'grass')[1]).toEqual([0, 2, 3]);
    expect(masks(plan, 'sand')[1]).toEqual([0, 2, 3]);
  });

  it('start each cell at the highest layer that covers it whole', () => {
    const plan = planSurfaces(mapOf('~:.', '~:.'), looks);
    const start = (cx: number) => plan.start[plan.width + cx];
    expect([start(0), start(1), start(2), start(3)]).toEqual([
      layer('water'),
      layer('water'),
      layer('sand'),
      layer('grass'),
    ]);
  });
});

describe('variants', () => {
  it('mix position and layer the same way on every run', () => {
    // Fixed values: the look of a map must never change between loads or players.
    expect([positionHash(0, 0, 0), positionHash(5, 7, 2), positionHash(29, 19, 11)]).toEqual([
      1187221326, 1355184125, 899338385,
    ]);
    expect(variantAt(5, 7, 2, 1)).toBe(0);
    expect(variantAt(5, 7, 2, 3)).toBe(2);
  });

  it('depend only on the cell and the layer', () => {
    const a = planSurfaces(mapOf('....', '....', '....'), looks);
    const b = planSurfaces(mapOf('....', '....', '...~'), looks);
    const grass = layer('grass');
    // The cells away from the changed tile show the same variants.
    for (const cell of [0, 1, 2, 6, 7, 11]) {
      expect(b.variants[grass]![cell], `cell ${cell}`).toBe(a.variants[grass]![cell]);
    }
  });

  it('use every variant across a large map, and differ from layer to layer', () => {
    const plan = planSurfaces(mapOf(...Array.from({ length: 20 }, () => '.'.repeat(30))), looks);
    expect(new Set(plan.variants[layer('grass')])).toEqual(new Set([0, 1, 2]));
    // Sand has no variants, so its cells all show the one piece.
    expect(new Set(plan.variants[layer('sand')])).toEqual(new Set([0]));
    const salted = [...plan.variants[layer('grass')]!].map((_v, cell) =>
      variantAt(cell % plan.width, Math.floor(cell / plan.width), looks.layers[0]!.order, 3),
    );
    expect(salted).not.toEqual([...plan.variants[layer('grass')]!]);
  });
});
