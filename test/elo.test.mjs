import test from 'node:test';
import assert from 'node:assert/strict';

import {
  AI_ELO,
  DEFAULT_ELO,
  ELO_K,
  ELO_STORAGE_KEY,
  WIN_BONUS_POINTS,
  calculateEloChange,
  expectedScore,
  formatElo,
  formatEloDelta,
  getDeltaSignClass,
  loadPlayerElo,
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
