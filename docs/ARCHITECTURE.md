# Architecture

Status: **Phases 1 to 6 approved; phase 7 (the map editor) built, waiting for approval.**
Sections below describe the code as built;
[PHASE-6.md](PHASE-6.md) records how phase 6 was planned and measured.
Commit conventions are in [COMMITS.md](COMMITS.md); test coverage is specified in
[TESTING.md](TESTING.md).

Run it: `pnpm install`, then `pnpm dev` (starts Vite).
Checks: `pnpm test`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`.

## 0. Deviations from SPEC.md

| Spec item                                      | Change                                                    | Reason                                                                                                                                                      |
| ---------------------------------------------- | --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| First map "Spann Island", transcribed exactly  | Replaced by an original map, **Twin Fords** (section 5.3) | Spann Island is a level from the commercial game. The ASCII format, converter, legend, and property-check test are all kept; only the layout is original.   |
| "the damage table"                             | Original base-damage numbers, tuned for this game         | The formula shape is a genre mechanic; the commercial game's exact matrix is not copied.                                                                    |
| Four workspace packages                        | A fifth, `packages/ai`, holds the computer opponent       | The AI then reaches the game only through the engine's public API, like any other player, and network play can reuse it outside the web app.                |
| SVGs rasterised into an atlas PNG at 1x and 2x | SVGs rasterised at runtime, at the exact tile size        | Asked for in phase 4: art is sharp at any zoom and display scale, a new sprite is just a new file, and team colours are applied when drawing (section 8).   |
| Subs with dive                                 | A dived unit stays visible to its opponent                | Hiding it needs per-player visibility, which arrives with fog of war (deferred by the spec). `Unit.dived` is in state for that phase to use.                |
| Coastlines pick a variant from four neighbours | Grounds meet on a corner grid, with four-corner masks     | Phase 6.1: four-neighbour masks cannot draw inner corners, shaped outer corners or land meeting at one corner. Roads and bridges still use them.            |
| Pixel-snap all drawing                         | Placement is pixel-snapped; sprite edges are anti-aliased | Phase 6.1: hard edges turned slopes and curves into staircases. Sprites still land on whole pixels, and pieces fill their cells, so tiles meet with no gap. |
| Rounded shorelines and curved roads            | Corners are short facets, and roads turn in a tight bend  | Asked for after phase 6: wide curves turned small islands and lakes into circles and hid the tiles they stand for.                                          |

Everything else in the spec stands. Unit names are generic military roles; faction
names, commander names, art, and audio are original.

## 1. Folder layout

```
pnpm-workspace.yaml
package.json                 # scripts: dev, build, test, lint, typecheck
tsconfig.base.json           # strict, noUncheckedIndexedAccess, exactOptionalPropertyTypes
packages/
  engine/                    # pure TS. No React/DOM/canvas. No dependency on content.
    src/
      types.ts               # GameState, Action, Unit, ids
      ruleset.ts             # RawRuleset (plain data) -> CompiledRuleset (typed arrays)
      rng.ts                 # mulberry32, state = one uint32
      grid.ts                # index math, neighbour offsets
      pathfinding.ts         # reachable set + path reconstruction
      combat.ts              # damage formula, preview, counterattack
      actions/               # one file per action family: validate + apply
      draft.ts               # copy-on-write working state
      rules.ts               # predicates shared by the reducer, option listing and the AI
      commanders.ts          # the modifiers in effect for a player (innate, plus power)
      options.ts             # what a unit or base can do (menus and the AI)
      applyAction.ts         # reducer entry point
      hash.ts                # FNV-1a state hash (desync detection)
      controller.ts          # PlayerController interface
      save/                  # save format, replay verification, migrations
    test/
  ai/                        # computer opponent. Depends on the engine's public API only.
    src/
      chooseAction.ts        # entry point: the next action for the active player
      board.ts               # per-decision read of the position: threats, danger
      plan.ts                # capture assignments, rides, property values
      tactics.ts             # attack, capture and supply scoring
      goals.ts               # goal fields: fight, retreat, support, march, standby
      movement.ts            # roles, best tile to move to, boarding, dive or surface
      transport.ts           # rides: where to meet, how long, where to unload
      fuel.ts                # how far home to refuel, when to turn back
      production.ts          # what to buy across all buildings, and when to save
      preference.ts          # a profile's taste: unit classes, price, speed
      distance.ts            # terrain-only Dijkstra fields, kept per game
      profile.ts             # tuning weights (DEFAULT_PROFILE)
      styles.ts              # playstyles: named profiles for computer sides
    test/
  content/                   # data + zod schemas. Depends on engine types only.
    src/
      schemas.ts
      ruleset.ts             # assembles and validates the RawRuleset
      units.ts  terrain.ts  moveTypes.ts  damage.ts  factions.ts
      commanders.ts          # commanders (rules) and their profiles (army, colours, bio)
      commanderText.ts       # plain-language descriptions written from commander data
      visuals.ts             # how units and terrain are drawn: conventions, overrides
      maps/ascii.ts          # ASCII -> MapJson converter + legend
      maps/twinFords.ts  maps/ternReach.ts
      maps/registry.ts
      saves.ts               # save file schema + readSave (parse, migrate, verify)
      index.ts               # public API: ruleset, map registry, readSave
    test/
  sprites/
    src/svg/{ground,cover,terrain,building,unit,portrait,icon,title,ui,fx}/*.svg
    src/palette.ts           # shared palette + team placeholders -> faction ramps
    src/svg.ts               # parse one SVG frame into polygons, enforcing the art rules
    src/raster.ts            # scanline polygon fill at any size: hard or smooth edges, recolour, shade
    src/library.ts           # SpriteLibrary: sprite ID -> frames, variants, fallbacks, derived pieces
    src/pieces.ts            # corner-grid pieces: missing masks made by turning and combining
    src/sources.ts           # every SVG bundled as text, parsed at startup
apps/
  web/
    src/
      render/                # camera, sprite cache, surface plan, terrain layer, units, overlays, tweens
      editor/                # map editor: the draft (pure), its undo and autosave, map files
      input/                 # pointer + keyboard -> UI intents
      store/                 # zustand: UI state only
      session/               # GameSession: game record + action loop; controllers; armies; playstyles
      saves/                 # saves and the player's maps in local storage, autosave, files
      ui/                    # React DOM: main menu, map menus, panels, HUD, editor, dialogs
      App.tsx  main.tsx
```

Dependency direction: `web -> ai, sprites, content, engine`; `ai -> engine`;
`content -> engine (types)`; `engine -> nothing`; `sprites -> nothing`. The AI's tests also
load `content`, for the real ruleset and maps, and the web app's tests check content
against the sprites. Enforced with ESLint `no-restricted-imports`.

## 2. Coding standards

- Strict TypeScript everywhere; no `any` in the engine (`@typescript-eslint/no-explicit-any: error`).
- Engine functions are pure and never mutate their inputs. State is `Readonly` in types.
- Named exports only; one concept per file; no barrel re-exports inside a package.
- Discriminated unions for actions and results; exhaustive `switch` with `never` checks.
- No magic numbers in engine code: every tunable is read from the ruleset.
- ESLint + Prettier; Vitest for tests; tests sit in `test/` beside each package.

## 3. State shape

All state is plain JSON (rule 2). Hot-path lookups use flat arrays indexed by
`i = y * width + x`, never nested arrays or string-keyed coordinate maps.

```ts
type UnitId = number; // monotonically increasing, never reused
type PlayerIndex = number; // 0..3
type TileIndex = number; // y * width + x

interface GameState {
  schemaVersion: number;
  rulesetId: string; // which content build this game was created with
  mapId: string;
  width: number;
  height: number;
  terrain: number[]; // per tile: terrain index into ruleset.terrain
  owner: number[]; // per tile: PlayerIndex, or -1 (neutral / not a property)
  capture: number[]; // per tile: remaining capture points (properties only)
  occupant: number[]; // per tile: UnitId, or -1. O(1) "who is here"
  units: Record<UnitId, Unit>; // O(1) by id; JSON-safe
  nextUnitId: number;
  players: Player[];
  activePlayer: PlayerIndex;
  day: number;
  incomePerProperty: number; // from the map's rules
  rng: number; // uint32 seed; advanced on every draw
  status:
    { kind: 'playing' } | { kind: 'won'; winner: PlayerIndex; reason: 'hq' | 'rout' | 'resign' };
}

interface Unit {
  id: UnitId;
  type: number; // index into ruleset.units
  owner: PlayerIndex;
  pos: TileIndex; // -1 while loaded in a transport
  hp: number; // 1..100 internal; displayed as ceil(hp / 10)
  fuel: number;
  ammo: number;
  moved: boolean; // has acted this turn
  cargo: UnitId[]; // transports
  carrier: UnitId; // -1 if not loaded
  dived: boolean; // under water, out of reach of most attackers (schema 2)
}

interface Player {
  funds: number;
  commander: number; // index into ruleset.commanders (0 = no-op)
  power: number; // power meter, in meter points
  controller: 'local' | 'ai' | 'remote';
  alive: boolean;
  powerActive: boolean; // from activating the power until this player's next turn (schema 3)
}
```

Design-for-later fields (fog, weather) are added by a save migration when built (see
section 6).

### 3.1 Ruleset: data in, typed arrays out

`packages/content` exports a zod-validated `RawRuleset` keyed by string IDs
(`"tank"`, `"forest"`). At game start the engine compiles it once into a
`CompiledRuleset` held **outside** game state:

| Table         | Structure                                                    | Lookup                    |
| ------------- | ------------------------------------------------------------ | ------------------------- |
| Move cost     | `Uint8Array[moveTypeCount * terrainCount]`, 255 = impassable | `cost[mt * T + terrain]`  |
| Base damage   | `Int16Array[unitCount * unitCount]`, -1 = cannot attack      | `dmg[atk * U + def]`      |
| Defence stars | `Uint8Array[terrainCount]`                                   | direct                    |
| Unit stats    | array of frozen records, index = unit type                   | direct                    |
| ID interning  | `Map<string, number>` each for units/terrain/moveTypes       | load/save boundaries only |

State stores numeric indices; string IDs appear only in content, maps, and saves'
`rulesetId`. Adding a unit or terrain is a content edit, with no engine change
(rule 4), and it is appended so stored indices keep their meaning. All seven move types
(`foot`, `mech`, `tread`, `tire`, `air`, `sea`, `lander`) are rows in the cost table from
day one (rule 5).

A unit definition can also carry:

| Field                   | Meaning                                                                                                            |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `tags`                  | Free-form classes (`ground`, `infantry`, `naval`, `air`, `copter`, ...) that selectors name                        |
| `transport`             | `{ capacity, carries }`; `carries` is a list of selectors                                                          |
| `fuelPerDay`            | Fuel used at the start of each of the owner's turns, on top of what moving costs                                   |
| `lostWithoutFuel`       | Crashes or sinks when that leaves its tank empty                                                                   |
| `ignoresTerrainDefence` | Takes no defence stars from the tile below (aircraft)                                                              |
| `dive`                  | `{ fuelPerDay, attackableBy }`: can dive; while dived it burns this instead, and only `attackableBy` can attack it |

A **selector** names a group of units in rules data: it matches a unit whose ID, move type
or one of whose tags equals it, so `["infantry"]`, `["tread"]` and `["cruiser"]` all work.
Compilation turns selector lists into per-unit-type tables (`carries`, `divedAttackers`)
and throws on a selector that matches no unit, since that can only be a typo.

### 3.2 Immutable updates without waste

`applyAction` returns a new state using copy-on-write: only the arrays/records an
action touches are cloned (e.g. a `Move` clones `occupant` and the one `Unit`;
`terrain` is shared by reference for the whole game). No deep clones, no Immer.

## 4. Actions

```ts
type Action =
  | { type: 'Move'; unit: UnitId; path: TileIndex[] }
  | { type: 'Attack'; unit: UnitId; path: TileIndex[]; target: TileIndex }
  | { type: 'Capture'; unit: UnitId; path: TileIndex[] }
  | { type: 'Join'; unit: UnitId; path: TileIndex[] }
  | { type: 'Load'; unit: UnitId; path: TileIndex[] }
  | { type: 'Unload'; unit: UnitId; path: TileIndex[]; drops: { cargo: UnitId; to: TileIndex }[] }
  | { type: 'Supply'; unit: UnitId; path: TileIndex[] }
  | { type: 'Dive'; unit: UnitId; path: TileIndex[] }
  | { type: 'Surface'; unit: UnitId; path: TileIndex[] }
  | { type: 'Build'; at: TileIndex; unitType: number }
  | { type: 'ActivatePower' }
  | { type: 'EndTurn' }
  | { type: 'Resign' };
```

- Move-then-act is one atomic action, so the log never holds a half-finished turn step.
- `applyAction(ruleset, state, action): Result` where
  `Result = { ok: true; state: GameState; events: GameEvent[] } | { ok: false; error: string }`.
  Every action is validated (ownership, path legality and cost, range, funds); an
  illegal action never changes state. This is what makes remote play host-authoritative.
- `events` (`UnitMoved`, `Damaged`, `Destroyed`, `Captured`, ...) are a by-product for
  the renderer's tweens. They are not part of state and not needed to replay.
- `EndTurn` runs the next player's start-of-turn, in this order: the end of any power
  they activated last turn; income (with their commander's income modifier), which also
  charges their meter; daily fuel use (`fuelPerDay`, or the dive rate while dived; units in
  a transport use none); repair and resupply on owned properties (with any extra repair
  their commander gives) and supply from adjacent supply units; the commander's free
  healing (`regen`); then every `lostWithoutFuel` unit left with an empty tank crashes or
  sinks with its cargo (`UnitDestroyed` with `cause: 'fuel'`), routing the player if it was
  their last. Because resupply comes first, a unit that ends its turn on an airport or
  beside an APC is safe.
- `ActivatePower` spends the active player's meter on their commander's power (section
  4.3). It can be used at any point in their turn, between unit orders.
- `Dive` and `Surface` are orders after a move, like `Capture`, for units with a `dive`
  rule.
- **Action log**: the session keeps a `GameRecord` of `{ map, setup, actions }`, where
  `setup` is `{ seed, players: [{ controller, commander? }] }`. `createGame(map, setup)`
  followed by replaying `actions` reproduces the state exactly. Saves (section 6),
  replay, undo (replay to n-1, with periodic snapshots), AI and network all use this one
  pipeline.

### 4.1 Combat

```
damage% = (base[atk][def] * atkMod / 100 + luck)        luck = rng 0..9
        * (attackerPips / 10)
        * (200 - defMod - defStars * defenderPips) / 100
```

`atkMod` and `defMod` are the commander percentages in effect for each side (100 =
unmodified; innate modifiers, plus the power's while it is active). The whole expression
is evaluated in integer arithmetic so every platform agrees. Each unit
may have a primary weapon (uses ammo) and a secondary one (unlimited); the primary
is used whenever it has ammo and can hit the target.

Defence stars come from the defender's tile, except for units that `ignoresTerrainDefence`
(aircraft), which get none. A dived defender can only be targeted by the units its dive
rule names; everything else has no weapon against it, cannot attack it and cannot return
its fire. A dived unit can still attack.

Direct attackers take a counterattack computed on the defender's post-damage HP;
indirect units (min range > 1) cannot move and fire, and are never countered. The
damage preview calls the same function with luck fixed to 0 and to max, returning a
range. Luck is the only consumer of the RNG.

### 4.2 Movement

Reachability is Dijkstra over the flat grid with a **bucket queue** (edge costs are
small integers, so no heap is needed), bounded by `min(movePoints, fuel)`. Scratch
buffers (`Int16Array` cost-so-far, `Int32Array` came-from) are allocated once per map
size and reused, so a range query allocates nothing. Enemy units block; friendly
units can be passed through but not stopped on (except Join/Load). The result
`{ cost, cameFrom }` serves the range overlay, path preview, and action validation.

### 4.3 Commanders (rule 7)

A commander is data: innate modifiers, at most one power, and the rates its power meter
charges at. Effects are data-described modifiers the engine evaluates, never functions,
so state and content stay serializable. Commander 0 is the no-op default.

```ts
interface RawCommanderDef {
  id: string;
  name: string;
  modifiers: RawModifier[]; // innate, always in effect
  charge?: RawCharge; // how the meter fills; defaults to DEFAULT_CHARGE
  power?: { name: string; cost: number; modifiers: RawModifier[]; effects?: RawPowerEffect[] };
}
interface RawModifier {
  hook:
    | 'attack'
    | 'defence'
    | 'movement'
    | 'cost'
    | 'range'
    | 'capture'
    | 'repair'
    | 'regen'
    | 'income';
  units?: UnitSelector[]; // omit for all units
  value: number;
}
```

| Hook       | Value                                       | Applied in                                               |
| ---------- | ------------------------------------------- | -------------------------------------------------------- |
| `attack`   | percentage points on 100                    | damage formula (`atkMod`)                                |
| `defence`  | percentage points on 100                    | damage formula (`defMod`)                                |
| `movement` | move points added (never below 0)           | movement budget                                          |
| `cost`     | percentage points on 100                    | build price, repair price, join refunds, meter value     |
| `range`    | tiles added to an indirect unit's max range | attack validation, targets, AI threat map                |
| `capture`  | percentage of displayed HP removed per turn | capture (at least 1 point)                               |
| `repair`   | internal HP added to a property's repair    | start-of-turn repair, still paid for                     |
| `regen`    | internal HP recovered free at start of turn | every unit, anywhere, carried ones too; never below 1 HP |
| `income`   | percentage points on 100 (takes no `units`) | income each turn, and the opening funds                  |

Selectors are the cargo-rule selectors (section 3.1) plus two classes every unit belongs
to by its weapons: `direct` (max range 1) and `indirect` (max range above 1). `range` only
ever stretches indirect fire; a direct unit firing from two tiles away would break the
rule that only adjacent units trade blows. A selector that matches no unit fails the
compile.

**Compiled form.** Each commander compiles to two `CompiledModifiers` sets of per-unit-type
typed arrays: `passive` (innate) and `powered` (innate plus the power's). `modifiersOf(ruleset,
state, player)` returns the set in effect, and every rule reads through it or the helpers
built on it (`movePointsOf`, `unitCost`, `maxRangeOf`, `captureAmount`, `incomeOf`), so
menus, the AI and the reducer always agree. Hot paths stay array lookups.

**Powers.** `ActivatePower` needs a commander with a power, a meter holding at least its
cost, and the power not already active (`powerBlocker` gives the reason for menus). It
spends the cost, sets `powerActive`, emits `PowerActivated`, and applies the power's
one-off effects with its modifiers already in effect:

| Effect     | Does                                                        |
| ---------- | ----------------------------------------------------------- |
| `heal`     | units it names regain `hp` internal HP for free, up to full |
| `resupply` | units it names are refilled with fuel and ammo              |
| `funds`    | pays `incomePercent` percent of a day's income at once      |

The power's modifiers last until the start of that player's next turn, so a defensive
power holds through the opponent's turn.

**The meter** is counted in meter points. Each commander's `charge` gives a rate per source:

| Source        | Points                                                                     |
| ------------- | -------------------------------------------------------------------------- |
| `damageDealt` | percent of the funds value of damage its units deal (attacks and counters) |
| `damageTaken` | percent of the funds value of damage its units take                        |
| `kills`       | percent of the cost of each enemy unit destroyed, on top of the damage     |
| `captures`    | points per property captured (not for progress)                            |
| `income`      | percent of the funds collected at the start of each turn                   |

The funds value of damage is the damaged unit's cost (after its own commander's cost
modifier) times the share of its HP lost. The meter holds no more than the power's cost
and does not charge while the power is active. `DEFAULT_CHARGE` (all of the damage taken,
half of the damage dealt, nothing else) is the rule every meter followed before commanders
had rates, and commanders without a power keep counting past any cap as before, so saves
from phases 1 to 4 replay to the same meters.

**The shipped commanders** (`packages/content/src/commanders.ts`), one per mechanic, each
charging fastest from what it does best:

| Commander, army               | Innate                                                                        | Power (cost)                                                                      | Meter fills fastest from |
| ----------------------------- | ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | ------------------------ |
| Iska Varn, Cinder Legion      | +20% firepower, -5% defence                                                   | Firestorm (26000): +35% firepower                                                 | damage dealt, kills      |
| Corvin Ash, Tidewatch         | +15% defence, vehicles -1 movement                                            | Iron Line (28000): +25% defence                                                   | damage taken             |
| Odile Penn, Sunward Compact   | +15% income, -10% firepower                                                   | Windfall (28000): a day's income at once, units 20% cheaper                       | captures, income         |
| Halden Moss, Fernhold Wardens | every unit recovers 1 HP a turn, properties repair 1 HP more, units +10% cost | Triage (26000): heal 3 HP, resupply, +10% defence                                 | damage taken, income     |
| Orla Teague, Dusk Syndicate   | indirect +1 range and +15% cost, direct -10% firepower                        | Barrage (28000): indirect +1 more range and +20% firepower                        | damage dealt             |
| Pip Harrow, Free Banners      | +50% capture speed, infantry and mechs 25% cheaper                            | Flag Rush (22000): +100% more capture speed, infantry +1 movement, +15% firepower | captures                 |

The numbers were tuned with the computer playing every pairing on Twin Fords for 30 days
on two seeds: each commander came out ahead in 7 to 15 of its 20 games, and powers fired
every three or four days. On Tern Reach the economy and capture commanders do better, as
a larger map with more properties should allow.

**Presentation** lives beside the rules in content: a `CommanderProfile` per commander
(title, bio, innate ability name, and the army it leads with that army's four team
colours), and `describeCommander`, which writes the innate, power and meter text from the
rules data, so no hand-written rules text can drift from the numbers. Section 9 covers
how armies are coloured.

### 4.4 PlayerController (rule 6)

```ts
interface PlayerController {
  kind: 'local' | 'ai' | 'remote';
  requestAction(state: GameState, ruleset: CompiledRuleset): Promise<Action>;
}
```

`GameSession` (in `apps/web/session`) loops: ask the active player's controller for
an action, apply it, append to the log, publish the new state and events. A factory
builds each seat's controller from the game's `setup`: `ai` seats get an `AiController`
(section 7), every other seat a `LocalController` that waits for the UI to submit an
action. Remote seats play locally until network play exists.

## 5. Maps

### 5.1 JSON schema (versioned, zod-validated)

```ts
interface MapJson {
  formatVersion: 1;
  id: string;
  name: string;
  author: string;
  width: number;
  height: number;
  tiles: string[]; // terrain IDs, row-major, length w*h
  properties: { x: number; y: number; owner: number | null }[];
  units: { x: number; y: number; type: string; owner: number; hp?: number }[];
  players: { slot: number; startingFunds: number }[];
  rules: { incomePerProperty: number };
}
```

Validation also checks: `tiles.length === width * height`, every property sits on a
property terrain, every player slot has exactly one HQ, no two units share a tile, and
every unit stands on terrain it can enter. `checkMap` returns each problem with its kind,
tile and player, for the map editor to put in its own words; `validateMap` gives the
messages alone. Nothing in engine, renderer, or UI assumes a map size.

### 5.2 ASCII import

`asciiToMap(text, legend, meta): MapJson`. The legend is data
(`char -> { terrain, owner? }`); rows must be equal length or the converter throws
with the row number. `mapToAscii` writes a map back with the same legend. ASCII holds
terrain and owners only, and the legend covers two players, so a map with a third player's
buildings is refused; units, names and funds are left out.

| Char | Meaning  | Char | Meaning        | Char | Meaning           |
| ---- | -------- | ---- | -------------- | ---- | ----------------- |
| `~`  | Sea      | `C`  | City, neutral  | `Q`  | Port, neutral     |
| `.`  | Plains   | `H`  | HQ, Player 1   | `P`  | Port, Player 1    |
| `=`  | Road     | `R`  | Base, Player 1 | `p`  | Port, Player 2    |
| `F`  | Forest   | `h`  | HQ, Player 2   | `T`  | Airport, neutral  |
| `M`  | Mountain | `b`  | Base, Player 2 | `A`  | Airport, Player 1 |
| `B`  | Bridge   | `:`  | Shoal          | `a`  | Airport, Player 2 |
|      |          | `*`  | Reef           |      |                   |

### 5.3 First map: Twin Fords (original)

16 x 10, origin top-left, 180-degree rotationally symmetric so neither side has a
positional edge.

```
     x: 0         1
        0123456789012345
  y=0   ~~~~~~~~~~~~~~~~
  y=1   ~HR.F.C~.M..C.~~
  y=2   ~R==.==B==F.=C.~
  y=3   ~.C=FM.~.=.M=..~
  y=4   ~..===C~~===C.F~
  y=5   ~F.C===~~C===..~
  y=6   ~..=M.=.~.MF=C.~
  y=7   ~.C=.F==B==.==b~
  y=8   ~~.C..M.~C.F.bh~
  y=9   ~~~~~~~~~~~~~~~~
```

Property check (asserted by the converter test):

- Player 1 (top-left): HQ (1,1); bases (2,1), (1,2)
- Player 2 (bottom-right): HQ (14,8); bases (14,7), (13,8)
- Neutral cities (12): (6,1), (12,1), (13,2), (2,3), (6,4), (12,4), (3,5), (9,5),
  (13,6), (2,7), (3,8), (9,8)
- Totals: 18 properties, 58 sea, 36 plains, 32 road, 8 forest, 6 mountain, 2 bridge
- Bridges at (7,2) and (8,7), each spanning one sea tile and carrying an east-west road
- No predeployed units. Starting funds 0, 1000 per property per day, Player 1 first.

### 5.4 Naval and air map: Tern Reach (original)

20 x 14, 180-degree rotationally symmetric. Each home island has an HQ, two bases, a port
and an airport. A broad central island holds two neutral airports and two cities, ringed
by open ground. Each side has two bridges onto it, set like a pinwheel so each of a
player's bridgeheads lies four tiles from one of the enemy's: armies meet on two fronts at
once, and holding one bridge never seals a side off. An islet city off each flank can
only be reached by lander or copter.

```
     x: 0         1
        01234567890123456789
  y=0   ~~~~~~~~~~~~~~~~~~~~
  y=1   ~HR==.F.:~~~*~~~~~~~
  y=2   ~R.F=.M.C~~~~~~:.~~~
  y=3   ~A==C==.P~~*~~~.C~~~
  y=4   ~:..F.===B.:~~:.F.~~
  y=5   ~~C.:.==~..F.~~~~*~~
  y=6   ~~~~~~~B.CT...:~~~~~
  y=7   ~~~~~:...TC.B~~~~~~~
  y=8   ~~*~~~~.F..~==.:.C~~
  y=9   ~~.F.:~~:.B===.F..:~
  y=10  ~~~C.~~~*~~p.==C==a~
  y=11  ~~~.:~~~~~~C.M.=F.b~
  y=12  ~~~~~~~*~~~:.F.==bh~
  y=13  ~~~~~~~~~~~~~~~~~~~~
```

Property check (asserted by the content test): Player 1 HQ (1,1), bases (2,1), (1,2),
airport (1,3), port (8,3); Player 2 HQ (18,12), bases (18,11), (17,12), airport (18,10),
port (11,10); neutral airports (10,6), (9,7); ten neutral cities. 22 properties; 152 sea,
46 plains, 24 road, 14 shoal, 10 forest, 6 reef, 2 mountain, 4 bridge. Bridges at (7,6) and
(9,4) for Player 1, (12,7) and (10,9) for Player 2; with any one of them blocked, both home
islands still reach the central airports, and the islets still cannot be reached on foot.

### 5.5 Terrain and buildings

| Terrain | Stars | Who can enter                 | Notes                                                  |
| ------- | ----- | ----------------------------- | ------------------------------------------------------ |
| Bridge  | 0     | Ground units, ships, aircraft | Ships sail under it, and landers load and unload there |
| Shoal   | 0     | Ground units, ships, aircraft | Ships beach here, and landers load and unload there    |
| Reef    | 1     | Ships (2 movement), aircraft  | Breaks up sea lanes                                    |
| Port    | 3     | Ground units, ships, aircraft | Builds ships; repairs and resupplies ships             |
| Airport | 3     | Ground units, aircraft        | Builds aircraft; repairs and resupplies aircraft       |

A shoal or bridge holds one unit like any other tile, so a ship stopped on one bars enemy
troops and aircraft from passing, and a unit standing there bars enemy ships from sailing
through.

### 5.6 Ships and aircraft

| Unit             | Cost  | Fuel / day  | Notes                                                                           |
| ---------------- | ----- | ----------- | ------------------------------------------------------------------------------- |
| Lander           | 12000 | 1           | Carries two ground units; they board and land only from a shoal, bridge or port |
| Cruiser          | 18000 | 1           | Torpedoes for submarines, anti-air guns, carries two copters                    |
| Submarine        | 20000 | 1 (5 dived) | Torpedoes against ships; dived, only cruisers and submarines can reach it       |
| Battleship       | 28000 | 1           | Range 2-6 against ships and the coast; cannot move and fire                     |
| Transport Copter | 5000  | 2           | Carries one infantry or mech anywhere it can set down                           |
| Battle Copter    | 9000  | 2           | Missiles against vehicles and ships, machine gun against infantry and copters   |
| Fighter          | 20000 | 5           | Hits only aircraft                                                              |
| Bomber           | 22000 | 5           | Devastating against ground units and ships, harmless to aircraft                |

Every ship and aircraft is lost when its fuel runs out, and aircraft take no terrain cover.
Anti-air guns and missiles shoot down aircraft; ground machine guns can graze copters.

## 6. Saves

A save is the game's record, not only its state:

```ts
interface SaveData {
  format: 'tactics-save';
  version: number; // SAVE_VERSION; bumped, with a migration, on any shape change
  rulesetId: string; // a log only replays under the rules it was played with
  savedAt: string; // ISO time, supplied by the app (the engine has no clock)
  map: MapData; // embedded, so imported and edited maps load anywhere
  setup: GameSetup; // seed + per-seat controller, commander and computer playstyle
  actions: Action[];
  state: GameState; // snapshot after the last action
}
```

- **Loading never trusts the snapshot.** `readSave` (content) parses the JSON, migrates
  it, and validates the envelope, the map and every action with zod. `restoreSave`
  (engine) then rebuilds the initial state from the map, replays the log, and requires
  the result to serialize identically to the snapshot. Every failure is a `SaveError`
  with a code (`malformed`, `unsupportedVersion`, `rulesetMismatch`, `corrupt`) and a
  message written for players.
- **Migrations** (`packages/engine/src/save/migrations.ts`) upgrade raw JSON one version
  at a time, keyed by the version they upgrade from. Saves from a newer build are refused.
  Format 2 (phase 4) gave every unit `dived` and moved the state to schema 2; the 1 -> 2
  step adds `dived: false` after the existing keys, so the migrated snapshot still matches
  a replay byte for byte. Format 3 (phase 5) gave every player `powerActive` and moved the
  state to schema 3; the 2 -> 3 step adds `powerActive: false` last, as new players have it.
  Format 4 lets each seat of the setup name its computer playstyle (`aiStyle`); older saves
  name none, so the 3 -> 4 step changes nothing but the version and their computer seats
  play the default style.
  A real format 1 save from the phase 3 build is kept as a test fixture and must keep
  loading, through both steps, with its meters at the values it was saved with. New units and terrain were appended and no existing
  matchup changed, so phase 3 logs replay to the same game and the ruleset ID is still
  `core-1`. Phase 5 appended commanders after the unchanged default one and kept the
  default meter rule, so it kept `core-1` too. Letting ships onto bridges, and later onto
  shoals, only added moves and left every existing cost as it was; a move records its whole
  path, so older logs still replay to the same game and it kept `core-1` as well.
- **Rules changes**: a change that alters replay results bumps the ruleset `id` in
  `packages/content/src/ruleset.ts`. Older saves are then refused with
  `rulesetMismatch` instead of replaying into a different game.
- **Browser saves** (`apps/web/src/saves`): any number of saves in local storage, one
  key each (`tactics.saves.<id>`), and an index of summaries (`tactics.saves.index`) so
  listing reads one short value instead of parsing every save. There are two kinds: an
  _autosave_ (`auto-…`) follows one game as it is played, and a _saved game_ (`save-…`)
  keeps a game as it stood when the player saved it. The ID gives the kind, so a lost
  index is rebuilt from the keys alone. The index is read from storage on every call
  rather than held in memory, so two tabs see each other's saves and never write them
  out of it; opening the store also adds saves the index lost and drops entries whose
  save has gone. Builds with fixed slots stored `auto` and `slot1` to `slot3`, indexed
  by `slot`; those are read where they are, as an autosave and saved games. A refused
  write (storage full) keeps the previous save. If storage is blocked, saves fall back to
  memory and the dialog says so. A save is about 30 KB after 30 days of Twin Fords.
- **Autosave**: each game has its own, so starting or loading another never replaces
  it. A game loaded from an autosave goes on writing to it; a new game, or one loaded
  from a saved game or a file, gets a new autosave at its first move, which leaves the
  saved game as it was. Only moves are written, never loads. The ten newest autosaves
  are kept (`AUTOSAVE_LIMIT`): a new one beyond that drops finished games first, then the
  one saved longest ago; saved games are only deleted by the player. It writes 400 ms
  after the last action, immediately when the page is hidden or closed, when a dialog
  opens, when the game is left for the main menu and before another game is loaded. A
  write the browser refuses leaves the moves unsaved and is tried again at the next one.
  The page does not resume a game on its own: it opens on the main menu, whose Continue
  verifies and loads the newest save of a game in progress (section 9).
- **Files**: export downloads compact JSON named `<mapId>-day-<n>-<date>.json`; import
  refuses files over 8 MB before reading them.
- **Cost**: saving is one `JSON.stringify`; loading is one replay of the log plus two
  serializations of the final state.

## 7. Computer opponent

`chooseAction(ruleset, state, profile?)` (`packages/ai`) returns the next action for the
active player. The `AiController` calls it once per action, so the AI reads the
position afresh after every move and reacts to how each attack actually rolled. Its
actions go through the reducer, the log and saves like anyone else's.

**One decision**, in order of preference:

0. **Power.** If its commander's power is ready, it activates it first, so the rest of
   the turn is played with it, a power that pays funds or cuts prices is in effect before
   it builds, and a defensive power holds through the opponent's turn.
1. **Tactics.** Every attack, capture and supply an unmoved unit could make this turn,
   scored in funds; the best positive one is taken.
   - _Attack_: expected damage over all luck rolls, times the target's cost, plus a kill
     bonus; less the expected counterattack and part of the danger at the firing tile.
     Only favourable trades score above zero. Hitting an enemy that would capture our
     HQ next turn is worth as much as winning.
   - _Capture_: the property's value (days of income, more for bases, HQs and enemy
     property) if it finishes this turn, else a share for the progress made. Taking an
     enemy HQ wins.
   - _Supply_: what the refill is worth to adjacent friends low on fuel or ammo. A
     loaded transport finishes its journey first.
   - Aircraft and ships only act from a tile they could still get home from after a
     night out.
2. **Boarding and unloading.** A passenger steps aboard the transport it is to ride
   in when that transport is in reach, before the transport moves, so it can set off
   the same turn. A loaded transport drops cargo that should get off (see _Transports_).
3. **Movement.** Each unmoved unit gets a role and a goal field (terrain-only Dijkstra
   to the goal): repair when worn down (or refill when only short of fuel or ammo),
   carry cargo or pick up a passenger (transports), walk to a pick-up (passengers), walk
   to its assigned property, close in on enemies it can hurt (artillery aims for its
   range band), escort friends (supply units), stay near units it could carry (idle
   transports), march on enemy property, or step off a base it blocks. It moves to the
   reachable tile that best trades progress against danger, terrain cover, a free base,
   a property a capturer of ours is heading for, and guarding a threatened HQ. Aircraft
   and ships that must refuel or be lost move first, the least fuel to spare first;
   then units nearest their goals.
4. **Production.** The best set of purchases across all free buildings for the funds
   (see _Production_).
5. **End turn.**

Every step acts with a unit (which is then spent) or fills a base, so the turn always
ends. Every candidate is checked with `applyAction` before it is returned.

**Reading the board** (`board.ts`, rebuilt per decision): which enemies could fire on
each tile next turn (their reach, blocked by our units, plus weapon range; indirect
units only from where they stand), where enemy capturers can reach, and a _danger_
estimate per unit and tile: the worst attacker in full plus a share of the rest, less
part of our counterattack. A caution factor scales danger by the army value ratio, so
the stronger side presses on.

**Capture plan** (`plan.ts`): capturers and unowned properties are paired cheapest
first, by turns to get there less a priority, so each property gets one unit and a unit
mid-capture keeps its property. Buildings that make units come first: one that builds
units able to reach the fight is worth `productionPriority` turns of walking, and one
that builds kinds of units none of our buildings can (a first port or airport) is worth
`newProductionPriority` more, with matching income value, so a neutral airport is taken
before a nearer city. A port that could only build ships stuck on a lake counts as a
city. HQs and enemy property get a smaller priority, and property an enemy could fire on
next turn costs a turn. A capturer with a long walk, or none (a city across the sea),
may ride in a transport instead (see _Transports_).

**Transports** (`transport.ts`): nothing names a unit; what carries what comes from the
ruleset's transport data. A _transfer tile_ for a carrier and a cargo type is one both
can enter, since cargo boards by stepping onto the carrier and gets off from where it
stands: a lander loads tanks only at a beach or a port. A _ride field_ gives, per tile,
what is left of a journey for a carrier standing there: the trip to a transfer tile
beside the cargo's goal, plus the cargo's walk from there, counted at the carrier's pace
(a seeded Dijkstra). Journeys are measured in turns until the passenger can act at its
goal, so walking and riding compare directly.

- _Who rides_: each decision, a capturer whose walk is longer than `minRideTurns` (or
  impossible) rides if a transport with room gets it there at least `rideMargin` turns
  sooner, and only to property no enemy that could hurt it can fire on. A unit with a
  long or impossible way to a fight rides if it saves `fightRideMargin` turns, those
  that save the most first. A unit already aboard goes on with its transport.
- _Where they meet_: the transfer tile that gets the passenger to work soonest, counting
  the turns until both can be there, then the ride. The passenger waits beside it, so
  the transport can stand on it; our buildings that make units are left out.
- _When cargo gets off_: once riding on would not get it there sooner, beside the tile
  nearest its goal, and only if the drop is worth more than the transport and the
  dropped units stand to lose there. A transport's danger counts its cargo, which is
  lost with it. Cargo with no journey gets off wherever it safely can.
- An idle unarmed transport stays near units it could carry instead of marching on the
  enemy.

**Supply**: a unit short of fuel or ammo, but not worn down, heads for the nearer of a
property that refills it and a tile beside one of our supply units, while the supply
unit comes to meet it; a supply unit refills whatever is beside it at the start of our
turn, or at once with the supply order. Aircraft and ships always go home to a property,
since a supply unit could move on or be lost before it refills them.

**Production** (`production.ts`): each unit a free building can make is valued, in
funds:

- _Fighting_: what it should take off the enemy army over its life (damage per
  engagement, either side starting it, divided by the share of its own HP it loses),
  if it can get from that building to where it can fire on an enemy unit or property.
- _Needs_: a capturer while we have fewer than `maxCapturers` and unclaimed property is
  walkable from there; a transport for each unclaimed property nothing of ours can walk
  to and no transport of ours could reach (`ferryValue` times the property's value), and
  for the full worth of each unit that cannot walk to any fight; a supply unit for the
  fuel and ammo our units far from a property are short of, and a little for a large army
  that has none.
- _Mix_: once the army has `mixFrom` armed units, a bonus for a class it has less of than
  the profile's `mix` asks for (by default a fifth of its value in indirect fire), and a
  penalty for types it already has many of.
- _Exposure_: part of the danger on the building, since a new unit cannot move until
  next turn.

A unit is listed if it is worth more than `bankValue` times its price: funds in the bank
count, but for less than a unit that repays them. A need one unit fills (a journey, a
shortage) counts for one purchase only. Then the purchases worth the most together are
chosen across all free buildings at once (a knapsack over the buildings, funds counted in
steps of 100), so one expensive unit is bought when it beats several cheaper ones, and
the first is built nearest the enemy. If a much stronger unit is at most `saveTurns` of
income away, the AI holds back what it needs, when that unit, discounted by
`saveDiscount` per turn, is worth more than what the held funds would buy now; never
while capturers are still wanted. A building an aircraft or ship short of fuel may need to
land on next turn is not built on.

**Commanders**: the AI reads ranges and capture speed through the engine
(`maxRangeOf`, `captureAmount`), so an enemy's longer-ranged artillery widens the threat
map and a capture its own commander finishes in one turn is scored as banked. Damage
forecasts use the engine's damage function, so firepower and defence modifiers on both
sides are counted. Production values each unit type with both commanders' firepower and
defence, and an indirect unit starts a larger share of its fights for each tile of range
its commander adds (`rangeInitiative`), so a commander with long guns builds them.

**Fair play and determinism**: the AI sees units, terrain and funds, which are public
without fog of war. It never reads `state.rng`, so it cannot foresee luck. Given the
same state it always returns the same action (ties break by unit id and tile).

**Tuning** lives in `DEFAULT_PROFILE`, not the ruleset: it changes how the AI plays,
never what a log replays to, so it needs no ruleset id bump. Difficulty levels can be
other profiles.

**Playstyles** (`styles.ts`): each computer side plays one, recorded in the game's setup
(`PlayerSetup.aiStyle`) so a loaded game is played the same way. A style is the default
profile with a few weights changed, so every style still captures, fights, ferries and
supplies; it changes what the AI favours:

| Style         | What changes                                                                     |
| ------------- | -------------------------------------------------------------------------------- |
| Balanced      | Nothing: the default profile.                                                    |
| Aggressive    | Less caution, riskier trades, more weight on the enemy HQ and property.          |
| Defensive     | Fights only near its own property, else waits by its buildings; guns, cover.     |
| Income        | Up to twelve capturers, captures valued higher, more and readier transports.     |
| Saving        | Saves up to four turns; likes dear units and keeps funds over weak buys.         |
| Swarm         | Never saves; likes cheap units and spends almost everything.                     |
| Indirect fire | Likes indirect units and aims for nearly half the army in them, behind a screen. |
| Direct fire   | Likes direct units and builds next to no indirect ones.                          |
| Air           | Likes aircraft, so it takes airports first and builds mostly aircraft.           |
| Sea           | Likes ships, so it takes ports first and builds ships where they can fight.      |
| Land          | Likes ground units; aircraft and ships count for a fifth.                        |
| Blitz         | Likes fast units, presses on with less caution, never saves.                     |

The knobs a style is made of:

- `bias`: per unit selector (tag, move type, id, `direct`, `indirect`), a multiplier on a
  unit's worth in a fight when buying it, and on the worth and capture priority of a
  building by its favourite unit. When none of the classes a style favours can be built,
  its favourite of what can be counts as neutral, so an air style on a map with no
  airport builds an army like the balanced one.
- `costBias` and `speedBias`: a unit's worth in a fight times its price, or its move
  points, over the average armed unit the map can build, to that power.
- `mix`, `mixWeight`: the army make-up to build toward.
- `defendRadius`: only enemies within this many tiles of a property of ours are chased
  (attacks in reach are still taken); with none, units wait beside our HQ and buildings
  that make units (the `guard` role) and never march out or ride out to the enemy.
- The existing weights: caution, danger and progress per role, saving, capturers, rides.

Styles name unit classes by the content's tags (`air`, `naval`, `ground`), so on a ruleset
without them a style that favours them plays much like the balanced one. An unknown style
ID plays the balanced style.

**Cost**: a decision on Twin Fords takes well under a millisecond; a full turn with 20
units a side on a 30x20 map is tested to finish within budget.

**Ships and aircraft**:

- _Fuel_: a unit that would crash or sink turns for home once one more day out would leave
  it unable to reach an owned property that refuels it (the trip, each day's burn on the
  way, and `fuelReserve`), and it never stops, or attacks from, where it could not get
  back from, coming home as well as going out; only one that cannot make it home from
  anywhere does the best it can. Owned properties that could repair a worn-down friend are reserved: units that
  cannot be repaired there keep off them, units parked on one move first, and a unit that
  has come to repair is not shooed off a building that could build.
- _Diving_: a unit that can dive ends each move dived when enemies that could hit it
  surfaced are in range and diving puts it out of their reach, and surfaced otherwise
  (diving burns fuel five times as fast), or when the dived burn would strand it.
- _Production_ only counts units the map's properties can build, and only values a unit
  for fighting if it can get from its building to where it can fire on an enemy unit or
  property (or, for capturers, onto one), so a port on an enclosed lake buys nothing.
- _Cover_: aircraft are not credited with the terrain under them.

On Tern Reach the computer playing itself fields transport copters, artillery,
bombers, fighters and battleships, and ferries capturers to the islets. Over eight seeds
it loses an aircraft to fuel in two games, and a loaded transport copter to enemy fire in
two.

**In the web app** the `AiController` waits until the last move has finished
animating and no dialog is open, then pauses 250 ms so a player can follow each move;
the camera and cursor follow its actions. While the page is hidden (a background tab
or a minimised window) nobody can follow them, and the browser would slow its timers to
one a second or less, so it skips the pause and only waits for a `MessageChannel` task,
which hidden pages do not slow; the page stays responsive and the game plays on at
full speed. If the reducer ever refused one of its actions, it would end the turn
rather than retry forever.

**Not yet**: the AI does not join units. It uses its power as soon as the meter is full
rather than timing it. It values rockets and missiles below artillery, so it rarely
builds them. In mirror matches the side that moves first usually wins. It counts an
airport it owns as somewhere to refuel even while an enemy stands on it capturing, so an
aircraft relying on a contested central airport on Tern Reach can be stranded when the
capture completes.

**Cost**: distance fields depend only on terrain and goals, so each is searched once per
game and kept (up to 512 per map). A full 50-day self-play game on Tern Reach takes
about a second.

## 8. Sprite pipeline

Sprites are vector art all the way to the screen: there is no build step and no PNG.

1. **Author**: one SVG per sprite frame in `packages/sprites/src/svg`, 48x48 viewBox,
   `<polygon>` elements only, fills drawn only from `palette.ts` or the four team
   placeholders. The file's path is its ID: `unit/tank.f1.svg` is frame 1 of `unit.tank`,
   folders become ID segments, and frames are numbered from `f0` without gaps. A sprite
   can have variants, other pictures of the same thing: `terrain/forest.v1.svg` is
   variant 1 of `terrain.forest`, numbered from `v1` without gaps. An object on the map
   may be taller than its tile: 48 wide and up to 96 tall, in steps of 12.
2. **Load**: `sources.ts` bundles every SVG as text (`import.meta.glob`), and
   `SpriteLibrary` parses each into polygons at startup, rejecting any other element,
   stroke, gradient, opacity or off-palette colour, a variant with a gap before it, or
   frames of different heights, with the file name. The sprite tests load every shipped
   SVG, so bad art fails CI; they also keep units, icons and surface pieces one tile
   tall. Sprites can also be added at runtime (`library.add`).
3. **Rasterise**: `rasterize(frame, size, { ramp, shade, smooth })` scanline-fills the
   polygons into an RGBA buffer `size` pixels wide, and as tall as the sprite scales to.
   With `smooth`, which the map uses, each pixel takes 4 x 4 samples: each sample takes
   the last polygon covering it, so polygons that meet inside a sprite leave no seam, and
   a pixel's alpha is the share of its samples covered. Without it, a pixel takes a
   polygon's colour when its centre is inside it (as SVG `crispEdges`). Team
   placeholders are swapped for the owner's ramp as the pixels are written, and `shade`
   darkens units that have acted. Four faction ramps and a neutral one live in
   `palette.ts`.
4. **Cache**: the renderer's `SpriteCache` keeps one canvas per sprite, frame, colour
   variant and shade at the current tile size, made on first use and dropped when the
   size changes. Zooming or moving the window to another display re-rasterises from the
   vectors instead of scaling pixels. Sprites are placed on whole pixels.
5. **IDs and fallbacks**: the renderer only knows IDs, resolved once per ruleset through
   the content visuals (`visuals.ts`). By convention unit `x` is `unit.x`, terrain `x` is
   `terrain.x` and a property `x` is `building.x` in its owner's colours; entries in
   `unitVisuals` and `terrainVisuals` override only what differs (ground, cover,
   autotiling, another sprite, flying height, shadow). Content with no art yet is drawn
   with placeholders (`unit.unknown`, `building.unknown`, `terrain.unknown`), so new
   content is playable before it has art. Units are authored facing right and mirrored
   for odd player slots.
6. **Surfaces**: the map is drawn from continuous surfaces listed in `surfaceLayers`
   (water, sand, grass, then the rock and canopy covers), each terrain naming the
   `ground` it lies on and any `cover` over it. A layer counts every tile of its terrain,
   and of terrain laid over it: grass is laid over sand, so every coast gets a beach.
   Surfaces are drawn on the _corner grid_, offset from the tiles by half a tile, so each
   cell has the centres of four tiles at its corners. A cell's piece, `<layer>.<mask>`
   (`ground.grass.7`), is picked by which of those four tiles lie in the layer (NW 1, NE
   2, SE 4, SW 8). That draws inner corners, outer corners and land meeting at a corner,
   which four-neighbour masks cannot. Only masks 1, 3, 7 and 15 must be drawn:
   `cornerPieces` makes the rest by quarter turns, and masks 5 and 10 by laying their two
   corners together (drawn art always wins). Pieces follow a seam contract, tested: on
   each cell side an edge crosses at the layer's `reach` from the inside corner, so pieces
   always join. The lowest layer lies under every cell, so no cell is ever empty, and
   only its whole piece shows. Terrain with no ground is drawn as before surfaces
   existed: one opaque sprite over its tile.
7. **Objects and autotiling**: a terrain's sprite stands on its ground as an object,
   transparent round it: a road, a bridge, a building on a footprint, pines, a peak. Its
   variants are picked by a fixed hash of the tile, as surface variants are by cell, so
   the map looks the same on every load and every screen. Objects are drawn top row
   first, standing on the bottom of their tile, so a tall one would reach up over the row
   above. None shipped does: trees and peaks keep to their own tile's patch of canopy or
   rock, whatever lies beside it.
   Terrain may declare `autotile: { connectsTo: string[], endsOn?: string[], variants?:
Record<mask, spriteId> }`: the renderer computes a 4-bit N/E/S/W mask per tile and looks
   the piece up. Roads and bridges connect to properties, and each arm crosses its tile edge
   over the same span. Bridges bend, fork and cross as roads do, with a piece for each
   shape; with one connection or none they are a straight piece, as a bridge always spans
   its tile. A bridge may also land on open ground (`endsOn`), which counts only where fewer
   than two sides connect: straight across if that makes a line, else to the side.
   A building stands back from its tile's edge, so what reaches it needs a last stretch on
   the building's own tile. Terrain may declare `approaches: { connectsTo, pieces:
Record<mask, spriteId[]> }[]`, drawn on the ground under its object. Properties run the
   road on under the building from every side one comes in by: a whole road piece if it
   passes behind (from above, or from both sides), else a `roadEnd` piece per side that
   stops where the building hides it. A port has a `pier` on each side with sea or reef,
   and that water tile draws the `pierEnd` beyond the beach.
8. **Shadows, air and water**: each unit type's shadow comes from its visual data, by
   move type: ground units stand on `ui.groundShadow`, aircraft are drawn `lift` grid
   units up with `ui.shadow` below them, ships have none. A dived unit is drawn
   see-through with the animated `ui.submerged` water over its hull.
9. **Portraits**: commander `x` is drawn as `portrait.x`, a bust on a backdrop with its
   uniform, headgear and backdrop in team placeholders, so it takes its army's colours.
   The menus rasterise it into a canvas at the display's real resolution. A commander
   without a portrait is drawn as `portrait.unknown`, a silhouette. Faces use the skin and
   hair tones in the palette.
10. **Team colours**: the renderer's sprite cache takes one ramp per seat from the game's
    armies (section 9), so units and buildings are drawn in their commander's colours.
11. **Interface art**: the HUD, menus and dialogs draw sprites in the page with
    `SpriteSvg` (`apps/web/src/ui`), which writes a sprite's polygons as inline SVG: the
    same art as the map, sharp at any size, with team placeholders in a given army's
    colours, or in the text colour with `mono` (each polygon shaded by its lightness) for
    icons on coloured buttons. Interface icons are sprites too, `icon.<name>` under
    `svg/icon`, listed in `ui/icons.ts`; the capture flag uses team placeholders so it
    shows its owner. Units and terrain are shown by the same visual data the renderer
    uses (`ui/spriteArt.ts`), so new content appears in menus and info cards as soon as
    it has art. A terrain's card is a stack (`SpriteStack`): its ground's whole piece, its
    cover's, then its object, autotiled terrain by its east-west piece. Icons keep their
    own colours in both themes, since the colours carry their meaning; instead each is
    drawn over its silhouette stroked in the theme's `--icon-edge` colour (dark on light
    panels, a faint light rim on dark ones), so an icon that is mostly white or mostly
    grey still shows. Icons drawn `mono`, and unit and terrain art, have no edge. The main
    menu's emblem is `title.emblem`, which is also the browser tab's icon
    (`ui/favicon.ts` writes it out as an SVG data URL at startup, so replacing the sprite
    changes both), and its backdrop is a whole map drawn from the same sprites as one SVG
    (section 9).
12. **Animation art**: `fx.puff` is a destroyed unit's smoke, and `fx.capture` the burst
    over a captured building, three frames in team placeholders, drawn in the new owner's
    colours. `ui.captureGauge` is the frame of the bar over a building being captured and
    `ui.captureGaugeFill` the bar, in team placeholders; the renderer fills it across the
    horizontal span of its polygons, so redrawn art may change the bar's width. Units move
    with their two idle frames; frames under `<unit sprite>.move` (none shipped) are shown
    instead while a unit moves. The speed setting's icons are `icon.motionNormal`,
    `motionFast` and `motionOff`.

**Map art rules.** Every piece of map art follows these, so the map reads as one picture:

- Light comes from the top left: left and top faces light, right and bottom faces dark.
- At most three tones per material (light, mid, dark), all from the palette.
- No ground inside an object: an object is transparent round its feature and any
  footprint or contact shade (dark tones just under it). `terrain.unknown` alone stays
  opaque, the fallback for terrain with no art and no ground.
- Surface edges pass through the crossing points of the seam contract, and may wobble in
  between, so shores are not ruler-straight. They are straight facets, not curves: a
  corner is cut across in two, outer corners within 14 grid units and inner ones within 12.
- A bend or junction keeps its corners tight, so a road or bridge fills its tile squarely.
- A building stands on a slab inside its tile's own patch of grass: 4 to 44 grid units
  across, and down to 44, shade included. All of them share that baseline.
- Trees and peaks have a ragged outline, never a plain triangle, and stay on their own
  tile's patch of cover, clear of the corners cut off it.
- Detail (tufts, glints, pebbles) is about as dense on every ground, and kept clear of
  cell sides so it is never cut off.
- Lit art is never mirrored to make a variant. Pieces are turned only where their light
  does not depend on which way they face (surface edges are lit evenly all round).

## 9. Renderer and UI

- One `<canvas>` in a React component; DOM menus/panels/HUD are positioned over it.
- `render(state, anim, camera, ui)` is a pure read of its inputs (rule 8).
- **Layers**: (1) terrain + buildings, drawn into a view-sized layer; (2) overlays
  (range, path arrow); (3) units, each over its shadow; (4) effects and cursor. An
  animated frame is one blit of layer 1 plus only the visible units.
- **The terrain layer** is planned, then drawn in two passes (section 8). The surface
  plan (`render/surfacePlan.ts`) holds, per layer, a `Uint8Array` of corner masks and one
  of variants over the `(width + 1) x (height + 1)` cells, and the layer each cell starts
  drawing from: the highest whose piece covers it whole. It is made once per terrain
  change, and its cells are planned through a rectangle, so one changed tile could re-plan
  only its 3 x 3 cells. The map editor re-plans the whole map instead: on the largest map
  it makes, 50 x 50, that fits well within a frame. The object plan (`render/terrainLayer.ts`) is made
  per terrain or ownership change. Drawing clips to the map: cell `(cx, cy)` goes at
  `cx * t - c` with `c = t - floor(t / 2)`, on whole pixels at any tile size `t`, from its
  start layer up; then objects row by row from the top, with rows below the view too
  when a tall object there could reach into it.
- **Scrolling**: when only the camera has moved, the layer is copied onto itself by the
  pan and only the strips that came into view are drawn, each clipped to its strip
  (`render/layerScroll.ts`); a jump larger than the view, or any other change (tile size,
  plan, canvas size, theme), redraws it whole.
- **Developer tools**: where `DEV_TOOLS` is set (the dev server, or a build made with
  `vite build --mode profile`), the backquote key shows an overlay of frame times over the
  last second, the sprite cache's canvases and megabytes, and the terrain layer's whole
  redraws and scrolls, and `?devmap=showcase` opens a 30 x 20 map with every terrain,
  coast shape, road junction and unit, kept out of the map list. Normal builds leave both
  out.
- **Loop**: `requestAnimationFrame` with a dirty flag. An idle board with no tween, no
  camera glide and no idle-frame flip draws nothing. This is the basis of the 60 fps
  target on 30x20.
- **Culling**: only tiles within the camera rect are iterated.
- **Camera**: pan + integer zoom (1x-4x), all coordinates rounded. A tile is
  `round(48 * zoom * devicePixelRatio)` device pixels, so it is 48 CSS pixels per zoom
  step even at 125% or 150% display scaling, and sprites are rasterised at exactly that
  size. The viewport carries `insets`, the edges the HUD covers: a map that fits is
  centred in the rest of the view, a larger one can scroll its edges out from under the
  HUD, and the cursor is never scrolled beneath it. Sprites are anti-aliased but placed
  on whole pixels, and surface pieces fill their cells to the pixel, so neighbours meet
  with no gap at any scale.
  - _Glide_: the store's camera is always where the camera is going, so it changes once
    and the components that read it render once. The playback holds where a glide came
    from and when it started, and the renderer draws with the camera eased between the two
    over 250 ms (`glideCamera`), each frame only scrolling the terrain layer. The camera
    glides to frame the computer's moves (`followMove`: both ends when they fit in the
    uncovered view, else the end, and no scroll if the move is in view) and when keyboard
    cursor moves scroll the view, except while choosing a target, since the forecast
    bubble is placed where the camera is going. Dragging and wheel zoom stay direct: they
    start from the camera as drawn and end any glide.
- **Tweens** (`render/playback.ts`): each action's engine `events` become a queue of
  tweens in transient animation state (`Playback`). While it plays, the renderer draws the
  state from before the action, adjusted by what has played (units `settled` where they
  stopped, units `hidden`, buildings `claimed`) and the tween in progress, which names
  the units it draws. Input is blocked until the queue ends; the game over card waits for
  it too. Timing comes from `MOTION_TIMING` and each unit type's `MotionStyle`, both in
  the content's visual data (section 11), so the renderer names no unit or terrain.
  - _Slide_: the path through the centres of the tiles, each bend replaced by a quarter
    circle of the style's `corner` radius, at most half a tile so the curve never leaves
    its tile. It is made once per slide as a small `Float32Array` of segments
    (`render/motion.ts`, pure and tested). Speed rises smoothly from rest over 0.35 tile,
    cruises at the style's `speed` and falls to rest over the last 0.5 tile; a one-tile
    move is a single curve, and a path that would take over 850 ms is driven faster to
    fit. A moving unit faces the way it last went sideways (its side's way until it
    does), swaps idle frames once per `stride` of distance and bobs `bob` high once a
    stride, scaled by its speed, so it is on the ground at rest. Its shadow stays on the
    ground. Positions are rounded to whole pixels.
  - _Settle and dim_: on arrival a unit dips a grid unit and rises over 120 ms, turning to
    its side's facing at the bottom. Then every unit that acted, one that waited where it
    stood included, fades into the acted shade over 150 ms, drawn as the shaded copy over
    the plain one with `globalAlpha`.
  - _Board, join and unload_: a unit fades onto its transport, or into the unit it joins,
    over 150 ms while that unit dips under it; an unloaded unit fades in over the first
    third of its way out.
  - _Capture_: the capturer hops twice while `ui.captureGauge` fills over the building in
    its colours, eased over 450 ms, from the points the building had before the action to
    those after. A completed capture then wipes the building from its old owner's colours
    to the new owner's, clipped from the bottom of the sprite to its top over 350 ms (tall
    objects from the row below are put back over it), with the `fx.capture` burst. When
    the playback ends the terrain layer is planned with the new owner, which is what the
    wipe finished showing.
  - _Battle_: the attack bump and destroy puff (also for units lost to fuel) are as
    before.
  - _Cost_: no canvas is made per frame or per tween. Motion is whole-pixel placement, the
    horizontal flip and `globalAlpha`; the gauge and wipe are `save`, `clip` and `restore`.
    Allocation is per action (the tweens and a path table per slide); drawing reuses one
    scratch point and one scratch pose.
  - _Skip and hidden pages_: while an action plays, a click on the map, Enter, Space or
    Escape calls `playback.finish()`, which applies what every remaining tween leaves
    behind and stops, so neither the player nor the computer waits. A hidden page draws no
    frames, so tweens are skipped while it is hidden and one in progress is cut short when
    it is hidden; otherwise the computer, which waits for them, would stop until the page
    came back. The turn banner names any units that crashed or sank as the turn began.
- **Map editor** (`editor/`, `ui/EditorScreen.tsx`, `ui/EditorCanvas.tsx`): opened from the
  main menu, with the map filling the window as in the game.
  - _The draft_ (`editor/draft.ts`) is the map with terrain, owners and units per tile, so
    two units on a tile or an unlisted building cannot be expressed. Every edit is a pure
    function returning a new draft, or the same one if nothing changed, sharing the arrays
    it left alone. Undo is a list of up to 100 drafts; a whole brush stroke, a resize or a
    change of settings is one step.
  - _Drawing_: the game's own renderer draws the draft as a game at its start
    (`draftState`), so the map looks as it will play, with no second drawing path. The
    brushes are the ruleset's terrain and units, shown with their own art, so new content
    appears there with no code change. Tiles skipped by a fast drag are filled in
    (`tileLine`).
  - _Rules while drawing_: a unit is refused where it cannot stand, and removed if the
    terrain under it changes to such a place. A side has one HQ, so placing it again moves
    it, leaving plains. Units and HQs always belong to a side. New maps have two sides;
    an imported map keeps as many as it has.
  - _Map check_: the problems `checkMap` finds, in the player's words, under the brushes.
    Errors keep the map from being played. A side with no units and nothing to build them
    is only a warning.
  - _Saving_: the map is saved 400 ms after a change, when the page is hidden, and when it
    is left, finished or not, under `tactics.maps.<id>` (`saves/mapStore.ts`). A map
    opened and left alone is not written. IDs start with `map-`, so a player's map never
    stands in for a shipped one; copies and imports get a new ID.
  - _Maps dialog_: new map, the player's maps, a copy of a shipped one, and export and
    import as JSON (everything) or text (ASCII, terrain and buildings). Sizes are 5 to 50 a
    side, and larger files are refused. An import that only needs finishing, say one with no
    HQ, is opened with its problems listed; one that does not hold together is refused.
  - _Playing_: New game lists the player's playable maps after the shipped ones
    (`syncPlayerMaps` registers them as the dialog opens). _Playtest_ sets up a game with
    the same dialog on the map as it stands. It is never autosaved, `UiState.playtest` is
    set while the session holds it, and leaving it returns to the editor. Games embed their
    map, so editing or deleting a map never changes a game already started on it.
  - _State_ lives in its own store (`editor/editorStore.ts`), camera and cursor included, so
    editing leaves a game set aside for the menu untouched.
- **Zustand (UI only)**: cursor, interaction mode (`idle | moving | actionMenu |
targeting | unloading | buildMenu | mapMenu`), selected unit, cached reachable set,
  previewed path, which screen is showing (main menu, game or map editor), which dialog is
  open, camera, theme and animation speed. Game
  state lives in
  `GameSession`, not in the store; React subscribes to it through
  `useSyncExternalStore`.
- **Themes** (`ui/theme.ts`): a light and a dark theme. The toolbar switch steps
  through following the system, light and dark; the choice is kept in local storage
  and applied as `data-theme` on the root element before the first render. Every
  colour in `styles.css` is a token defined for both themes, with the accent split into
  its fill and its use as text, and army names as text blend the army's colour toward
  the text colour. The renderer draws the map's surroundings in the theme's colour.
- **Animation speed** (`ui/motion.ts`): Normal, Fast (every duration halved) or Off (no
  tweens and no glide), stepped by an item in the Command menu and by a dial beside the
  theme switch in the game's toolbar and the main menu's, so it can be changed while the
  computer plays. The choice is kept in local storage; with none, it follows
  `prefers-reduced-motion`, which runs moves at Fast speed, square round bends, with no
  bob, hop, glide or burst, and still allows Off. The computer's pause between moves
  scales with the setting (`AiController`'s `pace`), down to none with Off.
- **Input**: mouse (click select/confirm, right-click cancel, drag pan, wheel zoom) and
  keyboard (arrows/WASD cursor, Enter/Space confirm, Esc cancel, E map menu, P power).
  While an action plays, a click, Enter, Space or Esc skips it. During a computer turn the
  cursor still moves for inspection, but no orders are accepted.
- **Armies** (`session/armies.ts`): each side's name, colours, accent colour and portrait
  come from its commander. A commander with an army brings that army's name and colours;
  a seat led by the default commander, or by a commander another seat already leads,
  takes the first faction whose colours are free, starting from its own slot, so older
  games look as they did. Worked out once per game and cached.
- **New game**: a dialog picks the map and, for each side, whether a person or the
  computer plays it and which commander leads it. Each side shows its commander's
  portrait, army and colour; picking a side opens the roster of every commander and a
  briefing on the chosen one (bio, innate ability, power and its cost, and how fast each
  source fills the meter, all written by `describeCommander`). A commander leads one side
  at a time; the default Field Officer may lead several. A side the computer plays has a
  playstyle picker under it, with a line on what the style does; "Surprise me" draws a
  style at random when the game starts, and the drawn style is what the game records. It
  starts from the current game's choices when they fit, else you against the balanced
  computer with a different commander per side. The commanders card names each computer
  side's style after its commander (and in its computer icon's label), and the turn banner
  names it on the computer's turn.
- **Powers**: each side's row in the commanders card has its power meter filling in the
  army's colour; once the side to move's meter is full, it becomes a button named after
  the power (also P and the first item of the map menu) that activates it on a human
  turn. While it is active the meter shows the power's name. A banner with the
  commander's portrait announces every activation, the computer's included. The unit
  card shows Move and Range as the unit's commander changes them, green when raised and
  red when lowered, with the unit's own value beside them.
- **Main menu** (`ui/TitleScreen.tsx`): the page opens on it rather than on a game. Its
  panels are drawn like the HUD's, with the same panel, item and hint styles and icons,
  and float over a map drawn as one SVG from the board's sprites: `ui/mapScene.ts` lays
  the map out with the renderer's surface and object plans and the content visuals
  (surface pieces on the corner grid, then objects top row first, units over their
  shadows), and `ui/MapSvg.tsx` writes each sprite once as a `<symbol>` and places it,
  units swapping idle frames. Terrain pieces are drawn 0.3 grid units past their edges,
  so no hairline of the page shows where two smoothed edges meet. Behind the menu is the game just left, as it stands, or else a
  random map at the start with a unit on each building a side owns that builds units.
  - _Continue_ resumes the game left for the menu as it was, without reloading it, so
    nothing is lost if its autosave could not be written; otherwise it loads the newest
    save of a game in progress, autosave or saved game (`latestInProgress`: finished games
    and saves without a day are skipped, and a tie goes to the autosave). It shows the
    map, day and side to move, where and when it was saved, and each side's commander,
    and is disabled when there is nothing to continue.
  - _New game_ and _Load game_ open the existing dialogs, the save dialog in a load-only
    mode with no saving or exporting. _Map editor_ opens the editor. Arrow keys move
    between the items.
  - The toolbar, the Command menu (E) and the game over card return to the menu.
    Leaving autosaves at once and drops any half-finished order, and the computer waits
    while the menu is up (`boardReady` also requires the game on screen).
  - At startup the session holds a placeholder game that is never shown or autosaved.
    Starting or loading any game, from the menu or a dialog, goes through `playGame`,
    which points the autosave at the game and puts it on screen. Since every game keeps
    its own autosave, replacing one asks first only if its latest moves could not be
    saved.
- **Save and load** (`ui/GameDialog.tsx`): every save, newest first, in a list that
  scrolls on its own, each with its kind, map, day, side to move and time. A _New save_
  row above the list adds a saved game; a saved game can be saved over, an autosave
  cannot. The autosave of the game on screen is tagged _This game_. Any save can be
  loaded or deleted, and the footer exports, imports and starts a new game.
- **Layout**: the canvas fills the window and the HUD floats over it; clicks between its
  panels reach the map. Positions come from pure functions in `ui/hudLayout.ts`.
  - _Command bar_ (top): the commanders card, a hint for the current step, and icon
    buttons for zoom, the theme, the animation speed, save and load, the main menu, and
    end turn. Its height is the board's top inset.
    The commanders card has the day and a row per side, the side to move highlighted:
    portrait, army and commander, funds and income, properties and units (`ui/sides.ts`),
    and the power meter. A defeated side stays listed, struck through.
  - _Info panel_ (a bottom corner): the unit under the cursor (or the unit being moved, at
    the end of its path) and the tile. HP is a ten-segment gauge, fuel a level bar with
    the next day's use hatched, and ammo one pip per round, each red when low. Defence is
    a shield row of star icons with what they are worth: on the tile card, the cut in
    damage to a unit at full HP; on the unit card, the cover it gets on that tile at its
    current HP (`ui/intel.ts`, one percent per star per HP pip, as in the damage formula).
    Properties add the owner and a capture gauge. The panel moves to the other corner
    when the cursor goes under it.
  - _Menus_ open beside their tile with an icon per order, unit art in the build menu,
    and a close button in the header. The _attack forecast_ is a bubble pointing at the
    target.
  - Below 900 px the hint and income are hidden; below 640 px the side names (kept for
    screen readers) and the end turn label are too.

## 10. Testing

Every package has a `test/` folder, run together by `pnpm test` (Vitest, node
environment). Engine tests run on small fixture rulesets so balance changes never
break a rule test; content, AI and web tests use the shipped content. Rendering and
React components are checked by hand.

[TESTING.md](TESTING.md) is the test coverage specification: each requirement, the
file that tests it, the phase it arrived in, and the manual checks.

## 11. Adding content

Units, terrain and buildings are data, and their art is found by name, so new content
needs no engine, renderer or AI change.

**A unit**

1. Append it to `packages/content/src/units.ts` (append only: states store unit types by
   index). Give it `tags` (`ground`, `naval`, `air`, plus finer ones such as `infantry` or
   `copter`) so cargo rules and build lists can name it as a group. Optional abilities:
   `transport: { capacity, carries }`, `fuelPerDay` with `lostWithoutFuel`,
   `ignoresTerrainDefence`, `dive: { fuelPerDay, attackableBy }`.
2. Give it a row in `damage.ts` for what it can hit, and add it to the rows of what can
   hit it. Rows are sparse; a unit missing from a row cannot be hit by that weapon.
3. Make something build it: the base, port and airport build lists come from tags, or
   list it in a property's `builds`.
4. Draw it: `packages/sprites/src/svg/unit/<id>.f0.svg` and `.f1.svg` (polygons, palette
   colours, team placeholders for team colours; see section 8). Until the files exist it
   plays as a team-coloured placeholder crate. An entry in `unitVisuals` can point it at
   another sprite, change how high it flies, or change any part of how it moves
   (`motion: { speed: 16 }`); otherwise it moves like its move type
   (`motionByMoveType`, with `DEFAULT_MOTION` for a move type not listed). Frames under
   `svg/unit/<id>.move.f0.svg` and on are shown while it moves, in place of its idle
   frames. The build menu and info panel show the same art.

The content tests then check its damage rows, that its buildings can hold it, and (in
`apps/web/test`) that its art exists.

**A unit-producing building** is a terrain entry with a `property`: append it to
`terrain.ts` with `builds` (unit IDs) and `repairs` (move types it services), add a
character for it to the ASCII legend, give it a `ground` and its `approaches` in
`terrainVisuals`, add it to `ROAD_NETWORK` there so roads run up to it, and draw
`svg/building/<id>.svg` standing on a footprint, transparent round it, with team
placeholders so it shows its owner. Without art it is a generic team-coloured depot. The
build menu, repair and resupply, capture, income and the AI's production all read the
property data, so it works everywhere at once.

**Terrain** is the same without `property`. In `terrainVisuals`, choose the `ground` it
lies on (and a `cover`, such as `canopy`, if neighbouring tiles should merge under one);
then draw its object, `svg/terrain/<id>.svg`, transparent round the feature and lit from
the top left (section 8's map art rules), or give it `object: false` if the ground is
the whole look. Variants (`<id>.v1.svg`) are picked by position. Terrain that tiles by
its neighbours, like a road, takes an `autotile` rule and one sprite per neighbour mask,
or `variants` naming the piece for each mask where some share one, like a bridge.
Terrain with no ground is drawn as one opaque sprite over its tile, as before surfaces
existed; shipped terrain must have a ground.

**A surface** (a new ground or cover) is an entry in `surfaceLayers` with its order, the
`reach` where its edges cross cell sides, and any layer it is laid `over`, and pieces
`svg/<ground|cover>/<id>.<mask>.svg` for masks 1, 3, 7 and 15 (the rest are made by
turning), with variants of 15. The web tests check every piece against the seam
contract.

**A commander**

1. Append it to `commanders` in `packages/content/src/commanders.ts` (append only:
   players store commanders by index). Give it innate `modifiers`, a `power` with a
   `cost`, its own `modifiers` and any `effects`, and `charge` rates that favour what it
   does best (section 4.3). Modifiers name units with selectors, `direct` and `indirect`
   included.
2. Give it a profile in `commanderProfiles`: title, bio, innate ability name, and the army
   it leads with four team colours (light to deep) no other army uses.
3. Draw `packages/sprites/src/svg/portrait/<id>.svg` with team placeholders for the
   uniform. Until it exists the commander is shown as a silhouette.

It then appears in the new game roster with a briefing written from its data, the AI
uses its power, and its army is drawn in its colours, with no engine, renderer, UI or AI
change. The content tests check it has an innate ability and a power, a fast meter
source, an army and colours of its own, and (in `apps/web/test`) a portrait.

## 12. Phase 1 build order

1. Workspace scaffold, lint, tsconfig, CI scripts
2. Engine: types, ruleset compile, grid, RNG, pathfinding, with tests
3. Content: schemas, units, terrain, damage, ASCII converter, Twin Fords, with tests
4. Engine: all Phase 1 actions, turn cycle, win conditions, with tests
5. Sprites: palette, SVGs, atlas build, registry (replaced by runtime rasterising in phase 4)
6. Web: renderer, camera, input, session, menus, info panels, damage preview
7. Full hot-seat playthrough and the 30x20 performance check
