import { ruleset as rawRuleset, twinFords } from '@tactics/content';
import { compileRuleset, NO_OWNER, type GameState } from '@tactics/engine';
import { sprites } from '@tactics/sprites';
import { describe, expect, it } from 'vitest';
import { compileTerrainLooks, planTerrain, type TerrainPlan } from '../src/render/terrainLayer';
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
  P: 'port',
  '*': 'reef',
  ':': 'shoal',
};

function planOf(rows: readonly string[]): TerrainPlan {
  const terrain = rows.flatMap((row) =>
    [...row].map((char) => ruleset.terrainIndex.get(LEGEND[char]!)!),
  );
  const width = rows[0]!.length;
  const owner = terrain.map(() => NO_OWNER);
  const state: GameState = { ...fresh, width, height: rows.length, terrain, owner };
  return planTerrain(state, looks);
}

/** One word per tile, in rows; `-` for none. */
function inRows(words: readonly (string | undefined)[], width: number): string[] {
  const rows: string[] = [];
  for (let i = 0; i < words.length; i += width) {
    rows.push(
      words
        .slice(i, i + width)
        .map((word) => word || '-')
        .join(' '),
    );
  }
  return rows;
}

/** The bridge or road piece on every tile, as rows of masks; `-` where there is neither. */
function pieces(...rows: string[]): string[] {
  const masks = planOf(rows).object.map(
    (sprite) => /^terrain\.(?:bridge|road)\.(\d+)$/.exec(sprite?.id ?? '')?.[1],
  );
  return inRows(masks, rows[0]!.length);
}

/** What joins each tile to its neighbours, in drawing order, such as `road.10` or `pier.1+pier.4`. */
function joins(...rows: string[]): string[] {
  const names = planOf(rows).under.map((under) =>
    under.map(({ id }) => id.replace('terrain.', '')).join('+'),
  );
  return inRows(names, rows[0]!.length);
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

  it('land on open ground where no road meets them, straight on if they can', () => {
    // The corner of a two-tile L turns to the land beside it, not out to sea.
    expect(pieces('~~~', '.B~', '~B~', '~.~')).toEqual(['- - -', '- 12 -', '- 5 -', '- - -']);
    // Straight across comes before a turn to the side.
    expect(pieces('~~~', '=B.', '~.~')[1]).toBe('2 10 -');
    // A lone bridge runs between the land it joins.
    expect(pieces('~.~', '~B~', '~.~')[1]).toBe('- 5 -');
    expect(pieces('~.~', '.B~', '~~~')[1]).toBe('- 9 -');
  });

  it('do not fork to the land they pass', () => {
    expect(pieces('.....', '.BBB.', '.....')[1]).toBe('- 10 10 10 -');
    expect(pieces('...', '.B.', '.B.', '...').slice(1, 3)).toEqual(['- 5 -', '- 5 -']);
  });
});

describe('buildings', () => {
  it('have the end of a road that runs up to them drawn under them, from any side', () => {
    expect(joins('=C.')).toEqual(['- roadEnd.8 -']);
    expect(joins('.C=')).toEqual(['- roadEnd.2 -']);
    expect(joins('=', 'C')).toEqual(['-', 'road.1']);
    expect(joins('C', '=')).toEqual(['roadEnd.4', '-']);
  });

  it('have a road that comes in on both sides, or from above, pass behind them', () => {
    expect(joins('=C=')).toEqual(['- road.10 -']);
    expect(joins('.=.', '=C=', '.=.')[1]).toBe('- road.15 -');
    expect(joins('.=', '=C')[1]).toBe('- road.9');
    // From one side and below, each road stops on its own, out of sight.
    expect(joins('=C', '.=')[0]).toBe('- roadEnd.4+roadEnd.8');
  });

  it('have a bridge’s road run up to them too', () => {
    expect(joins('CBC')).toEqual(['roadEnd.2 - roadEnd.8']);
  });

  it('have nothing under them with no road beside them, nor for each other', () => {
    expect(joins('...', '.C.', '...')[1]).toBe('- - -');
    expect(joins('CC')).toEqual(['- -']);
    // A road passing a corner does not connect.
    expect(joins('=.', '.C')[1]).toBe('- -');
  });
});

describe('ports', () => {
  it('have a pier out into the water on every side there is some', () => {
    expect(joins('~~~', '~P~', '~~~')).toEqual([
      '- pierEnd.4 -',
      'pierEnd.2 pier.1+pier.2+pier.4+pier.8 pierEnd.8',
      '- pierEnd.1 -',
    ]);
    expect(joins('.P*')).toEqual(['- pier.2 pierEnd.8']);
  });

  it('have none over dry land, a beach or a bridge, and keep their road', () => {
    expect(joins('.P:')).toEqual(['- - -']);
    expect(joins('BP=')).toEqual(['- road.10 -']);
    expect(joins('=P~')).toEqual(['- pier.2+roadEnd.8 pierEnd.8']);
  });

  it('are the only buildings with piers', () => {
    expect(joins('~C~')).toEqual(['- - -']);
  });
});

describe('roads', () => {
  it('stop short on open ground instead of running out over it', () => {
    expect(pieces('...', '.==', '...')[1]).toBe('- 2 8');
  });
});
