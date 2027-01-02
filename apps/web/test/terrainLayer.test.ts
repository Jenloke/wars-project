import { ruleset as rawRuleset, twinFords } from '@tactics/content';
import { compileRuleset, NO_OWNER, type GameState } from '@tactics/engine';
import { sprites } from '@tactics/sprites';
import { describe, expect, it } from 'vitest';
import { compileTerrainLooks, planTerrain } from '../src/render/terrainLayer';
import { newGameRecord } from '../src/session/gameSession';

const ruleset = compileRuleset(rawRuleset);
const looks = compileTerrainLooks(ruleset, sprites);
const fresh = newGameRecord(ruleset, twinFords, 1).state;

const LEGEND: Readonly<Record<string, string>> = {
  '~': 'sea',
  '.': 'plains',
  '=': 'road',
  B: 'bridge',
  C: 'city',
};

/** The bridge or road piece on every tile, as rows of masks; `-` where there is neither. */
function pieces(...rows: string[]): string[] {
  const terrain = rows.flatMap((row) =>
    [...row].map((char) => ruleset.terrainIndex.get(LEGEND[char]!)!),
  );
  const width = rows[0]!.length;
  const owner = terrain.map(() => NO_OWNER);
  const state: GameState = { ...fresh, width, height: rows.length, terrain, owner };
  const shown = planTerrain(state, looks).object.map(
    (sprite) => /^terrain\.(?:bridge|road)\.(\d+)$/.exec(sprite?.id ?? '')?.[1] ?? '-',
  );
  return rows.map((_row, y) => shown.slice(y * width, (y + 1) * width).join(' '));
}

describe('bridges', () => {
  it('turn at a corner, every way round', () => {
    expect(pieces('BBB', 'B~B', 'BBB')).toEqual(['6 10 12', '5 - 5', '3 10 9']);
  });

  it('fork and cross where more than two meet', () => {
    expect(pieces('~B~', 'BBB', '~B~')).toEqual(['- 5 -', '10 15 10', '- 5 -']);
    expect(pieces('BBB', '~B~')).toEqual(['10 14 10', '- 5 -']);
    expect(pieces('~B~', 'BBB')).toEqual(['- 5 -', '10 11 10']);
    expect(pieces('B~', 'BB', 'B~')).toEqual(['5 -', '7 10', '5 -']);
    expect(pieces('~B', 'BB', '~B')).toEqual(['- 5', '10 13', '- 5']);
  });

  it('turn between roads and properties as between bridges', () => {
    expect(pieces('=B', '~C')).toEqual(['2 12', '- -']);
  });

  it('span their whole tile when only one side connects, or none', () => {
    expect(pieces('~~~', '=B~', '~~~')[1]).toBe('2 10 -');
    expect(pieces('~=~', '~B~', '~~~')[1]).toBe('- 5 -');
    expect(pieces('~~~', '~B~', '~~~')[1]).toBe('- 10 -');
  });
});

describe('roads', () => {
  it('stop short on open ground instead of running out over it', () => {
    expect(pieces('...', '.==', '...')[1]).toBe('- 2 8');
  });
});
