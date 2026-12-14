# Phase 6: Map art and animation

Status: **6.1 built, awaiting approval; 6.2 not started.** Written against `main` at
`dba319b`, after phase 5 and the computer opponent work. This is the working plan for the
phase. As each part is built, what
it describes moves into [ARCHITECTURE.md](ARCHITECTURE.md) and [TESTING.md](TESTING.md), and
this file keeps only what is still to do.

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

| Measure                                                                  | Baseline               | After 6.1                        | After 6.2 | Budget                 |
| ------------------------------------------------------------------------ | ---------------------- | -------------------------------- | --------- | ---------------------- |
| Worst frame while dragging the showcase map, zoom 1, 100%                | 4.3 ms                 | 5.2 ms                           |           | ≤ 16.7 ms              |
| Worst frame while dragging the showcase map, zoom 2, 150%                | 2.5 ms                 | 7.2 ms                           |           | ≤ 16.7 ms              |
| Full terrain layer redraw, showcase map, zoom 2                          | 1.8 ms                 | 2.2 ms                           |           | ≤ 8 ms                 |
| Sprite cache after 10 computer-vs-computer days on Tern Reach, zoom 1    | 0.78 MB in 89 canvases | 1.09 MB in 123 canvases (1.40 ×) |           | 6.1: ≤ 1.5 × baseline  |
| Sprite cache after the same game at zoom 2                               | 3.13 MB in 89 canvases | 4.36 MB in 123 canvases (1.39 ×) |           | 6.2: ≤ 1.1 × after 6.1 |
| JS heap after garbage collection, same game                              | 5.4 MB                 | 5.7 MB (1.06 ×)                  |           | ≤ 1.1 × baseline       |
| Worst frame during a 10-tile move and during a capture, showcase, zoom 2 | n/a                    | n/a                              |           | ≤ 16.7 ms              |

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

## 3. Phase 6.1: Map rendering (built)

Built on `feat/render-map-art`, awaiting approval and the `phase-6.1` tag. The map is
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

Still to do before the tag: approval.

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
- **Cost.** Each glide frame only scrolls the terrain layer (built in 6.1, ARCHITECTURE.md
  section 9), so it is cheap.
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
starts. 6.1 settled 1, 3 and 4 as recommended: smooth edges on the whole map with no
toggle, tall art for mountain peaks only, and no tile grid.

1. **Smooth edges replace hard pixel edges on the whole map**, with no toggle. Recommended:
   yes. The interface is already smooth.
2. **Curves at bends**: small for foot soldiers and vehicles, wider for ships and aircraft.
   Recommended: yes. Setting `corner` to 0 for a move type restores sharp turns.
3. **Tall art overlapping the tile above**. Recommended: for mountain peaks only. An HQ tower
   and taller trees are optional extras.
4. **A faint tile grid while choosing a move.** Recommended: no. Shorelines follow tile edges
   and the move range shows the tiles. Revisit after playtesting.
