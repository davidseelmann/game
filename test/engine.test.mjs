import test from 'node:test';
import assert from 'node:assert/strict';

import { generateBoard, getNeighbors, hexDistance, keyFor } from '../js/hex.js';
import {
  BLOCKED_CELL,
  buildSnakeDraftOrder,
  computeAreas,
  computeScores,
  countOwnedHexes,
  createGame,
  generateBlockedKeys,
  getLegalPlacements,
  isLegalPlacement,
  placeMarker,
  runToCompletion,
  shuffleTurnOrder,
  stepTick,
} from '../js/engine.js';
import { chooseAIMove } from '../js/ai.js';
import {
  createSimScratch,
  fastAutoFight,
  getFastBoard,
  stateToOwnerArray,
} from '../js/fast-sim.js';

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

test('board generation counts and neighbor symmetry', () => {
  const cases = [
    [3, 37],
    [4, 61],
    [5, 91],
  ];
  for (const [radius, expected] of cases) {
    const board = generateBoard(radius);
    assert.equal(board.length, expected);
    const keySet = new Set(board.map((c) => c.key));
    for (const cell of board) {
      const neighbors = getNeighbors(cell.q, cell.r, keySet);
      assert.ok(neighbors.length >= 3 && neighbors.length <= 6);
      for (const nKey of neighbors) {
        const [nq, nr] = nKey.split(',').map(Number);
        assert.equal(hexDistance(cell, { q: nq, r: nr }), 1);
        const reverse = getNeighbors(nq, nr, keySet);
        assert.ok(reverse.includes(cell.key));
      }
    }
  }
});

test('prep phase allows placing adjacent to both own and opponent markers', () => {
  const state = createGame({ preset: 'standard', blockedKeys: [] });
  const center = keyFor(0, 0);
  const res1 = placeMarker(state, center);
  assert.equal(res1.ok, true);
  assert.equal(state.currentPlayer, 2);

  // Player 2 can place directly adjacent to Player 1's marker
  const p2Key = keyFor(1, 0);
  assert.equal(isLegalPlacement(state, p2Key), true);
  const res2 = placeMarker(state, p2Key);
  assert.equal(res2.ok, true);
  assert.equal(state.currentPlayer, 2, 'Snake draft gives P2 a back-to-back 2nd pick');

  // Complete P2's back-to-back pick so turn returns to P1
  const p2Second = keyFor(2, 0);
  assert.equal(placeMarker(state, p2Second).ok, true);
  assert.equal(state.currentPlayer, 1);

  // Placing on an already-occupied hex must still be rejected
  assert.equal(isLegalPlacement(state, center), false);
  assert.equal(placeMarker(state, center).ok, false);
  assert.equal(isLegalPlacement(state, p2Key), false);
  assert.equal(placeMarker(state, p2Key).ok, false);

  // Player 1 can place directly adjacent to own marker (0,0), creating a size-2 area immediately
  const p1Adj = keyFor(-1, 0);
  assert.equal(isLegalPlacement(state, p1Adj), true);
  const res3 = placeMarker(state, p1Adj);
  assert.equal(res3.ok, true);
  const areas = computeAreas(state);
  assert.equal(areas.largestByPlayer[1], 2);
  assert.equal(areas.countByPlayer[1], 1);
  assert.equal(areas.largestByPlayer[2], 2);
  assert.equal(getLegalPlacements(state).length, state.claimableCells - 4);
});

test('prep transitions to fighting when marker quota completes', () => {
  const state = createGame({ preset: 'small', blockedKeys: [] }); // 3 markers each
  const picks = [
    keyFor(-3, 0),
    keyFor(3, 0),
    keyFor(0, -3),
    keyFor(0, 3),
    keyFor(-3, 3),
    keyFor(3, -3),
  ];

  for (let i = 0; i < picks.length; i++) {
    const res = placeMarker(state, picks[i]);
    assert.equal(res.ok, true);
    if (i < picks.length - 1) {
      assert.equal(state.phase, 'prep');
      assert.equal(res.transitionedToFight, false);
    } else {
      assert.equal(state.phase, 'fighting');
      assert.equal(res.transitionedToFight, true);
      assert.equal(res.earlyTransition, false);
    }
  }
});

test('prep finishes cleanly if board fills completely during placement', () => {
  const state = createGame({ preset: 'small', blockedKeys: [] }); // 37 hexes
  state.markersPerPlayer = 30;
  state.draftOrder = buildSnakeDraftOrder(state.turnOrder, 30);
  const rng = mulberry32(42);

  let lastRes = null;
  while (state.phase === 'prep') {
    const legal = getLegalPlacements(state);
    assert.ok(legal.length > 0);
    const pick = legal[Math.floor(rng() * legal.length)];
    lastRes = placeMarker(state, pick);
    assert.equal(lastRes.ok, true);
  }

  assert.equal(state.phase, 'finished');
  assert.equal(state.filledCells, state.claimableCells);
  assert.equal(lastRes.finished, true);
});

test('connected areas merge properly across bridges', () => {
  const state = createGame({ preset: 'small', blockedKeys: [] });
  state.cells.set('0,0', 1);
  state.cells.set('2,0', 1);
  state.cells.set('0,2', 2);

  const before = computeAreas(state);
  assert.equal(before.countByPlayer[1], 2);
  assert.equal(before.largestByPlayer[1], 1);
  assert.equal(before.countByPlayer[2], 1);

  // Connect via bridge (1,0)
  state.cells.set('1,0', 1);
  const after = computeAreas(state);
  assert.equal(after.countByPlayer[1], 1);
  assert.equal(after.largestByPlayer[1], 3);
});

test('largest areas act first each round and equal-size ties are shuffled uniformly', () => {
  const sizesBySeed = new Set();
  for (let seed = 1; seed <= 40; seed++) {
    const state = createGame({ preset: 'large', blockedKeys: [] });
    state.phase = 'fighting';
    // P1 size-3 area
    state.cells.set('0,0', 1);
    state.cells.set('1,0', 1);
    state.cells.set('2,0', 1);
    // P2 size-2 area
    state.cells.set('-3,0', 2);
    state.cells.set('-2,0', 2);
    // P1 size-1 area
    state.cells.set('0,3', 1);
    // P2 size-1 area
    state.cells.set('0,-3', 2);
    state.filledCells = 7;

    const rng = mulberry32(seed * 97);
    const ev1 = stepTick(state, rng);
    const ev2 = stepTick(state, rng);
    const ev3 = stepTick(state, rng);
    const ev4 = stepTick(state, rng);

    assert.equal(ev1.round, 1);
    assert.equal(ev1.player, 1); // size 3 must act 1st
    assert.ok(['0,0', '1,0', '2,0'].includes(ev1.fromKey));

    assert.equal(ev2.round, 1);
    assert.equal(ev2.player, 2); // size 2 must act 2nd
    assert.ok(['-3,0', '-2,0'].includes(ev2.fromKey));

    assert.equal(ev3.round, 1);
    assert.equal(ev4.round, 1);
    // The two size-1 areas must occupy positions 3 and 4 in randomized order
    assert.notEqual(ev3.player, ev4.player);
    sizesBySeed.add(`${ev3.player}-${ev4.player}`);
  }
  assert.deepEqual([...sizesBySeed].sort(), ['1-2', '2-1']);
});

test('expansion-only never attacks enemy tiles and skips hemmed-in areas cleanly', () => {
  const state = createGame({ preset: 'small', blockedKeys: [] });
  state.phase = 'fighting';
  // P1 at (0,0) surrounded on all 6 sides by P2 -> 0 empty neighbors!
  state.cells.set('0,0', 1);
  for (const nKey of state.neighborMap.get('0,0')) {
    state.cells.set(nKey, 2);
  }
  state.filledCells = 7;
  state.scores = computeScores(state);

  const ev = stepTick(state, () => 0);
  assert.ok(ev);
  assert.equal(ev.type, 'expand');
  assert.equal(ev.player, 2, 'Hemmed-in P1 area with 0 empty neighbors must be skipped');
  assert.equal(state.cells.get('0,0'), 1, 'Enemy tile must never be attacked or flipped');
  assert.equal(state.stats.clashes, 0);
  assert.equal(state.filledCells, 8);
});

test('scoring awards 1 pt per tile plus 1 bonus pt per tile in largest area (no other bonus)', () => {
  // Live prep scoring (snake draft: 1, 2, 2, 1, 1...)
  {
    const state = createGame({ preset: 'standard', blockedKeys: [] });
    placeMarker(state, '-2,0'); // P1: 1 tile + max 1 = 2
    assert.equal(state.scores[1], 2);
    placeMarker(state, '3,0'); // P2: 1 tile + max 1 = 2
    assert.equal(state.scores[2], 2);
    placeMarker(state, '3,-1'); // P2 adjacent (2nd pick): 2 tiles + max 2 = 4
    assert.equal(state.scores[2], 4);
    placeMarker(state, '0,0'); // P1 disconnected: 2 tiles + max 1 = 3
    assert.equal(state.scores[1], 3);
    placeMarker(state, '-1,0'); // P1 bridges (-2,0) & (0,0): 3 tiles + max 3 = 6!
    assert.equal(state.scores[1], 6);
  }

  // Final scoring: fewer tiles in 1 big connected area beats more tiles split into 2 smaller areas!
  {
    const state = createGame({ preset: 'small', blockedKeys: [] });
    state.phase = 'fighting';
    // Fill all except (0,0). Start all as P2, then assign P1 a 17-cell connected region:
    // r=0 divider (6 cells, leaving 0,0 open) + r=-1 (6) + r=-2 (5) = 17 connected.
    // After claiming '0,0', P1 has 18 connected tiles (18+18=36 pts) while P2 has 19 tiles
    // split into r>0 (15) and r=-3 (4) -> max=15 (19+15=34 pts).
    for (const c of state.coords) {
      if (c.key === '0,0') continue;
      state.cells.set(c.key, 2);
    }
    const p1Keys = [
      '-3,0', '-2,0', '-1,0', '1,0', '2,0', '3,0',
      '-2,-1', '-1,-1', '0,-1', '1,-1', '2,-1', '3,-1',
      '-1,-2', '0,-2', '1,-2', '2,-2', '3,-2',
    ]; // 17 cells, all connected around (0,0)
    for (const k of p1Keys) state.cells.set(k, 1);
    state.filledCells = state.claimableCells - 1;
    state.activationQueue = [{ player: 1, cells: ['1,0'], size: 1 }];

    const ev = stepTick(state, () => 0);
    assert.equal(ev.finished, true);
    assert.equal(state.phase, 'finished');
    const counts = countOwnedHexes(state);
    const areas = computeAreas(state);
    assert.equal(state.scores[1], counts[1] + areas.largestByPlayer[1]);
    assert.equal(state.scores[2], counts[2] + areas.largestByPlayer[2]);
    assert.equal(counts[1], 18);
    assert.equal(counts[2], 19);
    assert.equal(areas.largestByPlayer[1], 18);
    assert.equal(areas.largestByPlayer[2], 15);
    assert.equal(state.scores[1], 36);
    assert.equal(state.scores[2], 34);
    assert.ok(state.scores[1] > state.scores[2], `Expected P1 largest-area bonus to win (${state.scores[1]} vs ${state.scores[2]})`);
    assert.equal(state.winner, 1);
  }
});

test('snake draft generates expected 2P and 3P pick sequences', () => {
  assert.deepEqual(buildSnakeDraftOrder([1, 2], 5), [1, 2, 2, 1, 1, 2, 2, 1, 1, 2]);
  assert.deepEqual(buildSnakeDraftOrder([2, 1], 3), [2, 1, 1, 2, 2, 1]);
  assert.deepEqual(buildSnakeDraftOrder([1, 2, 3], 3), [1, 2, 3, 3, 2, 1, 1, 2, 3]);
  assert.deepEqual(buildSnakeDraftOrder([3, 1, 2], 2), [3, 1, 2, 2, 1, 3]);
});

test('6 randomly placed unclaimable tiles always form non-adjacent clusters of sizes 3, 2, and 1', () => {
  const rng = mulberry32(2026);
  for (const preset of ['small', 'standard', 'large']) {
    for (let g = 0; g < 30; g++) {
      const state = createGame({ preset, rng });
      assert.equal(state.blockedKeys.size, 6);
      assert.equal(state.blockedCount, 6);
      assert.equal(state.claimableCells, state.totalCells - 6);
      assert.equal(getLegalPlacements(state).length, state.claimableCells);

      // Verify placing on any blocked tile is rejected
      for (const bk of state.blockedKeys) {
        assert.equal(state.cells.get(bk), BLOCKED_CELL);
        assert.equal(isLegalPlacement(state, bk), false);
        assert.equal(placeMarker(state, bk).ok, false);
      }

      // BFS blocked clusters -> sizes must sort to [1, 2, 3]
      const seenB = new Set();
      const clusterSizes = [];
      for (const bk of state.blockedKeys) {
        if (seenB.has(bk)) continue;
        seenB.add(bk);
        const q = [bk];
        let qh = 0;
        while (qh < q.length) {
          const u = q[qh++];
          for (const v of state.neighborMap.get(u)) {
            if (state.blockedKeys.has(v) && !seenB.has(v)) {
              seenB.add(v);
              q.push(v);
            }
          }
        }
        clusterSizes.push(q.length);
      }
      assert.deepEqual(clusterSizes.sort((a, b) => a - b), [1, 2, 3]);

      // BFS remaining claimable cells -> must form 1 connected component
      const openKeys = state.coords.map((c) => c.key).filter((k) => !state.blockedKeys.has(k));
      const seenO = new Set([openKeys[0]]);
      const qO = [openKeys[0]];
      let qhO = 0;
      while (qhO < qO.length) {
        const u = qO[qhO++];
        for (const v of state.neighborMap.get(u)) {
          if (!state.blockedKeys.has(v) && !seenO.has(v)) {
            seenO.add(v);
            qO.push(v);
          }
        }
      }
      assert.equal(seenO.size, state.claimableCells, 'All claimable cells must remain connected');
    }
  }
});

test('border-only selection never emits duds on a 7-hex flower and handles same-round engulfment', () => {
  const flower = ['0,0', '1,0', '1,-1', '0,-1', '-1,0', '-1,1', '0,1'];
  const flowerSet = new Set(flower);
  const expectedBorder = new Set();
  const baseBoard = createGame({ preset: 'small', blockedKeys: [] });
  for (const k of flower) {
    for (const nKey of baseBoard.neighborMap.get(k)) {
      if (!flowerSet.has(nKey)) expectedBorder.add(nKey);
    }
  }
  assert.equal(expectedBorder.size, 12);

  const seenTargets = new Set();
  for (let i = 0; i < 100; i++) {
    const state = createGame({ preset: 'small', blockedKeys: [] });
    state.phase = 'fighting';
    for (const k of flower) state.cells.set(k, 1);
    state.filledCells = flower.length;
    state.scores = computeScores(state);
    state.round = 1;
    state.activationQueue = [{ player: 1, cells: flower.slice(), size: flower.length }];

    const rVal = i / 100;
    const ev = stepTick(state, () => rVal);
    assert.ok(ev);
    assert.notEqual(ev.type, 'self');
    assert.equal(state.stats.selfMoves, 0);
    assert.ok(expectedBorder.has(ev.toKey), `Unexpected target ${ev.toKey}`);
    assert.ok(flowerSet.has(ev.fromKey), `Unexpected fromKey ${ev.fromKey}`);
    assert.ok(state.neighborMap.get(ev.toKey).includes(ev.fromKey));
    seenTargets.add(ev.toKey);
  }
  assert.equal(seenTargets.size, 12, 'Expected uniform RNG sweep to cover all 12 outer border hexes');

  // Same-round merge engulfment fallback
  const engulfed = createGame({ preset: 'small', blockedKeys: [] });
  engulfed.phase = 'fighting';
  for (const k of flower) engulfed.cells.set(k, 1);
  engulfed.filledCells = flower.length;
  engulfed.scores = computeScores(engulfed);
  engulfed.round = 1;
  engulfed.activationQueue = [{ player: 1, cells: ['0,0'], size: 1 }];

  const ev = stepTick(engulfed, () => 0.25);
  assert.ok(ev);
  assert.equal(ev.type, 'expand');
  assert.equal(engulfed.stats.selfMoves, 0);
  assert.ok(expectedBorder.has(ev.toKey), `Expected engulfed fallback target on live outer border, got ${ev.toKey}`);
  assert.ok(flowerSet.has(ev.fromKey));
  assert.ok(engulfed.neighborMap.get(ev.toKey).includes(ev.fromKey));
});

test('per-area activation gives each connected area exactly 1 activation per round', () => {
  const state = createGame({ preset: 'standard', blockedKeys: [] });
  state.phase = 'fighting';
  // P1 has 3 separate size-1 areas
  state.cells.set('-3,0', 1);
  state.cells.set('0,-3', 1);
  state.cells.set('3,-3', 1);
  // P2 has 1 connected size-3 area
  state.cells.set('0,2', 2);
  state.cells.set('1,2', 2);
  state.cells.set('2,2', 2);
  state.filledCells = 6;
  state.scores = computeScores(state);

  const rng = mulberry32(77);
  let p1Acts = 0;
  let p2Acts = 0;

  for (let i = 0; i < 4; i++) {
    const ev = stepTick(state, rng);
    assert.equal(ev.round, 1);
    if (i === 0) assert.equal(ev.player, 2, 'Largest area (P2 size-3) must act first');
    if (ev.player === 1) p1Acts += 1;
    else p2Acts += 1;
  }

  assert.equal(state.round, 1);
  assert.equal(state.activationQueue.length, 0);
  assert.equal(p1Acts, 3);
  assert.equal(p2Acts, 1);
});

test('fastAutoFight matches engine.js runToCompletion statistically', () => {
  const blockedKeys = ['0,0', '1,0', '1,-1', '-3,2', '-3,3', '3,-3'];
  const state = createGame({ preset: 'standard', blockedKeys });
  const p1Coords = ['-2,0', '-1,0', '0,-2', '0,-3', '-2,2'];
  const p2Coords = ['2,0', '3,0', '0,2', '-1,2', '2,-2'];
  for (const k of p1Coords) {
    state.cells.set(k, 1);
    state.filledCells += 1;
  }
  for (const k of p2Coords) {
    state.cells.set(k, 2);
    state.filledCells += 1;
  }
  state.scores = computeScores(state);
  state.phase = 'fighting';

  const rng = mulberry32(555);
  const N = 300;
  let engWins1 = 0;
  for (let i = 0; i < N; i++) {
    const clone = createGame({ preset: 'standard', blockedKeys });
    clone.cells = new Map(state.cells);
    clone.filledCells = state.filledCells;
    clone.scores = { ...state.scores };
    clone.phase = 'fighting';
    const summary = runToCompletion(clone, rng);
    if (summary.winner === 1) engWins1 += 1;
  }

  const board = getFastBoard(4);
  const owner = stateToOwnerArray(state, board);
  const scratch = createSimScratch(board.n);
  let fastWins1 = 0;
  for (let i = 0; i < N; i++) {
    const diff = fastAutoFight(board, owner, (i + 1) * 2654435761, scratch);
    if (diff > 0) fastWins1 += 1;
  }

  const engRate = engWins1 / N;
  const fastRate = fastWins1 / N;
  console.log(`Equivalence check (${N}g): engine=${(engRate * 100).toFixed(1)}% vs fastAutoFight=${(fastRate * 100).toFixed(1)}%`);
  assert.ok(Math.abs(engRate - fastRate) < 0.1, `Expected rates within 10%, got ${engRate} vs ${fastRate}`);
});

test('Monte Carlo full games terminate cleanly with largest-area bonus scores and 6 untouched obstacles', () => {
  const rng = mulberry32(1337);
  const presets = ['small', 'standard', 'large'];

  for (const preset of presets) {
    for (let g = 0; g < 20; g++) {
      const state = createGame({ preset, rng });
      const initialBlocked = Array.from(state.blockedKeys);
      assert.equal(initialBlocked.length, 6);
      while (state.phase === 'prep') {
        const move = chooseAIMove(state, 'fast', rng);
        const res = placeMarker(state, move);
        assert.equal(res.ok, true);
      }

      const summary = runToCompletion(state, rng);
      assert.equal(state.phase, 'finished');
      assert.equal(summary.winReason, 'filled');
      assert.equal(summary.filledCells, summary.claimableCells);
      assert.equal(summary.blockedCount, 6);
      for (const bk of initialBlocked) {
        assert.equal(state.cells.get(bk), BLOCKED_CELL, 'Blocked tile must stay unclaimable');
      }
      assert.equal(summary.stats.clashes, 0);
      assert.equal(summary.stats.selfMoves, 0);

      const counts = countOwnedHexes(state);
      const areas = computeAreas(state);
      assert.equal(summary.scores[1], counts[1] + areas.largestByPlayer[1]);
      assert.equal(summary.scores[2], counts[2] + areas.largestByPlayer[2]);
      assert.equal(counts[1] + counts[2], summary.claimableCells);
      assert.equal(
        summary.winner,
        summary.scores[1] > summary.scores[2] ? 1 : summary.scores[2] > summary.scores[1] ? 2 : 0
      );
    }
  }
});

test('trained AI and fast AI beat random AI decisively with low move latency', () => {
  const rng = mulberry32(9001);

  // Fast AI vs Random AI (100 games)
  {
    let fastWins = 0;
    let randomWins = 0;
    let draws = 0;
    for (let g = 0; g < 100; g++) {
      const state = createGame({ preset: 'standard' });
      const aiPlayer = g % 2 === 0 ? 1 : 2;
      while (state.phase === 'prep') {
        const diff = state.currentPlayer === aiPlayer ? 'fast' : 'random';
        const move = chooseAIMove(state, diff, rng);
        assert.equal(placeMarker(state, move).ok, true);
      }
      const summary = runToCompletion(state, rng);
      if (summary.winner === aiPlayer) fastWins += 1;
      else if (summary.winner === 0) draws += 1;
      else randomWins += 1;
    }
    const pct = ((fastWins + draws * 0.5) / 100) * 100;
    console.log(`Fast AI vs Random (100g): ${fastWins}W - ${randomWins}L - ${draws}D (${pct.toFixed(1)}%)`);
    assert.ok(pct > 70, `Expected Fast AI > 70% vs Random, got ${pct.toFixed(1)}%`);
  }

  // Trained AI vs Random AI (60 games) + latency check
  {
    let trainedWins = 0;
    let randomWins = 0;
    let draws = 0;
    let totalMs = 0;
    let moves = 0;
    for (let g = 0; g < 60; g++) {
      const state = createGame({ preset: 'standard' });
      const aiPlayer = g % 2 === 0 ? 1 : 2;
      while (state.phase === 'prep') {
        if (state.currentPlayer === aiPlayer) {
          const t0 = performance.now();
          const move = chooseAIMove(state, 'trained', rng, { timeBudgetMs: 40 });
          totalMs += performance.now() - t0;
          moves += 1;
          assert.equal(placeMarker(state, move).ok, true);
        } else {
          const move = chooseAIMove(state, 'random', rng);
          assert.equal(placeMarker(state, move).ok, true);
        }
      }
      const summary = runToCompletion(state, rng);
      if (summary.winner === aiPlayer) trainedWins += 1;
      else if (summary.winner === 0) draws += 1;
      else randomWins += 1;
    }
    const pct = ((trainedWins + draws * 0.5) / 60) * 100;
    const avgMs = totalMs / moves;
    console.log(`Trained AI vs Random (60g): ${trainedWins}W - ${randomWins}L - ${draws}D (${pct.toFixed(1)}%, avg ${avgMs.toFixed(1)}ms/move)`);
    assert.ok(pct > 75, `Expected Trained AI > 75% vs Random, got ${pct.toFixed(1)}%`);
    assert.ok(avgMs < 80, `Expected Trained AI < 80ms/move on Standard, got ${avgMs.toFixed(1)}ms`);
  }

  // Latency check on Large (91)
  {
    let totalMs = 0;
    let moves = 0;
    for (let g = 0; g < 4; g++) {
      const state = createGame({ preset: 'large' });
      while (state.phase === 'prep') {
        if (state.currentPlayer === 1) {
          const t0 = performance.now();
          const move = chooseAIMove(state, 'trained', rng, { timeBudgetMs: 45 });
          totalMs += performance.now() - t0;
          moves += 1;
          assert.equal(placeMarker(state, move).ok, true);
        } else {
          const move = chooseAIMove(state, 'fast', rng);
          assert.equal(placeMarker(state, move).ok, true);
        }
      }
    }
    const avgMs = totalMs / moves;
    console.log(`Trained AI Large (91) latency: avg ${avgMs.toFixed(1)}ms/move`);
    assert.ok(avgMs < 120, `Expected Trained AI < 120ms/move on Large, got ${avgMs.toFixed(1)}ms`);
  }
});

test('3-player prep follows snake draft 1 -> 2 -> 3 -> 3 -> 2 -> 1 -> 1 -> 2 -> 3 and scores largest area bonus', () => {
  const state = createGame({ preset: 'small', mode: 'ai-3p', blockedKeys: [] });
  assert.equal(state.numPlayers, 3);
  assert.deepEqual(state.markersPlaced, { 1: 0, 2: 0, 3: 0 });
  assert.deepEqual(state.scores, { 1: 0, 2: 0, 3: 0 });

  const picks = [
    keyFor(-3, 0),
    keyFor(3, 0),
    keyFor(0, -3),
    keyFor(0, 3),
    keyFor(-3, 3),
    keyFor(3, -3),
    keyFor(-2, 0),
    keyFor(2, 0),
    keyFor(0, -2),
  ];

  const expectedPlayer = [1, 2, 3, 3, 2, 1, 1, 2, 3];
  for (let i = 0; i < picks.length; i++) {
    assert.equal(state.currentPlayer, expectedPlayer[i]);
    const res = placeMarker(state, picks[i]);
    assert.equal(res.ok, true);
    if (i < picks.length - 1) {
      assert.equal(state.phase, 'prep');
      assert.equal(res.transitionedToFight, false);
    } else {
      assert.equal(state.phase, 'fighting');
      assert.equal(res.transitionedToFight, true);
    }
  }
  assert.deepEqual(state.markersPlaced, { 1: 3, 2: 3, 3: 3 });
  const counts = countOwnedHexes(state);
  const areas = computeAreas(state);
  for (let p = 1; p <= 3; p++) {
    assert.equal(state.scores[p], counts[p] + areas.largestByPlayer[p]);
  }
});

test('3-player expansion-only never attacks enemy tiles and fills board cleanly', () => {
  const state = createGame({ preset: 'small', mode: 'ai-3p', blockedKeys: [] });
  state.phase = 'fighting';
  state.cells.set('0,0', 1); // surrounded on 4 sides by P2/P3, 2 empty
  state.cells.set('-1,0', 2);
  state.cells.set('1,0', 3);
  state.cells.set('0,-1', 2);
  state.cells.set('0,1', 3);
  state.filledCells = 5;
  state.scores = computeScores(state);

  const summary = runToCompletion(state, mulberry32(303));
  assert.equal(summary.winReason, 'filled');
  assert.equal(summary.filledCells, summary.claimableCells);
  assert.equal(summary.stats.clashes, 0);
  const counts = countOwnedHexes(state);
  const areas = computeAreas(state);
  for (let p = 1; p <= 3; p++) {
    assert.equal(summary.scores[p], counts[p] + areas.largestByPlayer[p]);
  }
});

test('3-player winner and tied-for-first draw finalize properly on board fill with largest-area bonus', () => {
  // Unique winner P3
  {
    const state = createGame({ preset: 'small', mode: 'ai-3p', blockedKeys: [] });
    state.phase = 'fighting';
    for (const c of state.coords) {
      if (c.key === '1,0') continue;
      if (c.key === '0,0') state.cells.set(c.key, 1);
      else if (c.q < 0) state.cells.set(c.key, 2);
      else state.cells.set(c.key, 3);
    }
    state.filledCells = state.claimableCells - 1;
    state.activationQueue = [{ player: 1, cells: ['0,0'], size: 1 }];
    const ev = stepTick(state, () => 0);
    assert.equal(ev.finished, true);
    assert.equal(state.phase, 'finished');
    assert.equal(state.winReason, 'filled');
    assert.equal(state.winner, 3);
    const counts = countOwnedHexes(state);
    const areas = computeAreas(state);
    assert.equal(state.scores[3], counts[3] + areas.largestByPlayer[3]);
  }

  // Exact tie check
  {
    const state = createGame({ preset: 'small', mode: 'ai-3p', blockedKeys: [] });
    state.phase = 'fighting';
    const keys = state.coords.map((c) => c.key).filter((k) => k !== '0,0' && k !== '1,0');
    state.cells.set('0,0', 1);
    for (let i = 0; i < keys.length; i++) {
      state.cells.set(keys[i], i < 13 ? 1 : i < 28 ? 3 : 2);
    }
    state.filledCells = state.claimableCells - 1;
    state.activationQueue = [{ player: 1, cells: ['0,0'], size: 1 }];
    const ev = stepTick(state, () => 0);
    assert.equal(ev.finished, true);
    assert.equal(state.phase, 'finished');
    const counts = countOwnedHexes(state);
    const areas = computeAreas(state);
    for (let p = 1; p <= 3; p++) {
      assert.equal(state.scores[p], counts[p] + areas.largestByPlayer[p]);
    }
    const maxS = Math.max(state.scores[1], state.scores[2], state.scores[3]);
    const winners = [1, 2, 3].filter((p) => state.scores[p] === maxS);
    assert.equal(state.winner, winners.length === 1 ? winners[0] : 0);
  }
});

test('3-player AI plays full games cleanly with low latency on large (91) boards', () => {
  const rng = mulberry32(999);
  let totalMs = 0;
  let moves = 0;

  for (let g = 0; g < 6; g++) {
    const preset = g < 3 ? 'standard' : 'large';
    const state = createGame({ preset, mode: 'ai-3p', rng });
    assert.equal(state.blockedKeys.size, 6);
    while (state.phase === 'prep') {
      const t0 = performance.now();
      const move = chooseAIMove(state, 'trained', rng, { timeBudgetMs: 30 });
      totalMs += performance.now() - t0;
      moves += 1;
      assert.ok(move, 'Expected a legal 3P AI move');
      assert.equal(placeMarker(state, move).ok, true);
    }
    const summary = runToCompletion(state, rng);
    assert.equal(summary.winReason, 'filled');
    assert.equal(summary.filledCells, summary.claimableCells);
    assert.equal(summary.blockedCount, 6);
    assert.equal(summary.stats.clashes, 0);
    const counts = countOwnedHexes(state);
    const areas = computeAreas(state);
    assert.equal(counts[1] + counts[2] + counts[3], summary.claimableCells);
    for (let p = 1; p <= 3; p++) {
      assert.equal(summary.scores[p], counts[p] + areas.largestByPlayer[p]);
    }
    assert.ok(summary.winner >= 0 && summary.winner <= 3);
    assert.equal(summary.stats.selfMoves, 0);
  }

  const avgMs = totalMs / moves;
  console.log(`3P AI avg latency: ${avgMs.toFixed(1)}ms/move across ${moves} moves`);
  assert.ok(avgMs < 80, `Expected 3P AI < 80ms/move, got ${avgMs.toFixed(1)}ms`);
});

test('shuffleTurnOrder and randomizeOrder cover all 2P and 3P permutations', () => {
  const rng2 = mulberry32(42);
  const seen2 = new Set();
  for (let i = 0; i < 60; i++) {
    const order = shuffleTurnOrder(2, rng2);
    assert.equal(order.length, 2);
    seen2.add(order.join(','));
  }
  assert.deepEqual([...seen2].sort(), ['1,2', '2,1']);

  const rng3 = mulberry32(101);
  const seen3 = new Set();
  for (let i = 0; i < 180; i++) {
    const order = shuffleTurnOrder(3, rng3);
    assert.equal(order.length, 3);
    seen3.add(order.join(','));
  }
  assert.deepEqual([...seen3].sort(), ['1,2,3', '1,3,2', '2,1,3', '2,3,1', '3,1,2', '3,2,1']);

  const starters = new Set();
  const rngGame = mulberry32(777);
  for (let i = 0; i < 80; i++) {
    const st = createGame({ preset: 'small', mode: 'ai-3p-easy', randomizeOrder: true, rng: rngGame });
    assert.equal(st.currentPlayer, st.startingPlayer);
    assert.equal(st.turnOrder[0], st.startingPlayer);
    starters.add(st.startingPlayer);
  }
  assert.deepEqual([...starters].sort(), [1, 2, 3]);
});

test('explicit turnOrder follows snake draft accurately in 2P and 3P and transitions cleanly', () => {
  // 2P reversed order [2, 1] -> [2, 1, 1, 2, 2, 1]
  {
    const state = createGame({ preset: 'small', turnOrder: [2, 1], blockedKeys: [] });
    assert.deepEqual(state.turnOrder, [2, 1]);
    assert.equal(state.startingPlayer, 2);
    assert.equal(state.currentPlayer, 2);
    const picks = [keyFor(-3, 0), keyFor(3, 0), keyFor(0, -3), keyFor(0, 3), keyFor(-3, 3), keyFor(3, -3)];
    const expected = [2, 1, 1, 2, 2, 1];
    for (let i = 0; i < picks.length; i++) {
      assert.equal(state.currentPlayer, expected[i]);
      const res = placeMarker(state, picks[i]);
      assert.equal(res.ok, true);
      assert.equal(res.player, expected[i]);
      assert.equal(res.transitionedToFight, i === picks.length - 1);
    }
    assert.equal(state.phase, 'fighting');
  }

  // 3P custom order [3, 1, 2] and [2, 3, 1]
  for (const order of [[3, 1, 2], [2, 3, 1]]) {
    const state = createGame({ preset: 'small', mode: 'ai-3p', turnOrder: order, blockedKeys: [] });
    assert.deepEqual(state.turnOrder, order);
    assert.equal(state.startingPlayer, order[0]);
    const expected = buildSnakeDraftOrder(order, 3);
    const picks = [
      keyFor(-3, 0), keyFor(3, 0), keyFor(0, -3),
      keyFor(0, 3), keyFor(-3, 3), keyFor(3, -3),
      keyFor(-2, 0), keyFor(2, 0), keyFor(0, -2),
    ];
    for (let i = 0; i < picks.length; i++) {
      assert.equal(state.currentPlayer, expected[i]);
      const res = placeMarker(state, picks[i]);
      assert.equal(res.ok, true);
      assert.equal(res.player, expected[i]);
      assert.equal(res.transitionedToFight, i === picks.length - 1);
    }
    assert.equal(state.phase, 'fighting');
    assert.deepEqual(state.markersPlaced, { 1: 3, 2: 3, 3: 3 });
  }
});

test('3P AI handles moving first on a board with obstacles cleanly and quickly', () => {
  const rng = mulberry32(314);
  for (const diff of ['easy', 'medium', 'hard']) {
    const state = createGame({ preset: 'standard', mode: `ai-3p-${diff}`, turnOrder: [2, 3, 1], rng });
    const t0 = performance.now();
    const move = chooseAIMove(state, diff, rng);
    const dt = performance.now() - t0;
    assert.ok(state.validKeys.has(move), `Expected valid hex for 3P ${diff}, got ${move}`);
    assert.ok(!state.blockedKeys.has(move), `AI must never pick a blocked hex`);
    assert.ok(dt < 200, `Expected fast 3P ${diff} opening move, took ${dt.toFixed(1)}ms`);
    const res = placeMarker(state, move);
    assert.equal(res.ok, true);
    assert.equal(res.player, 2);
    assert.equal(state.currentPlayer, 3);
  }
});


