import test from 'node:test';
import assert from 'node:assert/strict';

import {
  AI_ELO,
  AI_ELO_BY_DIFFICULTY,
  DEFAULT_ELO,
  ELO_3P_STORAGE_KEY,
  ELO_K,
  ELO_STORAGE_KEY,
  WIN_BONUS_POINTS,
  calculateEloChange,
  calculateMultiPlayerEloChange,
  expectedScore,
  formatElo,
  formatEloDelta,
  getDeltaSignClass,
  getOpponentElo,
  loadPlayer3PElo,
  loadPlayerElo,
  savePlayer3PElo,
  savePlayerElo,
} from '../js/elo.js';

function approxEqual(actual, expected, eps = 1e-9) {
  assert.ok(
    Math.abs(actual - expected) <= eps,
    `Expected ${actual} to be within ${eps} of ${expected}`
  );
}

function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
  };
}

test('expectedScore matches standard chess formula and symmetry', () => {
  approxEqual(expectedScore(1000, 1000), 0.5);
  approxEqual(expectedScore(1400, 1000), 10 / 11);
  approxEqual(expectedScore(600, 1000), 1 / 11);
  approxEqual(expectedScore(1200, 1000) + expectedScore(1000, 1200), 1);
  approxEqual(expectedScore(850, 1275) + expectedScore(1275, 850), 1);
});

test('calculateEloChange matches K=20 with 100-point winner bonus at multiple ratings', () => {
  assert.equal(DEFAULT_ELO, 1000);
  assert.equal(AI_ELO, 1000);
  assert.equal(ELO_K, 20);
  assert.equal(WIN_BONUS_POINTS, 100);

  for (const playerElo of [800, 1000, 1200]) {
    const exp = expectedScore(playerElo, AI_ELO);

    const win100 = calculateEloChange({
      playerElo,
      pointsScored: 100,
      pointsLost: 0,
    });
    approxEqual(win100.delta, 2 * 20 * (1 - exp));
    approxEqual(win100.newElo, playerElo + 2 * 20 * (1 - exp));
    assert.equal(win100.previousElo, playerElo);
    assert.equal(win100.winFraction, 2);
    assert.equal(win100.lossFraction, 0);

    const loss100 = calculateEloChange({
      playerElo,
      pointsScored: 0,
      pointsLost: 100,
    });
    approxEqual(loss100.delta, -2 * 20 * exp);
    approxEqual(loss100.newElo, playerElo - 2 * 20 * exp);
    assert.equal(loss100.winFraction, 0);
    assert.equal(loss100.lossFraction, 2);

    const draw50 = calculateEloChange({
      playerElo,
      pointsScored: 50,
      pointsLost: 50,
    });
    approxEqual(draw50.delta, 20 * (0.5 - exp));
    approxEqual(draw50.newElo, playerElo + 20 * (0.5 - exp));
    assert.equal(draw50.winFraction, 0.5);
    assert.equal(draw50.lossFraction, 0.5);
  }
});

test('calculateEloChange handles narrow wins/losses, fractional, zero, high-score, and floor-at-zero games', () => {
  const narrowWin = calculateEloChange({
    playerElo: 1000,
    pointsScored: 51,
    pointsLost: 50,
  });
  approxEqual(narrowWin.delta, 10.1);
  approxEqual(narrowWin.newElo, 1010.1);

  const narrowLoss = calculateEloChange({
    playerElo: 1000,
    pointsScored: 50,
    pointsLost: 51,
  });
  approxEqual(narrowLoss.delta, -10.1);
  approxEqual(narrowLoss.newElo, 989.9);

  const oneNil = calculateEloChange({
    playerElo: 1000,
    pointsScored: 1,
    pointsLost: 0,
  });
  approxEqual(oneNil.delta, 10.1);

  const fracEqual = calculateEloChange({
    playerElo: 1000,
    pointsScored: 35,
    pointsLost: 20,
  });
  approxEqual(fracEqual.delta, 11.5);
  approxEqual(fracEqual.newElo, 1011.5);

  const fracHigher = calculateEloChange({
    playerElo: 1200,
    pointsScored: 60,
    pointsLost: 40,
  });
  const exp1200 = expectedScore(1200, 1000);
  assert.ok(fracHigher.delta > 0, `Expected positive delta for 60-40 win at 1200 vs 1000, got ${fracHigher.delta}`);
  approxEqual(fracHigher.delta, 20 * (1.6 * (1 - exp1200) - 0.4 * exp1200));

  const zeroGame = calculateEloChange({
    playerElo: 1000,
    pointsScored: 0,
    pointsLost: 0,
  });
  assert.equal(zeroGame.delta, 0);
  assert.equal(zeroGame.newElo, 1000);

  const highScore = calculateEloChange({
    playerElo: 1000,
    pointsScored: 150,
    pointsLost: 50,
  });
  approxEqual(highScore.delta, 20);
  approxEqual(highScore.newElo, 1020);

  const floorZero = calculateEloChange({
    playerElo: 2,
    pointsScored: 0,
    pointsLost: 5000,
  });
  assert.equal(floorZero.newElo, 0);
  assert.equal(floorZero.delta, -2);
});

test('formatElo, formatEloDelta, and getDeltaSignClass handle rounding and signs', () => {
  assert.equal(formatElo(1000), '1000');
  assert.equal(formatElo(1010.0), '1010');
  assert.equal(formatElo(1000.04), '1000');
  assert.equal(formatElo(-0.01), '0');
  assert.equal(formatElo(1008.44), '1008.4');
  assert.equal(formatElo(1008.46), '1008.5');

  assert.equal(formatEloDelta(1.5), '+1.5');
  assert.equal(formatEloDelta(10), '+10.0');
  assert.equal(formatEloDelta(-2.36), '-2.4');
  assert.equal(formatEloDelta(0), '0.0');
  assert.equal(formatEloDelta(-0), '0.0');
  assert.equal(formatEloDelta(0.04), '0.0');
  assert.equal(formatEloDelta(-0.04), '0.0');

  assert.equal(getDeltaSignClass(0.1), 'is-gain');
  assert.equal(getDeltaSignClass(-0.1), 'is-loss');
  assert.equal(getDeltaSignClass(0), 'is-neutral');
  assert.equal(getDeltaSignClass(0.04), 'is-neutral');
  assert.equal(getDeltaSignClass(-0.04), 'is-neutral');
});

test('loadPlayerElo and savePlayerElo persist floats and handle invalid or failing storage', () => {
  const storage = createMemoryStorage();
  assert.equal(loadPlayerElo(storage), DEFAULT_ELO);

  assert.equal(savePlayerElo(1012.3456789, storage), true);
  assert.equal(loadPlayerElo(storage), 1012.3456789);

  assert.equal(loadPlayerElo(createMemoryStorage({ [ELO_STORAGE_KEY]: 'not-json' })), DEFAULT_ELO);
  assert.equal(loadPlayerElo(createMemoryStorage({ [ELO_STORAGE_KEY]: '{"rating": -5}' })), DEFAULT_ELO);
  assert.equal(loadPlayerElo(createMemoryStorage({ [ELO_STORAGE_KEY]: '{"rating": "1000"}' })), DEFAULT_ELO);
  assert.equal(loadPlayerElo(createMemoryStorage({ [ELO_STORAGE_KEY]: '{"rating": null}' })), DEFAULT_ELO);

  const throwingStorage = {
    getItem() {
      throw new Error('blocked');
    },
    setItem() {
      throw new Error('quota');
    },
  };
  assert.equal(loadPlayerElo(throwingStorage), DEFAULT_ELO);
  assert.equal(savePlayerElo(1020, throwingStorage), false);
  assert.equal(savePlayerElo(-10, storage), false);
  assert.equal(savePlayerElo(Number.NaN, storage), false);
});

test('calculateMultiPlayerEloChange matches single-opponent calculateEloChange', () => {
  for (const [playerElo, pts, oppPts, oppElo] of [
    [1000, 51, 50, 1000],
    [1000, 50, 51, 1000],
    [1000, 50, 50, 1000],
    [1200, 60, 40, 1000],
    [2, 0, 5000, 1000],
  ]) {
    const single = calculateEloChange({
      playerElo,
      pointsScored: pts,
      pointsLost: oppPts,
      opponentElo: oppElo,
    });
    const multi = calculateMultiPlayerEloChange({
      playerElo,
      pointsScored: pts,
      opponents: [{ pointsLost: oppPts, opponentElo: oppElo }],
    });
    approxEqual(multi.delta, single.delta);
    approxEqual(multi.newElo, single.newElo);
    assert.equal(multi.previousElo, playerElo);
    assert.equal(multi.matchups.length, 1);
  }
});

test('calculateMultiPlayerEloChange scores 3P pairwise placements, ties, commutativity, and floor', () => {
  // 1st place: beats both C1 and C2
  const first = calculateMultiPlayerEloChange({
    playerElo: 1000,
    pointsScored: 60,
    opponents: [
      { pointsLost: 40, opponentElo: AI_ELO },
      { pointsLost: 20, opponentElo: AI_ELO },
    ],
  });
  const m1First = calculateEloChange({ playerElo: 1000, pointsScored: 60, pointsLost: 40 });
  const m2First = calculateEloChange({ playerElo: 1000, pointsScored: 60, pointsLost: 20 });
  approxEqual(first.delta, m1First.delta + m2First.delta);
  approxEqual(first.newElo, 1000 + m1First.delta + m2First.delta);
  assert.equal(first.matchups.length, 2);

  // 2nd place symmetric: 40 vs 30 & 50 at 1000 -> exact 0.0
  const second = calculateMultiPlayerEloChange({
    playerElo: 1000,
    pointsScored: 40,
    opponents: [
      { pointsLost: 30, opponentElo: AI_ELO },
      { pointsLost: 50, opponentElo: AI_ELO },
    ],
  });
  approxEqual(second.delta, 0);
  approxEqual(second.newElo, 1000);

  // 3rd place: loses to both C1 and C2
  const third = calculateMultiPlayerEloChange({
    playerElo: 1000,
    pointsScored: 20,
    opponents: [
      { pointsLost: 40, opponentElo: AI_ELO },
      { pointsLost: 60, opponentElo: AI_ELO },
    ],
  });
  const m1Third = calculateEloChange({ playerElo: 1000, pointsScored: 20, pointsLost: 40 });
  const m2Third = calculateEloChange({ playerElo: 1000, pointsScored: 20, pointsLost: 60 });
  approxEqual(third.delta, m1Third.delta + m2Third.delta);
  assert.ok(third.delta < 0);

  // Tie vs one opponent + win vs another
  const tieAndWin = calculateMultiPlayerEloChange({
    playerElo: 1000,
    pointsScored: 40,
    opponents: [
      { pointsLost: 40, opponentElo: AI_ELO },
      { pointsLost: 20, opponentElo: AI_ELO },
    ],
  });
  approxEqual(tieAndWin.delta, 0 + calculateEloChange({ playerElo: 1000, pointsScored: 40, pointsLost: 20 }).delta);

  // Order independence (commutativity) at non-1000 rating
  const orderA = calculateMultiPlayerEloChange({
    playerElo: 1200,
    pointsScored: 45,
    opponents: [
      { pointsLost: 30, opponentElo: 1000 },
      { pointsLost: 55, opponentElo: 1100 },
    ],
  });
  const orderB = calculateMultiPlayerEloChange({
    playerElo: 1200,
    pointsScored: 45,
    opponents: [
      { pointsLost: 55, opponentElo: 1100 },
      { pointsLost: 30, opponentElo: 1000 },
    ],
  });
  approxEqual(orderA.delta, orderB.delta);
  approxEqual(orderA.newElo, orderB.newElo);

  // Near-floor commutativity: pre-match 15 vs oppElo=15 (expected=0.5):
  //   vs 200: 20*(1*0.5 - 3*0.5) = -20
  //   vs  50: 20*(2*0.5 - 0.5*0.5) = +15
  // Simultaneous sum: max(0, 15 - 20 + 15) = 10 (order-independent, unlike sequential 15)
  const floorCommA = calculateMultiPlayerEloChange({
    playerElo: 15,
    pointsScored: 100,
    opponents: [
      { pointsLost: 200, opponentElo: 15 },
      { pointsLost: 50, opponentElo: 15 },
    ],
  });
  const floorCommB = calculateMultiPlayerEloChange({
    playerElo: 15,
    pointsScored: 100,
    opponents: [
      { pointsLost: 50, opponentElo: 15 },
      { pointsLost: 200, opponentElo: 15 },
    ],
  });
  approxEqual(floorCommA.delta, floorCommB.delta);
  approxEqual(floorCommA.newElo, floorCommB.newElo);
  approxEqual(floorCommA.newElo, 10);

  // Hard floor at 0 when combined raw delta drops below 0
  const floored = calculateMultiPlayerEloChange({
    playerElo: 5,
    pointsScored: 0,
    opponents: [
      { pointsLost: 500, opponentElo: 5 },
      { pointsLost: 500, opponentElo: 5 },
    ],
  });
  assert.equal(floored.newElo, 0);
  assert.equal(floored.delta, -5);
});

test('loadPlayer3PElo and savePlayer3PElo are independent from 1v1 Elo storage', () => {
  assert.notEqual(ELO_3P_STORAGE_KEY, ELO_STORAGE_KEY);
  const storage = createMemoryStorage();
  assert.equal(loadPlayerElo(storage), DEFAULT_ELO);
  assert.equal(loadPlayer3PElo(storage), DEFAULT_ELO);

  assert.equal(savePlayerElo(1045.25, storage), true);
  assert.equal(savePlayer3PElo(972.75, storage), true);

  assert.equal(loadPlayerElo(storage), 1045.25);
  assert.equal(loadPlayer3PElo(storage), 972.75);

  assert.equal(loadPlayer3PElo(createMemoryStorage({ [ELO_3P_STORAGE_KEY]: 'bad' })), DEFAULT_ELO);
  assert.equal(loadPlayer3PElo(createMemoryStorage({ [ELO_3P_STORAGE_KEY]: '{"rating":-1}' })), DEFAULT_ELO);

  const throwingStorage = {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('quota'); },
  };
  assert.equal(loadPlayer3PElo(throwingStorage), DEFAULT_ELO);
  assert.equal(savePlayer3PElo(1010, throwingStorage), false);
});

test('AI_ELO_BY_DIFFICULTY and getOpponentElo map Easy/Medium/Hard and legacy modes accurately', () => {
  assert.deepEqual(AI_ELO_BY_DIFFICULTY, {
    easy: 1000,
    medium: 1500,
    hard: 2000,
  });

  for (const m of ['easy', 'ai-easy', 'ai-3p-easy', 'random', 'ai-random']) {
    assert.equal(getOpponentElo(m), 1000, m);
  }
  for (const m of ['medium', 'ai-medium', 'ai-3p-medium', 'fast', 'ai-fast']) {
    assert.equal(getOpponentElo(m), 1500, m);
  }
  for (const m of ['hard', 'ai-hard', 'ai-3p-hard', 'trained', 'ai-trained', 'ai-3p']) {
    assert.equal(getOpponentElo(m), 2000, m);
  }
  assert.equal(getOpponentElo('unknown'), AI_ELO);

  // Beating Medium (1500) from 1000 gives a much larger gain than beating Easy (1000)
  const winEasy = calculateEloChange({ playerElo: 1000, pointsScored: 60, pointsLost: 40, opponentElo: getOpponentElo('ai-easy') });
  const winMed = calculateEloChange({ playerElo: 1000, pointsScored: 60, pointsLost: 40, opponentElo: getOpponentElo('ai-medium') });
  const winHard = calculateEloChange({ playerElo: 1000, pointsScored: 60, pointsLost: 40, opponentElo: getOpponentElo('ai-hard') });
  assert.ok(winMed.delta > winEasy.delta);
  assert.ok(winHard.delta > winMed.delta);

  // Losing closely (40-60) to Hard (2000) from 1000 is far better than losing to Easy (1000)
  // because expected score vs +1000 Elo is ~0.3%; a 0-100 shutout loss still drops Elo slightly.
  const lossEasy = calculateEloChange({ playerElo: 1000, pointsScored: 40, pointsLost: 60, opponentElo: getOpponentElo('ai-easy') });
  const lossHard = calculateEloChange({ playerElo: 1000, pointsScored: 40, pointsLost: 60, opponentElo: getOpponentElo('ai-hard') });
  const shutoutHard = calculateEloChange({ playerElo: 1000, pointsScored: 0, pointsLost: 100, opponentElo: getOpponentElo('ai-hard') });
  assert.ok(lossHard.delta > lossEasy.delta);
  assert.ok(shutoutHard.delta < 0);
  assert.ok(shutoutHard.delta > -1);

  // 3P Hard (both opponents 2000) vs 3P Easy (both opponents 1000)
  const win3PEasy = calculateMultiPlayerEloChange({
    playerElo: 1000,
    pointsScored: 60,
    opponents: [
      { pointsLost: 40, opponentElo: getOpponentElo('ai-3p-easy') },
      { pointsLost: 20, opponentElo: getOpponentElo('ai-3p-easy') },
    ],
  });
  const win3PHard = calculateMultiPlayerEloChange({
    playerElo: 1000,
    pointsScored: 60,
    opponents: [
      { pointsLost: 40, opponentElo: getOpponentElo('ai-3p-hard') },
      { pointsLost: 20, opponentElo: getOpponentElo('ai-3p-hard') },
    ],
  });
  assert.ok(win3PHard.delta > win3PEasy.delta * 1.5);
});
