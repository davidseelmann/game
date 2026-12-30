import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ACHIEVEMENTS,
  ACHIEVEMENTS_STORAGE_KEY,
  createDefaultStore,
  getAchievementSummary,
  loadAchievementStore,
  markAchievementsSeen,
  recordAchievementEvent,
  saveAchievementStore,
} from '../js/achievements.js';
import { createGame, placeMarker, runToCompletion } from '../js/engine.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    _map: map,
  };
}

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

test('has at least 100 unique achievements spanning common, rare, and epic rarities', () => {
  assert.ok(ACHIEVEMENTS.length >= 100, `Expected >= 100 achievements, got ${ACHIEVEMENTS.length}`);
  const ids = new Set();
  const rarities = { common: 0, rare: 0, epic: 0 };

  for (const item of ACHIEVEMENTS) {
    assert.ok(item.id && typeof item.id === 'string');
    assert.ok(!ids.has(item.id), `Duplicate achievement id: ${item.id}`);
    ids.add(item.id);
    assert.ok(item.title && item.desc && item.icon && item.category);
    assert.ok(item.rarity in rarities, `Invalid rarity: ${item.rarity}`);
    assert.equal(typeof item.check, 'function');
    rarities[item.rarity] += 1;
  }

  assert.ok(rarities.common >= 30, `Expected plenty of common achievements, got ${rarities.common}`);
  assert.ok(rarities.rare >= 30, `Expected plenty of rare achievements, got ${rarities.rare}`);
  assert.ok(rarities.epic >= 20, `Expected plenty of epic achievements, got ${rarities.epic}`);
});

test('storage load/save persists unlocked achievements and handles corrupt or missing storage', () => {
  const mem = createMemoryStorage();
  const fresh = loadAchievementStore(mem);
  assert.equal(Object.keys(fresh.unlocked).length, 0);

  recordAchievementEvent(fresh, 'open_rules');
  recordAchievementEvent(fresh, 'watch_replay');
  assert.equal(saveAchievementStore(fresh, mem), true);

  const reloaded = loadAchievementStore(mem);
  assert.ok(reloaded.unlocked.scholar);
  assert.ok(reloaded.unlocked.instant_replay);
  assert.equal(reloaded.stats.rulesOpened, 1);
  assert.equal(reloaded.stats.replaysWatched, 1);

  // Corrupt JSON falls back cleanly
  mem.setItem(ACHIEVEMENTS_STORAGE_KEY, '{not-json');
  const fallback = loadAchievementStore(mem);
  assert.equal(Object.keys(fallback.unlocked).length, 0);

  // Broken storage doesn't throw
  assert.equal(saveAchievementStore(reloaded, null), false);
});

test('match_complete unlocks combat, empire, Elo, 3P, and cascading collector achievements', () => {
  const store = createDefaultStore();

  // Trigger placement & discovery events
  recordAchievementEvent(store, 'place_marker', { isCenter: true, isRim: false, adjacentToOpp: false });
  recordAchievementEvent(store, 'place_marker', { isCenter: false, isRim: true, adjacentToOpp: true });
  recordAchievementEvent(store, 'open_rules');
  recordAchievementEvent(store, 'watch_replay');
  recordAchievementEvent(store, 'use_speed_8x');
  recordAchievementEvent(store, 'use_pause');
  recordAchievementEvent(store, 'use_skip');

  // High-scoring 3P large win
  const unlocked = recordAchievementEvent(store, 'match_complete', {
    mode: 'ai-3p',
    preset: 'large',
    isPlayerWin: true,
    isLoss: false,
    isDraw: false,
    myScore: 160,
    maxOppScore: 15,
    sumOppScores: 25,
    myTiles: 70,
    maxOppTiles: 12,
    totalCells: 91,
    myAreas: 1,
    myLargestArea: 70,
    clashes: 185,
    rounds: 130,
    merges: 5,
    myTieWins: 6,
    eloDelta: 0,
    newElo: 2000,
  });

  const ids = new Set(unlocked.map((a) => a.id));
  assert.ok(ids.has('first_match'));
  assert.ok(ids.has('first_win'));
  assert.ok(ids.has('win_3p'));
  assert.ok(ids.has('win_3p_large'));
  assert.ok(ids.has('win_3p_dominant'));
  assert.ok(ids.has('score_150'));
  assert.ok(ids.has('three_quarters'));
  assert.ok(ids.has('mega_blob_60'));
  assert.ok(ids.has('collector_10'), 'Expected cascading collector_10 to unlock');
  assert.ok(store.unseenCount >= 10);

  const summary = getAchievementSummary(store);
  assert.equal(summary.total, ACHIEVEMENTS.length);
  assert.equal(summary.unlocked, Object.keys(store.unlocked).length);

  markAchievementsSeen(store);
  assert.equal(store.unseenCount, 0);
});

test('deterministic mulberry32 replay produces identical scores, stats, and winner', () => {
  const placements = ['-2,0', '2,0', '-1,0', '1,0', '-2,1', '2,-1'];
  const fightSeed = 424242;

  const playOnce = () => {
    const state = createGame({ preset: 'small', mode: 'ai-random', blockedKeys: [] });
    for (const key of placements) {
      assert.equal(placeMarker(state, key).ok, true);
    }
    return runToCompletion(state, mulberry32(fightSeed));
  };

  const first = playOnce();
  const replay = playOnce();
  assert.deepEqual(replay, first);
});

test('both use_speed_fast and legacy use_speed_8x unlock speed_demon', () => {
  const storeFast = createDefaultStore();
  const unlockedFast = recordAchievementEvent(storeFast, 'use_speed_fast');
  assert.ok(unlockedFast.some((a) => a.id === 'speed_demon'));
  assert.ok(storeFast.unlocked.speed_demon);

  const storeLegacy = createDefaultStore();
  const unlockedLegacy = recordAchievementEvent(storeLegacy, 'use_speed_8x');
  assert.ok(unlockedLegacy.some((a) => a.id === 'speed_demon'));
  assert.ok(storeLegacy.unlocked.speed_demon);
});
