# Phase 6: Map art and animation

Status: **6.1 and 6.2 approved.** Written against `main` at
`dba319b`, after phase 5 and the computer opponent work. This was the working plan for the
phase. As each part was built, what it describes moved into
[ARCHITECTURE.md](ARCHITECTURE.md) and [TESTING.md](TESTING.md), and this file keeps the
measurements, what differs from the plan and what is still to do.

Phase 6 has two parts. Each has its own branch, hand-over, approval and tag:

| Part | What                                                                                     | Branch                | Tag                    |
| ---- | ---------------------------------------------------------------------------------------- | --------------------- | ---------------------- |
| 6.1  | Map rendering: terrain, buildings and units drawn as one flowing landscape               | `feat/render-map-art` | `phase-6.1`            |
| 6.2  | Animation: smooth unit movement and an on-map capture sequence, without much more memory | `feat/render-motion`  | `phase-6.2`, `phase-6` |

6.2 starts only after 6.1 is approved, because it builds on two things 6.1 added: the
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
  `packages/sprites/src/svg.ts` change in exactly one way: tall object sprites (built in
  6.1, ARCHITECTURE.md section 8).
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

| Measure                                                                  | Baseline               | After 6.1                        | After 6.2                        | Budget                 |
| ------------------------------------------------------------------------ | ---------------------- | -------------------------------- | -------------------------------- | ---------------------- |
| Worst frame while dragging the showcase map, zoom 1, 100%                | 4.3 ms                 | 5.2 ms                           | 2.3 ms                           | ≤ 16.7 ms              |
| Worst frame while dragging the showcase map, zoom 2, 150%                | 2.5 ms                 | 7.2 ms                           | 4.3 ms                           | ≤ 16.7 ms              |
| Full terrain layer redraw, showcase map, zoom 2                          | 1.8 ms                 | 2.2 ms                           | 1.5 ms                           | ≤ 8 ms                 |
| Sprite cache after 10 computer-vs-computer days on Tern Reach, zoom 1    | 0.78 MB in 89 canvases | 1.09 MB in 123 canvases (1.40 ×) | 1.14 MB in 129 canvases (1.05 ×) | 6.1: ≤ 1.5 × baseline  |
| Sprite cache after the same game at zoom 2                               | 3.13 MB in 89 canvases | 4.36 MB in 123 canvases (1.39 ×) | 4.61 MB in 130 canvases (1.06 ×) | 6.2: ≤ 1.1 × after 6.1 |
| JS heap after garbage collection, same game                              | 5.4 MB                 | 5.7 MB (1.06 ×)                  | 5.9 MB (1.09 ×)                  | ≤ 1.1 × baseline       |
| Worst frame during a 10-tile move and during a capture, showcase, zoom 2 | n/a                    | n/a                              | 1.1 ms and 1.9 ms                | ≤ 16.7 ms              |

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
  measured after two forced garbage collections. Megabytes are 1024 × 1024 bytes. The
  baseline's cache was read to one decimal place; since all its canvases were then one
  tile square, it is given here to two from their count (89 × 48 × 48 × 4 bytes).
- **After 6.1.** Dragging now scrolls the terrain layer, so the full redraw is measured
  separately, with the camera still: stepping the theme switch round redraws the layer
  whole without moving it. With scrolling, every frame of every drag was shown on the
  next display refresh but one, 18.6 ms after the one before, in one run at zoom 1.
  Before scrolling was added, when every frame of a drag redrew the layer whole, the
  worst redraw at zoom 2 was 7.1 ms, the worst frame 8.4 ms at zoom 1 and 8.0 ms at zoom
  2, and one run at zoom 2 missed a refresh (a 33.4 ms gap). The cache grew by the surface
  pieces and the variants of water, grass and objects.
- **After 6.2.** Taken the same way on the same machine, by a script driving headless
  Chrome 159 through real mouse and keyboard input, on profile builds of this branch and
  of `main` (6.1) served by `vite preview`, so each number has a 6.1 figure taken
  alongside it. As for 6.1, the cache ratios in the table are to the column before and
  the heap's to the baseline, as their budgets are. Against the 6.1 figures taken
  alongside, the cache grew 1.07 × at zoom 1 (from 1.07 MB in 121 canvases) and 1.08 × at
  zoom 2 (from 4.25 MB in 120), and the heap 1.03 × (from 5.7 MB). Frames: 6.1 alongside
  gave 2.3 and 8.2 ms dragging, 1.4 ms for a whole redraw, and 0.9 and 1.7 ms for the move
  and the capture; the drag spikes come and go between runs on both builds. Every frame
  of every drag was shown on the next display refresh (a worst gap of 17.0 ms).
  - No unit moves 10 tiles: the move is the fighter's 9-tile flight with two bends, the
    longest on the showcase map, flown and confirmed from the keyboard. The capture is the
    infantry walking onto the city at (6, 7) and taking it on its second day. Both worst
    frames include the second before the action, cursor moves and glide included.
  - Each game ran at normal speed in a new browser with an empty profile, so no other
    page or autosave was in memory, with `Math.random` seeded as before; 6.1 played the
    same game as its recorded run, within a canvas. 6.2 holds eight more canvases than
    6.1 at zoom 1, its new art (the gauge, and its fill and the burst in the capturing
    sides' colours), and ten more at zoom 2, where the camera now frames whole moves, so
    slightly different parts of the map pass through the view.
  - Heap after garbage collection around a fighter flying out and back six times, ending
    both turns each time, on the showcase map at zoom 2: 4.1 MB, then 4.5, 4.6, 4.7, 4.7,
    4.7 and 4.8 MB, the same steps as 6.1 (4.0, then 4.4 to 4.7 MB). The growth is the
    first use of the interface and the game's history, not the animation.

## 3. Phase 6.1: Map rendering (built)

Built on `feat/render-map-art`, approved and merged (#14). The map is
drawn from continuous grounds and covers on a corner grid, with transparent objects on
them, smooth edges, contact shadows and a terrain layer that scrolls. What was built is
described where it now lives:

- ARCHITECTURE.md section 0 (two new deviations: corner-grid surfaces, smooth edges),
  section 8 (the sprite pipeline: smooth rasterising, variants, tall sprites, surfaces,
  objects, shadows, and the map art rules), section 9 (the terrain layer's plans and
  passes, scrolling, developer tools, the menu map) and section 11 (adding terrain and
  surfaces);
- TESTING.md sections 4.2, 4.3 and 4.5 (rows marked 6.1) and the hand checks in section 6.

Where the build differs from the plan:

- **Water has no edge pieces.** The lowest layer lies under every cell, counting every
  tile as its own, so its edges never show. Only its whole piece is drawn, in four
  variants; coasts are the sand and grass edges over it.
- **More art came out.** The plains, sea and shoal sprites were only ground, so they went
  with the coast pieces; those terrains are drawn by their grounds alone (`object: false`).
- **The menu map needed a seam fix.** In SVG, two neighbouring pieces smoothed along a
  shared edge let a hairline of the page show through. Terrain pieces there are drawn 0.3
  grid units past their edges (`fix(ui)`). The board needs no such fix: its pieces fill
  whole pixels.
- **Shadows in the menu map** came as their own commit (`feat(ui)`), after the board's.
- **The overlay** also counts scrolls apart from whole redraws, and shows the cache to a
  hundredth of a megabyte, which the budgets need.
- **The seam test** checks the layers shipped terrain uses, so a layer can be listed
  before it has art.
- **How the art was drawn.** The coordinates of the surface pieces, roads, bridges,
  covers, pines and peaks were worked out with a small script while drawing, so edges
  meet the seam contract exactly; the buildings were edited by hand. The script is not in
  the repository: the files are ordinary SVG under the art rules, and nothing makes art
  at runtime.

## 4. Phase 6.2: Movement and capture animation (built)

Built on `feat/render-motion` and approved; the `phase-6.2` and `phase-6` tags go on its
merge commit.
Units speed up, cruise and slow down along curved paths at their own pace, face the way
they travel, step or roll, settle and fade into the acted shade; boarding, joining and
unloading fade; captures fill a gauge and wipe the building into its new owner's colours
with a burst; the camera glides to the computer's moves; and a speed setting (Normal,
Fast, Off, following reduced motion) and skipping keep it out of the way. What was built is
described where it now lives:

- ARCHITECTURE.md section 8 (animation art), section 9 (tweens, the camera glide, the
  speed setting, input, layout) and section 11 (how a new unit moves);
- TESTING.md sections 4.2 and 4.5 (rows marked 6.2) and the hand checks in section 6.

The battle animations, the attack bump and destroy puff, are unchanged.

Where the build differs from the plan:

- **A one-tile move is always one curve.** Speeding up over 0.35 tile and slowing over 0.5
  leave a one-tile move a little cruising, so moves of a tile or less use one smooth
  curve instead, taking as long as the ramps would and peaking at 0.85 of cruising speed.
- **Paths are measured in tiles**, not grid units: positions, distances and the corner
  radius (`corner / 48`) all are, since speed is in tiles per second.
- **No settle before boarding or joining**: the unit fades into the other unit instead,
  keeping the way it arrived facing. A unit that waits where it stands still fades into
  the acted shade, and unloaded units settle.
- **Reduced motion also drops the settle dip and the capture hops**, as bobbing, besides
  the bob, curves, glide and burst.
- **Off removes the computer's pause** too (the pause scales by 0), though it still yields
  to the page between moves. Skipping also ends a glide.
- **The speed dial is in the toolbars as well** as the Command menu: beside the theme
  switch in the game and on the main menu, since the Command menu cannot be opened while
  the computer plays, so a computer-only game could not be sped up.
- **Keyboard scrolling does not glide while choosing a target**, since the forecast bubble
  is placed where the camera is going.
- **The playback keeps what it played** (units settled, hidden and buildings claimed)
  until the next action, instead of clearing it when it ends, so skipping can be checked
  against playing through.
- **The game over card did not wait**: it now waits for the board to finish animating
  (`fix(ui)`).
- **The glide time is in `MOTION_TIMING`** with the others, and scales with the setting.
- **No cache limit** (step 12): the cache grew 5% at zoom 1 and 6% at zoom 2 over the 6.1
  column (7% and 8% over 6.1 taken alongside), inside the 10% budget. The heap, at 1.09 ×
  the baseline, is the closest to its budget; against 6.1 taken alongside it grew 3%.
- **Visual checks were scripted** as well as done by hand: headless Chrome stepped through
  slides, boarding, unloading and captures on a virtual clock, frame by frame. The scripts
  are not in the repository.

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
starts. 6.1 settled 1, 3 and 4 as recommended: smooth edges on the whole map with no
toggle, tall art for mountain peaks only, and no tile grid. 6.2 built 2 as recommended:
curves of 8 to 14 grid units for soldiers and vehicles and 20 for ships and aircraft.

Changed since: no peak is taller than its tile any more, corners and road bends are tight
facets instead of wide curves, bridges have a piece for every shape, and buildings are
joined to the roads and water beside them. ARCHITECTURE.md section 8 describes the art as
it is now.

1. **Smooth edges replace hard pixel edges on the whole map**, with no toggle. Recommended:
   yes. The interface is already smooth.
2. **Curves at bends**: small for foot soldiers and vehicles, wider for ships and aircraft.
   Recommended: yes. Setting `corner` to 0 for a move type restores sharp turns.
3. **Tall art overlapping the tile above**. Recommended: for mountain peaks only. An HQ tower
   and taller trees are optional extras.
4. **A faint tile grid while choosing a move.** Recommended: no. Shorelines follow tile edges
   and the move range shows the tiles. Revisit after playtesting.
