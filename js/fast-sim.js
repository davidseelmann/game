import { generateBoard, getNeighbors, hexDistance } from './hex.js';

const boardCache = new Map();

/**
 * Returns a cached flat-array representation of the hex board for a given radius.
 */
export function getFastBoard(radius) {
  let cached = boardCache.get(radius);
  if (cached) return cached;

  const coords = generateBoard(radius);
  const n = coords.length;
  const keyToIdx = new Map();
  const idxToKey = new Array(n);

  for (let i = 0; i < n; i++) {
    keyToIdx.set(coords[i].key, i);
    idxToKey[i] = coords[i].key;
  }

  const validKeys = new Set(keyToIdx.keys());
  const adj = new Array(n);
  const deg = new Uint8Array(n);
  const distFromCenter = new Uint8Array(n);
  const center = { q: 0, r: 0 };

  for (let i = 0; i < n; i++) {
    const ns = getNeighbors(coords[i].q, coords[i].r, validKeys).map((k) => keyToIdx.get(k));
    adj[i] = Uint8Array.from(ns);
    deg[i] = ns.length;
    distFromCenter[i] = hexDistance(coords[i], center);
  }

  const distMatrix = new Uint8Array(n * n);
  for (let i = 0; i < n; i++) {
    const row = i * n;
    for (let j = 0; j < n; j++) {
      distMatrix[row + j] = hexDistance(coords[i], coords[j]);
    }
  }

  cached = {
    radius,
    n,
    coords,
    keyToIdx,
    idxToKey,
    adj,
    deg,
    distFromCenter,
    distMatrix,
  };
  boardCache.set(radius, cached);
  return cached;
}

export const FAST_BLOCKED = 4;

/**
 * Writes mutually non-adjacent connected obstacle clusters (default [3, 2, 1])
 * as FAST_BLOCKED into `owner` while keeping all open cells connected.
 */
export function placeRandomBlockedOnOwner(board, owner, areaSizes = [3, 2, 1], rng = Math.random) {
  const n = board.n;
  const adj = board.adj;
  const forbidden = new Uint8Array(n);
  const visited = new Uint8Array(n);
  const queue = new Int16Array(n);
  const cluster = new Int16Array(n);
  const inCluster = new Uint8Array(n);
  const frontier = new Int16Array(n);
  const fSeen = new Uint8Array(n);
  const candidates = new Int16Array(n);
  const tempBlocked = new Uint8Array(n);
  let fallback = null;

  for (let attempt = 0; attempt < 200; attempt++) {
    forbidden.fill(0);
    tempBlocked.fill(0);
    let ok = true;
    let totalBlocked = 0;

    for (let s = 0; s < areaSizes.length; s++) {
      const target = areaSizes[s];
      if (target <= 0) continue;

      let cLen = 0;
      for (let i = 0; i < n; i++) {
        if (forbidden[i] === 0 && owner[i] === 0) candidates[cLen++] = i;
      }
      if (cLen === 0) {
        ok = false;
        break;
      }

      const seed = candidates[Math.floor(rng() * cLen)];
      inCluster.fill(0);
      let clLen = 0;
      cluster[clLen++] = seed;
      inCluster[seed] = 1;

      while (clLen < target) {
        fSeen.fill(0);
        let fLen = 0;
        for (let i = 0; i < clLen; i++) {
          const ns = adj[cluster[i]];
          for (let j = 0; j < ns.length; j++) {
            const v = ns[j];
            if (inCluster[v] === 0 && forbidden[v] === 0 && owner[v] === 0 && fSeen[v] === 0) {
              fSeen[v] = 1;
              frontier[fLen++] = v;
            }
          }
        }
        if (fLen === 0) {
          ok = false;
          break;
        }
        const pick = frontier[Math.floor(rng() * fLen)];
        cluster[clLen++] = pick;
        inCluster[pick] = 1;
      }

      if (!ok) break;
      for (let i = 0; i < clLen; i++) {
        const u = cluster[i];
        tempBlocked[u] = 1;
        totalBlocked++;
        forbidden[u] = 1;
        const ns = adj[u];
        for (let j = 0; j < ns.length; j++) forbidden[ns[j]] = 1;
      }
    }

    if (!ok) continue;
    if (!fallback) fallback = tempBlocked.slice();

    // Check remaining open cells are 1 connected component
    const totalOpen = n - totalBlocked;
    let start = -1;
    for (let i = 0; i < n; i++) {
      if (tempBlocked[i] === 0) {
        start = i;
        break;
      }
    }
    if (start === -1 || totalOpen <= 1) {
      for (let i = 0; i < n; i++) if (tempBlocked[i]) owner[i] = FAST_BLOCKED;
      return;
    }
    visited.fill(0);
    let qh = 0;
    let qt = 0;
    visited[start] = 1;
    queue[qt++] = start;
    while (qh < qt) {
      const u = queue[qh++];
      const ns = adj[u];
      for (let j = 0; j < ns.length; j++) {
        const v = ns[j];
        if (tempBlocked[v] === 0 && visited[v] === 0) {
          visited[v] = 1;
          queue[qt++] = v;
        }
      }
    }
    if (qt === totalOpen) {
      for (let i = 0; i < n; i++) if (tempBlocked[i]) owner[i] = FAST_BLOCKED;
      return;
    }
  }

  if (fallback) {
    for (let i = 0; i < n; i++) if (fallback[i]) owner[i] = FAST_BLOCKED;
  }
}

/**
 * Converts a HexClash engine state's cells Map to a flat Uint8Array owner buffer.
 */
export function stateToOwnerArray(state, board = getFastBoard(state.radius)) {
  const owner = new Uint8Array(board.n);
  for (let i = 0; i < board.n; i++) {
    const val = state.cells.get(board.idxToKey[i]);
    if (val === -1) owner[i] = FAST_BLOCKED;
    else if (val >= 1 && val <= 3) owner[i] = val;
  }
  return owner;
}

/**
 * Allocates reusable typed arrays for zero-GC fastAutoFight rollouts.
 */
export function createSimScratch(n) {
  return {
    owner: new Uint8Array(n),
    members: new Uint8Array(n),
    compStart: new Int16Array(n),
    compLen: new Int16Array(n),
    compOwner: new Uint8Array(n),
    compOrder: new Int16Array(n),
    border: new Uint8Array(n),
    borderStamp: new Int32Array(n),
    bfsQueue: new Int16Array(n),
    bfsStamp: new Int32Array(n),
    stamp: 0,
  };
}

/**
 * Rule-faithful, allocation-free Largest-First Expansion-Only simulator.
 * - Each round, all connected areas are discovered via BFS, shuffled with Fisher-Yates,
 *   and stable-sorted descending by size so largest areas act first.
 * - Areas only expand into empty bordering tiles (no attacking, shading, or destruction).
 *   Areas with no empty bordering tiles are skipped cleanly.
 * - When the board fills (or no area can expand), each player scores 1 pt per owned tile
 *   plus 1 pt per connected area. Highest score wins (ties draw).
 * Returns scores array indexed by player id.
 */
export function fastAutoFightMulti(
  board,
  initialOwner,
  numPlayers,
  seed,
  scratch = createSimScratch(board.n)
) {
  const n = board.n;
  const adj = board.adj;
  const {
    owner,
    members,
    compStart,
    compLen,
    compOwner,
    compOrder,
    border,
    borderStamp,
    bfsQueue,
    bfsStamp,
  } = scratch;

  owner.set(initialOwner);

  let filled = 0;
  for (let i = 0; i < n; i++) {
    if (owner[i] !== 0) filled++;
  }

  let s = (seed | 0) || 0x9e3779b9;
  const nextRand = () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return s >>> 0;
  };

  const maxRounds = n + 20;
  for (let round = 0; filled < n && round < maxRounds; round++) {
    if (scratch.stamp >= 0x7ffffff0) {
      borderStamp.fill(0);
      bfsStamp.fill(0);
      scratch.stamp = 0;
    }

    // Discover connected components via O(N) BFS snapshot
    const visStamp = ++scratch.stamp;
    let numComps = 0;
    let pos = 0;
    for (let i = 0; i < n; i++) {
      const p = owner[i];
      if (p === 0 || p === FAST_BLOCKED || bfsStamp[i] === visStamp) continue;
      const c = numComps++;
      const start = pos;
      let qh = 0;
      let qt = 0;
      bfsStamp[i] = visStamp;
      bfsQueue[qt++] = i;
      while (qh < qt) {
        const u = bfsQueue[qh++];
        members[pos++] = u;
        const ns = adj[u];
        for (let j = 0; j < ns.length; j++) {
          const v = ns[j];
          if (owner[v] === p && bfsStamp[v] !== visStamp) {
            bfsStamp[v] = visStamp;
            bfsQueue[qt++] = v;
          }
        }
      }
      compStart[c] = start;
      compLen[c] = pos - start;
      compOwner[c] = p;
      compOrder[c] = c;
    }

    if (numComps === 0) break;

    // Fisher-Yates shuffle so equal-size ties are unbiased
    for (let k = numComps - 1; k > 0; k--) {
      const j = nextRand() % (k + 1);
      const tmp = compOrder[k];
      compOrder[k] = compOrder[j];
      compOrder[j] = tmp;
    }

    // Stable insertion sort descending by area size (largest acts first)
    for (let i = 1; i < numComps; i++) {
      const key = compOrder[i];
      const keyLen = compLen[key];
      let j = i - 1;
      while (j >= 0 && compLen[compOrder[j]] < keyLen) {
        compOrder[j + 1] = compOrder[j];
        j--;
      }
      compOrder[j + 1] = key;
    }

    let expanded = false;
    for (let k = 0; k < numComps && filled < n; k++) {
      if (scratch.stamp >= 0x7ffffff0) {
        borderStamp.fill(0);
        bfsStamp.fill(0);
        scratch.stamp = 0;
      }

      const c = compOrder[k];
      const start = compStart[c];
      const len = compLen[c];
      const p = compOwner[c];

      const bStamp = ++scratch.stamp;
      let borderLen = 0;

      for (let m = start; m < start + len; m++) {
        const u = members[m];
        const ns = adj[u];
        for (let j = 0; j < ns.length; j++) {
          const v = ns[j];
          if (borderStamp[v] !== bStamp && owner[v] === 0) {
            borderStamp[v] = bStamp;
            border[borderLen++] = v;
          }
        }
      }

      // Same-round merge engulfment fallback: BFS live connected component for empty neighbors
      if (borderLen === 0) {
        const seedCell = members[start];
        const qStamp = ++scratch.stamp;
        const bStamp2 = ++scratch.stamp;
        let qh = 0;
        let qt = 0;
        bfsStamp[seedCell] = qStamp;
        bfsQueue[qt++] = seedCell;
        while (qh < qt) {
          const u = bfsQueue[qh++];
          const ns = adj[u];
          for (let j = 0; j < ns.length; j++) {
            const v = ns[j];
            if (owner[v] === p) {
              if (bfsStamp[v] !== qStamp) {
                bfsStamp[v] = qStamp;
                bfsQueue[qt++] = v;
              }
            } else if (owner[v] === 0 && borderStamp[v] !== bStamp2) {
              borderStamp[v] = bStamp2;
              border[borderLen++] = v;
            }
          }
        }
        if (borderLen === 0) continue;
      }

      const to = border[nextRand() % borderLen];
      owner[to] = p;
      filled++;
      expanded = true;
    }

    if (!expanded) break;
  }

  // Final score: 1 pt per owned tile + 1 bonus pt per tile in largest area (no other bonus)
  const scores = new Int32Array(numPlayers + 1);
  const maxArea = new Int32Array(numPlayers + 1);
  if (scratch.stamp >= 0x7ffffff0) {
    borderStamp.fill(0);
    bfsStamp.fill(0);
    scratch.stamp = 0;
  }
  const scoreStamp = ++scratch.stamp;
  for (let i = 0; i < n; i++) {
    const p = owner[i];
    if (p === 0 || p > numPlayers || bfsStamp[i] === scoreStamp) continue;
    let qh = 0;
    let qt = 0;
    bfsStamp[i] = scoreStamp;
    bfsQueue[qt++] = i;
    while (qh < qt) {
      const u = bfsQueue[qh++];
      scores[p]++; // +1 pt for each tile
      const ns = adj[u];
      for (let j = 0; j < ns.length; j++) {
        const v = ns[j];
        if (owner[v] === p && bfsStamp[v] !== scoreStamp) {
          bfsStamp[v] = scoreStamp;
          bfsQueue[qt++] = v;
        }
      }
    }
    if (qt > maxArea[p]) maxArea[p] = qt;
  }
  for (let p = 1; p <= numPlayers; p++) {
    scores[p] += maxArea[p];
  }

  return scores;
}

export function fastAutoFight(
  board,
  initialOwner,
  seed,
  scratch = createSimScratch(board.n)
) {
  const scores = fastAutoFightMulti(board, initialOwner, 2, seed, scratch);
  return scores[1] - scores[2];
}

/**
 * 22 zero-allocation board-state features evaluated from perspective of `me`.
 */
export const BOARD_FEATURE_NAMES = Object.freeze([
  'expandRateDiff',
  'uniqueFrontier1Diff',
  'uniqueFrontier2Diff',
  'voronoiCellsDiff',
  'voronoiMaxCompDiff',
  'largestAreaDiff',
  'numAreasDiff',
  'internalEdgesDiff',
  'trappedStonesDiff',
  'trappedAreasDiff',
  'lowLibAreasDiff',
  'netClashProb',
  'winningBordersDiff',
  'tiedBorders',
  'centralityDiff',
  'avgDegDiff',
  'spreadDiff',
  'dist2PairsDiff',
  'dist1PairsDiff',
  'minDistToOppDiff',
  'edgeStonesDiff',
  'stoneCountDiff',
]);

export const NUM_BOARD_FEATURES = BOARD_FEATURE_NAMES.length;

/**
 * Allocates reusable scratch arrays for zero-GC board feature extraction.
 */
export function createFeatScratch(n) {
  return {
    compId: new Int16Array(n),
    compSize: new Int16Array(n),
    compMembers: new Uint8Array(n),
    compStart: new Int16Array(n),
    compOwner: new Uint8Array(n),
    queue: new Int16Array(n),
    libStamp: new Int32Array(n),
    stamp: 0,
    seenF1: new Int32Array(n),
    seenF2: new Int32Array(n),
    seenO1: new Int32Array(n),
    seenO2: new Int32Array(n),
    fStamp: 0,
    minDistMe: new Uint8Array(n),
    minDistOpp: new Uint8Array(n),
    vorOwner: new Uint8Array(n),
    vorVis: new Int32Array(n),
    vStamp: 0,
    myStones: new Uint8Array(n),
    oppStones: new Uint8Array(n),
  };
}

/**
 * Zero-allocation 22-feature board state extractor from perspective of `me`.
 * Writes results directly into `outBuf` (length >= 22).
 */
export function extractBoardFeatures(board, owner, me, outBuf, scratch) {
  const n = board.n;
  const adj = board.adj;
  const deg = board.deg;
  const distFromCenter = board.distFromCenter;
  const distMatrix = board.distMatrix;
  const radius = board.radius;
  const opp = 3 - me;

  const {
    compId,
    compSize,
    compMembers,
    compStart,
    compOwner,
    queue,
    libStamp,
    seenF1,
    seenF2,
    seenO1,
    seenO2,
    minDistMe,
    minDistOpp,
    vorOwner,
    vorVis,
    myStones,
    oppStones,
  } = scratch;

  compId.fill(-1);
  minDistMe.fill(99);
  minDistOpp.fill(99);

  scratch.fStamp = (scratch.fStamp + 1) | 0;
  const fStamp = scratch.fStamp;

  let myCount = 0;
  let oppCount = 0;
  let myExpandSum = 0;
  let oppExpandSum = 0;
  let myUniqueF1 = 0;
  let oppUniqueF1 = 0;
  let myUniqueF2 = 0;
  let oppUniqueF2 = 0;
  let myInternalEdges = 0;
  let oppInternalEdges = 0;
  let myTrappedStones = 0;
  let oppTrappedStones = 0;
  let myMaxArea = 0;
  let oppMaxArea = 0;
  let myNumAreas = 0;
  let oppNumAreas = 0;
  let myTrappedAreas = 0;
  let oppTrappedAreas = 0;
  let myLowLibAreas = 0;
  let oppLowLibAreas = 0;
  let myDistCenterSum = 0;
  let oppDistCenterSum = 0;
  let myDegSum = 0;
  let oppDegSum = 0;
  let myEdgeStones = 0;
  let oppEdgeStones = 0;

  let numComps = 0;
  let memberPos = 0;

  // Pass 1: single-cell stats, connected components, liberties, and distance-1 frontier
  for (let i = 0; i < n; i++) {
    const o = owner[i];
    if (o === 0 || o === FAST_BLOCKED) continue;

    const dCenter = distFromCenter[i];
    const d = deg[i];
    const ns = adj[i];
    let empties = 0;

    if (o === me) {
      myStones[myCount++] = i;
      myDistCenterSum += dCenter;
      myDegSum += d;
      if (dCenter === radius) myEdgeStones++;

      for (let j = 0; j < d; j++) {
        const v = ns[j];
        const vo = owner[v];
        if (vo === 0) {
          empties++;
          if (seenF1[v] !== fStamp) {
            seenF1[v] = fStamp;
            myUniqueF1++;
          }
          const vns = adj[v];
          for (let k = 0; k < vns.length; k++) {
            const w = vns[k];
            if (owner[w] === 0 && seenF2[w] !== fStamp) {
              seenF2[w] = fStamp;
              myUniqueF2++;
            }
          }
        } else if (vo === me) {
          myInternalEdges++;
        }
      }
      myExpandSum += empties / d;
      if (empties === 0) myTrappedStones++;
    } else {
      oppStones[oppCount++] = i;
      oppDistCenterSum += dCenter;
      oppDegSum += d;
      if (dCenter === radius) oppEdgeStones++;

      for (let j = 0; j < d; j++) {
        const v = ns[j];
        const vo = owner[v];
        if (vo === 0) {
          empties++;
          if (seenO1[v] !== fStamp) {
            seenO1[v] = fStamp;
            oppUniqueF1++;
          }
          const vns = adj[v];
          for (let k = 0; k < vns.length; k++) {
            const w = vns[k];
            if (owner[w] === 0 && seenO2[w] !== fStamp) {
              seenO2[w] = fStamp;
              oppUniqueF2++;
            }
          }
        } else if (vo === opp) {
          oppInternalEdges++;
        }
      }
      oppExpandSum += empties / d;
      if (empties === 0) oppTrappedStones++;
    }

    // BFS connected component & liberties
    if (compId[i] !== -1) continue;
    if (scratch.stamp >= 0x7ffffff0) {
      libStamp.fill(0);
      scratch.stamp = 0;
    }
    const id = numComps++;
    compId[i] = id;
    compOwner[id] = o;
    compStart[id] = memberPos;
    let qh = 0;
    let qt = 0;
    queue[qt++] = i;
    scratch.stamp = (scratch.stamp + 1) | 0;
    const lStamp = scratch.stamp;
    let libs = 0;

    while (qh < qt) {
      const u = queue[qh++];
      compMembers[memberPos++] = u;
      const uns = adj[u];
      for (let j = 0; j < uns.length; j++) {
        const v = uns[j];
        const vo = owner[v];
        if (vo === 0) {
          if (libStamp[v] !== lStamp) {
            libStamp[v] = lStamp;
            libs++;
          }
        } else if (vo === o && compId[v] === -1) {
          compId[v] = id;
          queue[qt++] = v;
        }
      }
    }

    compSize[id] = qt;
    if (o === me) {
      myNumAreas++;
      if (qt > myMaxArea) myMaxArea = qt;
      if (libs === 0) myTrappedAreas++;
      else if (libs <= 2) myLowLibAreas++;
    } else {
      oppNumAreas++;
      if (qt > oppMaxArea) oppMaxArea = qt;
      if (libs === 0) oppTrappedAreas++;
      else if (libs <= 2) oppLowLibAreas++;
    }
  }

  // Pass 2: Pairwise distances, spread, dist1/dist2 pairs, and Voronoi distances
  let myPairSum = 0;
  let myPairs = 0;
  let myDist1Pairs = 0;
  let myDist2Pairs = 0;

  for (let a = 0; a < myCount; a++) {
    const s = myStones[a];
    const row = s * n;
    for (let t = 0; t < n; t++) {
      const d = distMatrix[row + t];
      if (d < minDistMe[t]) minDistMe[t] = d;
    }
    for (let b = a + 1; b < myCount; b++) {
      const d = distMatrix[row + myStones[b]];
      myPairSum += d;
      myPairs++;
      if (d === 1) myDist1Pairs++;
      else if (d === 2) myDist2Pairs++;
    }
  }

  let oppPairSum = 0;
  let oppPairs = 0;
  let oppDist1Pairs = 0;
  let oppDist2Pairs = 0;

  for (let a = 0; a < oppCount; a++) {
    const s = oppStones[a];
    const row = s * n;
    for (let t = 0; t < n; t++) {
      const d = distMatrix[row + t];
      if (d < minDistOpp[t]) minDistOpp[t] = d;
    }
    for (let b = a + 1; b < oppCount; b++) {
      const d = distMatrix[row + oppStones[b]];
      oppPairSum += d;
      oppPairs++;
      if (d === 1) oppDist1Pairs++;
      else if (d === 2) oppDist2Pairs++;
    }
  }

  // Voronoi ownership and largest connected Voronoi continent
  let myVoronoi = 0;
  let oppVoronoi = 0;
  for (let i = 0; i < n; i++) {
    if (owner[i] === FAST_BLOCKED) {
      vorOwner[i] = 0;
      continue;
    }
    const dm = minDistMe[i];
    const do_ = minDistOpp[i];
    if (dm < do_) {
      vorOwner[i] = 1;
      myVoronoi++;
    } else if (do_ < dm) {
      vorOwner[i] = 2;
      oppVoronoi++;
    } else {
      vorOwner[i] = 0;
    }
  }

  scratch.vStamp = (scratch.vStamp + 1) | 0;
  const vStamp = scratch.vStamp;
  let myMaxVorComp = 0;
  let oppMaxVorComp = 0;

  for (let i = 0; i < n; i++) {
    const vo = vorOwner[i];
    if (vo === 0 || vorVis[i] === vStamp) continue;
    vorVis[i] = vStamp;
    let qh = 0;
    let qt = 0;
    queue[qt++] = i;
    while (qh < qt) {
      const u = queue[qh++];
      const uns = adj[u];
      for (let j = 0; j < uns.length; j++) {
        const v = uns[j];
        if (vorOwner[v] === vo && vorVis[v] !== vStamp) {
          vorVis[v] = vStamp;
          queue[qt++] = v;
        }
      }
    }
    if (vo === 1) {
      if (qt > myMaxVorComp) myMaxVorComp = qt;
    } else if (qt > oppMaxVorComp) {
      oppMaxVorComp = qt;
    }
  }

  // Mean minimum distance from each player's stones to opponent's stones
  let myMinOppSum = 0;
  for (let a = 0; a < myCount; a++) {
    const d = minDistOpp[myStones[a]];
    if (d < 99) myMinOppSum += d;
  }
  let oppMinMeSum = 0;
  for (let a = 0; a < oppCount; a++) {
    const d = minDistMe[oppStones[a]];
    if (d < 99) oppMinMeSum += d;
  }

  // Exact border-only Per-Area Activation round-1 expansion rate and attacker-only clash expectation.
  // Keep edge counts (myWinningEdges, oppWinningEdges, tiedEdges) from adjacent opponent edges.
  let myAreaExpandSum = 0;
  let oppAreaExpandSum = 0;
  let myWinClashRate = 0;
  let oppWinClashRate = 0;
  let myWinningEdges = 0;
  let oppWinningEdges = 0;
  let tiedEdges = 0;

  for (let a = 0; a < myCount; a++) {
    const u = myStones[a];
    const su = compSize[compId[u]];
    const uns = adj[u];
    for (let j = 0; j < uns.length; j++) {
      const v = uns[j];
      if (owner[v] === opp) {
        const sv = compSize[compId[v]];
        if (su > sv) myWinningEdges++;
        else if (sv > su) oppWinningEdges++;
        else tiedEdges++;
      }
    }
  }

  for (let c = 0; c < numComps; c++) {
    if (scratch.stamp >= 0x7ffffff0) {
      libStamp.fill(0);
      scratch.stamp = 0;
    }
    const bStamp = (scratch.stamp = (scratch.stamp + 1) | 0);
    const o = compOwner[c];
    const cSize = compSize[c];
    const start = compStart[c];
    let borderCount = 0;
    let emptyCount = 0;
    let winnableCount = 0;

    for (let m = start; m < start + cSize; m++) {
      const u = compMembers[m];
      const uns = adj[u];
      for (let j = 0; j < uns.length; j++) {
        const v = uns[j];
        const ov = owner[v];
        if (ov !== o && ov !== FAST_BLOCKED && libStamp[v] !== bStamp) {
          libStamp[v] = bStamp;
          borderCount++;
          if (ov === 0) {
            emptyCount++;
          } else if (cSize >= compSize[compId[v]]) {
            winnableCount++;
          }
        }
      }
    }

    if (borderCount > 0) {
      if (o === me) {
        myAreaExpandSum += emptyCount / borderCount;
        myWinClashRate += winnableCount / borderCount;
      } else {
        oppAreaExpandSum += emptyCount / borderCount;
        oppWinClashRate += winnableCount / borderCount;
      }
    }
  }

  const myMeanCenter = myCount > 0 ? myDistCenterSum / myCount : radius;
  const oppMeanCenter = oppCount > 0 ? oppDistCenterSum / oppCount : radius;
  const myMeanDeg = myCount > 0 ? myDegSum / myCount : 3;
  const oppMeanDeg = oppCount > 0 ? oppDegSum / oppCount : 3;
  const mySpread = myPairs > 0 ? myPairSum / myPairs : 0;
  const oppSpread = oppPairs > 0 ? oppPairSum / oppPairs : 0;
  const myMeanMinOpp = myCount > 0 && oppCount > 0 ? myMinOppSum / myCount : radius;
  const oppMeanMinMe = myCount > 0 && oppCount > 0 ? oppMinMeSum / myCount : radius;

  outBuf[0] = (myAreaExpandSum - oppAreaExpandSum) / 5;
  outBuf[1] = (myUniqueF1 - oppUniqueF1) / n;
  outBuf[2] = (myUniqueF2 - oppUniqueF2) / n;
  outBuf[3] = (myVoronoi - oppVoronoi) / n;
  outBuf[4] = (myMaxVorComp - oppMaxVorComp) / n;
  outBuf[5] = (myMaxArea - oppMaxArea) / 6;
  outBuf[6] = (myNumAreas - oppNumAreas) / 5;
  outBuf[7] = (myInternalEdges * 0.5 - oppInternalEdges * 0.5) / 8;
  outBuf[8] = (myTrappedStones - oppTrappedStones) / 4;
  outBuf[9] = (myTrappedAreas - oppTrappedAreas) / 3;
  outBuf[10] = (myLowLibAreas - oppLowLibAreas) / 3;
  outBuf[11] = (myWinClashRate - oppWinClashRate) / 3;
  outBuf[12] = (myWinningEdges - oppWinningEdges) / 6;
  outBuf[13] = tiedEdges / 6;
  outBuf[14] = (oppMeanCenter - myMeanCenter) / radius;
  outBuf[15] = (myMeanDeg - oppMeanDeg) / 6;
  outBuf[16] = (mySpread - oppSpread) / (2 * radius);
  outBuf[17] = (myDist2Pairs - oppDist2Pairs) / 6;
  outBuf[18] = (myDist1Pairs - oppDist1Pairs) / 6;
  outBuf[19] = (oppMeanMinMe - myMeanMinOpp) / radius;
  outBuf[20] = (myEdgeStones - oppEdgeStones) / 5;
  outBuf[21] = (myCount - oppCount) / 5;
}

const mlpH1 = new Float64Array(64);
const mlpH2 = new Float64Array(64);

/**
 * Fast forward pass for standardized MLP: input -> ReLU(H1) -> ReLU(H2) -> Sigmoid.
 */
export function evalMLP(mlp, features) {
  const { mean, std, w1, b1, w2, b2, w3, b3, h1Size, h2Size } = mlp;
  const inSize = mean.length;

  for (let h = 0; h < h1Size; h++) {
    let sum = b1[h];
    const row = h * inSize;
    for (let i = 0; i < inSize; i++) {
      sum += w1[row + i] * ((features[i] - mean[i]) / std[i]);
    }
    mlpH1[h] = sum > 0 ? sum : 0;
  }

  for (let h = 0; h < h2Size; h++) {
    let sum = b2[h];
    const row = h * h1Size;
    for (let i = 0; i < h1Size; i++) {
      sum += w2[row + i] * mlpH1[i];
    }
    mlpH2[h] = sum > 0 ? sum : 0;
  }

  let out = b3[0];
  for (let i = 0; i < h2Size; i++) {
    out += w3[i] * mlpH2[i];
  }

  // Clamp logit for numerical stability
  if (out > 20) return 1;
  if (out < -20) return 0;
  return 1 / (1 + Math.exp(-out));
}

/**
 * Convenience helper: extract board features and return predicted win probability for `me`.
 */
export function evalBoardValue(board, owner, me, mlp, featBuf, featScratch) {
  extractBoardFeatures(board, owner, me, featBuf, featScratch);
  return evalMLP(mlp, featBuf);
}
