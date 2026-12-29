import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_SPEED_MODE,
  SPEED_MODES,
  SPEED_PROFILES,
  computeTickPlan,
  createSpeedController,
  normalizeSpeedMode,
} from '../js/speed.js';

test('defines exactly three speed modes: slow, normal, fast with normal default', () => {
  assert.deepEqual(SPEED_MODES, ['slow', 'normal', 'fast']);
  assert.equal(DEFAULT_SPEED_MODE, 'normal');
  assert.deepEqual(Object.keys(SPEED_PROFILES), ['slow', 'normal', 'fast']);
});

test('normalizeSpeedMode handles valid strings, case/whitespace, legacy multipliers, and invalid inputs', () => {
  assert.equal(normalizeSpeedMode('slow'), 'slow');
  assert.equal(normalizeSpeedMode('normal'), 'normal');
  assert.equal(normalizeSpeedMode('fast'), 'fast');
  assert.equal(normalizeSpeedMode('  SLOW '), 'slow');
  assert.equal(normalizeSpeedMode('Normal'), 'normal');
  assert.equal(normalizeSpeedMode('FAST'), 'fast');

  assert.equal(normalizeSpeedMode(1), 'slow');
  assert.equal(normalizeSpeedMode('1'), 'slow');
  assert.equal(normalizeSpeedMode(2), 'normal');
  assert.equal(normalizeSpeedMode('2'), 'normal');
  assert.equal(normalizeSpeedMode(4), 'normal');
  assert.equal(normalizeSpeedMode('4'), 'normal');
  assert.equal(normalizeSpeedMode(8), 'fast');
  assert.equal(normalizeSpeedMode('8'), 'fast');

  assert.equal(normalizeSpeedMode(3), null);
  assert.equal(normalizeSpeedMode(16), null);
  assert.equal(normalizeSpeedMode('turbo'), null);
  assert.equal(normalizeSpeedMode(null), null);
  assert.equal(normalizeSpeedMode(undefined), null);
  assert.equal(normalizeSpeedMode(NaN), null);
});

test('computeTickPlan accelerates exponentially during non-expansion streaks and respects mode ordering', () => {
  const streaks = [0, 1, 2, 5, 10, 20, 40];

  for (const mode of SPEED_MODES) {
    const profile = SPEED_PROFILES[mode];
    let prevRaw = Infinity;
    let prevTps = 0;

    for (const streak of streaks) {
      const plan = computeTickPlan(mode, streak);
      const expectedRaw = profile.baseDelayMs * Math.pow(profile.decay, streak);
      assert.ok(
        Math.abs(plan.rawDelayMs - expectedRaw) < 1e-9,
        `expected rawDelayMs ${expectedRaw}, got ${plan.rawDelayMs} for ${mode}@${streak}`
      );
      assert.ok(plan.rawDelayMs < prevRaw, `rawDelayMs should decrease strictly for ${mode}@${streak}`);
      prevRaw = plan.rawDelayMs;

      const tps = (plan.batchSize * 1000) / plan.delayMs;
      assert.ok(tps >= prevTps, `effective ticks/sec should be monotonic for ${mode}@${streak}`);
      prevTps = tps;

      assert.ok(plan.delayMs >= profile.minDelayMs);
      assert.ok(plan.batchSize >= 1 && plan.batchSize <= profile.maxBatch);
    }
  }

  // Ordering at every streak: fast > normal > slow in effective ticks/sec
  for (const streak of streaks) {
    const slow = computeTickPlan('slow', streak);
    const normal = computeTickPlan('normal', streak);
    const fast = computeTickPlan('fast', streak);
    const slowTps = (slow.batchSize * 1000) / slow.delayMs;
    const normalTps = (normal.batchSize * 1000) / normal.delayMs;
    const fastTps = (fast.batchSize * 1000) / fast.delayMs;

    assert.ok(fastTps > normalTps, `fast should outpace normal at streak=${streak}`);
    assert.ok(normalTps > slowTps, `normal should outpace slow at streak=${streak}`);
  }
});

test('slow never batches while normal and fast batch cleanly during long non-expansion streaks', () => {
  for (const streak of [0, 5, 15, 50, 120]) {
    const plan = computeTickPlan('slow', streak);
    assert.equal(plan.batchSize, 1);
    assert.ok(plan.delayMs >= SPEED_PROFILES.slow.minDelayMs);
  }

  const normalLate = computeTickPlan('normal', 40);
  assert.ok(normalLate.batchSize > 1);
  assert.equal(normalLate.batchSize, SPEED_PROFILES.normal.maxBatch);

  const fastLate = computeTickPlan('fast', 40);
  assert.ok(fastLate.batchSize > 1);
  assert.equal(fastLate.batchSize, SPEED_PROFILES.fast.maxBatch);
});

test('createSpeedController increments on non-expands, resets immediately on expand, and preserves streak across mode changes', () => {
  const ctrl = createSpeedController('normal');
  assert.equal(ctrl.getMode(), 'normal');
  assert.equal(ctrl.getNoExpandStreak(), 0);

  const baseDelay = ctrl.getPlan().delayMs;

  ctrl.recordEvent({ type: 'clash' });
  ctrl.recordEvent({ type: 'clash' });
  ctrl.recordEvent({ type: 'clash' });
  assert.equal(ctrl.getNoExpandStreak(), 3);
  assert.ok(ctrl.getPlan().delayMs < baseDelay);

  // Switching mode preserves active dry-spell streak
  ctrl.setMode('slow');
  assert.equal(ctrl.getMode(), 'slow');
  assert.equal(ctrl.getNoExpandStreak(), 3);
  assert.ok(ctrl.getPlan().delayMs < SPEED_PROFILES.slow.baseDelayMs);

  // Expansion resets streak immediately
  ctrl.recordEvent({ type: 'expand' });
  assert.equal(ctrl.getNoExpandStreak(), 0);
  assert.equal(ctrl.getPlan().delayMs, SPEED_PROFILES.slow.baseDelayMs);

  // Invalid setMode leaves current mode untouched
  ctrl.setMode('invalid');
  assert.equal(ctrl.getMode(), 'slow');

  // Legacy numeric setMode migrates properly
  ctrl.setMode(8);
  assert.equal(ctrl.getMode(), 'fast');

  ctrl.recordEvent({ type: 'clash' });
  ctrl.reset();
  assert.equal(ctrl.getNoExpandStreak(), 0);
});
