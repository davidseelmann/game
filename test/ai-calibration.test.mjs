import test from 'node:test';
import assert from 'node:assert/strict';

import { createGame, placeMarker } from '../js/engine.js';
import { chooseAIMove } from '../js/ai.js';
import { createSimScratch, fastAutoFightMulti, getFastBoard, stateToOwnerArray } from '../js/fast-sim.js';

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function runPair(diffA, diffB, preset, games = 120, seed = 2026) {
  const rng = mulberry32(seed);
  const simScratch = createSimScratch(91);
  let wA = 0;
  let wB = 0;
  let d = 0;
  let sumW = 0;
  let sumL = 0;

  for (let g = 0; g < games; g++) {
    const state = createGame({ preset });
    const aIsP1 = g % 2 === 0;
    while (state.phase === 'prep') {
      const diff = (state.currentPlayer === 1) === aIsP1 ? diffA : diffB;
      const move = chooseAIMove(state, diff, rng, { timeBudgetMs: 12 });
      const res = placeMarker(state, move);
      assert.equal(res.ok, true);
    }
    const board = getFastBoard(state.radius);
    const owner = stateToOwnerArray(state, board);
    const scores = fastAutoFightMulti(board, owner, 2, ((rng() * 0x7fffffff) | 0) || 1, simScratch);
    const sA = aIsP1 ? scores[1] : scores[2];
    const sB = aIsP1 ? scores[2] : scores[1];
    if (sA > sB) wA++;
    else if (sB > sA) wB++;
    else d++;
    sumW += (sA + (sA > sB ? 100 : 0)) / 100;
    sumL += (sB + (sB > sA ? 100 : 0)) / 100;
  }

  const winPct = ((wA + 0.5 * d) / games) * 100;
  const eloDiff = sumW > 0 && sumL > 0 ? 400 * Math.log10(sumW / sumL) : Infinity;
  return { wA, wB, d, winPct, eloDiff };
}

test('easy, medium, and hard return valid moves across 2P and 3P on all board sizes', () => {
  const rng = mulberry32(1234);
  for (const preset of ['small', 'standard', 'large']) {
    for (const numPlayers of [2, 3]) {
      const mode = numPlayers === 3 ? 'ai-3p-hard' : 'ai-hard';
      for (const diff of ['easy', 'medium', 'hard']) {
        const state = createGame({ preset, mode, numPlayers });
        while (state.phase === 'prep') {
          const move = chooseAIMove(state, diff, rng, { timeBudgetMs: 10 });
          assert.equal(typeof move, 'string');
          assert.equal(placeMarker(state, move).ok, true);
        }
        assert.equal(state.phase, 'fighting');
      }
    }
  }
});

test('calibrated Hard (2000), Medium (1900), and Easy (1800) maintain consistent Elo gaps on standard (61)', () => {
  const hm = runPair('hard', 'medium', 'standard', 180, 701);
  const me = runPair('medium', 'easy', 'standard', 180, 702);
  const he = runPair('hard', 'easy', 'standard', 180, 703);

  console.log(`Hard vs Medium (180g): ${hm.wA}W-${hm.wB}L-${hm.d}D | win=${hm.winPct.toFixed(1)}% | eloDiff=${hm.eloDiff.toFixed(0)}`);
  console.log(`Medium vs Easy (180g): ${me.wA}W-${me.wB}L-${me.d}D | win=${me.winPct.toFixed(1)}% | eloDiff=${me.eloDiff.toFixed(0)}`);
  console.log(`Hard vs Easy   (180g): ${he.wA}W-${he.wB}L-${he.d}D | win=${he.winPct.toFixed(1)}% | eloDiff=${he.eloDiff.toFixed(0)}`);

  assert.ok(hm.eloDiff >= 40 && hm.eloDiff <= 175, `Expected Hard vs Medium Elo diff in [40, 175], got ${hm.eloDiff.toFixed(0)}`);
  assert.ok(me.eloDiff >= 40 && me.eloDiff <= 175, `Expected Medium vs Easy Elo diff in [40, 175], got ${me.eloDiff.toFixed(0)}`);
  assert.ok(he.eloDiff >= 120 && he.eloDiff <= 290, `Expected Hard vs Easy Elo diff in [120, 290], got ${he.eloDiff.toFixed(0)}`);
  assert.ok(he.eloDiff > hm.eloDiff, `Expected Hard vs Easy (${he.eloDiff.toFixed(0)}) > Hard vs Medium (${hm.eloDiff.toFixed(0)})`);
  assert.ok(he.eloDiff > me.eloDiff, `Expected Hard vs Easy (${he.eloDiff.toFixed(0)}) > Medium vs Easy (${me.eloDiff.toFixed(0)})`);
});
