import { generateBoard, getNeighbors, parseKey } from './hex.js';

/**
 * Board size presets.
 */
export const PRESETS = Object.freeze({
  small: Object.freeze({ id: 'small', label: 'Small (37)', radius: 3, markersPerPlayer: 3 }),
  standard: Object.freeze({ id: 'standard', label: 'Standard (61)', radius: 4, markersPerPlayer: 5 }),
  large: Object.freeze({ id: 'large', label: 'Large (91)', radius: 5, markersPerPlayer: 7 }),
});

export const BLOCKED_CELL = -1;
export const DEFAULT_BLOCKED_AREAS = Object.freeze([3, 2, 1]);

function createPlayerMap(numPlayers, initial = 0) {
  const map = {};
  for (let p = 1; p <= numPlayers; p++) {
    map[p] = initial;
  }
  return map;
}

/**
 * Returns a uniformly shuffled turn order array [1..numPlayers] via Fisher-Yates.
 */
export function shuffleTurnOrder(numPlayers = 2, rng = Math.random) {
  const order = [];
  for (let p = 1; p <= numPlayers; p++) {
    order.push(p);
  }
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = order[i];
    order[i] = order[j];
    order[j] = tmp;
  }
  return order;
}

/**
 * Builds the full Prep snake-draft pick sequence across markersPerPlayer rounds.
 * Even rounds run forward along turnOrder; odd rounds reverse.
 */
export function buildSnakeDraftOrder(turnOrder, markersPerPlayer) {
  const seq = [];
  const rounds = Math.max(0, markersPerPlayer | 0);
  for (let r = 0; r < rounds; r++) {
    if (r % 2 === 0) {
      for (let i = 0; i < turnOrder.length; i++) seq.push(turnOrder[i]);
    } else {
      for (let i = turnOrder.length - 1; i >= 0; i--) seq.push(turnOrder[i]);
    }
  }
  return seq;
}

function isRemainingConnected(coords, neighborMap, blockedSet) {
  const totalOpen = coords.length - blockedSet.size;
  if (totalOpen <= 1) return true;
  let start = null;
  for (let i = 0; i < coords.length; i++) {
    if (!blockedSet.has(coords[i].key)) {
      start = coords[i].key;
      break;
    }
  }
  if (!start) return true;
  const visited = new Set([start]);
  const queue = [start];
  let qh = 0;
  while (qh < queue.length) {
    const u = queue[qh++];
    const ns = neighborMap.get(u);
    for (let i = 0; i < ns.length; i++) {
      const v = ns[i];
      if (!blockedSet.has(v) && !visited.has(v)) {
        visited.add(v);
        queue.push(v);
      }
    }
  }
  return visited.size === totalOpen;
}

/**
 * Generates mutually non-adjacent connected clusters of unclaimable hex keys
 * matching areaSizes (default: [3, 2, 1] = 6 blocked tiles) while ensuring
 * all remaining claimable cells form a single connected region.
 */
export function generateBlockedKeys(
  coords,
  neighborMap,
  areaSizes = DEFAULT_BLOCKED_AREAS,
  rng = Math.random
) {
  if (!Array.isArray(areaSizes) || areaSizes.length === 0) return [];
  const allKeys = coords.map((c) => c.key);
  let fallback = null;

  for (let attempt = 0; attempt < 200; attempt++) {
    const blocked = new Set();
    const forbidden = new Set();
    let ok = true;

    for (let s = 0; s < areaSizes.length; s++) {
      const targetSize = areaSizes[s];
      if (targetSize <= 0) continue;

      const candidates = [];
      for (let i = 0; i < allKeys.length; i++) {
        if (!forbidden.has(allKeys[i])) candidates.push(allKeys[i]);
      }
      if (candidates.length === 0) {
        ok = false;
        break;
      }

      const seed = candidates[Math.floor(rng() * candidates.length)];
      const cluster = [seed];
      const clusterSet = new Set([seed]);

      while (cluster.length < targetSize) {
        const frontier = [];
        const seen = new Set();
        for (let i = 0; i < cluster.length; i++) {
          const ns = neighborMap.get(cluster[i]);
          for (let j = 0; j < ns.length; j++) {
            const v = ns[j];
            if (!clusterSet.has(v) && !forbidden.has(v) && !seen.has(v)) {
              seen.add(v);
              frontier.push(v);
            }
          }
        }
        if (frontier.length === 0) {
          ok = false;
          break;
        }
        const pick = frontier[Math.floor(rng() * frontier.length)];
        cluster.push(pick);
        clusterSet.add(pick);
      }

      if (!ok) break;

      for (let i = 0; i < cluster.length; i++) {
        const k = cluster[i];
        blocked.add(k);
        forbidden.add(k);
        const ns = neighborMap.get(k);
        for (let j = 0; j < ns.length; j++) {
          forbidden.add(ns[j]);
        }
      }
    }

    if (!ok) continue;
    if (!fallback) fallback = Array.from(blocked);
    if (isRemainingConnected(coords, neighborMap, blocked)) {
      return Array.from(blocked);
    }
  }

  return fallback || [];
}

function isValidTurnOrder(turnOrder, numPlayers) {
  if (!Array.isArray(turnOrder) || turnOrder.length !== numPlayers) return false;
  const seen = new Set();
  for (const p of turnOrder) {
    if (!Number.isInteger(p) || p < 1 || p > numPlayers || seen.has(p)) return false;
    seen.add(p);
  }
  return seen.size === numPlayers;
}

function resolveTurnOrder(numPlayers, turnOrder, randomizeOrder, rng) {
  if (isValidTurnOrder(turnOrder, numPlayers)) {
    return turnOrder.slice();
  }
  if (randomizeOrder) {
    return shuffleTurnOrder(numPlayers, rng);
  }
  const order = [];
  for (let p = 1; p <= numPlayers; p++) {
    order.push(p);
  }
  return order;
}

/**
 * Create a new HexClash game state.
 */
export function createGame({
  preset = 'standard',
  mode = 'ai-tactical',
  numPlayers,
  turnOrder = null,
  randomizeOrder = false,
  blockedKeys = null,
  blockedAreaSizes = DEFAULT_BLOCKED_AREAS,
  rng = Math.random,
} = {}) {
  const config = PRESETS[preset] || PRESETS.standard;
  const playerCount = numPlayers ?? (typeof mode === 'string' && mode.startsWith('ai-3p') ? 3 : 2);
  const resolvedOrder = resolveTurnOrder(playerCount, turnOrder, randomizeOrder, rng);
  const draftOrder = buildSnakeDraftOrder(resolvedOrder, config.markersPerPlayer);
  const coords = generateBoard(config.radius);
  const coordMap = new Map();
  const validKeys = new Set();
  const cells = new Map();

  for (const c of coords) {
    validKeys.add(c.key);
    coordMap.set(c.key, c);
    cells.set(c.key, null);
  }

  const neighborMap = new Map();
  for (const c of coords) {
    neighborMap.set(c.key, getNeighbors(c.q, c.r, validKeys));
  }

  const resolvedBlocked = Array.isArray(blockedKeys)
    ? blockedKeys.filter((k) => validKeys.has(k))
    : generateBlockedKeys(coords, neighborMap, blockedAreaSizes, rng);
  const blockedKeysSet = new Set();
  for (const k of resolvedBlocked) {
    blockedKeysSet.add(k);
    cells.set(k, BLOCKED_CELL);
  }
  const claimableCells = coords.length - blockedKeysSet.size;

  return {
    preset: config.id,
    radius: config.radius,
    markersPerPlayer: config.markersPerPlayer,
    numPlayers: playerCount,
    mode,
    coords,
    coordMap,
    validKeys,
    neighborMap,
    cells,
    seedKeys: new Set(),
    blockedKeys: blockedKeysSet,
    blockedCount: blockedKeysSet.size,
    claimableCells,
    phase: 'prep', // 'prep' | 'fighting' | 'finished'
    turnOrder: resolvedOrder,
    draftOrder,
    draftIndex: 0,
    startingPlayer: draftOrder[0] ?? resolvedOrder[0],
    currentPlayer: draftOrder[0] ?? resolvedOrder[0],
    markersPlaced: createPlayerMap(playerCount, 0),
    scores: createPlayerMap(playerCount, 0),
    stats: {
      clashes: 0,
      wins: createPlayerMap(playerCount, 0),
      tieWins: createPlayerMap(playerCount, 0),
      selfMoves: 0,
      expansions: 0,
      merges: 0,
    },
    tick: 0,
    round: 0,
    activationQueue: [],
    winner: null, // null | 1 | 2 | 3 | 0 (draw)
    winReason: null, // null | 'filled'
    totalCells: coords.length,
    filledCells: 0,
  };
}

/**
 * Returns all empty hex keys during the prep phase (no adjacency restriction).
 */
export function getLegalPlacements(state) {
  if (state.phase !== 'prep') return [];
  const legal = [];
  for (const [key, owner] of state.cells.entries()) {
    if (owner === null) legal.push(key);
  }
  return legal;
}

/**
 * Returns true if key is an empty valid hex in the current prep state.
 */
export function isLegalPlacement(state, key) {
  if (state.phase !== 'prep') return false;
  if (!state.validKeys.has(key)) return false;
  return state.cells.get(key) === null;
}

/**
 * Places a marker for state.currentPlayer during the prep phase.
 * Returns { ok, reason?, player?, key?, transitionedToFight?, earlyTransition? }.
 */
export function placeMarker(state, key) {
  if (state.phase !== 'prep') {
    return { ok: false, reason: 'Not in prep phase' };
  }
  if (!state.validKeys.has(key)) {
    return { ok: false, reason: 'Invalid hex' };
  }
  if (state.cells.get(key) === BLOCKED_CELL) {
    return { ok: false, reason: 'Hex is unclaimable' };
  }
  if (state.cells.get(key) !== null) {
    return { ok: false, reason: 'Hex already occupied' };
  }

  const player = state.currentPlayer;
  state.cells.set(key, player);
  state.seedKeys.add(key);
  state.markersPlaced[player] += 1;
  state.filledCells += 1;
  state.draftIndex = (state.draftIndex || 0) + 1;
  state.scores = computeScores(state);

  const claimable = state.claimableCells ?? state.totalCells;
  if (state.filledCells >= claimable) {
    finalizeGame(state, 'filled');
    return {
      ok: true,
      player,
      key,
      transitionedToFight: false,
      earlyTransition: false,
      finished: true,
    };
  }

  const n = state.numPlayers || 2;
  let allFull = true;
  for (let p = 1; p <= n; p++) {
    if (state.markersPlaced[p] < state.markersPerPlayer) {
      allFull = false;
      break;
    }
  }

  if (allFull || (Array.isArray(state.draftOrder) && state.draftIndex >= state.draftOrder.length)) {
    state.phase = 'fighting';
    return {
      ok: true,
      player,
      key,
      transitionedToFight: true,
      earlyTransition: false,
    };
  }

  if (Array.isArray(state.draftOrder) && state.draftIndex < state.draftOrder.length) {
    state.currentPlayer = state.draftOrder[state.draftIndex];
  } else {
    const order = Array.isArray(state.turnOrder) && state.turnOrder.length === n
      ? state.turnOrder
      : Array.from({ length: n }, (_, i) => i + 1);
    const currentIdx = order.indexOf(player);
    const baseIdx = currentIdx >= 0 ? currentIdx : 0;
    for (let offset = 1; offset <= n; offset++) {
      const candidate = order[(baseIdx + offset) % n];
      if (state.markersPlaced[candidate] < state.markersPerPlayer) {
        state.currentPlayer = candidate;
        break;
      }
    }
  }

  return {
    ok: true,
    player,
    key,
    transitionedToFight: false,
    earlyTransition: false,
  };
}

/**
 * Computes connected same-owner areas via BFS flood-fill.
 * Returns { cellToAreaId, areas, largestByPlayer, countByPlayer }.
 */
export function computeAreas(state) {
  const n = state.numPlayers || 2;
  const cellToAreaId = new Map();
  const areas = [];
  const largestByPlayer = createPlayerMap(n, 0);
  const countByPlayer = createPlayerMap(n, 0);

  for (const [startKey, owner] of state.cells.entries()) {
    if (owner === null || owner < 1 || cellToAreaId.has(startKey)) continue;

    const id = areas.length;
    const queue = [startKey];
    const cells = [];
    cellToAreaId.set(startKey, id);

    let sumQ = 0;
    let sumR = 0;

    while (queue.length > 0) {
      const curr = queue.shift();
      cells.push(curr);
      const coord = state.coordMap.get(curr) || parseKey(curr);
      sumQ += coord.q;
      sumR += coord.r;

      const neighbors = state.neighborMap.get(curr);
      for (let i = 0; i < neighbors.length; i++) {
        const nKey = neighbors[i];
        if (!cellToAreaId.has(nKey) && state.cells.get(nKey) === owner) {
          cellToAreaId.set(nKey, id);
          queue.push(nKey);
        }
      }
    }

    const size = cells.length;
    const avgQ = sumQ / size;
    const avgR = sumR / size;

    // Pick the cell closest to the centroid (in axial space) for badge placement.
    let labelKey = cells[0];
    let bestDistSq = Infinity;
    for (let i = 0; i < cells.length; i++) {
      const k = cells[i];
      const coord = state.coordMap.get(k) || parseKey(k);
      const dq = coord.q - avgQ;
      const dr = coord.r - avgR;
      const distSq = dq * dq + dr * dr + dq * dr;
      if (distSq < bestDistSq) {
        bestDistSq = distSq;
        labelKey = k;
      }
    }

    areas.push({ id, owner, cells, size, labelKey });
    if (size > largestByPlayer[owner]) {
      largestByPlayer[owner] = size;
    }
    countByPlayer[owner] += 1;
  }

  return { cellToAreaId, areas, largestByPlayer, countByPlayer };
}

/**
 * Counts owned hexes per player.
 */
export function countOwnedHexes(state) {
  const n = state.numPlayers || 2;
  const counts = createPlayerMap(n, 0);
  for (const owner of state.cells.values()) {
    if (owner !== null && owner >= 1 && owner <= n) counts[owner] += 1;
  }
  return counts;
}

export function computeScores(state, areasInfo = computeAreas(state)) {
  const n = state.numPlayers || 2;
  const counts = countOwnedHexes(state);
  const scores = createPlayerMap(n, 0);
  for (let p = 1; p <= n; p++) {
    scores[p] = (counts[p] || 0) + (areasInfo.largestByPlayer[p] || 0);
  }
  return scores;
}

function collectEmptyBorder(state, sourceCells) {
  const seen = new Set();
  const border = [];
  for (let i = 0; i < sourceCells.length; i++) {
    const neighbors = state.neighborMap.get(sourceCells[i]);
    for (let j = 0; j < neighbors.length; j++) {
      const nKey = neighbors[j];
      if (!seen.has(nKey) && state.cells.get(nKey) === null) {
        seen.add(nKey);
        border.push(nKey);
      }
    }
  }
  return border;
}

function collectLiveComponent(state, startKey, activePlayer) {
  if (state.cells.get(startKey) !== activePlayer) return [];
  const visited = new Set([startKey]);
  const queue = [startKey];
  while (queue.length > 0) {
    const curr = queue.shift();
    const neighbors = state.neighborMap.get(curr);
    for (let i = 0; i < neighbors.length; i++) {
      const nKey = neighbors[i];
      if (!visited.has(nKey) && state.cells.get(nKey) === activePlayer) {
        visited.add(nKey);
        queue.push(nKey);
      }
    }
  }
  return Array.from(visited);
}

/**
 * Executes one auto-expand activation tick using Largest-First Expansion-Only rules:
 * - At the start of each round, every connected area is snapshotted, ties shuffled
 *   uniformly with rng, and sorted descending by size so largest areas act first.
 * - Areas only expand into empty bordering tiles (unclaimable obstacles and enemy
 *   tiles are skipped). Areas with no empty bordering tiles are skipped cleanly.
 * - Scores track 1 pt per owned tile + 1 bonus pt per tile in your largest area (no other bonus).
 *   Match ends when all claimable tiles are filled (or no area can expand); highest score wins.
 */
export function stepTick(state, rng = Math.random) {
  if (state.phase !== 'fighting') {
    return null;
  }

  const claimable = state.claimableCells ?? state.totalCells;
  if (state.filledCells >= claimable) {
    finalizeGame(state, 'filled');
    return null;
  }

  let roundsStartedWithNoExpand = 0;
  while (state.phase === 'fighting') {
    if (state.activationQueue.length === 0) {
      if (state.filledCells >= claimable) {
        finalizeGame(state, 'filled');
        return null;
      }
      if (roundsStartedWithNoExpand >= 1) {
        // Every active area on the board was skipped with 0 empty neighbors.
        finalizeGame(state, 'filled');
        return null;
      }

      state.round += 1;
      const { areas } = computeAreas(state);
      if (areas.length === 0) {
        finalizeGame(state, 'filled');
        return null;
      }
      const queue = areas.map((a) => ({
        player: a.owner,
        cells: a.cells,
        size: a.size,
      }));
      // Fisher-Yates shuffle first so equal-size ties are completely unbiased
      for (let i = queue.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = queue[i];
        queue[i] = queue[j];
        queue[j] = tmp;
      }
      // Stable descending sort: largest areas act first each round
      queue.sort((a, b) => b.size - a.size);
      state.activationQueue = queue;
      roundsStartedWithNoExpand += 1;
    }

    const activation = state.activationQueue.shift();
    const activePlayer = activation.player;
    let sourceCells = activation.cells;
    let borderCells = collectEmptyBorder(state, sourceCells);

    // Same-round merge engulfment fallback: if earlier activations claimed all
    // empty neighbors of this snapshot, use the live connected component.
    if (borderCells.length === 0) {
      sourceCells = collectLiveComponent(state, activation.cells[0], activePlayer);
      borderCells = collectEmptyBorder(state, sourceCells);
      if (borderCells.length === 0) {
        continue;
      }
    }

    const toKey = borderCells[Math.floor(rng() * borderCells.length)];
    const sourceSet = new Set(sourceCells);
    const toNeighbors = state.neighborMap.get(toKey);
    const fromCandidates = [];
    for (let i = 0; i < toNeighbors.length; i++) {
      if (sourceSet.has(toNeighbors[i])) {
        fromCandidates.push(toNeighbors[i]);
      }
    }
    const fromKey = fromCandidates.length === 1
      ? fromCandidates[0]
      : fromCandidates[Math.floor(rng() * fromCandidates.length)];

    state.tick += 1;

    // Check if claiming this hex merges 2+ existing distinct friendly areas
    const preAreas = computeAreas(state);
    const adjacentFriendlyAreaIds = new Set();
    for (let i = 0; i < toNeighbors.length; i++) {
      const nKey = toNeighbors[i];
      if (state.cells.get(nKey) === activePlayer) {
        adjacentFriendlyAreaIds.add(preAreas.cellToAreaId.get(nKey));
      }
    }
    const merged = adjacentFriendlyAreaIds.size >= 2;
    const mergedCount = adjacentFriendlyAreaIds.size;

    state.cells.set(toKey, activePlayer);
    state.filledCells += 1;
    state.stats.expansions += 1;
    if (merged) {
      state.stats.merges += 1;
    }
    state.scores = computeScores(state);

    let finished = false;
    if (state.filledCells >= claimable) {
      finalizeGame(state, 'filled');
      finished = true;
    }

    return {
      type: 'expand',
      player: activePlayer,
      fromKey,
      toKey,
      merged,
      mergedCount,
      tick: state.tick,
      round: state.round,
      finished,
    };
  }

  return null;
}

function finalizeGame(state, reason = 'filled') {
  state.phase = 'finished';
  state.winReason = reason;
  const scores = computeScores(state);
  const n = state.numPlayers || 2;
  let maxScore = -Infinity;
  let winners = [];
  for (let p = 1; p <= n; p++) {
    const sc = scores[p] || 0;
    state.scores[p] = sc;
    if (sc > maxScore) {
      maxScore = sc;
      winners = [p];
    } else if (sc === maxScore) {
      winners.push(p);
    }
  }
  state.winner = winners.length === 1 ? winners[0] : 0; // Draw when tied for first
}

/**
 * Runs auto-expand until all claimable tiles fill (or safety cap is reached).
 */
export function runToCompletion(state, rng = Math.random, maxTicks = 50000) {
  let lastEvent = null;
  let steps = 0;
  while (state.phase === 'fighting' && steps < maxTicks) {
    lastEvent = stepTick(state, rng);
    steps += 1;
  }
  if (state.phase === 'fighting') {
    finalizeGame(state, 'filled');
  }
  return {
    winner: state.winner,
    winReason: state.winReason,
    scores: { ...state.scores },
    ticks: state.tick,
    rounds: state.round,
    stepsExecuted: steps,
    filledCells: state.filledCells,
    claimableCells: state.claimableCells ?? state.totalCells,
    blockedCount: state.blockedCount ?? 0,
    totalCells: state.totalCells,
    stats: {
      clashes: state.stats.clashes,
      wins: { ...state.stats.wins },
      tieWins: { ...state.stats.tieWins },
      selfMoves: state.stats.selfMoves,
      expansions: state.stats.expansions,
      merges: state.stats.merges,
    },
    lastEvent,
  };
}
