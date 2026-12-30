import { generateBoard, getNeighbors, parseKey } from './hex.js';

/**
 * Board size presets.
 */
export const PRESETS = Object.freeze({
  small: Object.freeze({ id: 'small', label: 'Small (37)', radius: 3, markersPerPlayer: 3, maxRounds: 30 }),
  standard: Object.freeze({ id: 'standard', label: 'Standard (61)', radius: 4, markersPerPlayer: 5, maxRounds: 40 }),
  large: Object.freeze({ id: 'large', label: 'Large (91)', radius: 5, markersPerPlayer: 7, maxRounds: 50 }),
});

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
  rng = Math.random,
} = {}) {
  const config = PRESETS[preset] || PRESETS.standard;
  const playerCount = numPlayers ?? (typeof mode === 'string' && mode.startsWith('ai-3p') ? 3 : 2);
  const resolvedOrder = resolveTurnOrder(playerCount, turnOrder, randomizeOrder, rng);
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

  return {
    preset: config.id,
    radius: config.radius,
    markersPerPlayer: config.markersPerPlayer,
    maxRounds: config.maxRounds,
    numPlayers: playerCount,
    mode,
    coords,
    coordMap,
    validKeys,
    neighborMap,
    cells,
    seedKeys: new Set(),
    shadedKeys: new Set(),
    phase: 'prep', // 'prep' | 'fighting' | 'finished'
    turnOrder: resolvedOrder,
    startingPlayer: resolvedOrder[0],
    currentPlayer: resolvedOrder[0],
    markersPlaced: createPlayerMap(playerCount, 0),
    scores: createPlayerMap(playerCount, 0),
    stats: {
      clashes: 0,
      destroys: 0,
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
    winReason: null, // null | 'filled' | 'elimination' | 'round_limit'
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
  if (state.cells.get(key) !== null) {
    return { ok: false, reason: 'Hex already occupied' };
  }

  const player = state.currentPlayer;
  state.cells.set(key, player);
  state.seedKeys.add(key);
  state.shadedKeys.delete(key);
  state.markersPlaced[player] += 1;
  state.scores[player] = (state.scores[player] || 0) + 1;
  state.filledCells += 1;

  if (state.filledCells >= state.totalCells) {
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

  if (allFull) {
    state.phase = 'fighting';
    return {
      ok: true,
      player,
      key,
      transitionedToFight: true,
      earlyTransition: false,
    };
  }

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
    if (owner === null || cellToAreaId.has(startKey)) continue;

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

function collectOuterBorder(state, sourceCells, activePlayer) {
  const seen = new Set();
  const border = [];
  for (let i = 0; i < sourceCells.length; i++) {
    const neighbors = state.neighborMap.get(sourceCells[i]);
    for (let j = 0; j < neighbors.length; j++) {
      const nKey = neighbors[j];
      if (!seen.has(nKey) && state.cells.get(nKey) !== activePlayer) {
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

function countAlivePlayers(state) {
  const n = state.numPlayers || 2;
  let alive = 0;
  for (let p = 1; p <= n; p++) {
    if ((state.scores[p] || 0) > 0) alive += 1;
  }
  return alive;
}

/**
 * Executes one auto-fight activation tick using Largest-First Per-Area Activation:
 * - At the start of each round, every connected area is snapshotted, ties shuffled
 *   uniformly with rng, and sorted descending by size so largest areas act first.
 * - Expanding into an empty tile claims it (unshaded) and increments owned tile count.
 * - Attacking an enemy tile shades it on 1st hit (persisting indefinitely across rounds),
 *   and destroys it back to empty/available on 2nd hit regardless of attacker or size.
 * - Attacks award no clash points; scores track owned tiles. Match ends immediately on
 *   elimination (<= 1 player with tiles) or when the board fills (most tiles wins, ties draw).
 */
export function stepTick(state, rng = Math.random) {
  if (state.phase !== 'fighting') {
    return null;
  }

  if (state.filledCells >= state.totalCells) {
    finalizeGame(state, 'filled');
    return null;
  }

  const maxRounds = state.maxRounds || 40;

  while (state.phase === 'fighting') {
    if (state.activationQueue.length === 0) {
      if (state.filledCells >= state.totalCells) {
        finalizeGame(state, 'filled');
        return null;
      }
      // Keep scores synced when entering a new round in case tests mutated state.cells directly
      const counts = countOwnedHexes(state);
      const n = state.numPlayers || 2;
      for (let p = 1; p <= n; p++) {
        state.scores[p] = counts[p] || 0;
      }
      if (countAlivePlayers(state) <= 1) {
        finalizeGame(state, 'elimination');
        return null;
      }
      if (state.round >= maxRounds) {
        finalizeGame(state, 'round_limit');
        return null;
      }

      // Do NOT clear state.shadedKeys — shading persists indefinitely until destroyed or recaptured.
      state.round += 1;
      const { areas } = computeAreas(state);
      if (areas.length === 0) {
        finalizeGame(state, 'elimination');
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
    }

    const activation = state.activationQueue.shift();
    const activePlayer = activation.player;
    let sourceCells = activation.cells.filter((k) => state.cells.get(k) === activePlayer);
    if (sourceCells.length === 0) {
      continue;
    }

    let borderCells = collectOuterBorder(state, sourceCells, activePlayer);

    // Same-round merge engulfment fallback: if earlier activations claimed all
    // non-friendly neighbors of this snapshot, use the live connected component.
    if (borderCells.length === 0) {
      sourceCells = collectLiveComponent(state, sourceCells[0], activePlayer);
      borderCells = collectOuterBorder(state, sourceCells, activePlayer);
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

    const targetOwner = state.cells.get(toKey);

    state.tick += 1;

    if (targetOwner === null) {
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
      state.shadedKeys.delete(toKey); // Freshly captured tiles start unshaded
      state.filledCells += 1;
      state.scores[activePlayer] = (state.scores[activePlayer] || 0) + 1;
      state.stats.expansions += 1;
      if (merged) {
        state.stats.merges += 1;
      }

      let finished = false;
      if (state.filledCells >= state.totalCells) {
        finalizeGame(state, 'filled');
        finished = true;
      } else if (state.activationQueue.length === 0 && state.round >= maxRounds) {
        finalizeGame(state, 'round_limit');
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

    // Attack enemy tile — any attacker, any size, no clash points
    state.stats.clashes += 1;

    if (!state.shadedKeys.has(toKey)) {
      state.shadedKeys.add(toKey);
      let finished = false;
      if (state.activationQueue.length === 0 && state.round >= maxRounds) {
        finalizeGame(state, 'round_limit');
        finished = true;
      }
      return {
        type: 'clash',
        outcome: 'shade',
        player: activePlayer,
        defender: targetOwner,
        fromKey,
        toKey,
        shaded: true,
        destroyed: false,
        attackerWins: false,
        pointWinner: null,
        isTieWin: false,
        tick: state.tick,
        round: state.round,
        finished,
      };
    }

    // Second attack on a shaded tile destroys it back to empty/available
    state.shadedKeys.delete(toKey);
    state.seedKeys.delete(toKey);
    state.cells.set(toKey, null);
    state.filledCells = Math.max(0, state.filledCells - 1);
    const liveCounts = countOwnedHexes(state);
    const numPlayers = state.numPlayers || 2;
    for (let p = 1; p <= numPlayers; p++) {
      state.scores[p] = liveCounts[p] || 0;
    }
    state.stats.destroys = (state.stats.destroys || 0) + 1;
    state.stats.wins[activePlayer] = (state.stats.wins[activePlayer] || 0) + 1;

    let finished = false;
    if (countAlivePlayers(state) <= 1) {
      finalizeGame(state, 'elimination');
      finished = true;
    } else if (state.activationQueue.length === 0 && state.round >= maxRounds) {
      finalizeGame(state, 'round_limit');
      finished = true;
    }

    return {
      type: 'clash',
      outcome: 'destroy',
      player: activePlayer,
      defender: targetOwner,
      fromKey,
      toKey,
      shaded: false,
      destroyed: true,
      attackerWins: true,
      pointWinner: activePlayer,
      isTieWin: false,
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
  const counts = countOwnedHexes(state);
  const n = state.numPlayers || 2;
  let maxScore = -Infinity;
  let winners = [];
  for (let p = 1; p <= n; p++) {
    const sc = counts[p] || 0;
    state.scores[p] = sc;
    if (sc > maxScore) {
      maxScore = sc;
      winners = [p];
    } else if (sc === maxScore) {
      winners.push(p);
    }
  }
  state.shadedKeys.clear();
  state.winner = winners.length === 1 ? winners[0] : 0; // Draw when tied for first
}

/**
 * Runs auto-fight until the board fills, only 1 player remains, or safety cap is reached.
 */
export function runToCompletion(state, rng = Math.random, maxTicks = 50000) {
  let lastEvent = null;
  let steps = 0;
  while (state.phase === 'fighting' && steps < maxTicks) {
    lastEvent = stepTick(state, rng);
    steps += 1;
  }
  if (state.phase === 'fighting') {
    finalizeGame(state, state.filledCells >= state.totalCells ? 'filled' : 'round_limit');
  }
  return {
    winner: state.winner,
    winReason: state.winReason,
    scores: { ...state.scores },
    ticks: state.tick,
    rounds: state.round,
    stepsExecuted: steps,
    filledCells: state.filledCells,
    totalCells: state.totalCells,
    stats: {
      clashes: state.stats.clashes,
      destroys: state.stats.destroys || 0,
      wins: { ...state.stats.wins },
      tieWins: { ...state.stats.tieWins },
      selfMoves: state.stats.selfMoves,
      expansions: state.stats.expansions,
      merges: state.stats.merges,
    },
    lastEvent,
  };
}
