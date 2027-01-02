import {
  FALLBACK_SPRITES,
  MASK_EAST,
  MASK_NORTH,
  MASK_SOUTH,
  MASK_WEST,
  ruleset as rawRuleset,
  surfaceLayers,
  terrainVisual,
  unitVisual,
  type SurfaceLayer,
} from '@tactics/content';
import { compileRuleset } from '@tactics/engine';
import {
  CORNER_NE,
  CORNER_NW,
  CORNER_SE,
  CORNER_SW,
  cornerPieces,
  GRID,
  MASK_COUNT,
  rasterize,
  sprites,
  type Sprite,
} from '@tactics/sprites';
import { describe, expect, it } from 'vitest';
import { PORTRAIT_FALLBACK, portraitOf } from '../src/session/armies';

const ruleset = compileRuleset(rawRuleset);
const visuals = ruleset.terrain.map((terrain) => terrainVisual(terrain.id, terrain.isProperty));
const lowest = [...surfaceLayers].sort((a, b) => a.order - b.order)[0]!;

/** Layers the shipped terrain lies in: its grounds and covers, and what those are laid over. */
function layersInUse(): SurfaceLayer[] {
  const used = new Set<string>([lowest.id]);
  for (const visual of visuals) {
    for (let id = visual.ground; id !== undefined;) {
      used.add(id);
      id = surfaceLayers.find((layer) => layer.id === id)?.over;
    }
    if (visual.cover !== undefined) used.add(visual.cover);
  }
  return surfaceLayers.filter((layer) => used.has(layer.id));
}

/** Alpha of every pixel along one side of a sprite drawn 48 px wide with hard edges. */
type Side = 'north' | 'east' | 'south' | 'west';
function sideAlpha(sprite: Sprite, side: Side): number[] {
  const pixels = rasterize(sprite.frames[0]!, GRID);
  const height = pixels.length / 4 / GRID;
  const out: number[] = [];
  for (let i = 0; i < GRID; i++) {
    const [x, y] =
      side === 'north'
        ? [i, 0]
        : side === 'south'
          ? [i, height - 1]
          : side === 'west'
            ? [0, height - GRID + i]
            : [GRID - 1, height - GRID + i];
    out.push(pixels[(y * GRID + x) * 4 + 3]!);
  }
  return out;
}

/** The pixels painted along a side, as [first, last], or null if none. */
function span(alpha: readonly number[]): [number, number] | null {
  const first = alpha.findIndex((a) => a > 0);
  if (first < 0) return null;
  return [first, alpha.length - 1 - [...alpha].reverse().findIndex((a) => a > 0)];
}

/** Each side of a cell, with the corners at its two ends, in the order its pixels run. */
const SIDES: readonly (readonly [Side, number, number])[] = [
  ['north', CORNER_NW, CORNER_NE],
  ['east', CORNER_NE, CORNER_SE],
  ['south', CORNER_SW, CORNER_SE],
  ['west', CORNER_NW, CORNER_SW],
];

describe('art for the shipped content', () => {
  it('gives every unit its own team-coloured sprite with an idle cycle', () => {
    for (const unit of ruleset.units) {
      const visual = unitVisual(unit.id, ruleset.moveTypes[unit.moveType]!);
      const sprite = sprites.find(visual.sprite);
      expect(sprite, `${unit.id} has no sprite "${visual.sprite}"`).toBeDefined();
      expect(sprite!.frames).toHaveLength(2);
      expect(sprite!.team).toBe(true);
    }
  });

  it('gives every terrain with an object its own sprite, or every piece it autotiles to', () => {
    ruleset.terrain.forEach((terrain, i) => {
      const visual = visuals[i]!;
      if (visual.object === false) return;
      if (visual.autotile === undefined) {
        expect(sprites.has(visual.sprite), `${terrain.id}: ${visual.sprite}`).toBe(true);
        // Properties are drawn in their owner's colours.
        expect(sprites.get(visual.sprite).team).toBe(terrain.isProperty);
      } else if (visual.autotile.variants === undefined) {
        for (let mask = 0; mask < 16; mask++) {
          expect(sprites.has(`${visual.sprite}.${mask}`), `${terrain.id} mask ${mask}`).toBe(true);
        }
      } else {
        for (const id of Object.values(visual.autotile.variants)) {
          expect(sprites.has(id), `${terrain.id}: ${id}`).toBe(true);
        }
      }
    });
  });

  it('gives every commander a portrait in team colours, with a silhouette for any without', () => {
    for (const commander of ruleset.commanders) {
      const portrait = sprites.find(portraitOf(commander.id));
      expect(portrait, `${commander.id} has no portrait`).toBeDefined();
      expect(portrait!.team).toBe(true);
    }
    expect(sprites.get(PORTRAIT_FALLBACK).team).toBe(true);
  });

  it('has placeholder art and the markers the renderer draws', () => {
    for (const id of Object.values(FALLBACK_SPRITES)) expect(sprites.has(id)).toBe(true);
    for (const id of ['ui.cursor', 'ui.moveTile', 'ui.attackTile', 'fx.puff']) {
      expect(sprites.has(id)).toBe(true);
    }
    expect(sprites.get('ui.submerged').frames).toHaveLength(2);
    // Captures: a gauge that fills in the capturer's colours, and a burst in the new owner's.
    expect(sprites.get('ui.captureGauge').team).toBe(false);
    expect(sprites.get('ui.captureGaugeFill').team).toBe(true);
    expect(sprites.get('fx.capture').frames).toHaveLength(3);
    expect(sprites.get('fx.capture').team).toBe(true);
  });

  it('has the shadow each unit is drawn over', () => {
    for (const unit of ruleset.units) {
      const { shadow } = unitVisual(unit.id, ruleset.moveTypes[unit.moveType]!);
      if (shadow !== undefined) expect(sprites.has(shadow.sprite), unit.id).toBe(true);
    }
  });
});

describe('surfaces for the shipped content', () => {
  it('lays every shipped terrain on a ground', () => {
    ruleset.terrain.forEach((terrain, i) => {
      expect(visuals[i]!.ground, terrain.id).toBeDefined();
    });
  });

  it('has every piece of every layer in use, drawn or made by turning', () => {
    for (const layer of layersInUse()) {
      const pieces = cornerPieces(sprites, layer.sprite);
      expect(pieces[15]!.length, `${layer.id} 15`).toBeGreaterThan(0);
      // The lowest layer lies under every cell, so only its whole piece shows.
      if (layer === lowest) continue;
      for (let mask = 1; mask < MASK_COUNT; mask++) {
        expect(pieces[mask]!.length, `${layer.id} ${mask}`).toBeGreaterThan(0);
      }
    }
    // The ground under every cell has variants, so open water does not repeat.
    expect(cornerPieces(sprites, lowest.sprite)[15]!.length).toBeGreaterThan(1);
  });

  it('keeps the seam contract: edges cross every cell side at the layer’s reach', () => {
    for (const layer of layersInUse()) {
      const pieces = cornerPieces(sprites, layer.sprite);
      for (let mask = 1; mask < MASK_COUNT; mask++) {
        if (layer === lowest && mask !== 15) continue;
        for (const piece of pieces[mask]!) {
          for (const [side, start, end] of SIDES) {
            const alpha = sideAlpha(piece, side);
            const name = `${piece.id} ${side}`;
            const startIn = (mask & start) !== 0;
            const endIn = (mask & end) !== 0;
            if (startIn && endIn)
              expect(
                alpha.every((a) => a === 255),
                name,
              ).toBe(true);
            else if (!startIn && !endIn)
              expect(
                alpha.every((a) => a === 0),
                name,
              ).toBe(true);
            else {
              // One run of paint from the inside corner, ending at the reach.
              const painted = startIn ? alpha : [...alpha].reverse();
              const run = painted.findIndex((a) => a === 0);
              expect(Math.abs(run - layer.reach), `${name} crosses at ${run}`).toBeLessThanOrEqual(
                1,
              );
              expect(
                painted.slice(run).every((a) => a === 0),
                `${name} is one run`,
              ).toBe(true);
            }
          }
        }
      }
    }
  });

  it('stands objects on the ground, with no ground of their own under them', () => {
    ruleset.terrain.forEach((terrain, i) => {
      const visual = visuals[i]!;
      if (visual.object === false) return;
      const ids =
        visual.autotile === undefined
          ? [visual.sprite]
          : Array.from(
              { length: 16 },
              (_unused, mask) => visual.autotile!.variants?.[mask] ?? `${visual.sprite}.${mask}`,
            );
      for (const piece of ids.flatMap((id) => sprites.variants(id))) {
        const pixels = rasterize(piece.frames[0]!, GRID);
        const bottom = pixels.length / 4 / GRID - 1;
        const corners = [
          [0, 0],
          [GRID - 1, 0],
          [0, bottom],
          [GRID - 1, bottom],
        ].map(([x, y]) => pixels[(y! * GRID + x!) * 4 + 3]);
        expect(corners, `${terrain.id}: ${piece.id}`).toContain(0);
      }
    });
    // The placeholder for terrain with no art and no ground stays a whole tile.
    expect(sideAlpha(sprites.get(FALLBACK_SPRITES.terrain), 'north').every((a) => a === 255)).toBe(
      true,
    );
  });

  it('keeps trees and peaks on their tile’s own patch of cover, whatever lies beside it', () => {
    // Each corner of a cell, with where the quarter of the tile centred there starts in it.
    const quarters: readonly (readonly [number, number, number])[] = [
      [CORNER_NW, 0, 0],
      [CORNER_NE, 1, 0],
      [CORNER_SE, 1, 1],
      [CORNER_SW, 0, 1],
    ];
    const size = GRID * 2;
    const half = size / 2;
    const covered = visuals.filter((visual) => visual.cover && visual.object !== false);
    expect(covered.map((visual) => visual.sprite)).toEqual(
      expect.arrayContaining(['terrain.forest', 'terrain.mountain']),
    );
    for (const visual of covered) {
      const layer = surfaceLayers.find(({ id }) => id === visual.cover)!;
      const pieces = cornerPieces(sprites, layer.sprite);
      // Where every piece that can lie under the tile is painted.
      const patch = new Uint8Array(size * size).fill(1);
      for (const [corner, qx, qy] of quarters) {
        for (let mask = 1; mask < MASK_COUNT; mask++) {
          if ((mask & corner) === 0) continue;
          for (const piece of pieces[mask]!) {
            const pixels = rasterize(piece.frames[0]!, size);
            for (let y = 0; y < half; y++) {
              for (let x = 0; x < half; x++) {
                const inCell = (y + qy * half) * size + x + qx * half;
                const onTile = (y + (1 - qy) * half) * size + x + (1 - qx) * half;
                if (pixels[inCell * 4 + 3] === 0) patch[onTile] = 0;
              }
            }
          }
        }
      }
      const objects = sprites.variants(visual.sprite);
      expect(objects.length, visual.sprite).toBeGreaterThan(1);
      for (const object of objects) {
        expect(object.frames[0]!.height, object.id).toBe(GRID);
        const pixels = rasterize(object.frames[0]!, size);
        const outside: string[] = [];
        patch.forEach((inside, i) => {
          if (inside === 0 && pixels[i * 4 + 3]! > 0) {
            outside.push(`${(i % size) / 2},${Math.floor(i / size) / 2}`);
          }
        });
        expect(outside, `${object.id} leaves its patch`).toEqual([]);
      }
    }
  });

  it('lines up autotiled pieces: each connected side is painted over the same span', () => {
    const bits: readonly (readonly [number, Side])[] = [
      [MASK_NORTH, 'north'],
      [MASK_EAST, 'east'],
      [MASK_SOUTH, 'south'],
      [MASK_WEST, 'west'],
    ];
    ruleset.terrain.forEach((terrain, i) => {
      const rule = visuals[i]!.autotile;
      if (rule === undefined) return;
      for (const [bit, side] of bits) {
        const spans = new Set<string>();
        for (let mask = 1; mask < 16; mask++) {
          if ((mask & bit) === 0) continue;
          const id = rule.variants?.[mask] ?? `${visuals[i]!.sprite}.${mask}`;
          for (const piece of sprites.variants(id)) {
            const painted = span(sideAlpha(piece, side));
            expect(painted, `${piece.id} connects ${side}`).not.toBeNull();
            spans.add(JSON.stringify(painted));
          }
        }
        expect([...spans], `${terrain.id} ${side}`).toHaveLength(1);
      }
    });
  });
});
