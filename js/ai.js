import { getLegalPlacements } from './engine.js';
import {
  createFeatScratch,
  createSimScratch,
  evalBoardValue,
  fastAutoFight,
  fastAutoFightMulti,
  getFastBoard,
  NUM_BOARD_FEATURES,
  stateToOwnerArray,
} from './fast-sim.js';
import { TRAINED_MLP } from './ai-weights.js';

function xorshift32Seed(rng) {
  return ((rng() * 0x7fffffff) | 0) || 0x9e3779b9;
}

function nowMs() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

const featScratchCache = new Map();
function getFeatScratch(n) {
  let s = featScratchCache.get(n);
  if (!s) {
    s = createFeatScratch(n);
    featScratchCache.set(n, s);
  }
  return s;
}

const sharedFeatBuf = new Float64Array(NUM_BOARD_FEATURES);

/**
 * Per-board-radius calibration constants tuned for consistent Elo separation:
 *   Hard (2000) vs Medium (1500) ≈ +400–510 Elo
 *   Medium (1500) vs Easy (1000) ≈ +420–500 Elo
 *   Hard (2000) vs Easy (1000)   ≈ +820–940 Elo (~100% wins)
 */
export const AI_CALIBRATION = Object.freeze({
  3: Object.freeze({ qLo: 0.78, qHi: 0.87, easy: Object.freeze({ ownAdjW: 2.5, cornerW: 1.5, mlpW: 1.0, jitter: 0.15 }) }),
  4: Object.freeze({ qLo: 0.83, qHi: 0.90, easy: Object.freeze({ ownAdjW: 2.2, cornerW: 1.4, mlpW: 1.0, jitter: 0.15 }) }),
  5: Object.freeze({ qLo: 0.89, qHi: 0.94, easy: Object.freeze({ ownAdjW: 2.5, cornerW: 1.5, mlpW: 1.0, jitter: 0.15 }) }),
});

function getCalibration(radius) {
  return AI_CALIBRATION[radius] || AI_CALIBRATION[4];
}

function selectMediumMove(board, ply1, cfg, rng) {
  const lo = Math.min(ply1.length - 1, Math.floor(ply1.length * cfg.qLo));
  const hi = Math.min(ply1.length - 1, Math.floor(ply1.length * cfg.qHi));
  const idx = lo + Math.floor(rng() * (Math.max(0, hi - lo) + 1));
  return board.idxToKey[ply1[idx].idx];
}

function selectEasyMove(board, owner, me, ply1, easyCfg, rng) {
  let ownCount = 0;
  for (let i = 0; i < board.n; i++) {
    if (owner[i] === me) ownCount++;
  }
  let bestIdx = ply1[ply1.length - 1].idx;
  let bestBad = -Infinity;
  const invRadius = board.radius > 0 ? 1 / board.radius : 1;

  for (let i = 0; i < ply1.length; i++) {
    const m = ply1[i];
    const ns = board.adj[m.idx];
    let ownAdj = 0;
    let oppAdj = 0;
    for (let j = 0; j < ns.length; j++) {
      const nbOwner = owner[ns[j]];
      if (nbOwner === me) ownAdj++;
      else if (nbOwner !== 0) oppAdj++;
    }
    const corner = (6 - board.deg[m.idx]) * 0.5 + board.distFromCenter[m.idx] * invRadius * 0.5;
    const clumpBonus = ownCount > 0 ? (ownAdj > 0 ? easyCfg.ownAdjW * (1 + 0.5 * ownAdj) : -easyCfg.ownAdjW) : 0;
    const badness = easyCfg.mlpW * (1 - m.v) + easyCfg.cornerW * corner + clumpBonus - 0.25 * oppAdj + (rng() - 0.5) * easyCfg.jitter;
    if (badness > bestBad) {
      bestBad = badness;
      bestIdx = m.idx;
    }
  }
  return board.idxToKey[bestIdx];
}

/**
 * Multi-player (3P+) AI move chooser:
 * 1. Projects the board 1-vs-rest to evaluate candidates with the trained MLP.
 * 2. Applies calibrated difficulty selection ('easy'/'medium'/'hard') or legacy ('random'/'fast').
 * 3. For Hard ('hard'/'trained'/'tactical'), confirms the shortlist via UCB1 fastAutoFightMulti rollouts.
 */
function chooseMultiPlayerAIMove(state, difficulty, rng, options = {}) {
  const legal = getLegalPlacements(state);
  if (legal.length === 0) return null;
  if (legal.length === 1 || difficulty === 'random') {
    return legal[Math.floor(rng() * legal.length)];
  }

  const board = getFastBoard(state.radius);
  const owner = stateToOwnerArray(state, board);
  const featScratch = getFeatScratch(board.n);
  const me = state.currentPlayer;
  const numPlayers = state.numPlayers || 3;
  const jitter = options.jitter ?? 0.002;
  const timeBudgetMs = options.timeBudgetMs ?? 32;

  const projOwner = new Uint8Array(board.n);
  for (let i = 0; i < board.n; i++) {
    const o = owner[i];
    projOwner[i] = o === me ? 1 : o !== 0 ? 2 : 0;
  }

  const ply1 = [];
  for (let i = 0; i < board.n; i++) {
    if (owner[i] !== 0) continue;
    projOwner[i] = 1;
    const v = evalBoardValue(board, projOwner, 1, TRAINED_MLP, sharedFeatBuf, featScratch) + (rng() - 0.5) * jitter;
    projOwner[i] = 0;
    ply1.push({ idx: i, v });
  }
  ply1.sort((a, b) => b.v - a.v);

  if (ply1.length === 1) {
    return board.idxToKey[ply1[0].idx];
  }

  const cal = getCalibration(board.radius);
  if (difficulty === 'easy') {
    return selectEasyMove(board, projOwner, 1, ply1, cal.easy, rng);
  }
  if (difficulty === 'medium') {
    return selectMediumMove(board, ply1, cal, rng);
  }
  if (difficulty === 'fast') {
    return board.idxToKey[ply1[0].idx];
  }

  const shortlist = ply1.slice(0, Math.min(options.topK || 8, ply1.length));
  const numCands = shortlist.length;
  const candidateBoards = shortlist.map((cand) => {
    const o = owner.slice();
    o[cand.idx] = me;
    return o;
  });

  const visits = new Int32Array(numCands);
  const winSums = new Float64Array(numCands);
  const marginSums = new Float64Array(numCands);
  const scratch = createSimScratch(board.n);
  const start = nowMs();

  const fixedPerCand = options.rolloutsPerCandidate || 0;
  const minPerCand = fixedPerCand > 0 ? fixedPerCand : 8;
  const maxTotal = fixedPerCand > 0 ? fixedPerCand * numCands : 420;
  const exploreC = 0.7;
  let totalVisits = 0;

  const runOne = (idx) => {
    const scores = fastAutoFightMulti(board, candidateBoards[idx], numPlayers, xorshift32Seed(rng), scratch);
    const myScore = scores[me];
    let maxOther = -Infinity;
    for (let p = 1; p <= numPlayers; p++) {
      if (p !== me && scores[p] > maxOther) maxOther = scores[p];
    }
    const diff = myScore - maxOther;
    visits[idx]++;
    totalVisits++;
    if (diff > 0) winSums[idx] += 1;
    else if (diff === 0) winSums[idx] += 0.5;
    marginSums[idx] += Math.max(-100, Math.min(100, diff)) / 100;
  };

  for (let r = 0; r < minPerCand; r++) {
    for (let i = 0; i < numCands; i++) runOne(i);
    if (fixedPerCand === 0 && r >= 3 && nowMs() - start >= timeBudgetMs) break;
  }

  while (totalVisits < maxTotal) {
    if (fixedPerCand === 0 && (totalVisits & 15) === 0 && nowMs() - start >= timeBudgetMs) break;
    const logN = Math.log(totalVisits);
    let bestC = 0;
    let bestUcb = -Infinity;
    for (let i = 0; i < numCands; i++) {
      const v = visits[i];
      if (v === 0) {
        bestC = i;
        break;
      }
      const ucb = winSums[i] / v + 0.03 * (marginSums[i] / v) + exploreC * Math.sqrt(logN / v);
      if (ucb > bestUcb) {
        bestUcb = ucb;
        bestC = i;
      }
    }
    runOne(bestC);
  }

  let bestIdx = 0;
  let bestScore = -Infinity;
  for (let i = 0; i < numCands; i++) {
    const v = visits[i];
    if (v === 0) continue;
    const val = winSums[i] / v + 0.03 * (marginSums[i] / v);
    if (val > bestScore) {
      bestScore = val;
      bestIdx = i;
    }
  }
  return board.idxToKey[shortlist[bestIdx].idx];
}

/**
 * Runs fast exact UCB1 auto-fight rollouts over a list of completed-prep boards
 * (each corresponding to a candidate decision) and returns the index of the strongest candidate.
 */
function selectViaExactRollouts(board, candidateBoards, timeBudgetMs, fixedPerCand, rng) {
  const numCands = candidateBoards.length;
  if (numCands <= 1) return 0;

  const visits = new Int32Array(numCands);
  const winSums = new Float64Array(numCands);
  const marginSums = new Float64Array(numCands);
  const scratch = createSimScratch(board.n);
  const start = nowMs();

  const minPerCand = fixedPerCand > 0 ? fixedPerCand : 18;
  const maxTotal = fixedPerCand > 0 ? fixedPerCand * numCands : 2400;
  const exploreC = 0.7;
  let totalVisits = 0;

  const runOne = (idx) => {
    const { owner, me } = candidateBoards[idx];
    const diff = fastAutoFight(board, owner, xorshift32Seed(rng), scratch);
    const signed = me === 1 ? diff : -diff;
    visits[idx]++;
    totalVisits++;
    if (signed > 0) winSums[idx] += 1;
    else if (signed === 0) winSums[idx] += 0.5;
    marginSums[idx] += Math.max(-100, Math.min(100, signed)) / 100;
  };

  for (let r = 0; r < minPerCand; r++) {
    for (let i = 0; i < numCands; i++) runOne(i);
    if (fixedPerCand === 0 && r >= 5 && nowMs() - start >= timeBudgetMs) break;
  }

  while (totalVisits < maxTotal) {
    if (fixedPerCand === 0 && (totalVisits & 31) === 0 && nowMs() - start >= timeBudgetMs) break;
    const logN = Math.log(totalVisits);
    let bestC = 0;
    let bestUcb = -Infinity;
    for (let i = 0; i < numCands; i++) {
      const v = visits[i];
      if (v === 0) {
        bestC = i;
        break;
      }
      const ucb = winSums[i] / v + 0.04 * (marginSums[i] / v) + exploreC * Math.sqrt(logN / v);
      if (ucb > bestUcb) {
        bestUcb = ucb;
        bestC = i;
      }
    }
    runOne(bestC);
  }

  let bestIdx = 0;
  let bestScore = -Infinity;
  for (let i = 0; i < numCands; i++) {
    const v = visits[i];
    if (v === 0) continue;
    const val = winSums[i] / v + 0.03 * (marginSums[i] / v);
    if (val > bestScore) {
      bestScore = val;
      bestIdx = i;
    }
  }
  return bestIdx;
}

/**
 * Chooses a placement hex for the AI during the prep phase.
 *
 * difficulty:
 *   - 'easy': calibrated ~1000 Elo beginner policy (anti-MLP + clumping/edge bias)
 *   - 'medium': calibrated ~1500 Elo quantile-sampled 1-ply MLP policy
 *   - 'hard' (or 'trained'/'tactical' alias): calibrated ~2000 Elo 2-ply/3-ply Minimax
 *     using trained MLP + exact fastAutoFight UCB1 confirmation rollouts at the end of Prep
 *   - 'random': legacy uniform random empty hex
 *   - 'fast': legacy 1-ply greedy MLP evaluation
 */
export function chooseAIMove(state, difficulty = 'hard', rng = Math.random, options = {}) {
  if ((state.numPlayers || 2) > 2) {
    return chooseMultiPlayerAIMove(state, difficulty, rng, options);
  }

  const legal = getLegalPlacements(state);
  if (legal.length === 0) return null;
  if (legal.length === 1) return legal[0];
  if (difficulty === 'random') {
    return legal[Math.floor(rng() * legal.length)];
  }

  const board = getFastBoard(state.radius);
  const owner = stateToOwnerArray(state, board);
  const featScratch = getFeatScratch(board.n);
  const me = state.currentPlayer;
  const opp = 3 - me;
  const markersLeftMe = Math.max(0, state.markersPerPlayer - state.markersPlaced[me]);
  const markersLeftOpp = Math.max(0, state.markersPerPlayer - state.markersPlaced[opp]);

  const start = nowMs();
  const timeBudgetMs = options.timeBudgetMs ?? 50;
  const jitter = options.jitter ?? 0.002;

  // 1-ply evaluation of all legal moves
  const ply1 = [];
  for (let i = 0; i < board.n; i++) {
    if (owner[i] !== 0) continue;
    owner[i] = me;
    const v = evalBoardValue(board, owner, me, TRAINED_MLP, sharedFeatBuf, featScratch) + (rng() - 0.5) * jitter;
    owner[i] = 0;
    ply1.push({ idx: i, v });
  }
  ply1.sort((a, b) => b.v - a.v);

  if (ply1.length === 1) {
    return board.idxToKey[ply1[0].idx];
  }

  const cal = getCalibration(board.radius);
  if (difficulty === 'easy') {
    return selectEasyMove(board, owner, me, ply1, cal.easy, rng);
  }
  if (difficulty === 'medium') {
    return selectMediumMove(board, ply1, cal, rng);
  }
  if (difficulty === 'fast') {
    return board.idxToKey[ply1[0].idx];
  }

  const topK = options.topK || (board.radius >= 5 ? 12 : 14);

  // Case A: Final placement of Prep — run exact UCB1 fastAutoFight rollouts directly!
  if (markersLeftMe === 1 && markersLeftOpp === 0) {
    const shortlist = ply1.slice(0, Math.min(topK, ply1.length));
    const boards = shortlist.map((cand) => {
      const o = owner.slice();
      o[cand.idx] = me;
      return { owner: o, me };
    });
    const budget = Math.max(10, timeBudgetMs - (nowMs() - start));
    const winIdx = selectViaExactRollouts(board, boards, budget, options.rolloutsPerCandidate || 0, rng);
    return board.idxToKey[shortlist[winIdx].idx];
  }

  // Case B: Earlier placements — 2-ply Minimax over top K candidates
  const k = Math.min(topK, ply1.length);
  const ply2 = [];

  for (let c = 0; c < k; c++) {
    const m = ply1[c].idx;
    owner[m] = me;

    let oppBestVal = -Infinity;
    let oppBestReply = -1;
    for (let r = 0; r < board.n; r++) {
      if (owner[r] !== 0) continue;
      owner[r] = opp;
      const vo = evalBoardValue(board, owner, opp, TRAINED_MLP, sharedFeatBuf, featScratch);
      owner[r] = 0;
      if (vo > oppBestVal) {
        oppBestVal = vo;
        oppBestReply = r;
      }
    }

    owner[m] = 0;
    const myMinVal = 1 - oppBestVal;
    ply2.push({ idx: m, reply: oppBestReply, v2: myMinVal, score: myMinVal });
  }

  ply2.sort((a, b) => b.score - a.score);

  // Penultimate move (1 left for me, 1 left for opp): confirm top 5 (m, r*) pairs via exact rollouts
  if (markersLeftMe === 1 && markersLeftOpp === 1 && ply2.length > 1) {
    const topN = Math.min(5, ply2.length);
    const boards = [];
    for (let i = 0; i < topN; i++) {
      const o = owner.slice();
      o[ply2[i].idx] = me;
      if (ply2[i].reply !== -1) o[ply2[i].reply] = opp;
      boards.push({ owner: o, me });
    }
    const remainingMs = timeBudgetMs - (nowMs() - start);
    if (remainingMs > 8 || (options.rolloutsPerCandidate && options.rolloutsPerCandidate > 0)) {
      const winIdx = selectViaExactRollouts(
        board,
        boards,
        Math.max(8, remainingMs),
        options.rolloutsPerCandidate || 0,
        rng
      );
      return board.idxToKey[ply2[winIdx].idx];
    }
  }

  // Deeper lookahead: 3rd-ply follow-up for top 5 candidates within time budget
  if (markersLeftMe >= 2 && options.usePly3 !== false) {
    const top3Count = Math.min(5, ply2.length);
    for (let i = 0; i < top3Count; i++) {
      if (nowMs() - start >= timeBudgetMs && i >= 2) break;
      const cand = ply2[i];
      if (cand.reply === -1) continue;
      owner[cand.idx] = me;
      owner[cand.reply] = opp;

      let bestFollow = -Infinity;
      for (let m2 = 0; m2 < board.n; m2++) {
        if (owner[m2] !== 0) continue;
        owner[m2] = me;
        const v3 = evalBoardValue(board, owner, me, TRAINED_MLP, sharedFeatBuf, featScratch);
        owner[m2] = 0;
        if (v3 > bestFollow) bestFollow = v3;
      }

      owner[cand.reply] = 0;
      owner[cand.idx] = 0;
      if (bestFollow > -Infinity) {
        cand.score = 0.45 * cand.v2 + 0.55 * bestFollow;
      }
    }
    ply2.sort((a, b) => b.score - a.score);
  }

  return board.idxToKey[ply2[0].idx];
}
