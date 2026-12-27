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
  stepTick,
} from '../js/engine.js';
import { chooseAIMove } from '../js/ai.js';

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

test('clash awards 1 point to larger area, ties go to attacker, and tiles do not flip', () => {
  // Attacker larger than defender
  {
    const state = createGame({ preset: 'small' });
    state.phase = 'fighting';
    state.roundQueue = [1, 2];
    state.cells.set('0,0', 1);
    state.cells.set('-1,0', 1);
    state.cells.set('1,0', 2);
    state.filledCells = 3;

    // ownedKeys follows board order: '-1,0' (idx 0), '0,0' (idx 1)
    // Pick '0,0' (0.75) then direction index 0 ([1,0]) -> '1,0' (0)
    const seq = [0.75, 0];
    let idx = 0;
    const rng = () => seq[idx++] ?? 0;

    const ev = stepTick(state, rng);
    assert.equal(ev.type, 'clash');
    assert.equal(ev.player, 1);
    assert.equal(ev.attackerSize, 2);
    assert.equal(ev.defenderSize, 1);
    assert.equal(ev.pointWinner, 1);
    assert.equal(ev.isTieWin, false);
    assert.equal(state.scores[1], 1);
    assert.equal(state.scores[2], 0);
    // Ownership must NOT flip
    assert.equal(state.cells.get('1,0'), 2);
    assert.equal(state.cells.get('0,0'), 1);
  }

  // Defender larger than attacker
  {
    const state = createGame({ preset: 'small' });
    state.phase = 'fighting';
    state.roundQueue = [1, 2];
    state.cells.set('0,0', 1);
    state.cells.set('1,0', 2);
    state.cells.set('2,0', 2);
    state.filledCells = 3;

    const ev = stepTick(state, () => 0);
    assert.equal(ev.type, 'clash');
    assert.equal(ev.attackerSize, 1);
    assert.equal(ev.defenderSize, 2);
    assert.equal(ev.pointWinner, 2);
    assert.equal(ev.isTieWin, false);
    assert.equal(state.scores[1], 0);
    assert.equal(state.scores[2], 1);
    assert.equal(state.cells.get('0,0'), 1);
    assert.equal(state.cells.get('1,0'), 2);
  }

  // Tie goes to attacker
  {
    const state = createGame({ preset: 'small' });
    state.phase = 'fighting';
    state.roundQueue = [2, 1];
    state.cells.set('0,0', 1);
    state.cells.set('-1,0', 2);
    state.filledCells = 2;

    // For '-1,0', direction [1,0] is index 0 -> neighbor '0,0'
    const ev = stepTick(state, () => 0);
    assert.equal(ev.type, 'clash');
    assert.equal(ev.player, 2);
    assert.equal(ev.attackerSize, 1);
    assert.equal(ev.defenderSize, 1);
    assert.equal(ev.pointWinner, 2);
    assert.equal(ev.isTieWin, true);
    assert.equal(state.scores[2], 1);
    assert.equal(state.scores[1], 0);
    assert.equal(state.cells.get('0,0'), 1);
    assert.equal(state.cells.get('-1,0'), 2);
  }
});

test('expanding into own territory is a strict no-op', () => {
  const state = createGame({ preset: 'small' });
  state.phase = 'fighting';
  state.roundQueue = [1, 2];
  state.cells.set('0,0', 1);
  state.cells.set('1,0', 1);
  state.filledCells = 2;

  const ev = stepTick(state, () => 0); // picks '0,0' -> neighbor '1,0' (own)
  assert.equal(ev.type, 'self');
  assert.equal(state.scores[1], 0);
  assert.equal(state.scores[2], 0);
  assert.equal(state.filledCells, 2);
  assert.equal(state.stats.selfMoves, 1);
  assert.equal(state.stats.clashes, 0);
});

test('Monte Carlo full games terminate with full boards and consistent stats', () => {
  const rng = mulberry32(1337);
  const presets = ['small', 'standard', 'large'];

  for (const preset of presets) {
    for (let g = 0; g < 20; g++) {
      const state = createGame({ preset });
      while (state.phase === 'prep') {
        const move = chooseAIMove(state, 'tactical', rng);
        const res = placeMarker(state, move);
        assert.equal(res.ok, true);
      }

      const summary = runToCompletion(state, rng);
      assert.equal(state.phase, 'finished');
      assert.equal(summary.filledCells, summary.totalCells);
      assert.equal(summary.stats.wins[1] + summary.stats.wins[2], summary.stats.clashes);
      assert.equal(summary.scores[1], summary.stats.wins[1]);
      assert.equal(summary.scores[2], summary.stats.wins[2]);
      assert.ok(summary.winner === 0 || summary.winner === 1 || summary.winner === 2);

      // Verify zero empty cells remain
      for (const owner of state.cells.values()) {
        assert.ok(owner === 1 || owner === 2);
      }
    }
  }
});

test('tactical AI outperforms random AI in benchmark matches', () => {
  const rng = mulberry32(9001);
  const games = 100;
  let tacticalWins = 0;
  let randomWins = 0;
  let draws = 0;

  for (let g = 0; g < games; g++) {
    const state = createGame({ preset: 'standard' });
    const tacticalPlayer = g % 2 === 0 ? 1 : 2;

    while (state.phase === 'prep') {
      const diff = state.currentPlayer === tacticalPlayer ? 'tactical' : 'random';
      const move = chooseAIMove(state, diff, rng);
      const res = placeMarker(state, move);
      assert.equal(res.ok, true);
    }

    const summary = runToCompletion(state, rng);
    if (summary.winner === tacticalPlayer) tacticalWins += 1;
    else if (summary.winner === 0) draws += 1;
    else randomWins += 1;
  }

  console.log(`Benchmark (100 games): Tactical ${tacticalWins}W - ${randomWins}L - ${draws}D`);
  assert.ok(tacticalWins > randomWins, `Expected tactical (${tacticalWins}) > random (${randomWins})`);
});
