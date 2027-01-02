# Test coverage specification

This document says what the automated test suite must cover, where each requirement
is tested, and what is checked by hand instead. It applies to every phase: a phase is
not finished until its requirements are listed here and their tests pass.

Status: **Phases 1 to 5, the compact HUD, main menu and computer opponent work, phase 6
(map rendering, movement and capture animation), any number of saves, and phase 7 (the map
editor).** 526 tests in 56 files, all passing.
Architecture is in [ARCHITECTURE.md](ARCHITECTURE.md), commit rules in
[COMMITS.md](COMMITS.md) and the product spec in [SPEC.md](SPEC.md).

Line coverage is not measured; no coverage provider is installed. The requirement
tables in section 4 are the reference for what is covered.

## 1. Running the tests

| Command                                            | What it does                                   |
| -------------------------------------------------- | ---------------------------------------------- |
| `pnpm test`                                        | Runs every test in every package once (Vitest) |
| `npx vitest run packages/engine`                   | Runs one package's tests                       |
| `npx vitest run packages/engine/test/fuel.test.ts` | Runs one file                                  |
| `npx vitest run -t "dive"`                         | Runs tests whose name matches                  |
| `npx vitest`                                       | Watch mode                                     |

Configuration is the root `vitest.config.ts`. It collects
`packages/*/test/**/*.test.ts` and `apps/*/test/**/*.test.ts` and runs them in the
`node` environment, so there is no DOM or canvas during tests.

Every commit must pass `pnpm typecheck`, `pnpm lint`, `pnpm format:check` and
`pnpm test` (COMMITS.md). Test files are type-checked with their package.

## 2. Principles

1. **Engine tests use small fixture rulesets, not the shipped content.** A balance
   change in `packages/content` never breaks a rule test, and the tests prove the
   rules work for any data, not just ours. Fixture units have their own IDs (`sub`,
   `carrier`, `destroyer`) so nothing leans on content names.
2. **Content, AI and web tests use the shipped content.** Content tests are the
   checks on our data. The AI is judged on the game it will actually play.
3. **Everything is deterministic.** Tests fix their seeds and never depend on the
   clock or `Math.random`, except the performance budgets. The AI is tested never
   to read the luck seed.
4. **Engine changes carry their tests.** A `feat(engine)` or `fix(engine)` commit
   includes the test that proves it, and a bug fix starts with a failing test. AI
   fixes follow the same rule: the new test must fail with the fix reverted.
5. **Names state behaviour.** `describe` names the area and `it` reads as a
   sentence about what happens: "crashes an aircraft whose tank empties".
6. **No snapshot files.** Expected values are written in the test, so a change
   shows up as a readable diff and has to be made on purpose.
7. **Logic stays out of components and canvas code.** Anything that can be a plain
   function (camera maths, the fuel loss list) lives in a `.ts` module with a test.
   What is left in React components and the renderer is checked by hand (section 6).
8. **Long tests set their own limits.** Performance tests assert a time budget.
   The 60-day AI game sets a 30 s timeout so a busy machine does not fail it.

## 3. Layout and fixtures

| Package            | Tests in         | Fixtures                                                                                                                                                                                                                                                                                                                |
| ------------------ | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/engine`  | `test/*.test.ts` | `fixtures.ts`: a land-only `testRuleset`, an ASCII legend for test maps, `makeMap`, `makeGame`, `apply`/`reject`, `withUnit`, a scripted game for save tests, `deepFreeze`. `navalFixtures.ts`: `navalRuleset` with air, sea and lander move types, six naval and air units, and shoal, reef, port and airport terrain. |
| `packages/content` | `test/*.test.ts` | `fixtures/save-v1.json`: a real save written by the phase 3 build, kept to prove old saves still load through every migration since.                                                                                                                                                                                    |
| `packages/sprites` | `test/*.test.ts` | Inline SVG strings.                                                                                                                                                                                                                                                                                                     |
| `packages/ai`      | `test/*.test.ts` | `fixtures.ts`: the shipped ruleset, `makeGame` from ASCII rows (plus `c`/`d` for owned cities and `N` for a neutral base), `apply`, `playTurn`, `destination` of an action, `unitAt`.                                                                                                                                   |
| `apps/web`         | `test/*.test.ts` | In-memory storage and fake controllers inside each test.                                                                                                                                                                                                                                                                |

Test-map legend characters for the engine fixtures include `:` shoal, `*` reef,
`A`/`a` airports and `P`/`p` ports, alongside the land terrain from phase 1.

## 4. Coverage requirements

Each row is a requirement, the file that tests it, and the phase it arrived in.
A requirement with no automated test is listed in section 6 instead.

### 4.1 Engine (`packages/engine/test`)

**Movement** (`movement.test.ts`)

| Requirement                                                                    | Phase |
| ------------------------------------------------------------------------------ | ----- |
| Range is a diamond of radius = move points on open ground                      | 1     |
| Terrain costs apply per move type; impassable terrain stops movement           | 1     |
| Infantry climbs mountains at cost 2; the cheaper way round is taken            | 1     |
| Range is limited by remaining fuel                                             | 1     |
| Enemy units block; friendly units can be passed through but not stopped on     | 1     |
| The cheapest path is reconstructed                                             | 1     |
| Move spends fuel and marks the unit moved; illegal paths and units are refused | 1     |

**Combat** (`combat.test.ts`)

| Requirement                                                                                          | Phase |
| ---------------------------------------------------------------------------------------------------- | ----- |
| The damage formula matches hand-computed values                                                      | 1     |
| Damage and counterattack fall inside the preview range                                               | 1     |
| Luck is deterministic for a seed and varies across seeds                                             | 1     |
| The defender's terrain defence applies                                                               | 1     |
| Aircraft get no cover from the terrain below them                                                    | 4     |
| Primary weapons spend ammo; out of ammo, the secondary weapon is used                                | 1     |
| A unit destroyed in combat is reported with cause `combat`                                           | 4     |
| Own units, out-of-range targets and empty tiles are refused                                          | 1     |
| Indirect fire is never countered, cannot hit adjacent units or fire after moving, and cannot counter | 1     |
| Commander attack, movement and cost modifiers apply from data                                        | 1     |

**Capture** (`capture.test.ts`)

| Requirement                                                       | Phase |
| ----------------------------------------------------------------- | ----- |
| A full-strength unit takes two turns; progress is by displayed HP | 1     |
| Progress resets when the capturer leaves or is destroyed          | 1     |
| Units that cannot capture, and owned properties, are refused      | 1     |
| Capturing an HQ wins                                              | 1     |

**Repair, supply, join, transport and build** (`logistics.test.ts`, `landers.test.ts`)

| Requirement                                                                                                                    | Phase |
| ------------------------------------------------------------------------------------------------------------------------------ | ----- |
| Owned properties heal 20 HP at a proportional cost, refill fuel and ammo, only what the player can afford, never above full HP | 1     |
| Properties the player does not own do nothing                                                                                  | 1     |
| APCs resupply neighbours with Supply and at the start of the turn; other units cannot                                          | 1     |
| Join merges HP, fuel and ammo and refunds excess; full-HP targets and other types are refused                                  | 1     |
| Transports load, carry and unload next to themselves; bad cargo and drop tiles are refused                                     | 1     |
| Cargo is chosen by unit ID, move type or tag                                                                                   | 4     |
| A cargo rule that matches no unit fails when the ruleset compiles                                                              | 4     |
| Cargo is lost with its transport                                                                                               | 1     |
| Cargo goes with its transport when its side is defeated, whatever the unit ids                                                 | AI    |
| Compiled units are matched by id, move type, tag, `direct` or `indirect`; a selector that names nothing matches nothing        | AI    |
| Landers load and unload only from a shoal or port                                                                              | 4     |
| Build creates a unit that waits a turn and charges funds; options list affordability; illegal builds are refused               | 1     |

**Fuel** (`fuel.test.ts`)

| Requirement                                                                                | Phase |
| ------------------------------------------------------------------------------------------ | ----- |
| Daily fuel burns at the start of the owner's turn only; ground units burn none             | 4     |
| Units carried in a transport burn no fuel                                                  | 4     |
| An aircraft whose tank empties crashes, reported with cause `fuel`                         | 4     |
| A player whose last unit crashes is routed                                                 | 4     |
| A unit on an owned airport or beside a supply unit is refuelled before the tank is checked | 4     |
| A unit that burns fuel but is not lost on empty stays at 0 fuel                            | 4     |
| A ship that sinks takes its cargo with it                                                  | 4     |

**Dive** (`dive.test.ts`)

| Requirement                                                                      | Phase |
| -------------------------------------------------------------------------------- | ----- |
| Unit options offer Dive after moving and Surface once dived                      | 4     |
| Diving twice, surfacing on the surface and diving a unit that cannot are refused | 4     |
| Only the units the dive rule names can target or counter a dived unit            | 4     |
| A dived unit can attack                                                          | 4     |
| A dived unit burns its dived fuel rate                                           | 4     |
| Joining keeps the dive state of the unit joined into                             | 4     |

**Commanders** (`commanders.test.ts`, `power.test.ts`, `meter.test.ts`)

Each test adds a commander, `test`, to the fixture ruleset, so the rules are proved on
data rather than on the shipped commanders.

| Requirement                                                                                                                                    | Phase |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| Range modifiers stretch indirect fire so it can hit what was out of reach, leave direct units alone, and never shorten below the minimum range | 5     |
| Capture modifiers scale capture by displayed HP, can capture in one turn, round down, and always remove at least one point                     | 5     |
| Income modifiers scale what each property pays, from the opening funds on                                                                      | 5     |
| Repair modifiers repair more HP on owned properties at the usual price per HP                                                                  | 5     |
| Regeneration heals the owner's units for free at the start of their turn, anywhere, carried units too, never above full or below 1 HP          | 5     |
| Modifiers name units by ID, move type, tag or the `direct` and `indirect` classes; a selector that matches no unit fails to compile            | 5     |
| Firepower and defence modifiers apply in the damage formula; movement never drops below zero                                                   | 5     |
| Activating a power is refused without a power, before the meter is full and while it is active                                                 | 5     |
| A power spends the meter and adds its modifiers to the innate ones, from activation until its owner's next turn starts                         | 5     |
| Power effects heal and resupply the units they name, for free, and pay a share of a day's income counting the power's own modifiers            | 5     |
| Power definitions need a positive cost and selectors that name units                                                                           | 5     |
| A game with an active power saves and replays exactly                                                                                          | 5     |
| The meter fills by default as in phases 1 to 4: all of the damage taken, half of what is dealt                                                 | 5     |
| Each commander's rates charge damage dealt and taken, kills, captures (not progress) and income collected each turn                            | 5     |
| The meter holds no more than the power costs, stops while the power is active, and resumes when it ends; negative rates are refused            | 5     |

**Turns, win, determinism** (`game.test.ts`)

| Requirement                                                                                                  | Phase |
| ------------------------------------------------------------------------------------------------------------ | ----- |
| Players alternate, days count, income is paid and units refresh                                              | 1     |
| A player who loses their last unit is routed; one who has not built yet is not                               | 1     |
| Resigning ends the game                                                                                      | 1     |
| The same seed and log give the same state hash; a different seed differs                                     | 1     |
| A save and load mid-game round-trips                                                                         | 1     |
| The reducer never mutates its input, leaves state untouched on a refused action, and shares untouched arrays | 1     |

**Saves and migrations** (`save.test.ts`, `migrations.test.ts`)

| Requirement                                                                                                                                                       | Phase |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| Save → JSON → load gives an identical state, mid-game, new and finished                                                                                           | 2     |
| A loaded game continues exactly as the original would have                                                                                                        | 2     |
| A naval game with a dived unit and a fuel loss round-trips                                                                                                        | 4     |
| Saves are stamped with format, version, ruleset and time                                                                                                          | 2     |
| Edited state, truncated logs, other rulesets and unloadable maps are refused; the first illegal action is named                                                   | 2     |
| Migrations: current saves unchanged, steps applied in order, newer and unknown versions refused, non-saves refused, a step that forgets to bump the version fails | 2     |
| Format 1 → 2 gives every unit `dived: false` in key order                                                                                                         | 4     |
| Format 2 → 3 gives every player `powerActive: false`, last in key order                                                                                           | 5     |
| Format 3 → 4 changes nothing but the version: older computer seats name no playstyle                                                                              | AI    |
| Every version below the current one has an upgrade step                                                                                                           | 2     |

**Performance** (`perf.test.ts`, 30 × 20 map)

| Requirement                                 | Phase |
| ------------------------------------------- | ----- |
| 5000 movement range queries in under 500 ms | 1     |
| 4000 move actions applied in under 1500 ms  | 1     |

### 4.2 Content (`packages/content/test`)

**Ruleset** (`content.test.ts`)

| Requirement                                                                                                                                 | Phase |
| ------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| Content passes the zod schemas and compiles with no dangling references                                                                     | 1     |
| Every armed unit has a target and every unit can be hit                                                                                     | 1     |
| Every armed ground unit except missiles can hit every other ground unit                                                                     | 4     |
| Bases build ground units, ports ships and airports aircraft                                                                                 | 4     |
| Cruisers carry copters but not planes; landers carry any ground unit                                                                        | 4     |
| Aircraft get no terrain cover and all burn fuel                                                                                             | 4     |
| Only cruisers and submarines can reach a dived submarine                                                                                    | 4     |
| A property only builds units that can stand on it                                                                                           | 4     |
| Ports repair ships, airports aircraft, cities ground units                                                                                  | 4     |
| Only units that carry ammo have primary weapons                                                                                             | 1     |
| Every core-1 land matchup keeps the value it shipped with                                                                                   | 4     |
| Aircraft cross every terrain at cost 1; reefs cost ships 2 and give one star; shoals, bridges and ports take ground units and every ship    | 4     |
| A ship that sails onto a shoal or bridge bars enemy troops and aircraft from passing                                                        | 4     |
| Terrain, buildings and units are drawn by naming convention unless a visual overrides it                                                    | 4     |
| Surface layers have unique IDs, orders and pieces; `over` names a layer and never loops; every terrain's ground and cover name a layer      | 6.1   |
| Shipped terrain lies on grounds, open ground has no object, forests lie under canopy and mountains under rock                               | 6.1   |
| Ground units and aircraft are shadowed by move type, ships and unknown move types not                                                       | 6.1   |
| Every shipped move type has a motion style; unknown move types get the default; unit overrides win, in part; corners are within half a tile | 6.2   |

**Commanders** (`commanders.test.ts`)

| Requirement                                                                                                                    | Phase |
| ------------------------------------------------------------------------------------------------------------------------------ | ----- |
| Descriptions are written from the data: every innate modifier, the power's effects then modifiers, and a pace per meter source | 5     |
| The default commander has nothing to describe; unknown commanders are refused                                                  | 5     |
| A described commander passes the content schema and compiles in the engine                                                     | 5     |
| The default commander has a profile with no army of its own; a commander with no profile gets a plain one                      | 5     |
| At least five shipped commanders, each with an innate ability and one power                                                    | 5     |
| Each leads with a different mechanic, together covering firepower, defence, economy, regeneration, range and capture           | 5     |
| Each charges fastest from what it does best                                                                                    | 5     |
| Each leads an army with a name and colours of its own, light to deep                                                           | 5     |

**Maps** (`content.test.ts`)

| Requirement                                                                                                                                                                                                                                                                  | Phase |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| The ASCII converter turns rows into tiles and properties, at any size                                                                                                                                                                                                        | 1     |
| It reads shoals, reefs, ports and airports with their owners                                                                                                                                                                                                                 | 4     |
| Ragged rows and unknown characters are reported with the row number                                                                                                                                                                                                          | 1     |
| Maps need exactly one HQ per player; malformed JSON maps are refused                                                                                                                                                                                                         | 1     |
| Map problems are named by kind, tile and player; a unit on terrain it cannot enter is refused                                                                                                                                                                                | 7     |
| Shipped maps written as ASCII read as they were drawn; what the legend has no character for is refused                                                                                                                                                                       | 7     |
| Maps can be taken out of the registry, and one registered under the same ID replaces the last                                                                                                                                                                                | 7     |
| Twin Fords: registered, 16 × 10, players, neutral cities and terrain totals as documented, rotationally symmetric, empty start                                                                                                                                               | 1     |
| Tern Reach: registered, 20 × 14, an HQ, two bases, a port and an airport per player, two neutral airports and ten neutral cities, terrain totals, symmetric, ports on open water, two bridges a side so no one tile seals off the central island, islets unreachable on foot | 4     |

**Save files** (`saves.test.ts`)

| Requirement                                                                                                       | Phase   |
| ----------------------------------------------------------------------------------------------------------------- | ------- |
| A saved Twin Fords game loads to an identical state                                                               | 2       |
| A format 1 save written by the phase 3 build still loads, with its meters at the values it was saved with         | 4, 5    |
| A save keeps the playstyle of each computer seat; an empty one is refused, naming the field                       | AI      |
| Non-saves, damaged fields (named), invalid maps, newer builds, other rules and tampered logs are refused          | 2       |
| The action schema accepts every action type, Dive, Surface and ActivatePower included, and refuses malformed ones | 2, 4, 5 |

### 4.3 Sprites (`packages/sprites/test/sprites.test.ts`)

| Requirement                                                                                                         | Phase |
| ------------------------------------------------------------------------------------------------------------------- | ----- |
| Every shipped SVG passes the art rules and loads at startup                                                         | 4     |
| Units have two idle frames and team colours                                                                         | 4     |
| The parser reads polygons, fills and team placeholders, and enforces the art rules                                  | 4     |
| Sprite IDs and frames come from file paths; gaps in frame numbers are refused                                       | 4     |
| `resolve` returns the first sprite that has art; sprites can be added at runtime                                    | 4     |
| The rasterizer fills exactly the pixels whose centres are inside, at any size                                       | 4     |
| Later polygons paint over earlier ones; team colours are recoloured and shading covers every painted pixel          | 4     |
| Smooth edges: a half-covered pixel is half opaque, interiors opaque, polygons meeting inside a sprite leave no seam | 6.1   |
| Variants are found as `.v<n>` after the sprite; gaps and a variant without its sprite are refused                   | 6.1   |
| Corner pieces: missing masks are made by turning, 5 and 10 from two corners; drawn art wins; each is made once      | 6.1   |
| A quarter turn takes (0, 0) to (48, 0) and corner 1 to corner 2; only square frames turn                            | 6.1   |
| Tall sprites read up to 96 high in steps of 12 and rasterise to width x height; a sprite's frames share one height  | 6.1   |
| Units, icons, interface art and surface pieces stay one tile tall                                                   | 6.1   |

### 4.4 Computer opponent (`packages/ai/test`)

| Requirement                                                                                                                                    | File                 | Phase |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- | ----- |
| Terrain distances charge each tile entered, differ toward and away, mark cut-off tiles, take the nearest goal; range rings clip at the edge    | `distance.test.ts`   | 3     |
| A distance field is searched once per game for the same goals, and never shared between maps                                                   | `distance.test.ts`   | AI    |
| The threat map covers direct reach and indirect range bands, records enemy capturers, ignores defeated players                                 | `board.test.ts`      | 3     |
| Danger is the expected loss in range, discounted for costly attackers, lower on better terrain                                                 | `board.test.ts`      | 3     |
| Attack forecasts average luck and predict the counter; certain kills; no weapon gives null                                                     | `tactics.test.ts`    | 3     |
| Kills first, no losing trades, indirect units fire from where they stand, stop an HQ capture first                                             | `tactics.test.ts`    | 3     |
| Captures in reach, finish captures in progress, take the enemy HQ over an attack                                                               | `tactics.test.ts`    | 3     |
| Retreat to repair, artillery spacing, guard the HQ, repair on a base that could build, step off a blocked base, head for the assigned property | `movement.test.ts`   | 3     |
| The capture plan gives near properties to near units, leaves badly damaged capturers out, skips occupied properties                            | `movement.test.ts`   | 3     |
| Buildings that make units are taken before nearer cities, new kinds of building before one more base, safe property before contested           | `movement.test.ts`   | AI    |
| Units keep off a property one of our capturers is heading for                                                                                  | `movement.test.ts`   | AI    |
| A profile that defends waits by its buildings for a far enemy, and goes after one near its property                                            | `movement.test.ts`   | AI    |
| Class bias multiplies over a unit's classes; favoured classes are bought more and their buildings taken first; taste for price and speed       | `preference.test.ts` | AI    |
| Styles have distinct ids, names and summaries, balanced first; an unknown style plays balanced; every style weighs every role                  | `styles.test.ts`     | AI    |
| Air buys aircraft and land none; air and sea take their buildings first; air and sea still build an army on a map without them                 | `styles.test.ts`     | AI    |
| Indirect builds guns and direct tanks; saving keeps funds and swarm spends them; income buys more capturers; blitz builds faster units         | `styles.test.ts`     | AI    |
| Aggressive takes a trade balanced turns down; defensive waits by its buildings; every style plays ten days of Tern Reach legally               | `styles.test.ts`     | AI    |
| Refills from a supply unit in reach; meets one out of reach rather than walk home; a worn-down unit still goes to a property                   | `supply.test.ts`     | AI    |
| Aircraft short of fuel go home to a property, not to a supply unit                                                                             | `supply.test.ts`     | AI    |
| Flies a capturer over the sea and sets it down by its city; ferries a tank by lander to another island; picks up a passenger beyond its reach  | `transport.test.ts`  | AI    |
| Drives a capturer further than it could walk; walks when a ride saves no time                                                                  | `transport.test.ts`  | AI    |
| Carries no capturer to property under enemy guns; keeps cargo aboard when dropping it would cost more than it gains                            | `transport.test.ts`  | AI    |
| Builds capturers early, counters tanks and infantry, spends idle funds, splits funds between bases, builds nothing without a base or money     | `production.test.ts` | 3     |
| Spends most of its funds on a bomber the enemy cannot hit; saves a turn for one, but not while there is property to capture                    | `production.test.ts` | AI    |
| Adds indirect fire to an army that has none; builds nothing unarmed where it would be shot before it can move                                  | `production.test.ts` | AI    |
| Builds a transport for a city nothing can walk to, only one per journey, none while one it has could make it; a lander for stranded tanks      | `production.test.ts` | AI    |
| Builds a supply unit for an army out of ammo far from any property                                                                             | `production.test.ts` | AI    |
| Expects only units the properties on the map can build                                                                                         | `production.test.ts` | 4     |
| Builds no ships in a harbour that cannot reach the enemy; builds a battleship that can shell it                                                | `production.test.ts` | 4     |
| Dives a sub an enemy could hit, surfaces when nothing can, surfaces to get home                                                                | `naval.test.ts`      | 4     |
| Aircraft are not drawn to cover they do not get                                                                                                | `naval.test.ts`      | 4     |
| Turns aircraft home in time, presses on with fuel to spare, never flies past the point of return                                               | `naval.test.ts`      | 4     |
| Turns home instead of attacking from where it could not get back; lands under fire rather than crash; the airport goes to the aircraft in need | `naval.test.ts`      | AI    |
| Clears an airport a damaged aircraft needs                                                                                                     | `naval.test.ts`      | 4     |
| Plays Twin Fords against itself legally and deterministically                                                                                  | `game.test.ts`       | 3     |
| Plays 60 days of Tern Reach: builds aircraft, a transport, indirect fire and a unit of 20000 or more; loads and unloads; loses none to fuel    | `game.test.ts`       | 4, AI |
| Never reads the luck seed; only ends the turn once the game is over                                                                            | `game.test.ts`       | 3     |
| Reads enemy indirect fire at the range their commander gives it; banks a capture its commander finishes in one turn                            | `commanders.test.ts` | 5     |
| Activates its power as soon as the meter is full, and never without a power                                                                    | `commanders.test.ts` | 5     |
| Values what it builds by its commander's range and firepower                                                                                   | `commanders.test.ts` | 5     |
| Plays fifteen days with every commander, each side using its power                                                                             | `commanders.test.ts` | 5     |
| A turn with 20 units a side on 30 × 20 takes under 2 s                                                                                         | `game.test.ts`       | 3     |

### 4.5 Web app (`apps/web/test`)

| Requirement                                                                                                                                                                                                                                                                                                                                                                                                               | File                                      | Phase       |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- | ----------- |
| Saves of both kinds are created, listed newest first, read, written over and removed, any number of them; the index survives restarts, is rebuilt with each save's kind when missing, finds saves it lost and drops ones that vanished; two pages on one storage keep each other's saves; full storage is reported and the old save kept; IDs that cannot name a save are refused                                         | `saveStore.test.ts`                       | 2, Saves    |
| Save summaries describe finished games and tolerate junk                                                                                                                                                                                                                                                                                                                                                                  | `saveStore.test.ts`                       | 2           |
| Computer turns follow local ones; local input is ignored meanwhile; computer moves save and replay exactly; a computer seat resumes on load                                                                                                                                                                                                                                                                               | `gameSession.test.ts`                     | 3           |
| The AI controller waits for the board, skips its pause but yields between moves while unwatched, and ends the turn after a refused move                                                                                                                                                                                                                                                                                   | `gameSession.test.ts`                     | 3           |
| Every unit and terrain in the shipped content has its own art; placeholders and renderer markers exist                                                                                                                                                                                                                                                                                                                    | `visuals.test.ts`                         | 4           |
| The capture gauge's fill and the capture burst take team colours, and the burst has three frames                                                                                                                                                                                                                                                                                                                          | `visuals.test.ts`                         | 6.2         |
| Speed profile: starts and ends at rest, never goes backwards, arrives exactly at its duration, never beats cruising speed, cruises between its ramps, fits the longest slide; a one-tile move is one curve below cruising speed; Fast halves its time                                                                                                                                                                     | `motion.test.ts`                          | 6.2         |
| Slide paths: no curve gives the grid path exactly; curves never leave the path's tiles; straight legs pass through tile centres; length matches the segments and the path is continuous; ends exact; turning back turns on the spot                                                                                                                                                                                       | `motion.test.ts`                          | 6.2         |
| Facing: right on eastward legs, left on westward ones, unchanged on vertical ones, the side's before any sideways move and once settled                                                                                                                                                                                                                                                                                   | `motion.test.ts`                          | 6.2         |
| Gait: frames swap once per stride of distance; one bob per stride at full speed, none at rest, so a slide neither starts nor stops in the air                                                                                                                                                                                                                                                                             | `motion.test.ts`                          | 6.2         |
| Playback: a move gives slide, settle and dim, a wait in place a dim, an ended turn nothing; capture progress gives the gauge, with points from the state before; a completed capture gives the wipe from the old owner to the new; boarding and joining fade out, facing the way they came; unloading fades in                                                                                                            | `playback.test.ts`                        | 6.2         |
| Skipping at any point leaves the same settled and hidden units and captured buildings as playing to the end; Off plays nothing; Fast halves every duration; reduced motion squares bends and drops bob, settle, hops and burst                                                                                                                                                                                            | `playback.test.ts`                        | 6.2         |
| Camera glide: eased, ends exactly on the target, a zoom change is not glided, stopping ends it; following leaves a move in view alone, frames both ends when they fit, else the end                                                                                                                                                                                                                                       | `camera.test.ts`                          | 6.2         |
| Speed setting: Normal by default, Fast with reduced motion; a stored choice is read back, junk falls back; steps normal, fast, off; reduced motion runs at Fast with no flourishes unless off                                                                                                                                                                                                                             | `motionSetting.test.ts`                   | 6.2         |
| Every shipped terrain lies on a ground; every layer in use has all 16 pieces, drawn or made, and open water has variants; every shadow a unit names has art                                                                                                                                                                                                                                                               | `visuals.test.ts`                         | 6.1         |
| Seam contract: every piece of every layer in use is opaque along a side with both corners in, clear along one with neither, and crosses at the layer's reach (±1) where one corner is in                                                                                                                                                                                                                                  | `visuals.test.ts`                         | 6.1         |
| Objects leave a corner of their tile clear (no ground baked in); the terrain placeholder stays a whole tile; trees, mountains and buildings stay one tile tall, on their own tile's patch of cover or grass; road and bridge pieces paint every connected side, over the same span; roads and piers reach the building with no ground showing between, join from both sides of the tile edge, and a pier passes the beach | `visuals.test.ts`                         | 6.1         |
| Corner masks: a lone tile gives 4, 8, 1 and 2 at its corners; inner corners, corner contact both ways and map edges are right; `over` adds membership; the lowest layer lies under every cell; each cell starts at the highest whole layer                                                                                                                                                                                | `surfacePlan.test.ts`                     | 6.1         |
| Bridges turn every way round, fork and cross; with one connection or none they span their tile straight; they land on open ground where no road meets them, straight on before to the side, and do not fork to land they pass; roads stop short on open ground; roads and bridges run on under a building from any side; ports have a pier on each side with water and none elsewhere                                     | `terrainLayer.test.ts`                    | 6.1         |
| Variants come from a fixed hash of the cell and the layer, use every variant on a large map, and differ between layers                                                                                                                                                                                                                                                                                                    | `surfacePlan.test.ts`                     | 6.1         |
| A pan redraws only the strips it uncovers, every uncovered pixel once; a jump larger than the view redraws everything                                                                                                                                                                                                                                                                                                     | `layerScroll.test.ts`                     | 6.1         |
| The developer overlay's numbers: mean and worst draw time, gaps only between frames drawn back to back, a one-second window, scrolls apart from whole redraws                                                                                                                                                                                                                                                             | `frameStats.test.ts`                      | 6.1         |
| The showcase map is a valid 30 x 20 map with every terrain and unit type, a 3 x 3 forest, bridges both ways and round a corner, and land meeting at a corner both ways round, and is never offered to players                                                                                                                                                                                                             | `showcase.test.ts`                        | 6.1         |
| Tiles are whole device pixels at any display scaling; the tile under a point is found at fractional scaling                                                                                                                                                                                                                                                                                                               | `camera.test.ts`                          | 4           |
| The turn banner names units lost to fuel and no others                                                                                                                                                                                                                                                                                                                                                                    | `fuelLosses.test.ts`                      | 4           |
| Sides take their commander's army name and colours; default commanders keep their faction; sides that share colours are kept apart                                                                                                                                                                                                                                                                                        | `armies.test.ts`                          | 5           |
| New games put each side's chosen commander in the setup                                                                                                                                                                                                                                                                                                                                                                   | `gameSession.test.ts`                     | 5           |
| New games record a playstyle for computer seats only, and each computer seat plays with its style's profile                                                                                                                                                                                                                                                                                                               | `gameSession.test.ts`                     | AI          |
| The playstyle picker offers every style then "Surprise me", which draws a real style; sides are named by their style                                                                                                                                                                                                                                                                                                      | `playstyles.test.ts`                      | AI          |
| Save summaries name each side's commander and keep them through the index                                                                                                                                                                                                                                                                                                                                                 | `saveStore.test.ts`                       | 5           |
| Every commander has a team-coloured portrait, and the silhouette exists                                                                                                                                                                                                                                                                                                                                                   | `visuals.test.ts`                         | 5           |
| Every interface icon has art and the capture flag takes team colours; units and terrain show their own art in menus and info cards, autotiled terrain by a sample piece                                                                                                                                                                                                                                                   | `hudArt.test.ts`                          | HUD         |
| Content without art is shown in the interface by placeholder art                                                                                                                                                                                                                                                                                                                                                          | `hudArt.test.ts`                          | HUD         |
| A map that fits is centred below the HUD; a larger one scrolls its edges clear of it; the cursor is scrolled out from under it                                                                                                                                                                                                                                                                                            | `camera.test.ts`                          | HUD         |
| Tiles are placed on the board at any display scaling; the info panel moves corners only when the cursor goes under it; the forecast bubble sits above its target, or below it                                                                                                                                                                                                                                             | `hudLayout.test.ts`                       | HUD         |
| The info panel describes the unit under the cursor, or the unit being moved at the end of its path                                                                                                                                                                                                                                                                                                                        | `intel.test.ts`                           | HUD         |
| Terrain cover is one percent per star per HP pip, on the tile asked about, and none for aircraft; gauges are low at or below 30%                                                                                                                                                                                                                                                                                          | `intel.test.ts`                           | HUD         |
| The commanders card counts each side's properties and units (carried ones included) and its income after commander modifiers                                                                                                                                                                                                                                                                                              | `sides.test.ts`                           | HUD         |
| The theme follows the system until one is picked; the switch steps system, light, dark; a stored choice is read back, junk falls back to the system                                                                                                                                                                                                                                                                       | `theme.test.ts`                           | HUD         |
| Continue picks the newest save of a game in progress, autosave or saved game; finished games and saves without a day are skipped; a tie goes to the autosave                                                                                                                                                                                                                                                              | `saveStore.test.ts`                       | Menu, Saves |
| The menu's map is laid out as the board draws it: buildings in their owner's colours; units face their side and aircraft are lifted, top row first; content without art shows the placeholder                                                                                                                                                                                                                             | `mapScene.test.ts`                        | Menu        |
| The menu's map draws surfaces on the corner grid, a piece on every cell; objects top row first, a tall one standing on its tile; units over the shadow their move type gives, ships with none                                                                                                                                                                                                                             | `mapScene.test.ts`                        | 6.1         |
| A terrain's card art stacks its ground's whole piece, its cover's and its object; open ground shows its ground alone, terrain with no ground its one sprite                                                                                                                                                                                                                                                               | `hudArt.test.ts`                          | 6.1         |
| A map nobody has played musters one unit on each owned building that builds units, of a type it builds, a mix for each side; carried units are left out                                                                                                                                                                                                                                                                   | `mapScene.test.ts`                        | Menu        |
| The main menu's emblem has art                                                                                                                                                                                                                                                                                                                                                                                            | `hudArt.test.ts`                          | Menu        |
| The tab icon is the emblem sprite: every polygon in order and colour, smooth edges, team colours neutral unless given; its data URL decodes to the same SVG                                                                                                                                                                                                                                                               | `favicon.test.ts`                         | Menu        |
| The saves of builds with fixed slots list and load where they were, the old autosave as an autosave going on with its game                                                                                                                                                                                                                                                                                                | `saveStore.test.ts`                       | Saves       |
| Ten autosaves are kept: a new one beyond that drops finished games first, then the oldest; saved games are never dropped                                                                                                                                                                                                                                                                                                  | `saveStore.test.ts`                       | Saves       |
| Each game has its own autosave, written at its first move and never on a load; a game loaded from an autosave goes on with it, a new game or one loaded from a saved game gets a new one                                                                                                                                                                                                                                  | `autosave.test.ts`                        | Saves       |
| Drafts: painting changes one tile and shares the rest, and returns the same draft when nothing changes; buildings take the picked owner; a side's HQ moves rather than doubling; a unit that cannot stand on new terrain goes                                                                                                                                                                                             | `draft.test.ts`                           | 7           |
| Units are refused where they cannot stand, replace the one there and can be removed; brushes are picked up from a tile; a fast drag leaves no gaps                                                                                                                                                                                                                                                                        | `draft.test.ts`                           | 7           |
| Resizing keeps the anchored part with its owners and units, fills new tiles, and stays within 5 to 50 a side; settings keep a name left empty and funds in range                                                                                                                                                                                                                                                          | `draft.test.ts`                           | 7           |
| Every shipped map and the showcase go through the editor unchanged; unfinished maps open, maps that do not hold together are refused                                                                                                                                                                                                                                                                                      | `draft.test.ts`                           | 7           |
| The map check names the side missing an HQ, counts extra ones, points at misplaced units and warns about a side with nothing to play with                                                                                                                                                                                                                                                                                 | `draft.test.ts`                           | 7           |
| Map files: JSON and text read back; saves, broken files and ragged rows are refused in the player's words; files are named after the map                                                                                                                                                                                                                                                                                  | `mapFiles.test.ts`                        | 7           |
| The player's maps are stored under IDs of their own, listed last saved first, unreadable ones included; full storage is reported; saves and maps never list each other                                                                                                                                                                                                                                                    | `mapStore.test.ts`                        | 7           |
| A stroke is one step to undo and redo; units and HQs always have a side, and one that is on the map; a refused unit says why; the map is saved after a pause and when another is opened, and a refused save is kept and tried again; a deleted map stays deleted                                                                                                                                                          | `editorStore.test.ts`                     | 7           |
| New games offer the player's playable maps as now stored; a playtest is never autosaved, and the game after it is                                                                                                                                                                                                                                                                                                         | `editorStore.test.ts`, `autosave.test.ts` | 7           |
| The editor's brushes cover the left edge of the map, or the bottom on a narrow screen                                                                                                                                                                                                                                                                                                                                     | `hudLayout.test.ts`                       | 7           |
| The autosave writes waiting moves when the page is hidden or closed and before following another game; moves the browser refuses stay unsaved and are written at the next chance; nothing is written once stopped                                                                                                                                                                                                         | `autosave.test.ts`                        | Saves       |

## 5. The spec's quality bar

| SPEC.md requirement                   | Covered by                                                                                             |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Engine tests for movement ranges      | `engine/test/movement.test.ts`                                                                         |
| The damage formula                    | `engine/test/combat.test.ts`, "matches hand-computed values"                                           |
| Capture                               | `engine/test/capture.test.ts`                                                                          |
| Supply                                | `engine/test/logistics.test.ts`                                                                        |
| Win conditions                        | `engine/test/game.test.ts`, `capture.test.ts`, `fuel.test.ts` (rout by fuel)                           |
| Save → load → identical state         | `engine/test/save.test.ts`, `game.test.ts`, `content/test/saves.test.ts`                               |
| Map test asserting the property check | `content/test/content.test.ts` for Twin Fords, which replaces Spann Island (ARCHITECTURE.md section 0) |
| No `any` in the engine                | Not a test: strict TypeScript and the ESLint rule `@typescript-eslint/no-explicit-any`                 |
| 60 fps on a 30 × 20 map               | The engine budgets in `perf.test.ts` are a proxy; frame rate is checked by hand                        |

## 6. Checked by hand

These parts need a canvas or a DOM, which the node test run does not have. They are
checked in the running app (`pnpm dev`) before a phase is handed over, at 100% and at
a fractional display scale such as 125% or 150%.

| Area               | Code                                                                    | Checks                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------ | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Map drawing        | `render/renderer.ts`, `render/terrainLayer.ts`                          | On the showcase map, Twin Fords and Tern Reach: shorelines cut across at outer and inner corners in short facets, never a wide curve, and land meeting land at a corner as two capes; beaches under grass along every coast, shoals meeting grass and water the same way; no repeating pattern across plains or open sea; a 3 x 3 forest is one canopy and a range one ridge, no tree or trunk past the canopy's edge, each peak inside its own tile and standing out from the rock; roads and bridges turn in tight bends and join without steps, and the bridge at (24,16) turns twice and lands on the grass at (22,16); buildings stand on the ground in owner colours, inside the grass on every coast; roads run right up to them from all four sides, with no end showing beyond the walls; ports have a pier into the water on each side there is some; smooth edges and no seams or gaps at 100%, 110%, 125%, 150% and 175%, zoom 1 to 4; fast dragging leaves no stale strips at the view's edges. |
| Units              | `render/renderer.ts`, `render/spriteCache.ts`                           | Team colours; two-frame idle; dimmed after acting; HP digits and low fuel, low ammo and capture icons; ground units stand on a contact shadow, aircraft are drawn raised over theirs, ships have none; dived units see-through with the submerged overlay; transports show their cargo marker.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Dev tools          | `render/devOverlay.ts`, `session/devMap.ts`                             | Backquote shows and hides the overlay; `?devmap=showcase` opens the showcase map without touching the autosave; a normal production build has neither, a profile build has both. Frame and memory budgets are measured with them (PHASE-6.md section 2).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Animation          | `render/playback.ts`, `render/motion.ts`                                | On the showcase map, Twin Fords and Tern Reach, at Normal, Fast, Off and with reduced motion: every move type speeds up, cruises and slows down, and curves at bends without cutting across tiles (square bends with reduced motion); units face the way they travel and step, roll or sway; they settle when they stop, then dim; boarding, joining and unloading fade; capture shows the gauge filling, then the colour wipe with the burst, and an HQ capture shows the wipe before the game over card; attack bump and destroy puff as before, including a crash from fuel. A click, Enter, Space or Esc skips mid-move and mid-capture; hiding the tab mid-move does not stall the computer.                                                                                                                                                                                                                                                                                                            |
| Camera glide       | `render/camera.ts`, `ui/GameCanvas.tsx`                                 | The camera glides to the computer's moves, framing both ends when they fit, and when the keyboard cursor scrolls the view; dragging and wheel zoom stay direct, also mid-glide; no glide with reduced motion or with animation off.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Speed setting      | `ui/motion.ts`, `ui/MotionButton.tsx`, `ui/Menus.tsx`                   | The Command menu item and the dial beside the theme switch, in the game and on the main menu, step Normal, Fast and Off with their icons; the choice is remembered after a reload; with nothing chosen, reduced motion starts at Fast; the computer's pause shortens with Fast and goes with Off.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Orders             | `input/interaction.ts`, `ui/Menus.tsx`                                  | Each order appears only when legal, with its icon: Attack, Capture, Supply, Dive, Surface, Join, Load, Unload (with the cargo's art), Wait. Range and path previews; the forecast bubble points at the target before attacking.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Panels             | `ui/IntelPanel.tsx`                                                     | HP, fuel and ammo gauges fill to their level and turn red when low; fuel hatches the next day's use (the dived rate while dived); defence shows star icons and the cover percentage, and "No terrain cover" for aircraft; badges show Dived and acted; cargo is shown by its art.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Turn banner        | `ui/Overlays.tsx`                                                       | Day, army, computer marker and the computer's playstyle; "Out of fuel" lists the units lost as the turn began.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Build menus        | `ui/Menus.tsx`                                                          | Bases, ports and airports list the units they build, with costs and affordability.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Saves              | `saves/*`, `ui/GameDialog.tsx`                                          | After a reload, Continue resumes the newest game in progress. New save adds a save, and Save writes over a saved game but is not offered on an autosave. Starting a second game keeps the first one's autosave, and only the game on screen is marked This game; loading the first and playing on updates its autosave instead of adding one. The list scrolls with many saves, and says when there are none. Export and import of a file; a full storage message.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Computer seat      | `session/aiController.ts`, `ui/GameCanvas.tsx`                          | The computer plays a full turn at a watchable pace and hands back. Switching to another tab during its turn, or during a computer-only game, does not stop it: coming back, the game has moved on without waiting for the tab. A computer side in the New game dialog has a playstyle picker with a line on the style, at phone width too; the commanders card names its style.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Commanders         | `ui/NewGameDialog.tsx`, `ui/CommanderDetails.tsx`                       | Each side shows its commander's portrait, army and colour; the roster greys out a commander another side leads; the briefing matches the commander; Start begins the game with them.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Powers             | `ui/CommandBar.tsx`, `ui/Menus.tsx`, `ui/Overlays.tsx`                  | Every side's meter fills in its army's colour in the commanders card and glows when full; the power button, P and the map menu activate it; the banner shows for either side; the meter shows the power's name while active.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Army colours       | `render/spriteCache.ts`, `session/armies.ts`                            | Units and buildings are drawn in their commander's colours; an older save keeps its faction colours.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Layout             | `ui/*`, `styles.css`                                                    | Mouse and keyboard controls; usable down to tablet width. The HUD floats over the map and clicks between its panels reach the map; the cursor never ends up under the command bar; the info panel moves corners to stay clear of it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Icons              | `ui/SpriteSvg.tsx`, `svg/icon/*`                                        | Icons and unit thumbnails are sharp at every display scale; icons on the gold buttons follow the text colour.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Themes             | `ui/theme.ts`, `styles.css`, `render/renderer.ts`                       | Light and dark are clearly distinct, panels, dialogs, menus and the map's surroundings included; the switch steps system, light and dark and is remembered after a reload; with System, changing the OS theme switches the page; every icon, flag and star stays visible in both, and army names stay legible.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Main menu          | `ui/TitleScreen.tsx`, `ui/MapSvg.tsx`, `session/game.ts`                | The page opens on the menu over a map whose units swap idle frames (and hold still with reduced motion), drawn like the board with no hairline seams between pieces. Continue is disabled with nothing in progress, otherwise names the map, day, side to move and save, and resumes it, after a reload too. Arrow keys move between items; New game and Load game open their dialogs, Load without Save or Export. The toolbar, Command menu and game over card return to the menu, which then shows that game behind it; leaving during the computer's turn pauses it until Continue. New game asks first only when the latest moves of the game on screen could not be saved. Usable at phone width in both themes. The browser tab shows the emblem.                                                                                                                                                                                                                                                     |
| Map editor         | `ui/EditorScreen.tsx`, `ui/EditorCanvas.tsx`, `editor/*`                | Left-drag draws without gaps, also with touch; right-drag and the move tool pan, the wheel zooms, a right click picks up what is under it; arrows, Enter, P, Ctrl+Z and Ctrl+Y work without a mouse. Every brush shows its own art in the picked side's colours. The map check follows each change, and Playtest is offered only when the map can be played. Drawing stays smooth on a 50 × 50 map. Usable down to tablet width, where the brushes still fit beside the map; on a phone they lie across the bottom.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Maps and playtests | `ui/MapsDialog.tsx`, `ui/MapSettingsDialog.tsx`, `ui/NewGameDialog.tsx` | New, open, edit a copy, delete, export as JSON and text, and import both; a reload reopens the last map. Resizing keeps the chosen part in place and can be undone. A playtest starts with the chosen sides, and the toolbar, the Command menu and the game over card lead back to the editor with the map as it was; the main menu's Continue still offers the real game. New game lists finished maps under Your maps.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

## 7. Adding content

ARCHITECTURE.md section 11 explains how to add a unit, a unit-producing building
or terrain without code changes. The existing tests then check the new content
with no edits:

- the ruleset compiles, with every reference and cargo or dive selector matching;
- every armed unit has a target and the new unit can be hit;
- units with primary weapons carry ammo;
- each property only builds units that can stand on it;
- every unit and terrain has its own art. A new unit without art fails here; the
  game would draw a placeholder, but shipped content must have real art;
- every commander has an innate ability, a power, a meter source it charges fast from,
  an army and colours of its own, a description, and a portrait;
- every sprite passes the art rules.

What a contributor adds:

- a map test for a new map, in the style of Twin Fords and Tern Reach: size,
  players, property positions, terrain totals, symmetry;
- an entry in a rule test only if the content needs a new kind of rule. A new
  field on units or terrain is an engine change and carries engine tests;
- a new pinned-values test, and a new ruleset ID, if existing matchups change,
  because saves are verified by replaying under the ruleset they name.

## 8. Known gaps

- Rendering, React components and input handling have no automated tests
  (section 6).
- `SpriteCache` reuse across zoom and resize is checked only by hand.
- Frame times and memory are measured by hand with the developer overlay (PHASE-6.md
  section 2), not by a test.
- What a tween looks like on the canvas (the drawn gauge, wipe, dip and fades) is checked
  by hand; the tests cover the tweens, paths, timing and state they are drawn from.
- Hiding dived units from the opponent waits for fog of war, so it has no test.
- Commander balance is measured by having the computer play every pairing, which is
  not a test: it changes with the AI. The AI uses its power as soon as the meter is full
  and does not time it.
- Line coverage is not measured.

## 9. Keeping this document current

- Each phase adds its requirements here in the same branch as the tests.
- When a test is added, removed or renamed, update its row.
- Test-only commits use the `test` type with the scope of the code under test,
  for example `test(engine)` or `test(render)`.
