import test from 'node:test';
import assert from 'node:assert/strict';

import { generateBoard, getNeighbors, hexDistance, keyFor } from '../js/hex.js';
import {
  computeAreas,
  createGame,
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
  const state = createGame({ preset: 'standard' });
  const center = keyFor(0, 0);
  const res1 = placeMarker(state, center);
  assert.equal(res1.ok, true);
  assert.equal(state.currentPlayer, 2);

  // Player 2 can place directly adjacent to Player 1's marker
  const p2Key = keyFor(1, 0);
  assert.equal(isLegalPlacement(state, p2Key), true);
  const res2 = placeMarker(state, p2Key);
  assert.equal(res2.ok, true);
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
  assert.equal(areas.largestByPlayer[2], 1);
  assert.equal(getLegalPlacements(state).length, state.totalCells - 3);
});

test('prep transitions to fighting when marker quota completes', () => {
  const state = createGame({ preset: 'small' }); // 3 markers each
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
  const state = createGame({ preset: 'small' }); // 37 hexes
  state.markersPerPlayer = 30;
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
  assert.equal(state.filledCells, state.totalCells);
  assert.equal(lastRes.finished, true);
});

test('connected areas merge properly across bridges', () => {
  const state = createGame({ preset: 'small' });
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

test('clash awards 1 point only on successful attacks (attacker >= defender), ties go to attacker, unsuccessful attacks award 0, and tiles do not flip', () => {
  // Attacker larger than defender
  {
    const state = createGame({ preset: 'small' });
    state.phase = 'fighting';
    state.cells.set('0,0', 1);
    state.cells.set('-1,0', 1);
    state.cells.set('1,0', 2);
    state.filledCells = 3;
    state.round = 1;
    state.activationQueue = [{ player: 1, cells: ['-1,0', '0,0'] }];

    // Target '1,0' explicitly by scanning RNG values
    let ev = null;
    for (let i = 0; i < 40; i++) {
      const clone = createGame({ preset: 'small' });
      clone.phase = 'fighting';
      clone.cells.set('0,0', 1);
      clone.cells.set('-1,0', 1);
      clone.cells.set('1,0', 2);
      clone.filledCells = 3;
      clone.round = 1;
      clone.activationQueue = [{ player: 1, cells: ['-1,0', '0,0'] }];
      const rVal = i / 40;
      const cand = stepTick(clone, () => rVal);
      if (cand.toKey === '1,0') {
        ev = cand;
        assert.equal(ev.type, 'clash');
        assert.equal(ev.player, 1);
        assert.equal(ev.fromKey, '0,0');
        assert.equal(ev.attackerSize, 2);
        assert.equal(ev.defenderSize, 1);
        assert.equal(ev.attackerWins, true);
        assert.equal(ev.pointWinner, 1);
        assert.equal(ev.isTieWin, false);
        assert.equal(clone.scores[1], 1);
        assert.equal(clone.scores[2], 0);
        assert.equal(clone.stats.clashes, 1);
        assert.equal(clone.stats.wins[1], 1);
        assert.equal(clone.stats.wins[2], 0);
        // Ownership must NOT flip
        assert.equal(clone.cells.get('1,0'), 2);
        assert.equal(clone.cells.get('0,0'), 1);
        break;
      }
    }
    assert.ok(ev, 'Expected to hit enemy border cell 1,0');
  }

  // Defender larger than attacker -> unsuccessful attack awards 0 to BOTH players
  {
    const state = createGame({ preset: 'small' });
    state.phase = 'fighting';
    state.cells.set('0,0', 1);
    state.cells.set('1,0', 2);
    state.cells.set('2,0', 2);
    state.filledCells = 3;
    state.round = 1;
    state.activationQueue = [{ player: 1, cells: ['0,0'] }];

    const ev = stepTick(state, () => 0); // neighbor index 0 -> '1,0'
    assert.equal(ev.type, 'clash');
    assert.equal(ev.toKey, '1,0');
    assert.equal(ev.attackerSize, 1);
    assert.equal(ev.defenderSize, 2);
    assert.equal(ev.attackerWins, false);
    assert.equal(ev.pointWinner, null);
    assert.equal(ev.isTieWin, false);
    assert.equal(state.scores[1], 0);
    assert.equal(state.scores[2], 0);
    assert.equal(state.stats.clashes, 1);
    assert.equal(state.stats.wins[1], 0);
    assert.equal(state.stats.wins[2], 0);
    assert.equal(state.cells.get('0,0'), 1);
    assert.equal(state.cells.get('1,0'), 2);
  }

  // Tie goes to attacker
  {
    const state = createGame({ preset: 'small' });
    state.phase = 'fighting';
    state.cells.set('0,0', 1);
    state.cells.set('-1,0', 2);
    state.filledCells = 2;
    state.round = 1;
    state.activationQueue = [{ player: 2, cells: ['-1,0'] }];

    // For '-1,0', direction [1,0] is index 0 -> neighbor '0,0'
    const ev = stepTick(state, () => 0);
    assert.equal(ev.type, 'clash');
    assert.equal(ev.player, 2);
    assert.equal(ev.toKey, '0,0');
    assert.equal(ev.attackerSize, 1);
    assert.equal(ev.defenderSize, 1);
    assert.equal(ev.attackerWins, true);
    assert.equal(ev.pointWinner, 2);
    assert.equal(ev.isTieWin, true);
    assert.equal(state.scores[2], 1);
    assert.equal(state.scores[1], 0);
    assert.equal(state.stats.clashes, 1);
    assert.equal(state.stats.wins[2], 1);
    assert.equal(state.stats.tieWins[2], 1);
    assert.equal(state.cells.get('0,0'), 1);
    assert.equal(state.cells.get('-1,0'), 2);
  }
});

test('border-only selection never emits duds on a 7-hex flower and handles same-round engulfment', () => {
  const flower = ['0,0', '1,0', '1,-1', '0,-1', '-1,0', '-1,1', '0,1'];
  const flowerSet = new Set(flower);
  const expectedBorder = new Set();
  const baseBoard = createGame({ preset: 'small' });
  for (const k of flower) {
    for (const nKey of baseBoard.neighborMap.get(k)) {
      if (!flowerSet.has(nKey)) expectedBorder.add(nKey);
    }
  }
  assert.equal(expectedBorder.size, 12);

  const seenTargets = new Set();
  for (let i = 0; i < 100; i++) {
    const state = createGame({ preset: 'small' });
    state.phase = 'fighting';
    for (const k of flower) state.cells.set(k, 1);
    state.filledCells = flower.length;
    state.round = 1;
    state.activationQueue = [{ player: 1, cells: flower.slice() }];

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

  // Same-round merge engulfment fallback: snapshot contains only (0,0),
  // but all 6 neighbors of (0,0) were filled by P1 earlier in the same round.
  const engulfed = createGame({ preset: 'small' });
  engulfed.phase = 'fighting';
  for (const k of flower) engulfed.cells.set(k, 1);
  engulfed.filledCells = flower.length;
  engulfed.round = 1;
  engulfed.activationQueue = [{ player: 1, cells: ['0,0'] }];

  const ev = stepTick(engulfed, () => 0.25);
  assert.ok(ev);
  assert.notEqual(ev.type, 'self');
  assert.equal(ev.type, 'expand');
  assert.equal(engulfed.stats.selfMoves, 0);
  assert.ok(expectedBorder.has(ev.toKey), `Expected engulfed fallback target on live outer border, got ${ev.toKey}`);
  assert.ok(flowerSet.has(ev.fromKey));
  assert.ok(engulfed.neighborMap.get(ev.toKey).includes(ev.fromKey));
});

test('per-area activation gives each connected area exactly 1 activation per round', () => {
  const state = createGame({ preset: 'standard' });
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

  const rng = mulberry32(77);
  let p1Acts = 0;
  let p2Acts = 0;

  for (let i = 0; i < 4; i++) {
    const ev = stepTick(state, rng);
    assert.equal(ev.round, 1);
    if (ev.player === 1) p1Acts += 1;
    else p2Acts += 1;
  }

  assert.equal(state.round, 1);
  assert.equal(state.activationQueue.length, 0);
  assert.equal(p1Acts, 3);
  assert.equal(p2Acts, 1);
});

test('fastAutoFight matches engine.js runToCompletion statistically', () => {
  const state = createGame({ preset: 'standard' });
  const p1Coords = ['0,0', '1,0', '2,0', '-1,0', '-2,0'];
  const p2Coords = ['0,1', '1,1', '0,2', '-1,2', '1,-1'];
  for (const k of p1Coords) {
    state.cells.set(k, 1);
    state.filledCells += 1;
  }
  for (const k of p2Coords) {
    state.cells.set(k, 2);
    state.filledCells += 1;
  }
  state.phase = 'fighting';

  const rng = mulberry32(555);
  const N = 300;
  let engWins1 = 0;
  for (let i = 0; i < N; i++) {
    const clone = createGame({ preset: 'standard' });
    clone.cells = new Map(state.cells);
    clone.filledCells = state.filledCells;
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

test('Monte Carlo full games terminate with full boards and consistent stats', () => {
  const rng = mulberry32(1337);
  const presets = ['small', 'standard', 'large'];

  for (const preset of presets) {
    for (let g = 0; g < 20; g++) {
      const state = createGame({ preset });
      while (state.phase === 'prep') {
        const move = chooseAIMove(state, 'fast', rng);
        const res = placeMarker(state, move);
        assert.equal(res.ok, true);
      }

      const summary = runToCompletion(state, rng);
      assert.equal(state.phase, 'finished');
      assert.equal(summary.filledCells, summary.totalCells);
      assert.ok(summary.stats.wins[1] + summary.stats.wins[2] <= summary.stats.clashes);
      assert.equal(summary.stats.selfMoves, 0);
      assert.equal(summary.scores[1], summary.stats.wins[1]);
      assert.equal(summary.scores[2], summary.stats.wins[2]);
      assert.ok(summary.winner === 0 || summary.winner === 1 || summary.winner === 2);

      for (const owner of state.cells.values()) {
        assert.ok(owner === 1 || owner === 2);
      }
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

test('3-player prep cycles 1 -> 2 -> 3 and transitions cleanly to fighting', () => {
  const state = createGame({ preset: 'small', mode: 'ai-3p' });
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

  const expectedPlayer = [1, 2, 3, 1, 2, 3, 1, 2, 3];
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
});

test('3-player clash awards points only on successful attacks (unsuccessful attack scores 0 for everyone)', () => {
  // P2 size-1 at (0,0) attacks P3 size-2 at (1,0),(2,0) -> unsuccessful, 0 points to all
  {
    const state = createGame({ preset: 'small', mode: 'ai-3p' });
    state.phase = 'fighting';
    state.cells.set('-3,0', 1);
    state.cells.set('0,0', 2);
    state.cells.set('1,0', 3);
    state.cells.set('2,0', 3);
    state.filledCells = 4;
    state.round = 1;
    state.activationQueue = [{ player: 2, cells: ['0,0'] }];

    const ev = stepTick(state, () => 0); // neighbor index 0 -> (1,0)
    assert.equal(ev.type, 'clash');
    assert.equal(ev.player, 2);
    assert.equal(ev.toKey, '1,0');
    assert.equal(ev.attackerWins, false);
    assert.equal(ev.pointWinner, null);
    assert.equal(state.scores[1], 0);
    assert.equal(state.scores[2], 0);
    assert.equal(state.scores[3], 0);
    assert.equal(state.stats.clashes, 1);
    assert.equal(state.stats.wins[1], 0);
    assert.equal(state.stats.wins[2], 0);
    assert.equal(state.stats.wins[3], 0);
    assert.equal(state.cells.get('0,0'), 2);
    assert.equal(state.cells.get('1,0'), 3);
  }

  // P3 size-2 at (1,0),(2,0) attacks P2 size-1 at (0,0) -> successful, credits P3 only
  {
    let hit = false;
    for (let i = 0; i < 40; i++) {
      const state = createGame({ preset: 'small', mode: 'ai-3p' });
      state.phase = 'fighting';
      state.cells.set('-3,0', 1);
      state.cells.set('0,0', 2);
      state.cells.set('1,0', 3);
      state.cells.set('2,0', 3);
      state.filledCells = 4;
      state.round = 1;
      state.activationQueue = [{ player: 3, cells: ['1,0', '2,0'] }];
      const rVal = i / 40;
      const ev = stepTick(state, () => rVal);
      if (ev.toKey === '0,0') {
        hit = true;
        assert.equal(ev.type, 'clash');
        assert.equal(ev.player, 3);
        assert.equal(ev.attackerWins, true);
        assert.equal(ev.pointWinner, 3);
        assert.equal(state.scores[1], 0);
        assert.equal(state.scores[2], 0);
        assert.equal(state.scores[3], 1);
        assert.equal(state.stats.wins[3], 1);
        assert.equal(state.cells.get('0,0'), 2);
        assert.equal(state.cells.get('1,0'), 3);
        break;
      }
    }
    assert.ok(hit, 'Expected P3 to hit P2 at 0,0');
  }
});

test('3-player winner and tied-for-first draw finalize properly', () => {
  // Unique winner P3
  {
    const state = createGame({ preset: 'small', mode: 'ai-3p' });
    state.phase = 'fighting';
    state.filledCells = state.totalCells - 1;
    state.cells.set('0,0', 1);
    state.scores = { 1: 4, 2: 7, 3: 11 };
    state.activationQueue = [{ player: 1, cells: ['0,0'] }];
    for (const [k, v] of state.cells.entries()) {
      if (v === null && k !== '1,0') state.cells.set(k, 2);
    }
    const ev = stepTick(state, () => 0);
    assert.equal(ev.finished, true);
    assert.equal(state.phase, 'finished');
    assert.equal(state.winner, 3);
  }

  // Tie between P1 and P3 -> draw (0)
  {
    const state = createGame({ preset: 'small', mode: 'ai-3p' });
    state.phase = 'fighting';
    state.filledCells = state.totalCells - 1;
    state.cells.set('0,0', 1);
    state.scores = { 1: 9, 2: 5, 3: 9 };
    state.activationQueue = [{ player: 1, cells: ['0,0'] }];
    for (const [k, v] of state.cells.entries()) {
      if (v === null && k !== '1,0') state.cells.set(k, 2);
    }
    const ev = stepTick(state, () => 0);
    assert.equal(ev.finished, true);
    assert.equal(state.phase, 'finished');
    assert.equal(state.winner, 0);
  }
});

test('3-player AI plays full games cleanly with low latency on large (91) boards', () => {
  const rng = mulberry32(999);
  let totalMs = 0;
  let moves = 0;

  for (let g = 0; g < 6; g++) {
    const preset = g < 3 ? 'standard' : 'large';
    const state = createGame({ preset, mode: 'ai-3p' });
    while (state.phase === 'prep') {
      const t0 = performance.now();
      const move = chooseAIMove(state, 'trained', rng, { timeBudgetMs: 30 });
      totalMs += performance.now() - t0;
      moves += 1;
      assert.ok(move, 'Expected a legal 3P AI move');
      assert.equal(placeMarker(state, move).ok, true);
    }
    const summary = runToCompletion(state, rng);
    assert.equal(summary.filledCells, summary.totalCells);
    assert.ok(summary.winner >= 0 && summary.winner <= 3);
    assert.ok(
      summary.stats.wins[1] + summary.stats.wins[2] + summary.stats.wins[3] <=
      summary.stats.clashes
    );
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

test('explicit turnOrder cycles placeMarker accurately in 2P and 3P and transitions cleanly', () => {
  // 2P reversed order [2, 1]
  {
    const state = createGame({ preset: 'small', turnOrder: [2, 1] });
    assert.deepEqual(state.turnOrder, [2, 1]);
    assert.equal(state.startingPlayer, 2);
    assert.equal(state.currentPlayer, 2);
    const picks = [keyFor(-3, 0), keyFor(3, 0), keyFor(0, -3), keyFor(0, 3), keyFor(-3, 3), keyFor(3, -3)];
    const expected = [2, 1, 2, 1, 2, 1];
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
    const state = createGame({ preset: 'small', mode: 'ai-3p', turnOrder: order });
    assert.deepEqual(state.turnOrder, order);
    assert.equal(state.startingPlayer, order[0]);
    const picks = [
      keyFor(-3, 0), keyFor(3, 0), keyFor(0, -3),
      keyFor(0, 3), keyFor(-3, 3), keyFor(3, -3),
      keyFor(-2, 0), keyFor(2, 0), keyFor(0, -2),
    ];
    for (let i = 0; i < picks.length; i++) {
      const expectedP = order[i % 3];
      assert.equal(state.currentPlayer, expectedP);
      const res = placeMarker(state, picks[i]);
      assert.equal(res.ok, true);
      assert.equal(res.player, expectedP);
      assert.equal(res.transitionedToFight, i === picks.length - 1);
    }
    assert.equal(state.phase, 'fighting');
    assert.deepEqual(state.markersPlaced, { 1: 3, 2: 3, 3: 3 });
  }
});

test('3P AI handles moving first on an empty board cleanly and quickly', () => {
  const rng = mulberry32(314);
  for (const diff of ['easy', 'medium', 'hard']) {
    const state = createGame({ preset: 'standard', mode: `ai-3p-${diff}`, turnOrder: [2, 3, 1] });
    const t0 = performance.now();
    const move = chooseAIMove(state, diff, rng);
    const dt = performance.now() - t0;
    assert.ok(state.validKeys.has(move), `Expected valid hex for 3P ${diff}, got ${move}`);
    assert.ok(dt < 200, `Expected fast 3P ${diff} opening move, took ${dt.toFixed(1)}ms`);
    const res = placeMarker(state, move);
    assert.equal(res.ok, true);
    assert.equal(res.player, 2);
    assert.equal(state.currentPlayer, 3);
  }
});


