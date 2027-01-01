import {
  applyAction,
  compileRuleset,
  createGame,
  NO_DAMAGE,
  type Action,
  type MapData,
} from '@tactics/engine';
import { describe, expect, it } from 'vitest';
import {
  asciiToMap,
  checkMap,
  DEFAULT_MOTION,
  maps,
  MapRegistry,
  mapToAscii,
  MAX_CORNER,
  MOTION_TIMING,
  motionByMoveType,
  ruleset,
  surfaceLayers,
  terrainVisual,
  TERN_REACH_ASCII,
  ternReach,
  unitVisual,
  TWIN_FORDS_ASCII,
  twinFords,
  validateMap,
} from '../src/index';

const compiled = compileRuleset(ruleset);

describe('ruleset', () => {
  it('compiles without dangling references', () => {
    expect(compiled.unitCount).toBe(18);
    expect(compiled.moveTypes).toEqual(['foot', 'mech', 'tread', 'tire', 'air', 'sea', 'lander']);
  });

  const canHit = (attacker: number, defender: number) => {
    const cell = attacker * compiled.unitCount + defender;
    return (
      compiled.primaryDamage[cell] !== NO_DAMAGE || compiled.secondaryDamage[cell] !== NO_DAMAGE
    );
  };
  const unitsTagged = (tag: string) =>
    compiled.units.flatMap((unit, type) => (unit.tags.includes(tag) ? [type] : []));

  it('gives every armed unit a target, and leaves no unit invulnerable', () => {
    const types = compiled.units.map((_unit, type) => type);
    for (const attacker of types) {
      const armed = compiled.units[attacker]!.maxRange > 0;
      expect(types.some((defender) => canHit(attacker, defender))).toBe(armed);
      expect(types.some((other) => canHit(other, attacker))).toBe(true);
    }
  });

  it('lets every armed ground unit except missiles hit every other ground unit', () => {
    const ground = unitsTagged('ground');
    for (const attacker of ground) {
      const unit = compiled.units[attacker]!;
      if (unit.maxRange === 0 || unit.id === 'missiles') continue;
      for (const defender of ground) expect(canHit(attacker, defender)).toBe(true);
    }
  });

  it('builds ground units at bases, ships at ports and aircraft at airports', () => {
    const builds = (terrain: string) =>
      compiled.terrain[compiled.terrainIndex.get(terrain)!]!.builds.map(
        (type) => compiled.units[type]!.id,
      );
    expect(builds('base')).toHaveLength(10);
    expect(builds('port')).toEqual(['lander', 'cruiser', 'submarine', 'battleship']);
    expect(builds('airport')).toEqual(['transportCopter', 'battleCopter', 'fighter', 'bomber']);
  });

  it('lets cruisers carry copters but not planes, and landers carry any ground unit', () => {
    const carried = (transport: string) => {
      const def = compiled.units[compiled.unitIndex.get(transport)!]!;
      return compiled.units.filter((_unit, type) => def.carries[type] === 1).map((unit) => unit.id);
    };
    expect(carried('cruiser')).toEqual(['transportCopter', 'battleCopter']);
    expect(carried('lander')).toHaveLength(10);
    expect(carried('transportCopter')).toEqual(['infantry', 'mech']);
  });

  it('gives aircraft no terrain cover and makes every aircraft burn fuel', () => {
    for (const type of unitsTagged('air')) {
      const unit = compiled.units[type]!;
      expect(unit.ignoresTerrainDefence).toBe(true);
      expect(unit.fuelPerDay).toBeGreaterThan(0);
      expect(unit.lostWithoutFuel).toBe(true);
    }
  });

  it('lets only cruisers and submarines reach a dived submarine', () => {
    const sub = compiled.units[compiled.unitIndex.get('submarine')!]!;
    const hunters = compiled.units.filter((_unit, type) => sub.divedAttackers[type] === 1);
    expect(hunters.map((unit) => unit.id)).toEqual(['cruiser', 'submarine']);
  });

  it('only lets a property build units that can stand on it', () => {
    for (const terrain of compiled.terrain) {
      for (const unitType of terrain.builds) {
        const moveType = compiled.units[unitType]!.moveType;
        const index = compiled.terrainIndex.get(terrain.id)!;
        expect(compiled.moveCost[moveType * compiled.terrainCount + index]).toBeLessThan(255);
      }
    }
  });

  it('repairs naval units in ports and aircraft at airports', () => {
    const repairs = (terrain: string) => {
      const def = compiled.terrain[compiled.terrainIndex.get(terrain)!]!;
      return compiled.moveTypes.filter((_moveType, i) => def.repairs[i] === 1);
    };
    expect(repairs('port')).toEqual(['sea', 'lander']);
    expect(repairs('airport')).toEqual(['air']);
    expect(repairs('city')).toEqual(['foot', 'mech', 'tread', 'tire']);
  });

  it('only gives primary weapons to units that carry ammo', () => {
    for (let attacker = 0; attacker < compiled.unitCount; attacker++) {
      const row = compiled.primaryDamage.subarray(
        attacker * compiled.unitCount,
        (attacker + 1) * compiled.unitCount,
      );
      const hasPrimary = row.some((value) => value !== NO_DAMAGE);
      if (hasPrimary) expect(compiled.units[attacker]!.maxAmmo).toBeGreaterThan(0);
    }
  });

  it('keeps every land matchup of core-1 at the value it shipped with', () => {
    // A save names its ruleset and is verified by replaying its log, so changing a
    // matchup without a new ruleset id would make older saves fail to load.
    expect(ruleset.id).toBe('core-1');
    const land = [
      'infantry',
      'mech',
      'recon',
      'tank',
      'mediumTank',
      'apc',
      'artillery',
      'rockets',
      'antiAir',
      'missiles',
    ];
    const _ = null;
    // prettier-ignore
    const primary: Readonly<Record<string, readonly (number | null)[]>> = {
      //            inf  mech recon tank  med  apc  art  rock  aa   miss
      mech:        [  _,   _,  78,  48,  18,  68,  62,  76,  58,  76],
      tank:        [  _,   _,  82,  52,  14,  72,  68,  82,  62,  82],
      mediumTank:  [  _,   _, 100,  80,  50, 100, 100, 100, 100, 100],
      artillery:   [ 88,  82,  78,  68,  42,  68,  72,  78,  72,  78],
      rockets:     [ 92,  88,  88,  78,  52,  78,  78,  82,  82,  88],
      antiAir:     [100, 100,  58,  22,   8,  48,  48,  52,  42,  52],
    };
    // prettier-ignore
    const secondary: Readonly<Record<string, readonly (number | null)[]>> = {
      //            inf  mech recon tank  med  apc  art  rock  aa   miss
      infantry:    [ 50,  40,  10,   4,   1,  12,  14,  22,   4,  22],
      mech:        [ 60,  50,  16,   5,   1,  18,  28,  32,   5,  32],
      recon:       [ 68,  58,  32,   5,   1,  42,  42,  52,   4,  26],
      tank:        [ 72,  66,  38,   5,   1,  42,  42,  52,   5,  28],
      mediumTank:  [100,  90,  42,   7,   1,  42,  42,  52,   6,  32],
    };
    const value = (table: Int16Array, attacker: string, defender: string) => {
      const index =
        compiled.unitIndex.get(attacker)! * compiled.unitCount + compiled.unitIndex.get(defender)!;
      return table[index] === NO_DAMAGE ? null : table[index];
    };
    for (const attacker of land) {
      land.forEach((defender, column) => {
        expect(
          value(compiled.primaryDamage, attacker, defender),
          `${attacker} shells ${defender}`,
        ).toBe(primary[attacker]?.[column] ?? null);
        expect(
          value(compiled.secondaryDamage, attacker, defender),
          `${attacker} guns ${defender}`,
        ).toBe(secondary[attacker]?.[column] ?? null);
      });
    }
  });

  it('flies aircraft over anything, slows ships on reefs and lets every ship onto shoals and bridges', () => {
    const terrain = (id: string) => ruleset.terrain.find((entry) => entry.id === id)!;
    for (const entry of ruleset.terrain) expect(entry.moveCosts['air'], entry.id).toBe(1);
    expect(terrain('reef')).toMatchObject({ defence: 1, moveCosts: { sea: 2, lander: 2, air: 1 } });
    expect(Object.keys(terrain('reef').moveCosts).sort()).toEqual(['air', 'lander', 'sea']);
    for (const id of ['shoal', 'bridge']) {
      expect(terrain(id), id).toMatchObject({
        defence: 0,
        moveCosts: { foot: 1, mech: 1, tread: 1, tire: 1, sea: 1, lander: 1, air: 1 },
      });
    }
    expect(terrain('port').moveCosts).toMatchObject({ foot: 1, tread: 1, sea: 1, lander: 1 });
    expect(terrain('airport').moveCosts['sea']).toBeUndefined();
    expect(terrain('sea').moveCosts['foot']).toBeUndefined();
  });

  it('lets a ship sail onto a shoal or bridge and bar enemy troops and aircraft from passing', () => {
    for (const middle of [':', 'B']) {
      // A strip of land over open sea, with a shoal or bridge at (3,0).
      const map = asciiToMap(`H..${middle}..h\n~~~~~~~`, {
        id: 'strip',
        name: 'Strip',
        author: 'test',
        playerCount: 2,
        startingFunds: 0,
        incomePerProperty: 1000,
      });
      let state = createGame(
        compiled,
        {
          ...map,
          units: [
            { x: 1, y: 0, type: 'infantry', owner: 0 },
            { x: 2, y: 1, type: 'battleCopter', owner: 0 },
            { x: 3, y: 1, type: 'cruiser', owner: 1 },
          ],
        },
        { seed: 1, players: [{ controller: 'local' }, { controller: 'local' }] },
      );
      const play = (action: Action) => {
        const result = applyAction(compiled, state, action);
        if (!result.ok) throw new Error(`${middle}: ${result.error}`);
        state = result.state;
      };
      play({ type: 'EndTurn' });
      play({ type: 'Move', unit: 3, path: [3] }); // the cruiser comes up from the sea
      play({ type: 'EndTurn' });
      for (const unit of [1, 2]) {
        const through = applyAction(compiled, state, { type: 'Move', unit, path: [2, 3, 4] });
        expect(through, `${middle} unit ${unit}`).toEqual({
          ok: false,
          error: 'Path is blocked by an enemy unit',
        });
      }
    }
  });

  it('draws terrain and units by convention unless a visual says otherwise', () => {
    expect(terrainVisual('forest', false)).toMatchObject({
      sprite: 'terrain.forest',
      fallback: 'terrain.unknown',
      ground: 'grass',
    });
    // Woods and ranges run together under one canopy or one ridge of rock.
    expect(terrainVisual('forest', false).cover).toBe('canopy');
    expect(terrainVisual('mountain', false).cover).toBe('rock');
    expect(terrainVisual('city', true)).toMatchObject({ sprite: 'building.city', ground: 'grass' });
    // Open ground is drawn by its surface alone.
    expect(terrainVisual('sea', false)).toMatchObject({ ground: 'water', object: false });
    // Terrain with no visual entry has no ground, and is drawn as one opaque sprite.
    expect(terrainVisual('swamp', false)).toEqual({
      sprite: 'terrain.swamp',
      fallback: 'terrain.unknown',
    });
    expect(terrainVisual('road', false).autotile?.connectsTo).toContain('bridge');
    expect(unitVisual('tank', 'tread')).toEqual({
      sprite: 'unit.tank',
      fallback: 'unit.unknown',
      moving: 'unit.tank.move',
      lift: 0,
      shadow: { sprite: 'ui.groundShadow', alpha: expect.any(Number) },
      motion: motionByMoveType.tread,
    });
    expect(unitVisual('anything', 'air').lift).toBeGreaterThan(0);
  });

  it('moves units by move type, with a default and overrides per unit', () => {
    for (const moveType of compiled.moveTypes) {
      expect(motionByMoveType[moveType], moveType).toBeDefined();
      expect(unitVisual('anything', moveType).motion).toEqual(motionByMoveType[moveType]);
    }
    expect(unitVisual('anything', 'hover').motion).toEqual(DEFAULT_MOTION);
    // An override may give part of a style; the rest comes from the move type.
    const overrides = { scout: { sprite: 'unit.jeep', motion: { speed: 20 } } };
    expect(unitVisual('scout', 'tire', overrides)).toMatchObject({
      sprite: 'unit.jeep',
      moving: 'unit.jeep.move',
      motion: { ...motionByMoveType.tire, speed: 20 },
    });
    expect(unitVisual('tank', 'tread', overrides).motion).toEqual(motionByMoveType.tread);
    for (const style of [DEFAULT_MOTION, ...Object.values(motionByMoveType)]) {
      expect(style.speed).toBeGreaterThan(0);
      expect(style.stride).toBeGreaterThan(0);
      expect(style.bob).toBeGreaterThanOrEqual(0);
      // A bend's curve stays inside its tile.
      expect(style.corner).toBeGreaterThanOrEqual(0);
      expect(style.corner).toBeLessThanOrEqual(MAX_CORNER);
    }
    expect(MAX_CORNER).toBe(24);
    for (const unit of compiled.units) {
      const { motion } = unitVisual(unit.id, compiled.moveTypes[unit.moveType]!);
      expect(motion.corner, unit.id).toBeLessThanOrEqual(MAX_CORNER);
    }
    for (const [name, value] of Object.entries(MOTION_TIMING)) {
      expect(value, name).toBeGreaterThan(0);
    }
  });

  it('shadows ground units and aircraft by move type, and not ships', () => {
    for (const moveType of ['foot', 'mech', 'tire', 'tread']) {
      expect(unitVisual('anything', moveType).shadow?.sprite, moveType).toBe('ui.groundShadow');
    }
    expect(unitVisual('anything', 'air').shadow?.sprite).toBe('ui.shadow');
    for (const moveType of ['sea', 'lander', 'hover']) {
      expect(unitVisual('anything', moveType).shadow, moveType).toBeUndefined();
    }
    for (const unit of compiled.units) {
      const { shadow } = unitVisual(unit.id, compiled.moveTypes[unit.moveType]!);
      if (shadow !== undefined) expect(shadow.alpha).toBeGreaterThan(0);
      if (shadow !== undefined) expect(shadow.alpha).toBeLessThanOrEqual(1);
    }
  });

  it('has well-formed surface layers that terrain names correctly', () => {
    const ids = surfaceLayers.map((layer) => layer.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(surfaceLayers.map((layer) => layer.order)).size).toBe(ids.length);
    expect(new Set(surfaceLayers.map((layer) => layer.sprite)).size).toBe(ids.length);
    for (const layer of surfaceLayers) {
      // Outlines cross cell sides inside the cell: between the two tile centres.
      expect(layer.reach, layer.id).toBeGreaterThan(0);
      expect(layer.reach, layer.id).toBeLessThan(48);
      // Following `over` names a layer each time and never comes back round.
      const seen = new Set([layer.id]);
      for (let next = layer.over; next !== undefined;) {
        expect(ids, `${layer.id} is laid over ${next}`).toContain(next);
        expect(seen.has(next), `${layer.id} is laid over itself`).toBe(false);
        seen.add(next);
        next = surfaceLayers.find((other) => other.id === next)?.over;
      }
    }
    for (const terrain of compiled.terrain) {
      const visual = terrainVisual(terrain.id, terrain.isProperty);
      for (const surface of [visual.ground, visual.cover]) {
        if (surface !== undefined) expect(ids, terrain.id).toContain(surface);
      }
    }
  });
});

describe('ASCII converter', () => {
  const meta = {
    id: 'tiny',
    name: 'Tiny',
    author: 'test',
    playerCount: 2,
    startingFunds: 0,
    incomePerProperty: 1000,
  };

  it('converts rows to tiles and properties', () => {
    const map = asciiToMap('H.C\n~=h', meta);
    expect(map).toMatchObject({ width: 3, height: 2 });
    expect(map.tiles).toEqual(['hq', 'plains', 'city', 'sea', 'road', 'hq']);
    expect(map.properties).toEqual([
      { x: 0, y: 0, owner: 0 },
      { x: 2, y: 0, owner: null },
      { x: 2, y: 1, owner: 1 },
    ]);
  });

  it('reads shoals, reefs, ports and airports', () => {
    const map = asciiToMap(':*QPpTAa', meta);
    expect(map.tiles).toEqual([
      'shoal',
      'reef',
      'port',
      'port',
      'port',
      'airport',
      'airport',
      'airport',
    ]);
    expect(map.properties.map((p) => p.owner)).toEqual([null, 0, 1, null, 0, 1]);
  });

  it('reports ragged rows and unknown characters with the row number', () => {
    expect(() => asciiToMap('...\n..', meta)).toThrow(/row 1 has 2 tiles, expected 3/);
    expect(() => asciiToMap('.?.', meta)).toThrow(/row 0 has unknown character "\?"/);
  });

  it('accepts maps of any size', () => {
    const rows = Array.from({ length: 20 }, (_unused, y) =>
      y === 0 ? 'H' + '.'.repeat(29) : y === 19 ? '.'.repeat(29) + 'h' : '.'.repeat(30),
    );
    const big = new MapRegistry(ruleset).register(asciiToMap(rows.join('\n'), meta));
    expect(big).toMatchObject({ width: 30, height: 20 });
    expect(big.tiles).toHaveLength(600);
  });
});

describe('map validation', () => {
  it('requires exactly one HQ per player', () => {
    const noHq = asciiToMap('R.b', {
      id: 'bad',
      name: 'Bad',
      author: 'test',
      playerCount: 2,
      startingFunds: 0,
      incomePerProperty: 1000,
    });
    expect(validateMap(noHq, ruleset)).toEqual([
      'Player 0 has 0 HQs, expected exactly 1',
      'Player 1 has 0 HQs, expected exactly 1',
    ]);
    expect(() => new MapRegistry(ruleset).register(noHq)).toThrow(/invalid/);
  });

  it('rejects malformed JSON maps', () => {
    expect(() => new MapRegistry(ruleset).register({ ...twinFords, tiles: ['sea'] })).toThrow();
    expect(() => new MapRegistry(ruleset).register({ ...twinFords, formatVersion: 2 })).toThrow();
  });
});

describe('checkMap', () => {
  const kinds = (map: MapData) => checkMap(map, ruleset).map((problem) => problem.kind);

  it('names each problem by kind, tile and player, so the editor can act on it', () => {
    expect(checkMap(twinFords, ruleset)).toEqual([]);
    const noHq = { ...twinFords, tiles: twinFords.tiles.map((id) => (id === 'hq' ? 'city' : id)) };
    expect(checkMap(noHq, ruleset)).toMatchObject([
      { kind: 'hqCount', player: 0, count: 0 },
      { kind: 'hqCount', player: 1, count: 0 },
    ]);
    const first = twinFords.properties[0]!;
    expect(kinds({ ...twinFords, properties: [...twinFords.properties, first] })).toContain(
      'duplicateProperty',
    );
    expect(kinds({ ...twinFords, properties: twinFords.properties.slice(1) })).toContain(
      'missingProperty',
    );
  });

  it('refuses a unit on terrain it cannot enter', () => {
    const at = (type: string, x: number, y: number) =>
      checkMap({ ...twinFords, units: [{ x, y, type, owner: 0 }] }, ruleset);
    expect(at('tank', 2, 2)).toEqual([]);
    expect(at('fighter', 0, 0)).toEqual([]);
    expect(at('tank', 0, 0)).toEqual([
      { kind: 'unitTerrain', message: 'Tank at tile 0 cannot stand on Sea', tile: 0 },
    ]);
  });
});

describe('mapToAscii', () => {
  const rowsOf = (text: string) =>
    text
      .trim()
      .split('\n')
      .map((row) => row.trim());

  it('writes each shipped map as it was drawn', () => {
    expect(rowsOf(mapToAscii(twinFords))).toEqual(rowsOf(TWIN_FORDS_ASCII));
    expect(rowsOf(mapToAscii(ternReach))).toEqual(rowsOf(TERN_REACH_ASCII));
  });

  it('refuses what the legend has no character for', () => {
    const third = {
      ...twinFords,
      properties: twinFords.properties.map((p, i) => (i === 0 ? { ...p, owner: 2 } : p)),
    };
    expect(() => mapToAscii(third)).toThrow(/no character for the player 3 hq at \(1,1\)/);
  });
});

describe('the map registry', () => {
  it('takes maps out again, and one registered under the same ID replaces the last', () => {
    const registry = new MapRegistry(ruleset);
    registry.register(twinFords);
    registry.register({ ...twinFords, name: 'Redrawn' });
    expect(registry.list().map((map) => map.name)).toEqual(['Redrawn']);
    registry.remove('twinFords');
    registry.remove('twinFords');
    expect([registry.has('twinFords'), registry.list()]).toEqual([false, []]);
  });
});

describe('Twin Fords', () => {
  const at = (x: number, y: number) => twinFords.tiles[y * twinFords.width + x];
  const coordsOf = (terrainId: string, owner: number | null) =>
    twinFords.properties
      .filter((p) => at(p.x, p.y) === terrainId && p.owner === owner)
      .map((p) => `${p.x},${p.y}`);

  it('is registered and 16 x 10', () => {
    expect(maps.get('twinFords')).toBe(maps.list()[0]);
    expect(twinFords).toMatchObject({ width: 16, height: 10 });
    expect(TWIN_FORDS_ASCII.trim().split('\n')).toHaveLength(10);
  });

  it('places both players as documented', () => {
    expect(coordsOf('hq', 0)).toEqual(['1,1']);
    expect(coordsOf('base', 0)).toEqual(['2,1', '1,2']);
    expect(coordsOf('hq', 1)).toEqual(['14,8']);
    expect(coordsOf('base', 1)).toEqual(['14,7', '13,8']);
  });

  it('has the documented neutral cities', () => {
    expect(coordsOf('city', null)).toEqual([
      '6,1',
      '12,1',
      '13,2',
      '2,3',
      '6,4',
      '12,4',
      '3,5',
      '9,5',
      '13,6',
      '2,7',
      '3,8',
      '9,8',
    ]);
  });

  it('has the documented terrain totals', () => {
    const counts: Record<string, number> = {};
    for (const id of twinFords.tiles) counts[id] = (counts[id] ?? 0) + 1;
    expect(counts).toEqual({
      sea: 58,
      plains: 36,
      road: 32,
      forest: 8,
      mountain: 6,
      bridge: 2,
      city: 12,
      base: 4,
      hq: 2,
    });
    expect(twinFords.properties).toHaveLength(18);
    expect(at(7, 2)).toBe('bridge');
    expect(at(8, 7)).toBe('bridge');
  });

  it('is rotationally symmetric, so neither side has a positional edge', () => {
    const { width, height, tiles } = twinFords;
    for (let i = 0; i < tiles.length; i++) {
      expect(tiles[tiles.length - 1 - i]).toBe(tiles[i]);
    }
    for (const property of twinFords.properties) {
      const mirror = twinFords.properties.find(
        (p) => p.x === width - 1 - property.x && p.y === height - 1 - property.y,
      )!;
      const expected = property.owner === null ? null : 1 - property.owner;
      expect(mirror.owner).toBe(expected);
    }
  });

  it('starts with no units, no funds beyond first income, and player 1 to move', () => {
    expect(twinFords.units).toEqual([]);
    expect(twinFords.players).toEqual([
      { slot: 0, startingFunds: 0 },
      { slot: 1, startingFunds: 0 },
    ]);
    const state = createGame(compiled, twinFords, {
      seed: 1,
      players: [{ controller: 'local' }, { controller: 'local' }],
    });
    expect(state.activePlayer).toBe(0);
    expect(Object.keys(state.units)).toHaveLength(0);
    expect(state.players.map((p) => p.funds)).toEqual([3000, 0]);
  });
});

describe('Tern Reach', () => {
  const at = (x: number, y: number) => ternReach.tiles[y * ternReach.width + x];
  const coordsOf = (terrainId: string, owner: number | null) =>
    ternReach.properties
      .filter((p) => at(p.x, p.y) === terrainId && p.owner === owner)
      .map((p) => `${p.x},${p.y}`);

  it('is registered and 20 x 14', () => {
    expect(maps.get('ternReach')).toEqual(ternReach);
    expect(ternReach).toMatchObject({ width: 20, height: 14 });
    expect(TERN_REACH_ASCII.trim().split('\n')).toHaveLength(14);
  });

  it('gives each player an HQ, two bases, a port and an airport', () => {
    expect(coordsOf('hq', 0)).toEqual(['1,1']);
    expect(coordsOf('base', 0)).toEqual(['2,1', '1,2']);
    expect(coordsOf('airport', 0)).toEqual(['1,3']);
    expect(coordsOf('port', 0)).toEqual(['8,3']);
    expect(coordsOf('hq', 1)).toEqual(['18,12']);
    expect(coordsOf('base', 1)).toEqual(['18,11', '17,12']);
    expect(coordsOf('airport', 1)).toEqual(['18,10']);
    expect(coordsOf('port', 1)).toEqual(['11,10']);
  });

  it('has two neutral airports on the central island and ten neutral cities', () => {
    expect(coordsOf('airport', null)).toEqual(['10,6', '9,7']);
    expect(coordsOf('city', null)).toEqual([
      '8,2',
      '4,3',
      '16,3',
      '2,5',
      '9,6',
      '10,7',
      '17,8',
      '3,10',
      '15,10',
      '11,11',
    ]);
  });

  it('has the documented terrain totals', () => {
    const counts: Record<string, number> = {};
    for (const id of ternReach.tiles) counts[id] = (counts[id] ?? 0) + 1;
    expect(counts).toEqual({
      sea: 152,
      plains: 46,
      road: 24,
      shoal: 14,
      forest: 10,
      reef: 6,
      mountain: 2,
      bridge: 4,
      city: 10,
      base: 4,
      hq: 2,
      port: 2,
      airport: 4,
    });
    expect(ternReach.properties).toHaveLength(22);
  });

  it('gives each side two bridges onto the central island, so no one tile seals it off', () => {
    const bridges = [
      [7, 6],
      [9, 4],
      [10, 9],
      [12, 7],
    ] as const;
    for (const [x, y] of bridges) expect(at(x, y)).toBe('bridge');
    const sea = new Set(['sea', 'reef']);
    /** Tiles a ground unit can reach from (x, y), with `blocked` treated as sea. */
    const reach = (x: number, y: number, blocked?: readonly [number, number]) => {
      const seen = new Set([`${x},${y}`]);
      const queue: [number, number][] = [[x, y]];
      for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ] as const) {
          const [nx, ny] = [next[0] + dx, next[1] + dy];
          const tile = at(nx, ny);
          const key = `${nx},${ny}`;
          if (tile === undefined || nx < 0 || nx >= ternReach.width || sea.has(tile)) continue;
          if (seen.has(key) || (blocked !== undefined && nx === blocked[0] && ny === blocked[1]))
            continue;
          seen.add(key);
          queue.push([nx, ny]);
        }
      }
      return seen;
    };
    // Either home island still reaches the central airports with any one bridge held.
    for (const blocked of [undefined, ...bridges]) {
      for (const hq of [reach(1, 1, blocked), reach(18, 12, blocked)]) {
        expect(hq.has('10,6')).toBe(true);
        expect(hq.has('9,7')).toBe(true);
      }
    }
    // The islet cities still need a lander or a copter.
    expect(reach(1, 1).has('16,3')).toBe(false);
    expect(reach(1, 1).has('3,10')).toBe(false);
  });

  it('is rotationally symmetric, so neither side has a positional edge', () => {
    const { width, height, tiles } = ternReach;
    for (let i = 0; i < tiles.length; i++) expect(tiles[tiles.length - 1 - i]).toBe(tiles[i]);
    for (const property of ternReach.properties) {
      const mirror = ternReach.properties.find(
        (p) => p.x === width - 1 - property.x && p.y === height - 1 - property.y,
      )!;
      expect(mirror.owner).toBe(property.owner === null ? null : 1 - property.owner);
    }
  });

  it('puts each port on open water', () => {
    for (const [x, y] of [
      [8, 3],
      [11, 10],
    ] as const) {
      const neighbours = [at(x + 1, y), at(x - 1, y), at(x, y + 1), at(x, y - 1)];
      expect(neighbours).toContain('sea');
    }
  });
});
