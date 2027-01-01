import { mapToAscii, ruleset as rawRuleset, TWIN_FORDS_ASCII, twinFords } from '@tactics/content';
import { compileRuleset } from '@tactics/engine';
import { describe, expect, it } from 'vitest';
import { draftToMap, mapToDraft } from '../src/editor/draft';
import { mapFileName, parseMapFile } from '../src/editor/mapFiles';

const ruleset = compileRuleset(rawRuleset);

describe('map files', () => {
  it('reads back an exported JSON map', () => {
    const exported = draftToMap(mapToDraft(twinFords, rawRuleset), ruleset);
    expect(parseMapFile(JSON.stringify(exported), 'x.map.json')).toEqual(twinFords);
    expect(parseMapFile(`\uFEFF${JSON.stringify(exported)}\n`, 'x.json')).toEqual(twinFords);
  });

  it('reads a text map, named after its file', () => {
    const map = parseMapFile(TWIN_FORDS_ASCII, 'C:\\maps\\green_isle-2.map.txt');
    expect(map).toMatchObject({ name: 'green isle 2', width: 16, height: 10, units: [] });
    expect(map.tiles).toEqual(twinFords.tiles);
    expect(map.properties).toEqual(twinFords.properties);
    expect(parseMapFile(mapToAscii(twinFords), '.txt').name).toBe('Imported map');
  });

  it('says what is wrong with a file that is not a map', () => {
    expect(() => parseMapFile('  \n', 'a.txt')).toThrow('The file is empty.');
    expect(() => parseMapFile('{"a":', 'a.json')).toThrow('not valid JSON');
    expect(() => parseMapFile('{"format":"tactics-save"}', 'a.json')).toThrow('a saved game');
    expect(() => parseMapFile('[1, 2]', 'a.json')).toThrow('not a map');
    const short = JSON.stringify({ ...twinFords, tiles: ['sea'] });
    expect(() => parseMapFile(short, 'a.json')).toThrow('tiles must be width * height');
    expect(() => parseMapFile('~~~\n~~', 'a.txt')).toThrow(/row 1 has 2 tiles, expected 3/);
    expect(() => parseMapFile('~%~', 'a.txt')).toThrow(/unknown character "%"/);
  });

  it('names files after the map', () => {
    expect(mapFileName('Green Isle', 'json')).toBe('green-isle.map.json');
    expect(mapFileName('  Été: a/b  ', 'text')).toBe('ete-ab.map.txt');
    expect(mapFileName('???', 'json')).toBe('map.map.json');
  });
});
