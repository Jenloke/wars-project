import { asciiToMap } from './ascii';

/**
 * Tern Reach: 20 x 14, 180-degree rotationally symmetric. Two home islands, each
 * with a port and an airport, meet on a broad central island; its two neutral
 * airports are the prize. Each side has two bridges onto it, set like a pinwheel
 * so each of a player's bridgeheads lies a few tiles from one of the enemy's, and
 * open ground rings the airports, so armies meet on wide fronts rather than in
 * single file. An islet city off each flank can only be reached by lander or
 * copter, and reefs break up the sea lanes.
 */
export const TERN_REACH_ASCII = `
  ~~~~~~~~~~~~~~~~~~~~
  ~HR==.F.:~~~*~~~~~~~
  ~R.F=.M.C~~~~~~:.~~~
  ~A==C==.P~~*~~~.C~~~
  ~:..F.===B.:~~:.F.~~
  ~~C.:.==~..F.~~~~*~~
  ~~~~~~~B.CT...:~~~~~
  ~~~~~:...TC.B~~~~~~~
  ~~*~~~~.F..~==.:.C~~
  ~~.F.:~~:.B===.F..:~
  ~~~C.~~~*~~p.==C==a~
  ~~~.:~~~~~~C.M.=F.b~
  ~~~~~~~*~~~:.F.==bh~
  ~~~~~~~~~~~~~~~~~~~~
`;

export const ternReach = asciiToMap(TERN_REACH_ASCII, {
  id: 'ternReach',
  name: 'Tern Reach',
  author: 'Original',
  playerCount: 2,
  startingFunds: 0,
  incomePerProperty: 1000,
});
