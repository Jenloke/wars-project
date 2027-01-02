import { maps, ruleset as rawRuleset, validateMap } from '@tactics/content';
import { compileRuleset } from '@tactics/engine';
import { describe, expect, it } from 'vitest';
import { newGameRecord } from '../src/session/gameSession';
import { DEV_MAPS, SHOWCASE_MAP } from '../src/session/showcase';

const ruleset = compileRuleset(rawRuleset);
const { width, height, tiles } = SHOWCASE_MAP;
const at = (x: number, y: number) => tiles[y * width + x];
const WATER = new Set(['sea', 'reef']);
const isLand = (x: number, y: number) => !WATER.has(at(x, y)!);

describe('the showcase map', () => {
  it('is a valid 30 x 20 map that a game can start on', () => {
    expect([width, height]).toEqual([30, 20]);
    expect(validateMap(SHOWCASE_MAP, rawRuleset)).toEqual([]);
    const game = newGameRecord(ruleset, SHOWCASE_MAP, 1, ['local', 'local']);
    expect(Object.keys(game.state.units)).toHaveLength(ruleset.units.length);
  });

  it('is opened by its developer name and never offered to players', () => {
    expect(DEV_MAPS['showcase']).toBe(SHOWCASE_MAP);
    expect(maps.list().map((map) => map.id)).not.toContain(SHOWCASE_MAP.id);
  });

  it('has every terrain type and one unit of every type', () => {
    expect(new Set(tiles)).toEqual(new Set(ruleset.terrain.map((terrain) => terrain.id)));
    expect(SHOWCASE_MAP.units.map((unit) => unit.type).sort()).toEqual(
      ruleset.units.map((unit) => unit.id).sort(),
    );
  });

  it('has a 3 x 3 forest and bridges running both ways and round corners', () => {
    let forest = false;
    for (let y = 0; y + 2 < height; y++) {
      for (let x = 0; x + 2 < width; x++) {
        let all = true;
        for (let i = 0; i < 9; i++) all &&= at(x + (i % 3), y + Math.floor(i / 3)) === 'forest';
        forest ||= all;
      }
    }
    expect(forest).toBe(true);

    // A bridge running east to west has water to its north, one running north to
    // south has water to its west.
    const bridges = tiles.flatMap((id, i) =>
      id === 'bridge' ? [[i % width, (i / width) | 0]] : [],
    );
    const eastWest = bridges.some(([x, y]) => at(x!, y! - 1) === 'sea');
    const northSouth = bridges.some(([x, y]) => at(x! - 1, y!) === 'sea');
    expect([eastWest, northSouth]).toEqual([true, true]);
    // At a corner, one bridge lies to the side and another above.
    const corner = bridges.some(
      ([x, y]) => at(x! - 1, y!) === 'bridge' && at(x!, y! - 1) === 'bridge',
    );
    expect(corner).toBe(true);
  });

  it('has land that meets other land only at a corner, both ways round', () => {
    const shapes = new Set<string>();
    for (let y = 0; y + 1 < height; y++) {
      for (let x = 0; x + 1 < width; x++) {
        const nw = isLand(x, y);
        const ne = isLand(x + 1, y);
        const sw = isLand(x, y + 1);
        const se = isLand(x + 1, y + 1);
        if (nw && se && !ne && !sw) shapes.add('nw-se');
        if (ne && sw && !nw && !se) shapes.add('ne-sw');
      }
    }
    expect(shapes).toEqual(new Set(['nw-se', 'ne-sw']));
  });
});
