import { generateBoard, getNeighbors, parseKey } from './hex.js';

/**
 * Board size presets.
 */
export const PRESETS = Object.freeze({
  small: Object.freeze({ id: 'small', label: 'Small (37)', radius: 3, markersPerPlayer: 3 }),
  standard: Object.freeze({ id: 'standard', label: 'Standard (61)', radius: 4, markersPerPlayer: 5 }),
  large: Object.freeze({ id: 'large', label: 'Large (91)', radius: 5, markersPerPlayer: 7 }),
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
    numPlayers: playerCount,
    mode,
    coords,
    coordMap,
    validKeys,
    neighborMap,
    cells,
    seedKeys: new Set(),
    phase: 'prep', // 'prep' | 'fighting' | 'finished'
    turnOrder: resolvedOrder,
    startingPlayer: resolvedOrder[0],
    currentPlayer: resolvedOrder[0],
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
  state.markersPlaced[player] += 1;
  state.filledCells += 1;

  if (state.filledCells >= state.totalCells) {
    finalizeGame(state);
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

/**
 * Executes one auto-fight activation tick using Per-Area Activation.
 * At the start of each round, every separate connected area on the board is
 * snapshotted and queued once in a randomly shuffled order. Each activation
 * targets a uniformly random cell on the area's outer border (empty or enemy).
 */
export function stepTick(state, rng = Math.random) {
  if (state.phase !== 'fighting') {
    return null;
  }

  if (state.filledCells >= state.totalCells) {
    finalizeGame(state);
    return null;
  }

  if (state.activationQueue.length === 0) {
    state.round += 1;
    const { areas } = computeAreas(state);
    for (let i = 0; i < areas.length; i++) {
      state.activationQueue.push({
        player: areas[i].owner,
        cells: areas[i].cells,
      });
    }
    // Fisher-Yates shuffle so activation order is completely unbiased
    for (let i = state.activationQueue.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = state.activationQueue[i];
      state.activationQueue[i] = state.activationQueue[j];
      state.activationQueue[j] = tmp;
    }
  }

  if (state.activationQueue.length === 0) {
    return null;
  }

  const activation = state.activationQueue.shift();
  const activePlayer = activation.player;
  let sourceCells = activation.cells;
  let borderCells = collectOuterBorder(state, sourceCells, activePlayer);

  // Same-round merge engulfment fallback: if earlier activations claimed all
  // non-friendly neighbors of this snapshot, use the live connected component.
  if (borderCells.length === 0) {
    sourceCells = collectLiveComponent(state, activation.cells[0], activePlayer);
    borderCells = collectOuterBorder(state, sourceCells, activePlayer);
    if (borderCells.length === 0) {
      return null;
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
    state.filledCells += 1;
    state.stats.expansions += 1;
    if (merged) {
      state.stats.merges += 1;
    }

    let finished = false;
    if (state.filledCells >= state.totalCells) {
      finalizeGame(state);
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

  // Clash with opponent area — no tile flipping; only successful attacks score +1 (ties favor attacker)
  const { cellToAreaId, areas } = computeAreas(state);
  const attackerArea = areas[cellToAreaId.get(fromKey)];
  const defenderArea = areas[cellToAreaId.get(toKey)];
  const attackerSize = attackerArea.size;
  const defenderSize = defenderArea.size;

  const attackerWins = attackerSize >= defenderSize;
  const isTieWin = attackerSize === defenderSize;
  const pointWinner = attackerWins ? activePlayer : null;

  state.stats.clashes += 1;
  if (attackerWins) {
    state.scores[activePlayer] += 1;
    state.stats.wins[activePlayer] += 1;
    if (isTieWin) {
      state.stats.tieWins[activePlayer] += 1;
    }
  }

  return {
    type: 'clash',
    player: activePlayer,
    fromKey,
    toKey,
    attackerSize,
    defenderSize,
    attackerWins,
    pointWinner,
    isTieWin,
    attackerAreaCells: attackerArea.cells,
    defenderAreaCells: defenderArea.cells,
    tick: state.tick,
    round: state.round,
    finished: false,
  };
}

function finalizeGame(state) {
  state.phase = 'finished';
  const n = state.numPlayers || 2;
  let maxScore = -Infinity;
  let winners = [];
  for (let p = 1; p <= n; p++) {
    const sc = state.scores[p];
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
 * Runs auto-fight until the entire board is full (with a safety tick cap).
 */
export function runToCompletion(state, rng = Math.random, maxTicks = 50000) {
  let lastEvent = null;
  let steps = 0;
  while (state.phase === 'fighting' && steps < maxTicks) {
    lastEvent = stepTick(state, rng);
    steps += 1;
  }
  if (state.phase === 'fighting' && state.filledCells >= state.totalCells) {
    finalizeGame(state);
  }
  return {
    winner: state.winner,
    scores: { ...state.scores },
    ticks: state.tick,
    rounds: state.round,
    stepsExecuted: steps,
    filledCells: state.filledCells,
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
