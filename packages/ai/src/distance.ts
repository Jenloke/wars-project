import { IMPASSABLE, type CompiledRuleset, type GameState, type TileIndex } from '@tactics/engine';

/** Distance of a tile that cannot reach (or be reached from) any goal. */
export const FAR = 0x3fffffff;

/** Min-heap of packed `distance * tileCount + tile` keys. */
function heapPush(heap: number[], key: number): void {
  let i = heap.length;
  heap.push(key);
  while (i > 0) {
    const parent = (i - 1) >> 1;
    if (heap[parent]! <= key) break;
    heap[i] = heap[parent]!;
    i = parent;
  }
  heap[i] = key;
}

function heapPop(heap: number[]): number {
  const top = heap[0]!;
  const last = heap.pop()!;
  const size = heap.length;
  if (size === 0) return top;
  let i = 0;
  for (;;) {
    const left = 2 * i + 1;
    if (left >= size) break;
    const right = left + 1;
    const child = right < size && heap[right]! < heap[left]! ? right : left;
    if (heap[child]! >= last) break;
    heap[i] = heap[child]!;
    i = child;
  }
  heap[i] = last;
  return top;
}

/**
 * Dijkstra over terrain for one move type, ignoring units. Long-range planning
 * looks past this turn, when the units in the way will have moved.
 *
 * `toGoals` false: cost of walking from the nearest source to each tile.
 * `toGoals` true: cost of walking from each tile to the nearest source. Entering a
 * tile costs that tile's terrain, so the two directions differ on mixed terrain.
 *
 * `seeds`, when given, is the cost already counted at each source (parallel to
 * `sources`), so a source can stand for the rest of a longer journey.
 */
function terrainDijkstra(
  ruleset: CompiledRuleset,
  state: GameState,
  moveType: number,
  sources: readonly TileIndex[],
  toGoals: boolean,
  seeds?: readonly number[],
): Int32Array {
  const { width, height, terrain } = state;
  const tileCount = width * height;
  const row = moveType * ruleset.terrainCount;
  const moveCost = ruleset.moveCost;
  const dist = new Int32Array(tileCount).fill(FAR);
  const heap: number[] = [];

  for (let i = 0; i < sources.length; i++) {
    const source = sources[i]!;
    const start = seeds === undefined ? 0 : seeds[i]!;
    if (moveCost[row + terrain[source]!] === IMPASSABLE || dist[source]! <= start) continue;
    dist[source] = start;
    heapPush(heap, start * tileCount + source);
  }

  while (heap.length > 0) {
    const key = heapPop(heap);
    const tile = key % tileCount;
    const d = (key - tile) / tileCount;
    if (d !== dist[tile]) continue; // superseded by a cheaper route
    const here = moveCost[row + terrain[tile]!]!;
    const x = tile % width;
    const y = (tile / width) | 0;
    for (let dir = 0; dir < 4; dir++) {
      let next: number;
      if (dir === 0) {
        if (y === 0) continue;
        next = tile - width;
      } else if (dir === 1) {
        if (x === width - 1) continue;
        next = tile + 1;
      } else if (dir === 2) {
        if (y === height - 1) continue;
        next = tile + width;
      } else {
        if (x === 0) continue;
        next = tile - 1;
      }
      const there = moveCost[row + terrain[next]!]!;
      if (there === IMPASSABLE) continue;
      // Walking toward the goals, a unit on `next` steps onto `tile`; walking away
      // from the origins, a unit on `tile` steps onto `next`.
      const nextDist = d + (toGoals ? here : there);
      if (nextDist >= dist[next]!) continue;
      dist[next] = nextDist;
      heapPush(heap, nextDist * tileCount + next);
    }
  }
  return dist;
}

/** Fields kept per ruleset and terrain layout, by a key naming the search. */
const remembered = new WeakMap<
  CompiledRuleset,
  WeakMap<readonly number[], Map<string, Int32Array>>
>();
/** Fields kept per terrain layout before the oldest are dropped. */
const REMEMBER_LIMIT = 512;

/**
 * A field computed once per ruleset, terrain layout and search. Terrain never
 * changes during a game, so the same search returns the same field for the
 * whole game, and a goal (a property, say) is searched once instead of once
 * per decision. Fields are shared: callers must not modify them.
 */
function rememberedField(
  ruleset: CompiledRuleset,
  state: GameState,
  key: string,
  compute: () => Int32Array,
): Int32Array {
  let byTerrain = remembered.get(ruleset);
  if (byTerrain === undefined) {
    byTerrain = new WeakMap();
    remembered.set(ruleset, byTerrain);
  }
  let fields = byTerrain.get(state.terrain);
  if (fields === undefined) {
    fields = new Map();
    byTerrain.set(state.terrain, fields);
  }
  let field = fields.get(key);
  if (field === undefined) {
    field = compute();
    if (fields.size >= REMEMBER_LIMIT) fields.delete(fields.keys().next().value!);
    fields.set(key, field);
  }
  return field;
}

/** Movement cost from the nearest of `origins` to every tile, or `FAR`. Shared: do not modify. */
export function costsFrom(
  ruleset: CompiledRuleset,
  state: GameState,
  moveType: number,
  origins: readonly TileIndex[],
): Int32Array {
  return rememberedField(ruleset, state, `from:${moveType}:${origins.join(',')}`, () =>
    terrainDijkstra(ruleset, state, moveType, origins, false),
  );
}

/** Movement cost from every tile to the nearest of `goals`, or `FAR`. Shared: do not modify. */
export function costsTo(
  ruleset: CompiledRuleset,
  state: GameState,
  moveType: number,
  goals: readonly TileIndex[],
): Int32Array {
  return rememberedField(ruleset, state, `to:${moveType}:${goals.join(',')}`, () =>
    terrainDijkstra(ruleset, state, moveType, goals, true),
  );
}

/**
 * Movement cost from every tile to the cheapest of `goals`, where reaching goal
 * `i` adds `extra[i]` on top: the rest of a journey that goes on from there.
 * `FAR` where no goal can be reached. Computed afresh on every call.
 */
export function costsToVia(
  ruleset: CompiledRuleset,
  state: GameState,
  moveType: number,
  goals: readonly TileIndex[],
  extra: readonly number[],
): Int32Array {
  return terrainDijkstra(ruleset, state, moveType, goals, true, extra);
}

/** Tiles at a Manhattan distance between `minRange` and `maxRange` from `center`. */
export function tilesInRange(
  center: TileIndex,
  minRange: number,
  maxRange: number,
  width: number,
  height: number,
  out: TileIndex[],
): TileIndex[] {
  out.length = 0;
  const cx = center % width;
  const cy = (center / width) | 0;
  for (let dy = -maxRange; dy <= maxRange; dy++) {
    const y = cy + dy;
    if (y < 0 || y >= height) continue;
    const ady = dy < 0 ? -dy : dy;
    const span = maxRange - ady;
    for (let dx = -span; dx <= span; dx++) {
      const x = cx + dx;
      if (x < 0 || x >= width) continue;
      if (ady + (dx < 0 ? -dx : dx) < minRange) continue;
      out.push(y * width + x);
    }
  }
  return out;
}
