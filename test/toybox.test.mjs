import test from 'node:test';
import assert from 'node:assert/strict';

import {
  COSMETICS_CONFIG,
  COSMETIC_ORDER,
  JUICE_CONFIG,
  THEME_CONFIG,
  THEME_ORDER,
  getCosmetic,
  getTheme,
} from '../js/config.js';
import {
  DEFAULT_TOYBOX_STORE,
  TOYBOX_STORAGE_KEY,
  addStars,
  buildMascotSVG,
  computeMatchStars,
  hasAffordableUnlock,
  loadToyboxStore,
  recordBestScore,
  saveToyboxStore,
  selectCosmetic,
  selectTheme,
  unlockCosmetic,
  unlockTheme,
} from '../js/wardrobe.js';
import { Spring1D } from '../js/vfx-engine.js';
import { PENTATONIC_HZ, ToyboxAudio, getPentatonicFreq } from '../js/audio.js';
import { buildShareSummary, renderMatchShareCanvas } from '../js/share.js';
import { computeAreas, createGame, placeMarker, runToCompletion } from '../js/engine.js';

function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      map.set(k, String(v));
    },
  };
}

function createMockCtx2D() {
  const calls = [];
  const noopGrad = { addColorStop() {} };
  const handler = {
    get(_target, prop) {
      if (prop === 'createLinearGradient' || prop === 'createRadialGradient') {
        return () => noopGrad;
      }
      if (prop === 'measureText') {
        return (txt) => ({ width: String(txt).length * 14 });
      }
      if (prop === 'save' || prop === 'restore' || prop === 'beginPath' || prop === 'closePath' ||
          prop === 'moveTo' || prop === 'lineTo' || prop === 'arc' || prop === 'arcTo' ||
          prop === 'ellipse' || prop === 'fill' || prop === 'stroke' || prop === 'fillRect' ||
          prop === 'strokeRect' || prop === 'translate' || prop === 'rotate' || prop === 'scale' ||
          prop === 'fillText' || prop === 'strokeText') {
        return (...args) => calls.push([prop, args]);
      }
      return undefined;
    },
    set() {
      return true;
    },
  };
  return { ctx: new Proxy({}, handler), calls };
}

test('JUICE_CONFIG, THEME_CONFIG, and COSMETICS_CONFIG expose valid presets', () => {
  assert.ok(JUICE_CONFIG.dtMax > 0 && JUICE_CONFIG.dtMax <= 0.05);
  assert.ok(JUICE_CONFIG.hitstop.clashMs >= 25 && JUICE_CONFIG.hitstop.bigClashMs >= 50);
  assert.ok(JUICE_CONFIG.controls.tapBufferMs >= 80 && JUICE_CONFIG.controls.tapBufferMs <= 120);
  assert.equal(JUICE_CONFIG.goldenHex, undefined);
  assert.ok(THEME_ORDER.length >= 14);
  for (const id of THEME_ORDER) {
    const th = THEME_CONFIG[id];
    assert.equal(th.id, id);
    assert.equal(th.p1.grad.length, 3);
    assert.equal(th.p2.grad.length, 3);
    assert.equal(th.p3.grad.length, 3);
  }
  assert.equal(getTheme('unknown').id, 'toybox');
  assert.ok(COSMETIC_ORDER.length >= 18);
  for (const id of COSMETIC_ORDER) {
    assert.equal(COSMETICS_CONFIG[id].id, id);
  }
  assert.equal(getCosmetic('unknown').id, 'none');
});

test('Spring1D converges smoothly and clamps huge dt spikes', () => {
  const sp = new Spring1D(0, { stiffness: 420, damping: 20 });
  sp.target = 1;
  // Huge dt (e.g. tab resumed after 10s) must be clamped to dtMax without exploding
  const afterSpike = sp.step(10);
  assert.ok(Number.isFinite(afterSpike));
  assert.ok(Math.abs(afterSpike) < 2.5);
  for (let i = 0; i < 120; i++) {
    sp.step(1 / 60);
  }
  assert.ok(Math.abs(sp.value - 1) < 0.01);
});

test('wardrobe store persists, unlocks, equips, and handles invalid/throwing storage safely', () => {
  const storage = createMemoryStorage();
  const s = loadToyboxStore(storage);
  assert.deepEqual(s, DEFAULT_TOYBOX_STORE);

  addStars(s, 10);
  assert.equal(s.stars, 10);
  assert.equal(hasAffordableUnlock(s), true);
  assert.equal(recordBestScore(s, 42), true);
  assert.equal(recordBestScore(s, 10), false);
  assert.equal(s.bestScore, 42);

  // Unlock affordable theme (candy costs 3)
  const themeRes = unlockTheme(s, 'candy');
  assert.equal(themeRes.ok, true);
  assert.equal(s.activeTheme, 'candy');
  assert.equal(s.stars, 7);

  // Cannot unlock too-expensive theme (royal costs 25)
  const expensiveRes = unlockTheme(s, 'royal');
  assert.equal(expensiveRes.ok, false);
  assert.equal(expensiveRes.reason, 'insufficient_stars');

  // Unlock cosmetic & equip (crown costs 3)
  const cosRes = unlockCosmetic(s, 'crown');
  assert.equal(cosRes.ok, true);
  assert.equal(s.activeCosmetic, 'crown');
  assert.equal(s.stars, 4);

  assert.equal(selectTheme(s, 'toybox'), true);
  assert.equal(selectTheme(s, 'space'), false);
  assert.equal(selectCosmetic(s, 'none'), true);
  assert.equal(selectCosmetic(s, 'rainbow'), false);

  assert.equal(saveToyboxStore(s, storage), true);
  const loaded = loadToyboxStore(storage);
  assert.equal(loaded.stars, 4);
  assert.equal(loaded.bestScore, 42);
  assert.ok(loaded.unlockedThemes.includes('candy'));
  assert.ok(loaded.unlockedCosmetics.includes('crown'));

  // Corrupt JSON fallback
  storage.setItem(TOYBOX_STORAGE_KEY, '{bad-json');
  assert.deepEqual(loadToyboxStore(storage), DEFAULT_TOYBOX_STORE);

  // Throwing storage fallback
  const throwing = {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('quota'); },
  };
  assert.deepEqual(loadToyboxStore(throwing), DEFAULT_TOYBOX_STORE);
  assert.equal(saveToyboxStore(s, throwing), false);
});

test('computeMatchStars awards strictly 1 star per win and 0 on loss or draw', () => {
  const loss = computeMatchStars({ winner: 2, myScore: 5, maxOppScore: 40 });
  assert.equal(loss.ratingStars, 0);
  assert.equal(loss.winBonus, 0);
  assert.equal(loss.totalEarned, 0);

  const draw = computeMatchStars({ winner: 0, myScore: 25, maxOppScore: 25 });
  assert.equal(draw.ratingStars, 0);
  assert.equal(draw.winBonus, 0);
  assert.equal(draw.totalEarned, 0);

  const closeWin = computeMatchStars({ winner: 1, myScore: 25, maxOppScore: 20 });
  assert.equal(closeWin.ratingStars, 1);
  assert.equal(closeWin.totalEarned, 1);

  const bigWin = computeMatchStars({ winner: 1, myScore: 50, maxOppScore: 20 });
  assert.equal(bigWin.ratingStars, 3);
  assert.equal(bigWin.totalEarned, 1);
});

test('buildMascotSVG includes blinking eyes, happy eyes, and all P1 cosmetics', () => {
  const svg = buildMascotSVG(1, { cosmeticId: 'crown', size: 54 });
  assert.ok(svg.includes('mascot-pupil'));
  assert.ok(svg.includes('mascot-lid'));
  assert.ok(svg.includes('mascot-eyes-happy'));
  assert.ok(svg.includes('mascot-acc-crown'));
  for (const id of COSMETIC_ORDER) {
    if (id === 'none') continue;
    const cSvg = buildMascotSVG(1, { cosmeticId: id, size: 52 });
    assert.ok(cSvg.includes(`mascot-acc-${id}`), `Expected cosmetic markup for ${id}`);
  }
});

test('audio pentatonic frequencies escalate strictly and ToyboxAudio is headless-safe', () => {
  for (let i = 1; i < PENTATONIC_HZ.length; i++) {
    assert.ok(PENTATONIC_HZ[i] > PENTATONIC_HZ[i - 1]);
  }
  assert.equal(getPentatonicFreq(-5), PENTATONIC_HZ[0]);
  assert.equal(getPentatonicFreq(999), PENTATONIC_HZ[PENTATONIC_HZ.length - 1]);

  const audio = new ToyboxAudio({ muted: true, hapticsEnabled: false });
  assert.doesNotThrow(() => {
    audio.playButtonDown();
    audio.playPlace(2);
    audio.playMerge();
    audio.playClashWin(4);
    audio.playGoldenCollect();
    audio.playStarReveal(2);
    audio.playRoundEnd(true);
    audio.destroy();
  });
});

test('share.js builds share summary and renders procedural 1080x1350 match card', () => {
  const state = createGame({ preset: 'small', mode: 'ai-easy', numPlayers: 2 });
  placeMarker(state, '0,0');
  placeMarker(state, '1,0');
  placeMarker(state, '-1,0');
  placeMarker(state, '2,0');
  placeMarker(state, '0,1');
  placeMarker(state, '1,1');
  runToCompletion(state);
  const areasInfo = computeAreas(state);

  const summary = buildShareSummary({
    verdictTitle: 'YOU WIN!',
    modeLabel: 'vs Easy',
    totalCells: state.totalCells,
    scores: state.scores,
    numPlayers: 2,
    starsEarned: 12,
    ratingStars: 3,
    eloText: '+14 2P·37 ELO',
  });
  assert.ok(summary.includes('HexClash ⭐⭐⭐'));
  assert.ok(summary.includes('YOU WIN!'));
  assert.ok(summary.includes('davidseelmann.github.io/game'));

  const { ctx, calls } = createMockCtx2D();
  const mockCanvas = { width: 0, height: 0, getContext: () => ctx };
  renderMatchShareCanvas(mockCanvas, {
    state,
    areasInfo,
    verdictTitle: 'YOU WIN!',
    modeLabel: 'vs Easy',
    ratingStars: 3,
    starsEarned: 12,
    isNewBest: true,
    eloText: '+14 2P·37 ELO',
    theme: getTheme('candy'),
  });
  assert.equal(mockCanvas.width, 1080);
  assert.equal(mockCanvas.height, 1350);
  assert.ok(calls.length > 50);
});
