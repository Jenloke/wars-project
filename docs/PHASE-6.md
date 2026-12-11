# Phase 6: Map art and animation

Status: **Planned, not started.** Written against `main` at `dba319b`, after phase 5 and the
computer opponent work. This is the working plan for the phase. As each part is built, what
it describes moves into [ARCHITECTURE.md](ARCHITECTURE.md) and [TESTING.md](TESTING.md), and
this file keeps only what is still to do.

Phase 6 has two parts. Each has its own branch, hand-over, approval and tag:

| Part | What                                                                                     | Branch                | Tag                    |
| ---- | ---------------------------------------------------------------------------------------- | --------------------- | ---------------------- |
| 6.1  | Map rendering: terrain, buildings and units drawn as one flowing landscape               | `feat/render-map-art` | `phase-6.1`            |
| 6.2  | Animation: smooth unit movement and an on-map capture sequence, without much more memory | `feat/render-motion`  | `phase-6.2`, `phase-6` |

6.2 starts only after 6.1 is approved, because it builds on two things 6.1 adds: the
terrain layer that scrolls instead of redrawing, and anti-aliased sprites. Battle animation
(attacks, counters, destruction) is out of scope and comes later. The attack bump and
destroy puff stay as they are.

## 1. Rules for the whole phase

- **The engine does not change.** There is no `GameState`, `Action`, save or map format
  change, no ruleset ID bump and no `REPLAY-BREAKING` commit. Everything happens in the
  renderer, the web app, the sprites and the content's visual data. Spec rule 8 holds: the
  renderer is a pure function of game state plus transient animation state.
- **Content stays data.** New look and motion settings live in
  `packages/content/src/visuals.ts`, beside `terrainVisuals` and `unitVisuals`. They are keyed
  by terrain ID, move type or unit ID, with defaults, so a new unit or terrain is drawn and
  animated without a code change. No code names a specific unit or terrain.
- **Art stays palette-only polygon SVG** in `packages/sprites/src/svg`, found by naming
  convention, with placeholder fallbacks. New colours go into `palette.ts`. The art rules in
  `packages/sprites/src/svg.ts` change in exactly one way: tall object sprites (3.3.F).
- **Commits** follow [COMMITS.md](COMMITS.md). Each one passes `pnpm typecheck`, `pnpm lint`,
  `pnpm format:check` and `pnpm test`. No AI attribution ([CLAUDE.md](../CLAUDE.md)).
- **Hand-over** for each part:
  - the manual checks in TESTING.md section 6, at 100% and at a fractional display scale
    (125% or 150%);
  - the measurements in section 2 filled in;
  - a summary, then wait for the go-ahead.

## 2. Measurements (before any drawing change)

Both parts have targets: 6.1 must look smooth, and 6.2 must not add much memory. Numbers
make both checkable. Before changing any drawing:

1. Add `SpriteCache.stats()`, which returns the number of canvases held and their bytes
   (the sum of width × height × 4).
2. Add a developer overlay, toggled with the backquote key, that shows:
   - frame time, average and worst over the last second;
   - sprite cache canvases and megabytes;
   - terrain layer redraws per second.
3. Add a 30 × 20 **showcase map**, opened with `?devmap=showcase`. Build it with `asciiToMap`
   from `@tactics/content` and keep it out of the map registry, so players never see it. It
   needs:
   - every terrain type and building;
   - a coastline with inner corners, outer corners and land touching sea only at a corner;
   - a 3 × 3 forest and a mountain range;
   - road loops, bends and T-junctions;
   - shoals, reefs and bridges in both directions;
   - a unit of every type.

   It is the spec's 60 fps map size and the visual test bed for 6.1.

4. Make the overlay and the showcase map available only when `import.meta.env.DEV` is set
   or `import.meta.env.VITE_DEV_TOOLS` is `'1'`. Add `apps/web/.env.profile` containing
   `VITE_DEV_TOOLS=1`, so a production build made in profile mode includes both, and a
   normal production build does not.
5. Record the baseline below. Use Chrome on a profiling build
   (`pnpm --filter @tactics/web build --mode profile`, then
   `pnpm --filter @tactics/web preview`), on a mid-range laptop. A development server is too
   slow to measure.

| Measure                                                                  | Baseline              | After 6.1 | After 6.2 | Budget                 |
| ------------------------------------------------------------------------ | --------------------- | --------- | --------- | ---------------------- |
| Worst frame while dragging the showcase map, zoom 1, 100%                | 4.3 ms                |           |           | ≤ 16.7 ms              |
| Worst frame while dragging the showcase map, zoom 2, 150%                | 2.5 ms                |           |           | ≤ 16.7 ms              |
| Full terrain layer redraw, showcase map, zoom 2                          | 1.8 ms                |           |           | ≤ 8 ms                 |
| Sprite cache after 10 computer-vs-computer days on Tern Reach, zoom 1    | 0.8 MB in 89 canvases |           |           | 6.1: ≤ 1.5 × baseline  |
| Sprite cache after the same game at zoom 2                               | 3.1 MB in 89 canvases |           |           | 6.2: ≤ 1.1 × after 6.1 |
| JS heap after garbage collection, same game                              | 5.4 MB                |           |           | ≤ 1.1 × baseline       |
| Worst frame during a 10-tile move and during a capture, showcase, zoom 2 | n/a                   | n/a       |           | ≤ 16.7 ms              |

6.1 may grow the sprite cache because it draws more pieces per tile. 6.2 may grow it only a
little: it adds a handful of sprites and otherwise reuses the canvases that already exist.

How the numbers were taken:

- **Machine.** A laptop with an Intel Core i5-10210U and Intel UHD Graphics, 24 GB of
  memory, Windows 11. Chrome 159 run headless, with the canvas drawn on the GPU (as
  `chrome://gpu` reports), on the profile build served by `vite preview`.
- **Frames.** A frame's time is how long the renderer took to draw it: the overlay's "draw
  worst". The worst of three runs is recorded. Each run drags the showcase map back and
  forth for five seconds, one pointer move per display refresh, after a warm-up drag so
  every sprite is already cached. In every run each frame was still shown on the next
  display refresh, 16.7 ms after the one before (the overlay's "gap worst").
- **Views.** Zoom 1 at 100% uses a 1366 × 768 view, so the 30 × 20 map has to scroll.
  Zoom 2 at 150% uses 1280 × 720 CSS pixels, a 1920 × 1080 canvas.
- **The game.** Both seats are computers on Tern Reach, in a 1920 × 1080 view at 100%,
  measured as day 11 begins. `Math.random` is seeded before the page loads, so the game's
  seed, and with it the whole game, is the same in every run and every build. The heap is
  measured after two forced garbage collections.

## 3. Phase 6.1: Map rendering

### 3.1 Why the map looks blocky and patchy now

1. **The same ground on every tile.** `plains.svg` draws a grass square with four speckles.
   The same square, speckles in the same places, is copied into `forest.svg`,
   `mountain.svg`, every `road.<mask>.svg` and the city, base, HQ and airport sprites. That
   pattern repeats every 48 pixels, so the tile grid shows through as a wallpaper.
2. **Every sprite is an opaque square with its own ground baked in.** The port sits on
   concrete, the bridges on sea, and the buildings on grass. Terrain types meet along
   straight tile edges, and nothing can sit on any ground other than the one baked into its
   sprite.
3. **Coasts only know four neighbours.** `terrain.coast.<mask>` is a 4-bit edge mask drawn on
   sea tiles (`visuals.ts`, `COAST`). Outer corners come out square. A sea tile that touches
   land only at a corner gets no shore. Inner corners notch. Shoal meets plains and sea
   along straight lines.
4. **Forests and mountains are one closed picture per tile.** A 3 × 2 wood is six identical
   clumps with grass lanes between them. A mountain range is a row of identical, separate
   peaks.
5. **Roads are boxes** with right-angled bends and no verge.
6. **Edges are hard.** `rasterize` fills a pixel when its centre is inside a polygon
   (`crispEdges`), so slopes and curves come out as staircases. The HUD and menu art are
   drawn as smooth SVG, so the board is the only place with jagged edges.
7. **Units float.** Only aircraft have a shadow, so ground units look pasted onto the map.

### 3.2 Target

- **One continuous ground** across the map: water, sand and grass, defined as data so more
  can be added. Shorelines are rounded and slightly irregular, and follow tile edges closely
  enough that the grid stays readable.
- **Detail placed by position.** Grass tufts, water glints and pebbles come from a few
  variants, picked by a hash of the map position. Neighbouring tiles differ, and the map
  looks the same on every load and every machine.
- **Features stand on the ground** as transparent objects:
  - forests merge into one canopy;
  - mountains form ranges;
  - roads curve at bends;
  - buildings stand on a footprint;
  - bridges span water whose shoreline passes underneath.
- **Smooth edges at every zoom level**, with placement still snapped to whole pixels.
- **One lighting rule for all map art**: light from the top left, at most three tones per
  material.
- **A contact shadow** under every ground unit.

### 3.3 Design

#### A. What a tile is drawn from

| Pass | What                                                               | Grid                                     | Comes from                                       |
| ---- | ------------------------------------------------------------------ | ---------------------------------------- | ------------------------------------------------ |
| 1    | Ground surfaces: water, then sand, then grass                      | Corner grid (B)                          | `surfaceLayers`, and each terrain's `ground`     |
| 2    | Cover surfaces: forest canopy, mountain rock                       | Corner grid                              | Each terrain's `cover`                           |
| 3    | Objects: roads, bridges, buildings, peaks, tree crowns, reef rocks | Tile grid, 4-bit autotile where declared | The terrain's own sprite, as today               |
| 4    | Each unit's contact shadow, then the unit                          | Tile grid                                | Shadow by move type (H), drawn in the unit layer |

Passes 1 to 3 go into the cached terrain layer. Pass 4 is drawn every frame, as units are
today.

#### B. The corner grid (dual-grid autotiling)

Surfaces are drawn on a second grid, offset from the tiles by half a tile. Each cell of that
grid has its four corners at the centres of four tiles. A cell's piece is picked from a 4-bit
mask of which of those four tiles belong to the layer:

```
 NW (1) ──── NE (2)        Corners, clockwise: NW = 1, NE = 2, SE = 4, SW = 8.
   │  cell    │            Each corner is the centre of one tile, so a cell holds
 SW (8) ──── SE (4)        a quarter of each of its four tiles.
```

Why use a corner grid rather than today's four-neighbour edge masks:

- **Corners.** It handles inner corners, outer corners and contact at a single corner. Edge
  masks cannot see diagonal neighbours.
- **Few pieces.** Sixteen masks reduce to four shapes to draw (1, 3, 7 and 15), because the
  rest are rotations or unions of those (D). The usual alternative, 8-neighbour "blob"
  autotiling, needs 47 pieces per terrain.
- **Clean seams.** Outlines cross cell sides only on tile edges, at fixed points, so
  neighbouring pieces always join.

Where cells go on screen:

- Cell `(cx, cy)` has corners at tiles `(cx−1, cy−1)`, `(cx, cy−1)`, `(cx, cy)` and
  `(cx−1, cy)`, for `cx` in `0..width` and `cy` in `0..height`.
- With tile size `t` device pixels and `c = t − ⌊t/2⌋`, cell `(cx, cy)` is drawn at
  `(originX + cx·t − c, originY + cy·t − c)`, `t × t` pixels in size.
- Every cell lands on whole pixels at every tile size, odd sizes included, so there are no
  seams.
- At the map's edge, a corner tile outside the map counts as the nearest tile inside it, so
  the edge of the map is not drawn as a shoreline. Drawing is clipped to the map rectangle.

#### C. Surface data (`packages/content/src/visuals.ts`)

```ts
/** A surface drawn on the corner grid: a ground (water, sand, grass) or a cover (canopy). */
export interface SurfaceLayer {
  readonly id: string;
  /** Piece prefix: pieces are `<sprite>.<mask>`, such as `ground.grass.7` (see D). */
  readonly sprite: string;
  /** Drawing order, lowest first. The lowest layer lies under every cell. */
  readonly order: number;
  /**
   * Where outlines cross a cell side, in grid units from the inside tile's centre:
   * 24 is on the tile edge, less stays inside the tile, more spills into its neighbour.
   */
  readonly reach: number;
  /** A layer this one is laid over: its tiles count as that layer's too. */
  readonly over?: string | undefined;
}

export const surfaceLayers: readonly SurfaceLayer[] = [
  { id: 'water', sprite: 'ground.water', order: 0, reach: 24 },
  { id: 'sand', sprite: 'ground.sand', order: 1, reach: 27 },
  { id: 'grass', sprite: 'ground.grass', order: 2, reach: 21, over: 'sand' },
  { id: 'rock', sprite: 'cover.rock', order: 10, reach: 20 },
  { id: 'canopy', sprite: 'cover.canopy', order: 11, reach: 20 },
];
```

- A tile belongs to its terrain's `ground` layer and `cover` layer, and to every layer they
  are laid `over`, following the chain.
- Grass is laid over sand. So wherever grass meets water, the sand outline (reach 27, just
  past the tile edge) shows from under the grass outline (reach 21, just inside it). That
  gives every coast a beach with no extra pieces.
- Shoal is sand, so where it meets plains, grass is simply drawn over it.

`TerrainVisual` gains three optional fields:

```ts
  /** Surface the tile lies on. Without one, the tile is drawn as before 6.1: one opaque sprite. */
  readonly ground?: string | undefined;
  /** A surface over the ground that merges with its neighbours, such as forest canopy. */
  readonly cover?: string | undefined;
  /** False when the surfaces are the whole look (plains, sea, shoal): no object sprite. */
  readonly object?: boolean | undefined;
```

| Terrain                       | `ground` | `cover` | Object                                                    |
| ----------------------------- | -------- | ------- | --------------------------------------------------------- |
| plains                        | grass    |         | none                                                      |
| road                          | grass    |         | `terrain.road.<mask>`, 4-bit autotile as now, transparent |
| forest                        | grass    | canopy  | `terrain.forest`: tree crowns, with variants              |
| mountain                      | grass    | rock    | `terrain.mountain`: a peak, with variants, tall (F)       |
| sea                           | water    |         | none                                                      |
| reef                          | water    |         | `terrain.reef`: rocks                                     |
| shoal                         | sand     |         | none                                                      |
| bridge                        | water    |         | `terrain.bridge.h` and `.v`, as now, transparent          |
| city, base, HQ, airport, port | grass    |         | `building.<id>` in its owner's colours, on a footprint    |

- **Old content keeps working.** Terrain with no `ground` is drawn exactly as it is today:
  one opaque sprite over the whole tile, in the object pass. For surface membership it
  belongs to the lowest layer only.
- **New shipped terrain needs a ground.** All shipped terrain has one after 6.1, and a
  visuals test enforces that for shipped content.
- **The coast overlay goes away.** `COAST` and the `overlay` field were only used for coasts.
  Delete both, together with the `terrain.coast.*` art, once the sea has a ground.

#### D. Pieces: masks, rotation and variants

- **Names.** Pieces are `<layer sprite>.<mask>`, for example `ground.grass.7`. Variants add
  `.v1`, `.v2` and so on (the plain ID is variant 0). Animation frames keep the `.f<n>`
  suffix, so the three suffixes never clash. Objects take variants the same way, for
  example `terrain.forest.v1`.
- **Rotation.** Masks with no file are derived from those that have one when the looks are
  compiled, through a new `SpriteLibrary.derive(id, frames)`. The derived pieces are cached
  like any other sprite.
  - One quarter turn clockwise maps mask `m` to `((m << 1) | (m >> 3)) & 15`, and point
    `(x, y)` to `(48 − y, x)`.
  - Masks 5 and 10 (diagonal corners), if missing, are the union of their two single-corner
    pieces.
  - So only masks 1, 3, 7 and 15 must be drawn.
  - A file always wins over a derived piece. Draw a mask out when rotating would move a
    highlight off the top-left light.
- **Variants.** The renderer picks a variant with
  `variantAt(x, y, salt) = hash(x, y, salt) % count`.
  - The hash is a fixed integer mix of the cell or tile position. It never uses
    `Math.random`, so the map looks the same on every load and on every player's screen
    (which matters for P2P in phase 8).
  - The salt is the layer's order, so layers do not change variant in step.
  - At least piece 15 of each ground gets variants. That breaks up the repetition, and
    because cells are offset by half a tile, the detail no longer lines up with the tile grid.
- **Seam contract**, enforced by a test (3.5):
  1. A piece is transparent outside its region.
  2. On each cell side, a piece is opaque along the whole side when both corners are inside,
     and transparent along the whole side when both are outside.
  3. When only one corner of a side is inside, the piece changes from opaque to transparent
     at `reach` grid units from the inside corner (±1).
  4. Piece 15 and its variants are opaque along all four sides.
  5. 4-bit autotile sets (roads, bridges) follow the matching rule: on each connected side,
     every piece paints the same span, so any two connecting pieces line up.

#### E. Objects on the ground

- **Objects are transparent.** When a terrain has a `ground`, its own sprite is an object:
  transparent except for the feature itself and its footprint or contact shading (dark
  palette tones under it).
- **Draw order.** Objects are drawn after the surfaces, one row at a time, top row first.
- **Baked-in ground comes out** of `forest`, `mountain`, `road.*`, `bridge.*`, `reef`, and
  `building.city`, `.base`, `.hq`, `.airport`, `.port` and `.unknown`.
- **`terrain.unknown` stays opaque.** It is the fallback for terrain that has no art and no
  ground.
- **Objects are never mirrored** to make variants, since that would flip their light.

#### F. Tall objects (the one art-rule change)

- **What changes.** `parseSpriteSvg` also accepts a `viewBox` of `0 0 48 H`, where `H` is a
  multiple of 12 from 48 to 96. `SpriteFrame` gains `height`, in grid units.
  `rasterize(frame, size)` keeps `size` as the width and scales the height to match.
  `SpriteCache` canvases become width × height.
- **How they are drawn.** A tall sprite is aligned to the bottom of its tile, so it reaches
  up into the tile above. Objects are drawn top row first, so nearer rows overlap farther
  ones.
- **Overhangs at the view edge.** The terrain layer also draws objects in the
  `⌈(H − 48) / 48⌉` rows below the view. Otherwise an overhang that reaches up into view
  would be cut off.
- **Units stay on top**, because they are a separate layer. Units, icons and surface pieces
  stay 48 × 48, and the sprite tests check that.
- **Who uses it.** Mountain peaks (48 × 72). An HQ tower and taller trees are optional (see
  section 6).

#### G. Smooth edges

- **The rasteriser.** `rasterize(frame, size, { smooth: true })` takes 4 × 4 samples per
  pixel, one output row at a time.
  - Each sample takes the colour of the last polygon that covers it (painter's order), so
    polygons that meet inside one sprite leave no hairline seam.
  - A pixel's alpha is the share of its 16 samples that are covered, and its colour is the
    mean of the covered samples.
  - The scratch buffer holds 16 × `size` samples and is reused, so it is a few kilobytes,
    not a supersized image.
  - `smooth: false` keeps today's centre rule, and today's raster tests stay as they are.
- **Where it is used.** `SpriteCache` rasterises everything smooth. Placement stays snapped
  to whole pixels. Pieces fill their cells to the pixel, so neighbours still meet without
  gaps.
- **The interface already matches.** `SpriteSvg` and `MapSvg` already draw without
  `crispEdges`, so afterwards the board matches the HUD.
- **SVG sources.** The `shape-rendering="crispEdges"` attribute in the sources is ignored by
  the loader. It can be removed in one `art(sprites)` commit, or left in place.

#### H. Unit contact shadows

- **Data.** `UnitVisual` gains `shadow?: { sprite: string; alpha: number }`, set by move type
  in `visuals.ts` in the same way as `LIFT_BY_MOVE_TYPE`:
  - ground move types get `ui.groundShadow`, a new flat oval in `ink`;
  - aircraft keep `ui.shadow` under their lift;
  - ships get none.
- **Drawing.** The renderer draws a unit's shadow just before the unit, sliding units
  included, and replaces today's air-only `SHADOW_ALPHA` code with this data.

#### I. Planning and drawing the terrain layer

- **Planning.** `render/surfacePlan.ts` is new, pure and tested. From `state.terrain` and the
  compiled looks, it makes one `Uint8Array` of masks per layer over `(width + 1) × (height + 1)`
  cells, plus a variant per cell.
  - It runs once per terrain change, like today's `planTerrain`. An ownership change only
    re-plans objects.
  - Its interface should allow re-planning the 3 × 3 cells around one changed tile, which
    the phase 7 map editor will need. Do not build that yet.
- **Drawing**, for each visible cell (tiles `x0..x1+1`, `y0..y1+1`):
  1. Start at the highest layer whose mask there is 15. Piece 15 is opaque, so nothing below
     it would show.
  2. Draw that piece and every higher layer whose mask is not 0.
  3. Then draw the objects row by row, with the extra rows for tall objects (F).
  4. Legacy opaque tiles are drawn in the object pass, so they cover their whole square as
     they do today.

#### J. Scroll the terrain layer instead of redrawing it

Today the whole terrain layer is redrawn on every camera change. After 6.1 each cell draws
more pieces, and 6.2 adds camera glides. So:

- When only the camera has moved (same tile size, plan, canvas size and theme),
  `updateLayer` copies the layer onto itself, shifted by the pan, and draws only the strips
  that were uncovered (clipped to those strips).
- This needs no second canvas.
- A jump larger than the view, or any other change, still redraws everything.

#### K. Menu map and info cards

- **Menu map.** `ui/mapScene.ts` and `ui/MapSvg.tsx` lay out the main menu backdrop from the
  same surface plan: cells at half-tile offsets clipped to the map with the SVG `viewBox`,
  then objects top row first, tall ones included. Each sprite is still written once, as a
  `<symbol>`. A 30 × 20 map gives roughly 2,000 `<use>` elements, which is fine.
- **Info cards.** In `ui/spriteArt.ts`, a terrain's card art becomes a stack: its ground's
  piece 15, its cover's piece 15, then its object. Autotiled terrain still shows its
  east-west piece.

#### L. Art pass

- **Grounds.**
  - water: pieces 1, 3, 7 and 15, plus three variants of 15;
  - sand: pieces 1, 3, 7 and 15, plus variants, with a darker wet edge where it meets water;
  - grass: pieces 1, 3, 7 and 15, plus three variants.
- **Covers.** canopy and rock: pieces 1, 3, 7 and 15, with a bumpy crown or rock outline.
- **Objects.**
  - forest: two or three crown variants;
  - mountain: two tall peak variants;
  - roads: all 16 pieces redrawn with rounded bends and a verge;
  - bridges, reef, and buildings on footprints.
- **Shadow.** `ui.groundShadow`.
- **Palette.** Add only what the new pieces need, each with a light, mid or dark role (for
  example deep water, wet sand and deep grass).
- **Rules.** Add "Map art rules" to ARCHITECTURE.md section 8:
  - light from the top left;
  - three tones per material at most;
  - no ground inside an object;
  - outlines pass through the crossing points;
  - similar detail density on every ground;
  - never mirror lit art.

### 3.4 Steps and commits (branch `feat/render-map-art`)

The order matters: each commit leaves the map looking right, not only passing checks. The
renderer learns the new passes first, while every terrain still draws the old way. The
content then switches to grounds while the old opaque sprites still cover their tiles. Only
then is the art made transparent.

1. `chore(render)`: sprite cache statistics and the developer overlay (section 2).
2. `chore(web)`: the showcase map and the profile build mode.
3. `docs(docs)`: record the baseline measurements in this file.
4. `feat(sprites)`: anti-aliased rasterising behind `smooth`, with tests.
5. `feat(render)`: draw map sprites with smooth edges.
6. `feat(sprites)`: sprite variants and pieces derived by rotation and union, with tests.
7. `feat(sprites)`: sprites taller than a tile, with tests (parser, raster size, units stay
   48 × 48).
8. `feat(content)`: surface layers, and `ground`, `cover`, `object` and `shadow` in the visual
   data. No terrain uses them yet. Content tests check that layers are well formed.
9. `feat(render)`: plan surface layers on the corner grid (`surfacePlan.ts`), with tests.
10. `feat(render)`: draw surfaces, objects and tall objects in the terrain layer, keeping the
    opaque path for terrain without a ground.
11. `feat(ui)`: lay out the menu map and the info card art from the surface plan.
12. `art(sprites)`: palette colours for grounds and shores.
13. `art(sprites)`: water, sand and grass pieces, with variants.
14. `content(content)`: lay every terrain on a ground and drop the coast overlay. Update
    `visuals.test.ts` here, because it is what checks content against art.
15. `art(sprites)`: draw roads and bridges without their own ground. Remove the coast
    pieces.
16. `art(sprites)`: draw buildings on footprints without their own ground.
17. `art(sprites)`: canopy and rock pieces, then forest, mountain and reef objects (tall
    peaks).
18. `content(content)`: merge forests and mountain ranges under covers.
19. `art(sprites)`: ground shadow. Then `feat(render)`: draw contact shadows from the visual
    data.
20. `perf(render)`: scroll the terrain layer instead of redrawing it.
21. `docs(docs)`: update the docs:
    - ARCHITECTURE.md section 0, with two new deviations: corner-grid surfaces instead of
      four-neighbour autotiling, and smooth edges;
    - sections 8, 9 and 11 (adding terrain now means choosing a ground and drawing a
      transparent object);
    - TESTING.md rows;
    - the measurements in this file.

### 3.5 Tests

Automated tests run in node, with no canvas:

| Requirement                                                                                                                                                                                                                             | File                                    |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| Smooth rasterising: a pixel half covered by a polygon has about half alpha; interiors are opaque; two polygons meeting inside a sprite leave no translucent seam; crisp mode is unchanged                                               | `packages/sprites/test/sprites.test.ts` |
| Variants are found as `.v<n>` without gaps; a missing mask is derived by rotation, 5 and 10 by union; a file wins over a derived piece; a quarter turn maps (0, 0) to (48, 0)                                                           | `packages/sprites/test/sprites.test.ts` |
| Tall sprites parse with `0 0 48 H` and are refused at other heights; they rasterise to width × height                                                                                                                                   | `packages/sprites/test/sprites.test.ts` |
| Surface layers have unique IDs and orders; `over` names a layer and has no cycles; every terrain's `ground` and `cover` name a layer                                                                                                    | `packages/content/test/content.test.ts` |
| Corner masks: a lone grass tile in water gives masks 4, 8, 1 and 2 to the cells at its top-left, top-right, bottom-right and bottom-left corners; inner corners, diagonal contact and map edges are right; `over` chains add membership | `apps/web/test/surfacePlan.test.ts`     |
| Variants depend only on position and layer, are the same on every run, and use every variant on a large map                                                                                                                             | `apps/web/test/surfacePlan.test.ts`     |
| Seam contract: every piece of every layer crosses each cell side at its layer's reach; piece 15 and its variants are opaque on all four sides; autotile pieces paint the same span on each connected side                               | `apps/web/test/visuals.test.ts`         |
| Every shipped terrain has a ground; every layer has all 16 masks, drawn or derived; objects leave at least one tile corner transparent (no baked-in ground)                                                                             | `apps/web/test/visuals.test.ts`         |
| The menu map is laid out like the board: surfaces on the corner grid, objects top row first, tall objects included                                                                                                                      | `apps/web/test/mapScene.test.ts`        |
| Terrain card art stacks ground, cover and object                                                                                                                                                                                        | `apps/web/test/hudArt.test.ts`          |

Checked by hand, using the showcase map, Twin Fords and Tern Reach:

- Shorelines are rounded at outer and inner corners, and a tile touching water only at a
  corner gets a small cape.
- Beaches run under grass along every coast. Shoals meet grass and water in curves.
- No repeating pattern is visible across a field of plains or an open sea.
- A 3 × 3 forest is one canopy. A range of mountains is one range, and the peaks overlap the
  row above without being clipped at the bottom of the view.
- Roads bend in curves, and roads and bridges join without steps.
- Buildings sit on the ground in their owner's colours.
- Ground units have shadows. Aircraft keep theirs. Ships have none.
- There are no seams or gaps at 100%, 110%, 125%, 150% and 175% browser zoom, at map zoom 1
  to 4. 110% matters because it gives an odd tile size.
- Fast dragging leaves no stale strips at the view edges.
- The menu backdrop and the info cards match the board.
- The frame rate and memory budgets in section 2 are met.

### 3.6 Done when

- Every shipped map draws from grounds, covers and objects, with no baked-in ground left in
  any terrain or building sprite.
- Content with no ground still draws as before 6.1.
- All the tests above pass, and the manual checks and budgets are met.
- ARCHITECTURE.md and TESTING.md describe what was built. Then hand over, and tag
  `phase-6.1` after approval.

## 4. Phase 6.2: Movement and capture animation

### 4.1 How it moves now (`apps/web/src/render/playback.ts`)

- **Constant speed.** A slide moves at a constant 70 ms per tile, interpolated in straight
  lines between tile centres. It starts and stops abruptly and turns at sharp right angles.
- **Fixed facing.** A unit faces its side's way (odd slots face left) even while moving the
  other way.
- **Frozen gait.** The two idle frames keep flipping every 500 ms while the unit slides, so
  it looks like a statue being pushed.
- **One capture hop.** Both capture progress and a completed capture play the same 260 ms
  hop. The building changes colour in one frame when the playback ends. Capture progress
  shows only as an icon.
- **Abrupt endings.** Boarding a transport or joining a unit ends with the unit vanishing.
  The dimming after acting is instant.
- **Camera jumps.** The camera jumps to each computer move (`panToTile` in
  `ui/GameCanvas.tsx`).
- **No control.** Animations block input until they end, with no way to skip them and no
  speed setting.

### 4.2 Target

- **Movement.** Units:
  - speed up and slow down smoothly;
  - take bends in a short curve;
  - face the way they travel;
  - step or roll in a way that suits how they move;
  - settle when they stop, then fade into the acted shade.
- **Capture** is a short on-map sequence. The capturer hops, a capture gauge over the
  building fills, and on completion the building's colours wipe from the old owner to the
  new one with a small burst.
- **Camera.** It glides to the computer's moves instead of jumping.
- **Speed.** A speed setting (Normal, Fast, Off) that respects reduced-motion preferences.
  Clicking or pressing a key skips the animation in progress.
- **Memory.** No noticeable increase: no new canvases per frame or per unit, and no new
  frames of unit art.

### 4.3 Design

#### A. Motion data (`packages/content/src/visuals.ts`)

```ts
export interface MotionStyle {
  /** Cruising speed, in tiles per second. */
  readonly speed: number;
  /** Radius of the curve at a bend, in grid units (0 to 24; 0 turns on the spot). */
  readonly corner: number;
  /** Height of the bob while moving, in grid units. */
  readonly bob: number;
  /** Distance per step, in tiles: one bob and one idle-frame swap. */
  readonly stride: number;
}
```

These are set by move type, with a default for unknown move types and overrides per unit in
`unitVisuals`. Starting values, to be tuned by eye:

| Move type   | speed | corner | bob | stride |
| ----------- | ----- | ------ | --- | ------ |
| foot, mech  | 10    | 8      | 1.5 | 0.5    |
| tire        | 14    | 14     | 0.5 | 0.25   |
| tread       | 12    | 12     | 0.5 | 0.25   |
| air         | 14    | 20     | 1   | 1.5    |
| sea, lander | 11    | 20     | 1   | 1.5    |
| default     | 12    | 12     | 0.5 | 0.5    |

Shared timing goes in one exported constant:

| Setting                                      | Value                    |
| -------------------------------------------- | ------------------------ |
| Longest slide (longer paths speed up to fit) | 850 ms                   |
| Speeding up                                  | over the first 0.35 tile |
| Slowing down                                 | over the last 0.5 tile   |
| Settle                                       | 120 ms                   |
| Fade into the acted shade                    | 150 ms                   |
| Capture gauge                                | 450 ms                   |
| Colour wipe                                  | 350 ms                   |
| Board, join and unload fades                 | 150 ms                   |

Today a slide takes 70 ms per tile (about 14 tiles per second), so these values keep moves
about as quick as now. The easing makes them feel smoother, not slower.

#### B. Path and speed (`render/motion.ts`, new, pure, tested)

- **Path.** The path is the line through the centres of its tiles, with each bend replaced
  by a quarter circle of radius `corner`.
  - The radius is at most half a tile, so the curve stays inside the bend tile and never
    crosses a tile that is not on the path.
  - The path is stored once per slide as a small `Float32Array` of segments and their
    cumulative lengths.
  - `pointAt(distance)` returns the position in grid units and the direction of travel.
- **Speed.** `travel(length, style, cap)` returns the duration and
  `distanceAt(time)`.
  - Speed rises smoothly from rest to the cruising speed, holds, and falls smoothly back to
    rest. A one-tile move never reaches cruising speed and is a single smooth curve.
  - A path longer than the cap fits allows is driven faster, so no slide exceeds the
    longest-slide time.
  - The speed setting scales every duration: Fast halves it, and Off skips the tween.
- **Placement.** Positions are rounded to whole device pixels when drawn, so movement stays
  pixel-snapped.

#### C. Drawing a moving unit

- **Facing.** A unit faces the horizontal direction of travel. On vertical legs it keeps its
  last facing. It turns back to its side's facing when it settles.
  - Facing is transient and never stored. Mirroring is the existing horizontal flip, so it
    costs nothing.
- **Gait.** The idle frames swap once per `stride` of distance travelled, so feet do not
  skate. The unit bobs `bob × |sin(π·d / stride)|` upwards. Foot units step, vehicles hum,
  and ships and aircraft rise and fall slowly. No new frames are needed.
  - A unit with `unit.<id>.move` frames uses them instead. That is a naming convention with
    no shipped art, so art can be added later without code.
- **Settle and dim.** On arrival the unit dips one grid unit and back over 120 ms. Then it
  cross-fades to the acted shade over 150 ms, by drawing the normal copy and the shaded copy
  with `globalAlpha`. Both copies are already cached.
- **Shadows** from 6.1 move with the unit. An aircraft's shadow stays on the ground under
  it.

#### D. Boarding, joining and unloading

- `Loaded` and `Joined`: after the slide, the unit fades out over 150 ms onto the transport
  or the unit it joins, and that unit dips one grid unit.
- `Unloaded`: the unit eases out of its transport and fades in over the first third of the
  slide.
- Today `Loaded` and `Joined` have no tween. Add them in `tweensFor`.

#### E. Capture sequence

The engine emits `CaptureProgress { unit, at, remaining }` and, on completion,
`Captured { at, by }`. The playback reads the points before the action from its base state.
Its tweens become:

1. **`capture`** with `from` and `to` points remaining.
   - The capturer hops twice.
   - A capture gauge over the tile fills from `1 − from / capturePoints` to
     `1 − to / capturePoints`, eased over 450 ms.
   - Art: `ui.captureGauge` (the frame) and `ui.captureGaugeFill` (team placeholders, in the
     capturer's colours), drawn clipped to the filled fraction.
2. **`claim`** with the old owner and the new owner.
   - The terrain layer still shows the old owner, because playback draws the state from
     before the action.
   - Over it, the building is drawn in the new owner's colours, clipped to a rectangle that
     grows from the bottom of the sprite to its top (tall buildings included) over 350 ms.
   - `fx.capture`, three new frames in team placeholders, bursts over the building.
   - When the playback ends, the layer is re-planned with the new owner, which is exactly
     what the wipe finished showing.
3. **Settle and dim**, as for movement.

A completed HQ capture ends the game. Check that the game over card waits for `animating`
to be false. If it does not, make it wait.

#### F. Camera glide

- **The store holds the destination.** The store's camera stays where the camera is going.
  The playback holds where it came from and when the glide started. The renderer draws with
  the camera eased between the two over 250 ms.
- **Why not animate the store.** Animating the store's camera would re-render every React
  component that reads it on every frame. This way the store changes once.
- **Cost.** Each glide frame only scrolls the terrain layer (3.3.J), so it is cheap.
- **What glides:**
  - following the computer, which frames both ends of a move when they fit in the view,
    else its destination;
  - keyboard cursor moves that scroll the view.
- **What stays direct:** dragging and wheel zoom. A zoom change cancels a glide.

#### G. Speed setting and skip

- **Setting.** `ui/motion.ts` is new and tested, like `ui/theme.ts`. It offers
  `normal | fast | off`, stored in local storage. When nothing is stored, it follows
  `prefers-reduced-motion`.
- **Reduced motion.** Slides run at Fast speed with no bob, no curves, no glide and no
  burst. The player can still choose Off.
- **Where to change it.** An item in the Command menu (E) steps through the three settings,
  with an icon per setting (`icon.motion*`, SVG).
- **Computer pause.** The computer's pause between moves scales with the setting.
- **Skip.** While `animating`, a click, Enter, Space or Esc calls `playback.finish()`. It
  applies every remaining tween's end state at once (settled positions, hidden units, new
  owners) and stops, so the computer is never left waiting. The existing rule that a hidden
  page cuts animations short stays.

#### H. Memory and frame budget

- **No canvases per frame or per tween.**
  - Motion uses whole-pixel translation, the horizontal flip and `globalAlpha`.
  - The wipe uses `save`, `clip` and `restore`.
  - The new art is a few small sprites: the gauge frame and fill, the three burst frames,
    and the motion icons.
- **No new cached copies of existing art.** The only one is a building in its new owner's
  colours, which the board needs after the capture anyway.
- **Allocation.** Allocations happen per action (the tween objects and one path table per
  slide), not per frame. The draw loop reuses one scratch point. Check this with the
  DevTools allocation timeline during a 10-tile move: no growth that survives garbage
  collection.
- **Cache size cap.** If the measurements after 6.2 break the 10% budget, add a byte limit to
  `SpriteCache` with least-recently-used eviction (`perf(render)`). Otherwise leave it out,
  because evicting terrain pieces would cost redraw time for nothing.

### 4.4 Steps and commits (branch `feat/render-motion`)

1. `feat(content)`: motion styles by move type, with defaults and per-unit overrides, plus
   tests.
2. `refactor(render)`: move tween timing into the pure motion module, with no visible change.
   Add tests.
3. `feat(render)`: ease slides along curved paths at each unit's speed.
4. `feat(render)`: turn units to face the way they travel.
5. `feat(render)`: step, roll and sway units as they move.
6. `feat(render)`: settle units when they stop, and fade them into the acted shade.
7. `feat(render)`: fade units into transports and into the units they join, and out when
   they unload.
8. `art(sprites)`: capture gauge, capture burst and motion setting icons.
9. `feat(render)`: play captures as a filling gauge and a colour wipe.
10. `feat(render)`: glide the camera between positions in the renderer. Then `feat(ui)`:
    glide to the computer's moves and to keyboard scrolling.
11. `feat(ui)`: the animation speed setting, with reduced-motion support and skipping.
12. `perf(render)`: a byte limit for the sprite cache, only if section 2 shows the need.
13. `docs(docs)`: ARCHITECTURE.md section 9 (tweens, camera, setting), TESTING.md rows, and
    the measurements in this file.

### 4.5 Tests

Automated tests run in node. `playback.ts` and the new `motion.ts` use no DOM.

| Requirement                                                                                                                                                                                                                            | File                                    |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| Motion styles: every shipped move type has one; unknown move types get the default; unit overrides win; corners are within half a tile                                                                                                 | `packages/content/test/content.test.ts` |
| Speed profile: starts and ends at rest, never goes backwards, arrives exactly at its duration, never exceeds cruising speed, respects the longest-slide limit; a one-tile move still eases                                             | `apps/web/test/motion.test.ts`          |
| Curved path: every point lies on a tile of the path; straight legs pass through tile centres; radius 0 gives the grid path exactly; length matches the segments                                                                        | `apps/web/test/motion.test.ts`          |
| Facing: right on eastward legs, left on westward ones, unchanged on vertical ones; the side's facing once settled                                                                                                                      | `apps/web/test/motion.test.ts`          |
| Gait: frames swap once per stride of distance; no bob at rest                                                                                                                                                                          | `apps/web/test/motion.test.ts`          |
| Playback: a move gives slide, settle and dim; capture progress gives the gauge, with points from the state before; a completed capture gives the wipe from the old owner to the new; boarding and joining fade out; unloading fades in | `apps/web/test/playback.test.ts`        |
| Skipping leaves the same settled and hidden units and owners as playing to the end; Off plays nothing; Fast halves every duration                                                                                                      | `apps/web/test/playback.test.ts`        |
| Camera glide: eased, ends exactly on the target, no glide when the target is in view; following frames both ends of a move when they fit                                                                                               | `apps/web/test/camera.test.ts`          |
| Speed setting: Normal by default, reduced with reduced motion; a stored choice is read back; junk falls back                                                                                                                           | `apps/web/test/motionSetting.test.ts`   |

Checked by hand, using the showcase map, Twin Fords and Tern Reach, at Normal, Fast, Off and
with reduced motion:

- Every move type speeds up, cruises and slows down, and curves at bends without cutting
  across tiles.
- Units face the way they travel, and step, roll or sway as they move.
- Units settle when they stop, then dim.
- Boarding, joining and unloading fade.
- Capture shows the gauge filling, then the colour wipe with the burst. An HQ capture shows
  the wipe before the game over card.
- The camera glides to the computer's moves. Dragging stays direct.
- Skipping works mid-move and mid-capture. Hiding the tab mid-move still does not stall the
  computer.
- The frame and memory budgets in section 2 are met.

### 4.6 Done when

- Movement, boarding, joining, unloading and capture animate as above, at every speed
  setting.
- Battle animations are unchanged.
- All the tests above pass, and the manual checks and budgets are met.
- The docs are updated. Then hand over, and after approval tag `phase-6.2` and `phase-6` on
  the same commit.

## 5. Later (not part of phase 6)

- **Battle animation**: strikes, counterattacks, damage numbers, destruction. It should reuse
  the tween queue, the speed profile and the gauge drawing from 6.2.
- **Ambient animation** (waves, flags, smoke): it needs parts of the cached terrain layer
  redrawn every frame. That is a separate design decision.
- **Partial re-planning** of surfaces for the map editor (phase 7).
- **Fog of war shading.**

## 6. Decisions

| Question               | Chosen                                                              | Not chosen, and why                                                                                                                        |
| ---------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| How shorelines join    | Corner grid: 16 masks, 4 shapes to draw                             | 8-neighbour blob autotiling needs 47 pieces per terrain. Today's 4-bit edge masks cannot draw inner corners or contact at a single corner. |
| Who draws the curves   | Hand-drawn SVG pieces under a tested seam contract                  | Generating outlines in code (marching squares with noise) would move art into code, outside the art rules and the SVG-first preference.    |
| Breaking up repetition | Variants picked by a position hash, on a grid offset from the tiles | Random choice at load would change the map's look between loads and between players.                                                       |
| Smooth edges           | 4 × 4 supersampling, once, when a sprite is rasterised              | Canvas path drawing each frame is slower and leaves hairline seams between polygons. Drawing at 2× and scaling down blurs.                 |
| Smooth movement        | Easing, curved bends and a bob, using the existing frames           | New movement frames would mean art for every unit and two to four times the cached unit canvases.                                          |
| Camera glide           | The renderer eases from the previous camera to the store's camera   | Animating the store's camera would re-render every component that reads it, on every frame.                                                |

**To confirm at approval.** Each has a recommendation; change any of them before work
starts:

1. **Smooth edges replace hard pixel edges on the whole map**, with no toggle. Recommended:
   yes. The interface is already smooth.
2. **Curves at bends**: small for foot soldiers and vehicles, wider for ships and aircraft.
   Recommended: yes. Setting `corner` to 0 for a move type restores sharp turns.
3. **Tall art overlapping the tile above**. Recommended: for mountain peaks only. An HQ tower
   and taller trees are optional extras.
4. **A faint tile grid while choosing a move.** Recommended: no. Shorelines follow tile edges
   and the move range shows the tiles. Revisit after playtesting.
