import { asciiToMap } from '@tactics/content';
import type { MapData } from '@tactics/engine';

/**
 * The showcase map: a test bed for map art and drawing speed, opened with
 * `?devmap=showcase` where developer tools are built in. It is 30 x 20, the
 * size the 60 fps target is set for, and holds:
 *
 * - every terrain type and building, owned and neutral;
 * - coasts with outer corners, inner corners and land that touches other land
 *   only at a corner (the islets at (23,1) and (24,2), and (1,17) by (2,16));
 * - a lone islet, a one-tile lake at (16,9) and land running off the map edge;
 * - a 3 x 3 forest at (6..8,1..3) and mountain ranges;
 * - road loops, bends and T-junctions;
 * - shoals between grass and sea, reefs, an east-west bridge at (11..14,7), a
 *   north-south one at (8,13..14), and one that turns twice from the road at
 *   (24,15) to land on open ground at (22,16);
 * - a unit of every type, on forest, mountain, shoal, bridge, sea and grass.
 *
 * It is never registered, so players never see it.
 */
export const SHOWCASE_ASCII = `
  ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
  ~HR==.FFF..~~~~~~*~~~~~.~~~~~~
  ~R..=.FFF.MMMM~~~~~~~~~~.~~~~~
  ~...=.FFF..MM.~~~~:::~~~~~~~~~
  ~.C.=.......M.~~~:...:~~*~~...
  ~...=====.:::~~~~:.T.:~~~~~...
  ~~..=...=.~~~~~..:...:~~~~~.C.
  ~A..=.C.===BBBB===========....
  ~...=====.~~~~~..=..F...=.MMM.
  ~~.F....=.~~~~~.~=..F.C.=..M..
  ~~......=..~~~~..========.....
  ~..M.C..=..~~~~~....=...=====.
  ~..M....=..P~~~~~~p.=...=...b.
  ~~~~~~~~B~~~~~~~~~..=.C.=..bh.
  ~~~~~~~~B~~~~*~~~~~.=...=.....
  ~~.C.=====..~~~~*~~.=====..a.~
  ~~...=.F.=..Q~~~~~~~~..~B~..~~
  ~.~..=====.~~~~~~~~~~~BBB~~~~~
  ~~~~.MMM..~~~~~~~~~~~~~~~~~~~~
  ~~~..MM...~~~~~~~~~~~~~~~~~~~~
`;

/** One unit of every type, by tile. Owners alternate between the two sides. */
const SHOWCASE_UNITS: readonly (readonly [type: string, owner: number, x: number, y: number])[] = [
  ['infantry', 0, 7, 2],
  ['mech', 0, 11, 2],
  ['recon', 0, 5, 9],
  ['apc', 0, 4, 10],
  ['artillery', 0, 2, 9],
  ['transportCopter', 0, 6, 4],
  ['fighter', 0, 12, 9],
  ['lander', 0, 11, 5],
  ['cruiser', 0, 12, 7],
  ['tank', 1, 23, 8],
  ['antiAir', 1, 26, 10],
  ['missiles', 1, 28, 9],
  ['rockets', 1, 25, 13],
  ['mediumTank', 1, 21, 12],
  ['battleCopter', 1, 19, 6],
  ['bomber', 1, 26, 17],
  ['submarine', 1, 20, 1],
  ['battleship', 1, 14, 3],
];

export const SHOWCASE_MAP: MapData = {
  ...asciiToMap(SHOWCASE_ASCII, {
    id: 'showcase',
    name: 'Showcase',
    author: 'Developer tools',
    playerCount: 2,
    startingFunds: 0,
    incomePerProperty: 1000,
  }),
  units: SHOWCASE_UNITS.map(([type, owner, x, y]) => ({ x, y, type, owner })),
};

/** Maps that `?devmap=<id>` can open, where developer tools are built in. */
export const DEV_MAPS: Readonly<Record<string, MapData>> = { showcase: SHOWCASE_MAP };
