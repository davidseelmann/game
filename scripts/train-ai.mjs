import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  BOARD_FEATURE_NAMES,
  createFeatScratch,
  createSimScratch,
  evalBoardValue,
  evalMLP,
  extractBoardFeatures,
  FAST_BLOCKED,
  fastAutoFight,
  getFastBoard,
  NUM_BOARD_FEATURES,
  placeRandomBlockedOnOwner,
} from '../js/fast-sim.js';
import { buildSnakeDraftOrder } from '../js/engine.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const WEIGHTS_PATH = join(__dirname, '..', 'js', 'ai-weights.js');

function mulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussian(rng) {
  let u = 0;
  let v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

function sigmoid(x) {
  if (x > 20) return 1;
  if (x < -20) return 0;
  return 1 / (1 + Math.exp(-x));
}

const PRESETS = [
  { id: 'small', radius: 3, markers: 3 },
  { id: 'standard', radius: 4, markers: 5 },
  { id: 'large', radius: 5, markers: 7 },
];

const BOARDS = {
  small: getFastBoard(3),
  standard: getFastBoard(4),
  large: getFastBoard(5),
};

const SIM_SCRATCH = {
  small: createSimScratch(BOARDS.small.n),
  standard: createSimScratch(BOARDS.standard.n),
  large: createSimScratch(BOARDS.large.n),
};

const FEAT_SCRATCH = {
  small: createFeatScratch(BOARDS.small.n),
  standard: createFeatScratch(BOARDS.standard.n),
  large: createFeatScratch(BOARDS.large.n),
};

const featBuf = new Float64Array(NUM_BOARD_FEATURES);
let totalGamesSimulated = 0;

// ---- Diverse Scripted Policies for Data Generation & Holdout Benchmarking ----

function randomPolicy(board, owner, _p, rng) {
  const legal = [];
  for (let i = 0; i < board.n; i++) if (owner[i] === 0) legal.push(i);
  return legal[Math.floor(rng() * legal.length)];
}

function smotherPolicy(board, owner, player, rng) {
  const opp = 3 - player;
  let best = -1;
  let bestS = -1e9;
  for (let i = 0; i < board.n; i++) {
    if (owner[i] !== 0) continue;
    let s = board.deg[i] * 0.8 - board.distFromCenter[i] * 0.5;
    const ns = board.adj[i];
    for (let j = 0; j < ns.length; j++) {
      const o = owner[ns[j]];
      if (o === opp) s += 5;
      else if (o === player) s += 1.5;
    }
    s += rng() * 0.15;
    if (s > bestS) {
      bestS = s;
      best = i;
    }
  }
  return best;
}

function spreadPolicy(board, owner, player, rng) {
  const opp = 3 - player;
  let best = -1;
  let bestS = -1e9;
  for (let i = 0; i < board.n; i++) {
    if (owner[i] !== 0) continue;
    let s = board.deg[i] * 1.5 - board.distFromCenter[i] * 0.6;
    const row = i * board.n;
    for (let j = 0; j < board.n; j++) {
      const o = owner[j];
      if (o === 0) continue;
      const d = board.distMatrix[row + j];
      if (o === player) {
        if (d === 1) s -= 6;
        else if (d === 2) s += 1.5;
        else if (d === 3) s += 2.5;
      } else if (o === opp && d === 1) {
        s -= 3;
      }
    }
    s += rng() * 0.15;
    if (s > bestS) {
      bestS = s;
      best = i;
    }
  }
  return best;
}

/**
 * Maximizes separate active areas (non-adjacent seeds in high-degree interior/mid-ring).
 */
function swarmPolicy(board, owner, player, rng) {
  const opp = 3 - player;
  let best = -1;
  let bestS = -1e9;
  for (let i = 0; i < board.n; i++) {
    if (owner[i] !== 0) continue;
    const ns = board.adj[i];
    let adjOwn = 0;
    let adjOpp = 0;
    let emptyN = 0;
    for (let j = 0; j < ns.length; j++) {
      const o = owner[ns[j]];
      if (o === player) adjOwn++;
      else if (o === opp) adjOpp++;
      else emptyN++;
    }
    let s = emptyN * 1.4 + (board.radius - board.distFromCenter[i]) * 0.9 + board.deg[i] * 0.7;
    if (adjOwn > 0) s -= 12 * adjOwn; // strongly avoid merging own seeds
    if (adjOpp > 0) s += 1.2 * adjOpp; // slight edge for disrupting opponent spacing
    const row = i * board.n;
    let minOwnD = 99;
    for (let j = 0; j < board.n; j++) {
      if (owner[j] === player) {
        const d = board.distMatrix[row + j];
        if (d < minOwnD) minOwnD = d;
      }
    }
    if (minOwnD === 2) s += 3.2;
    else if (minOwnD === 3) s += 2.6;
    s += rng() * 0.2;
    if (s > bestS) {
      bestS = s;
      best = i;
    }
  }
  return best;
}

function voronoiPolicy(board, owner, player, rng) {
  const n = board.n;
  const dm = board.distMatrix;
  let best = -1;
  let bestS = -1e9;
  for (let cand = 0; cand < n; cand++) {
    if (owner[cand] !== 0) continue;
    let myCells = 0;
    let oppCells = 0;
    for (let t = 0; t < n; t++) {
      let minM = dm[cand * n + t];
      let minO = 99;
      for (let s = 0; s < n; s++) {
        const o = owner[s];
        if (o === 0 || o === FAST_BLOCKED) continue;
        const d = dm[s * n + t];
        if (o === player) {
          if (d < minM) minM = d;
        } else if (d < minO) {
          minO = d;
        }
      }
      if (minM < minO) myCells++;
      else if (minO < minM) oppCells++;
    }
    const s = myCells - oppCells + rng() * 0.1;
    if (s > bestS) {
      bestS = s;
      best = cand;
    }
  }
  return best;
}

/**
 * Builds a high-frontier central connected line/snake (the formation that crushes balls ~95%+).
 */
function snakeBuilderPolicy(board, owner, player, rng) {
  const n = board.n;
  const opp = 3 - player;
  let myCount = 0;
  for (let i = 0; i < n; i++) if (owner[i] === player) myCount++;

  let best = -1;
  let bestS = -1e9;
  for (let i = 0; i < n; i++) {
    if (owner[i] !== 0) continue;
    const ns = board.adj[i];
    let adjOwn = 0;
    let adjOpp = 0;
    let emptyN = 0;
    for (let j = 0; j < ns.length; j++) {
      const o = owner[ns[j]];
      if (o === player) adjOwn++;
      else if (o === opp) adjOpp++;
      else emptyN++;
    }

    let s = (board.radius - board.distFromCenter[i]) * 1.4 + emptyN * 1.35 + board.deg[i] * 0.4;
    if (myCount > 0) {
      // Strongly prefer extending a connected chain (exactly 1 friendly neighbor) over clumping (2+)
      if (adjOwn === 1) s += 8.5;
      else if (adjOwn === 2) s += 2.2;
      else if (adjOwn >= 3) s -= 4.5;
      else s -= 2.5; // disconnected
    }
    // Slight preference to not get smothered early, mild reward for contesting edge when big
    if (myCount < 3 && adjOpp > 0) s -= 1.8 * adjOpp;
    else if (myCount >= 3 && adjOpp === 1) s += 0.9;
    s += rng() * 0.25;
    if (s > bestS) {
      bestS = s;
      best = i;
    }
  }
  return best;
}

/**
 * Builds a loose central wrapping arc (often touching distance-2 around opponent).
 */
function wrapArcPolicy(board, owner, player, rng) {
  const n = board.n;
  const opp = 3 - player;
  let myCount = 0;
  for (let i = 0; i < n; i++) if (owner[i] === player) myCount++;

  let best = -1;
  let bestS = -1e9;
  for (let i = 0; i < n; i++) {
    if (owner[i] !== 0) continue;
    const ns = board.adj[i];
    let adjOwn = 0;
    let adjOpp = 0;
    let emptyN = 0;
    for (let j = 0; j < ns.length; j++) {
      const o = owner[ns[j]];
      if (o === player) adjOwn++;
      else if (o === opp) adjOpp++;
      else emptyN++;
    }
    const row = i * n;
    let oppD2 = 0;
    let ownD2 = 0;
    for (let j = 0; j < n; j++) {
      const d = board.distMatrix[row + j];
      if (d === 2) {
        if (owner[j] === opp) oppD2++;
        else if (owner[j] === player) ownD2++;
      }
    }

    let s = (board.radius - board.distFromCenter[i]) * 1.1 + emptyN * 1.2 + oppD2 * 1.5;
    if (myCount > 0) {
      if (adjOwn === 1) s += 5.0;
      else if (adjOwn === 0 && ownD2 >= 1) s += 4.2;
      else if (adjOwn >= 2) s -= 2.5;
    }
    if (adjOpp === 1) s += 1.2;
    else if (adjOpp >= 2) s += 2.0;
    s += rng() * 0.3;
    if (s > bestS) {
      bestS = s;
      best = i;
    }
  }
  return best;
}

/**
 * Replicates the previous hand-tuned Tactical AI (tight-clump heuristic) for direct A/B testing.
 */
function oldTacticalPolicy(board, owner, player, rng) {
  const opp = 3 - player;
  const n = board.n;
  const compId = new Int16Array(n);
  compId.fill(-1);
  const compSize = [];
  const q = new Int16Array(n);

  for (let i = 0; i < n; i++) {
    if (owner[i] === 0 || compId[i] !== -1) continue;
    const id = compSize.length;
    compId[i] = id;
    let qh = 0;
    let qt = 0;
    q[qt++] = i;
    while (qh < qt) {
      const u = q[qh++];
      const ns = board.adj[u];
      for (let j = 0; j < ns.length; j++) {
        const v = ns[j];
        if (owner[v] === owner[i] && compId[v] === -1) {
          compId[v] = id;
          q[qt++] = v;
        }
      }
    }
    compSize.push(qt);
  }

  let best = -1;
  let bestScore = -1e9;
  for (let i = 0; i < n; i++) {
    if (owner[i] !== 0) continue;
    const ns = board.adj[i];
    const adjF = new Set();
    const adjO = new Set();
    let mergedSize = 1;
    let maxAdjOpp = 0;
    for (let j = 0; j < ns.length; j++) {
      const v = ns[j];
      const vo = owner[v];
      if (vo === player) {
        const id = compId[v];
        if (!adjF.has(id)) {
          adjF.add(id);
          mergedSize += compSize[id];
        }
      } else if (vo === opp) {
        const id = compId[v];
        if (!adjO.has(id)) {
          adjO.add(id);
          if (compSize[id] > maxAdjOpp) maxAdjOpp = compSize[id];
        }
      }
    }

    let score = 0;
    if (adjF.size > 0) {
      score += mergedSize * 5.2;
      if (adjF.size >= 2) score += 4.5 * (adjF.size - 1);
    }
    if (maxAdjOpp > 0) {
      if (mergedSize > maxAdjOpp) score += 6.5 + (mergedSize - maxAdjOpp) * 2.2;
      else if (mergedSize === maxAdjOpp) score += 1.4;
      else score -= 5.0 + (maxAdjOpp - mergedSize) * 2.5;
    }

    const row = i * n;
    let openD1 = 0;
    let openD2 = 0;
    for (let j = 0; j < n; j++) {
      const d = board.distMatrix[row + j];
      if (d === 2 && owner[j] === player) score += 1.25;
      else if (d === 3 && owner[j] === player) score += 0.35;
      if (owner[j] === 0) {
        if (d === 1) openD1++;
        else if (d === 2) openD2++;
      }
    }
    score += openD1 * 0.65 + openD2 * 0.25;
    score += board.deg[i] * 1.1;
    score += (board.radius - board.distFromCenter[i]) * 0.7;
    score += rng() * 0.35;

    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  }
  return best;
}

function makeMLP1PlyPolicy(mlp, jitter = 0.04) {
  const fBuf = new Float64Array(NUM_BOARD_FEATURES);
  return (board, owner, player, rng) => {
    const fs = FEAT_SCRATCH[board.radius === 3 ? 'small' : board.radius === 4 ? 'standard' : 'large'];
    let best = -1;
    let bestV = -1e9;
    for (let i = 0; i < board.n; i++) {
      if (owner[i] !== 0) continue;
      owner[i] = player;
      const v = evalBoardValue(board, owner, player, mlp, fBuf, fs) + (rng() - 0.5) * jitter;
      owner[i] = 0;
      if (v > bestV) {
        bestV = v;
        best = i;
      }
    }
    return best;
  };
}

function makeMLP2PlyPolicy(mlp, topK = 10, jitter = 0.025) {
  const fBuf = new Float64Array(NUM_BOARD_FEATURES);
  return (board, owner, player, rng, remOpp = 1) => {
    const fs = FEAT_SCRATCH[board.radius === 3 ? 'small' : board.radius === 4 ? 'standard' : 'large'];
    const opp = 3 - player;
    const scored = [];
    for (let i = 0; i < board.n; i++) {
      if (owner[i] !== 0) continue;
      owner[i] = player;
      const v = evalBoardValue(board, owner, player, mlp, fBuf, fs) + (rng() - 0.5) * jitter;
      owner[i] = 0;
      scored.push({ idx: i, v });
    }
    scored.sort((a, b) => b.v - a.v);
    if (remOpp <= 0 || scored.length === 1) return scored[0].idx;

    const k = Math.min(topK, scored.length);
    let best = scored[0].idx;
    let bestMin = -1e9;
    for (let c = 0; c < k; c++) {
      const m = scored[c].idx;
      owner[m] = player;
      let oppBest = -1e9;
      for (let r = 0; r < board.n; r++) {
        if (owner[r] !== 0) continue;
        owner[r] = opp;
        const vo = evalBoardValue(board, owner, opp, mlp, fBuf, fs);
        owner[r] = 0;
        if (vo > oppBest) oppBest = vo;
      }
      owner[m] = 0;
      const myVal = 1 - oppBest + (rng() - 0.5) * (jitter * 0.4);
      if (myVal > bestMin) {
        bestMin = myVal;
        best = m;
      }
    }
    return best;
  };
}

// ---- Exact Auto-Fight Labeling ----

function labelBoard(presetId, owner, numRollouts, rng) {
  const board = BOARDS[presetId];
  const scratch = SIM_SCRATCH[presetId];
  let winSum = 0;
  let diffSum = 0;

  for (let i = 0; i < numRollouts; i++) {
    const seed = ((rng() * 0x7fffffff) | 0) || 0x9e3779b9;
    const diff = fastAutoFight(board, owner, seed, scratch);
    totalGamesSimulated++;
    if (diff > 0) winSum += 1;
    else if (diff === 0) winSum += 0.5;
    diffSum += diff;
  }

  const winRate = winSum / numRollouts;
  const avgDiff = diffSum / numRollouts;
  // Blend empirical win rate with gentle margin signal so blowouts & close games separate smoothly
  return 0.85 * winRate + 0.15 * sigmoid(avgDiff / 35);
}

function addSymmetricSample(dataset, presetId, owner, targetP1) {
  const board = BOARDS[presetId];
  const fs = FEAT_SCRATCH[presetId];

  const x1 = new Float64Array(NUM_BOARD_FEATURES);
  extractBoardFeatures(board, owner, 1, x1, fs);
  dataset.push({ x: x1, y: targetP1 });

  const x2 = new Float64Array(NUM_BOARD_FEATURES);
  extractBoardFeatures(board, owner, 2, x2, fs);
  dataset.push({ x: x2, y: 1 - targetP1 });
}

function pickPreset(rng) {
  const u = rng();
  if (u < 0.18) return PRESETS[0]; // small (37)
  if (u < 0.80) return PRESETS[1]; // standard (61)
  return PRESETS[2]; // large (91)
}

function generateRoundData(dataset, numGames, policies, rolloutsFinal, rolloutsMid, rng, seenHashes, completionFn = null) {
  let addedBoards = 0;

  for (let g = 0; g < numGames; g++) {
    const preset = pickPreset(rng);
    const board = BOARDS[preset.id];
    const owner = new Uint8Array(board.n);
    placeRandomBlockedOnOwner(board, owner, [3, 2, 1], rng);

    const p1Policy = policies[Math.floor(rng() * policies.length)];
    const p2Policy = policies[Math.floor(rng() * policies.length)];

    const draftOrder = buildSnakeDraftOrder([1, 2], preset.markers);
    let placed1 = 0;
    let placed2 = 0;
    const snapshots = [];

    const exploreProb = 0.08 + rng() * 0.14;

    for (let draftIdx = 0; draftIdx < draftOrder.length; draftIdx++) {
      const turn = draftOrder[draftIdx];
      let move;
      if (rng() < exploreProb) {
        move = randomPolicy(board, owner, turn, rng);
      } else {
        const remOpp = turn === 1 ? preset.markers - placed2 : preset.markers - placed1;
        const pol = turn === 1 ? p1Policy : p2Policy;
        move = pol(board, owner, turn, rng, remOpp);
      }
      owner[move] = turn;
      if (turn === 1) placed1++;
      else placed2++;

      const totalPlaced = draftIdx + 1;
      // Record one random mid-prep snapshot
      if (totalPlaced >= 2 && totalPlaced < draftOrder.length && (totalPlaced === 4 || totalPlaced === 6 || (preset.id === 'standard' && totalPlaced === 7))) {
        if (rng() < 0.35) {
          snapshots.push({ owner: owner.slice(), placed1, placed2, nextDraftIdx: draftIdx + 1 });
        }
      }
    }

    // Label final board
    const hash = Array.from(owner).join('');
    if (!seenHashes.has(hash)) {
      seenHashes.add(hash);
      const y = labelBoard(preset.id, owner, rolloutsFinal, rng);
      addSymmetricSample(dataset, preset.id, owner, y);
      addedBoards++;
    }

    // Label at most 1 mid-prep snapshot per game using completion policy + auto-expand
    if (snapshots.length > 0 && rolloutsMid > 0 && completionFn) {
      const snap = snapshots[Math.floor(rng() * snapshots.length)];
      const mHash = `m:${Array.from(snap.owner).join('')}`;
      if (!seenHashes.has(mHash)) {
        seenHashes.add(mHash);
        const simOwner = snap.owner.slice();
        let sp1 = snap.placed1;
        let sp2 = snap.placed2;
        for (let di = snap.nextDraftIdx; di < draftOrder.length; di++) {
          const st = draftOrder[di];
          const remOpp = st === 1 ? preset.markers - sp2 : preset.markers - sp1;
          const m = completionFn(board, simOwner, st, rng, remOpp);
          simOwner[m] = st;
          if (st === 1) sp1++;
          else sp2++;
        }
        const yMid = labelBoard(preset.id, simOwner, rolloutsMid, rng);
        addSymmetricSample(dataset, preset.id, snap.owner, yMid);
        addedBoards++;
      }
    }
  }

  return addedBoards;
}

// ---- Pure-JS Adam Trainer for 22 -> 32 (ReLU) -> 16 (ReLU) -> 1 (Sigmoid) ----

function initMLP(inSize, h1Size, h2Size, rng) {
  const s1 = Math.sqrt(2 / inSize);
  const s2 = Math.sqrt(2 / h1Size);
  const s3 = Math.sqrt(1 / h2Size);

  const w1 = new Float64Array(h1Size * inSize);
  const b1 = new Float64Array(h1Size);
  const w2 = new Float64Array(h2Size * h1Size);
  const b2 = new Float64Array(h2Size);
  const w3 = new Float64Array(h2Size);
  const b3 = new Float64Array(1);

  for (let i = 0; i < w1.length; i++) w1[i] = gaussian(rng) * s1;
  for (let i = 0; i < w2.length; i++) w2[i] = gaussian(rng) * s2;
  for (let i = 0; i < w3.length; i++) w3[i] = gaussian(rng) * s3;

  return {
    inSize,
    h1Size,
    h2Size,
    mean: new Float64Array(inSize),
    std: new Float64Array(inSize).fill(1),
    w1,
    b1,
    w2,
    b2,
    w3,
    b3,
  };
}

function cloneMLP(m) {
  return {
    inSize: m.inSize,
    h1Size: m.h1Size,
    h2Size: m.h2Size,
    mean: m.mean.slice(),
    std: m.std.slice(),
    w1: m.w1.slice(),
    b1: m.b1.slice(),
    w2: m.w2.slice(),
    b2: m.b2.slice(),
    w3: m.w3.slice(),
    b3: m.b3.slice(),
  };
}

function fitMLP(dataset, { h1Size = 32, h2Size = 16, epochs = 48, batchSize = 64, lr = 0.004, weightDecay = 1e-4, seed = 123 } = {}) {
  const rng = mulberry32(seed);
  const n = dataset.length;
  const indices = Array.from({ length: n }, (_, i) => i);

  // Shuffle & split 85% train / 15% validation
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = indices[i];
    indices[i] = indices[j];
    indices[j] = tmp;
  }

  const split = Math.floor(n * 0.85);
  const trainIdx = indices.slice(0, split);
  const valIdx = indices.slice(split);

  const mlp = initMLP(NUM_BOARD_FEATURES, h1Size, h2Size, rng);

  // Compute input standardization from training set only
  for (let f = 0; f < NUM_BOARD_FEATURES; f++) {
    let sum = 0;
    for (let k = 0; k < trainIdx.length; k++) sum += dataset[trainIdx[k]].x[f];
    const mean = sum / trainIdx.length;
    let varSum = 0;
    for (let k = 0; k < trainIdx.length; k++) {
      const d = dataset[trainIdx[k]].x[f] - mean;
      varSum += d * d;
    }
    const std = Math.sqrt(varSum / trainIdx.length);
    mlp.mean[f] = mean;
    mlp.std[f] = std > 1e-5 ? std : 1;
  }

  // Adam state
  const params = [mlp.w1, mlp.b1, mlp.w2, mlp.b2, mlp.w3, mlp.b3];
  const grads = params.map((p) => new Float64Array(p.length));
  const m1 = params.map((p) => new Float64Array(p.length));
  const m2 = params.map((p) => new Float64Array(p.length));
  const [gw1, gb1, gw2, gb2, gw3, gb3] = grads;

  const xNorm = new Float64Array(NUM_BOARD_FEATURES);
  const h1 = new Float64Array(h1Size);
  const h2 = new Float64Array(h2Size);
  const dh1 = new Float64Array(h1Size);
  const dh2 = new Float64Array(h2Size);

  const beta1 = 0.9;
  const beta2 = 0.999;
  const eps = 1e-8;
  let step = 0;

  let bestValLoss = Infinity;
  let bestValMAE = Infinity;
  let bestMLP = cloneMLP(mlp);

  const evalSplit = (idxs) => {
    let bce = 0;
    let mae = 0;
    for (let k = 0; k < idxs.length; k++) {
      const sample = dataset[idxs[k]];
      const p = evalMLP(mlp, sample.x);
      const pc = Math.max(1e-6, Math.min(1 - 1e-6, p));
      bce += -(sample.y * Math.log(pc) + (1 - sample.y) * Math.log(1 - pc));
      mae += Math.abs(p - sample.y);
    }
    return { loss: bce / idxs.length, mae: mae / idxs.length };
  };

  for (let epoch = 1; epoch <= epochs; epoch++) {
    // Shuffle train indices
    for (let i = trainIdx.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = trainIdx[i];
      trainIdx[i] = trainIdx[j];
      trainIdx[j] = tmp;
    }

    const epochLr = lr * Math.pow(0.25, (epoch - 1) / Math.max(1, epochs - 1));

    for (let start = 0; start < trainIdx.length; start += batchSize) {
      const end = Math.min(trainIdx.length, start + batchSize);
      const bs = end - start;
      for (const g of grads) g.fill(0);

      for (let bi = start; bi < end; bi++) {
        const sample = dataset[trainIdx[bi]];
        for (let f = 0; f < NUM_BOARD_FEATURES; f++) {
          xNorm[f] = (sample.x[f] - mlp.mean[f]) / mlp.std[f];
        }

        // Forward
        for (let j = 0; j < h1Size; j++) {
          let sum = mlp.b1[j];
          const row = j * NUM_BOARD_FEATURES;
          for (let f = 0; f < NUM_BOARD_FEATURES; f++) sum += mlp.w1[row + f] * xNorm[f];
          h1[j] = sum > 0 ? sum : 0;
        }
        for (let j = 0; j < h2Size; j++) {
          let sum = mlp.b2[j];
          const row = j * h1Size;
          for (let i = 0; i < h1Size; i++) sum += mlp.w2[row + i] * h1[i];
          h2[j] = sum > 0 ? sum : 0;
        }
        let logit = mlp.b3[0];
        for (let i = 0; i < h2Size; i++) logit += mlp.w3[i] * h2[i];
        const pred = sigmoid(logit);

        // Binary cross-entropy gradient w.r.t. logit
        const dLogit = pred - sample.y;
        gb3[0] += dLogit;

        for (let i = 0; i < h2Size; i++) {
          gw3[i] += dLogit * h2[i];
          dh2[i] = h2[i] > 0 ? dLogit * mlp.w3[i] : 0;
        }

        dh1.fill(0);
        for (let j = 0; j < h2Size; j++) {
          const g = dh2[j];
          if (g === 0) continue;
          gb2[j] += g;
          const row = j * h1Size;
          for (let i = 0; i < h1Size; i++) {
            gw2[row + i] += g * h1[i];
            dh1[i] += g * mlp.w2[row + i];
          }
        }

        for (let j = 0; j < h1Size; j++) {
          if (h1[j] <= 0) continue;
          const g = dh1[j];
          gb1[j] += g;
          const row = j * NUM_BOARD_FEATURES;
          for (let f = 0; f < NUM_BOARD_FEATURES; f++) {
            gw1[row + f] += g * xNorm[f];
          }
        }
      }

      // Adam update
      step++;
      const bc1 = 1 - Math.pow(beta1, step);
      const bc2 = 1 - Math.pow(beta2, step);
      for (let pi = 0; pi < params.length; pi++) {
        const p = params[pi];
        const gArr = grads[pi];
        const mArr = m1[pi];
        const vArr = m2[pi];
        const isWeight = pi === 0 || pi === 2 || pi === 4;
        for (let k = 0; k < p.length; k++) {
          let g = gArr[k] / bs;
          if (isWeight) g += weightDecay * p[k];
          mArr[k] = beta1 * mArr[k] + (1 - beta1) * g;
          vArr[k] = beta2 * vArr[k] + (1 - beta2) * g * g;
          const mHat = mArr[k] / bc1;
          const vHat = vArr[k] / bc2;
          p[k] -= (epochLr * mHat) / (Math.sqrt(vHat) + eps);
        }
      }
    }

    const val = evalSplit(valIdx);
    if (val.loss < bestValLoss) {
      bestValLoss = val.loss;
      bestValMAE = val.mae;
      bestMLP = cloneMLP(mlp);
    }
  }

  // Permutation importance on validation set for bestMLP
  const baseMae = bestValMAE;
  const importance = new Array(NUM_BOARD_FEATURES);
  for (let f = 0; f < NUM_BOARD_FEATURES; f++) {
    let mae = 0;
    const perm = valIdx.slice();
    for (let i = perm.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = perm[i];
      perm[i] = perm[j];
      perm[j] = tmp;
    }
    for (let k = 0; k < valIdx.length; k++) {
      const sample = dataset[valIdx[k]];
      const xTemp = sample.x.slice();
      xTemp[f] = dataset[perm[k]].x[f];
      mae += Math.abs(evalMLP(bestMLP, xTemp) - sample.y);
    }
    importance[f] = { name: BOARD_FEATURE_NAMES[f], deltaMae: mae / valIdx.length - baseMae };
  }
  importance.sort((a, b) => b.deltaMae - a.deltaMae);

  return { mlp: bestMLP, valLoss: bestValLoss, valMAE: bestValMAE, importance };
}

function serializeMLP(mlp) {
  const roundArr = (arr) => Array.from(arr, (v) => Number(v.toFixed(4)));
  return {
    inSize: mlp.inSize,
    h1Size: mlp.h1Size,
    h2Size: mlp.h2Size,
    mean: roundArr(mlp.mean),
    std: roundArr(mlp.std),
    w1: roundArr(mlp.w1),
    b1: roundArr(mlp.b1),
    w2: roundArr(mlp.w2),
    b2: roundArr(mlp.b2),
    w3: roundArr(mlp.w3),
    b3: roundArr(mlp.b3),
  };
}

function runBenchmarkMatch(nameA, fnA, nameB, fnB, games, seed) {
  const rng = mulberry32(seed);
  const preset = PRESETS[1]; // Standard 61
  const board = BOARDS.standard;
  const scratch = SIM_SCRATCH.standard;
  let w = 0;
  let l = 0;
  let d = 0;
  let diffSum = 0;
  let tA = 0;
  let movesA = 0;

  for (let g = 0; g < games; g++) {
    const owner = new Uint8Array(board.n);
    placeRandomBlockedOnOwner(board, owner, [3, 2, 1], rng);
    const draftOrder = buildSnakeDraftOrder([1, 2], preset.markers);
    const pA = g % 2 === 0 ? 1 : 2;
    let p1 = 0;
    let p2 = 0;

    for (let di = 0; di < draftOrder.length; di++) {
      const turn = draftOrder[di];
      const remOpp = turn === 1 ? preset.markers - p2 : preset.markers - p1;
      let move;
      if (turn === pA) {
        const t0 = performance.now();
        move = fnA(board, owner, turn, rng, remOpp);
        tA += performance.now() - t0;
        movesA++;
      } else {
        move = fnB(board, owner, turn, rng, remOpp);
      }
      owner[move] = turn;
      if (turn === 1) p1++;
      else p2++;
    }

    const diff = fastAutoFight(board, owner, ((rng() * 0x7fffffff) | 0) || 1, scratch);
    const signed = pA === 1 ? diff : -diff;
    if (signed > 0) w++;
    else if (signed < 0) l++;
    else d++;
    diffSum += signed;
  }

  const pct = Number((((w + d * 0.5) / games) * 100).toFixed(1));
  const avgDiff = Number((diffSum / games).toFixed(1));
  const msPerMove = Number((tA / Math.max(1, movesA)).toFixed(2));
  console.log(
    `${nameA.padEnd(11)} vs ${nameB.padEnd(12)} (${games}g): ${String(w).padStart(3)}W - ${String(l).padStart(3)}L - ${d}D (${String(pct).padStart(5)}%, avg ${String(avgDiff).padStart(5)}, ${msPerMove}ms/move)`
  );
  return { wins: w, losses: l, draws: d, winPct: pct, avgDiff, msPerMove };
}

function train() {
  const t0 = performance.now();
  const rng = mulberry32(20261227);
  const dataset = [];
  const seenHashes = new Set();

  // Round 1: Diverse baseline positions (random, swarm, spread, snake, wrapArc, oldTactical, smother, voronoi)
  console.log('=== Round 1: Generating diverse baseline dataset (Per-Area Activation, full opening coverage) ===');
  const basePolicies = [
    randomPolicy,
    spreadPolicy,
    spreadPolicy,
    swarmPolicy,
    swarmPolicy,
    snakeBuilderPolicy,
    wrapArcPolicy,
    oldTacticalPolicy,
    smotherPolicy,
    voronoiPolicy,
  ];
  const r1Added = generateRoundData(dataset, 1200, basePolicies, 90, 60, rng, seenHashes, spreadPolicy);
  console.log(`Round 1: ${r1Added} unique boards (${dataset.length} symmetric samples), ${totalGamesSimulated.toLocaleString()} auto-fights`);

  const res1 = fitMLP(dataset, { epochs: 45, lr: 0.004, seed: 101 });
  console.log(`MLP V1 valLoss=${res1.valLoss.toFixed(4)} valMAE=${res1.valMAE.toFixed(4)}`);

  // Round 2: Self-play DAgger using V1 (1-ply) + gauntlet
  console.log('\n=== Round 2: Self-play DAgger with V1 ===');
  const v1Policy = makeMLP1PlyPolicy(res1.mlp, 0.06);
  const r2Policies = [v1Policy, v1Policy, v1Policy, spreadPolicy, swarmPolicy, voronoiPolicy, snakeBuilderPolicy, wrapArcPolicy, oldTacticalPolicy, smotherPolicy];
  const r2Added = generateRoundData(dataset, 800, r2Policies, 90, 60, rng, seenHashes, v1Policy);
  console.log(`Round 2: +${r2Added} unique boards (${dataset.length} symmetric samples total), ${totalGamesSimulated.toLocaleString()} auto-fights`);

  const res2 = fitMLP(dataset, { epochs: 50, lr: 0.0038, seed: 202 });
  console.log(`MLP V2 valLoss=${res2.valLoss.toFixed(4)} valMAE=${res2.valMAE.toFixed(4)}`);

  // Round 3: Sharper self-play DAgger using V2 (2-ply minimax) + gauntlet
  console.log('\n=== Round 3: 2-ply Self-play DAgger with V2 ===');
  const v2Policy = makeMLP2PlyPolicy(res2.mlp, 8, 0.03);
  const v2Fast = makeMLP1PlyPolicy(res2.mlp, 0.04);
  const r3Policies = [v2Policy, v2Policy, v2Fast, spreadPolicy, swarmPolicy, voronoiPolicy, snakeBuilderPolicy, wrapArcPolicy, oldTacticalPolicy, smotherPolicy];
  const r3Added = generateRoundData(dataset, 750, r3Policies, 100, 60, rng, seenHashes, v2Fast);
  console.log(`Round 3: +${r3Added} unique boards (${dataset.length} symmetric samples total), ${totalGamesSimulated.toLocaleString()} auto-fights`);

  const res3 = fitMLP(dataset, { epochs: 60, lr: 0.0035, weightDecay: 1.2e-4, seed: 303 });
  const elapsedSec = Number(((performance.now() - t0) / 1000).toFixed(1));
  console.log(`MLP V3 (FINAL) valLoss=${res3.valLoss.toFixed(4)} valMAE=${res3.valMAE.toFixed(4)} | elapsed=${elapsedSec}s`);

  console.log('\nTop learned feature importance (permutation ΔMAE on validation set):');
  for (const imp of res3.importance.slice(0, 12)) {
    console.log(`  ${imp.name.padEnd(22)} +${imp.deltaMae.toFixed(4)}`);
  }

  // Write weights file (without benchmarks yet)
  const serialized = serializeMLP(res3.mlp);
  const writeWeights = (benchmarks) => {
    const content = `/**
 * Auto-generated by scripts/train-ai.mjs via 3-round self-play DAgger over ${totalGamesSimulated.toLocaleString()} Per-Area Activation games.
 * Do not edit manually — re-run \`node scripts/train-ai.mjs\` to retrain.
 */

export const TRAINED_MLP = Object.freeze(${JSON.stringify(serialized)});

export const TRAINING_META = Object.freeze(${JSON.stringify(
      {
        trainedAt: new Date().toISOString(),
        rules: 'snake-draft-largest-first-expand-only-tile-plus-largest-area-obstacles-321',
        architecture: '22-32-16-1 MLP (ReLU, Sigmoid)',
        simulatedGames: totalGamesSimulated,
        uniquePositions: dataset.length / 2,
        symmetricSamples: dataset.length,
        trainingSeconds: elapsedSec,
        valLoss: Number(res3.valLoss.toFixed(4)),
        valMAE: Number(res3.valMAE.toFixed(4)),
        features: BOARD_FEATURE_NAMES,
        benchmarks,
      },
      null,
      2
    )});
`;
    writeFileSync(WEIGHTS_PATH, content, 'utf8');
  };

  // Holdout benchmarks on completely fresh seeds (Standard 61)
  console.log('\n--- Holdout Benchmarks (fresh seeds, Standard 61, Per-Area Activation) ---');
  const fastAI = makeMLP1PlyPolicy(res3.mlp, 0.002);
  const trainedAI = makeMLP2PlyPolicy(res3.mlp, 14, 0.002);

  const opps = [
    { name: 'swarm', fn: swarmPolicy },
    { name: 'spread', fn: spreadPolicy },
    { name: 'oldTactical', fn: oldTacticalPolicy },
    { name: 'snakeBuilder', fn: snakeBuilderPolicy },
    { name: 'wrapArc', fn: wrapArcPolicy },
    { name: 'smother', fn: smotherPolicy },
    { name: 'voronoi', fn: voronoiPolicy },
    { name: 'random', fn: randomPolicy },
  ];

  const fastBench = {};
  for (let i = 0; i < opps.length; i++) {
    fastBench[opps[i].name] = runBenchmarkMatch('FastAI', fastAI, opps[i].name, opps[i].fn, 240, 88000 + i * 101);
  }

  console.log('');
  const trainedBench = {};
  for (let i = 0; i < opps.length; i++) {
    trainedBench[opps[i].name] = runBenchmarkMatch('TrainedAI', trainedAI, opps[i].name, opps[i].fn, 160, 99000 + i * 131);
  }
  trainedBench.fastAI = runBenchmarkMatch('TrainedAI', trainedAI, 'FastAI', fastAI, 160, 99991);

  writeWeights({ fastAI: fastBench, trainedAI: trainedBench });
  console.log(`\nWrote trained MLP weights to ${WEIGHTS_PATH}`);
}

train();
