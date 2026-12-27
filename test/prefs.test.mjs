import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_PREFS,
  PREFS_STORAGE_KEY,
  loadPrefs,
  normalizeMode,
  savePrefs,
} from '../js/prefs.js';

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

test('DEFAULT_PREFS sets Easy opponent, standard board, normal speed, and animations on', () => {
  assert.deepEqual(DEFAULT_PREFS, {
    mode: 'ai-easy',
    preset: 'standard',
    speed: 'normal',
    animations: true,
  });
});

test('normalizeMode validates current modes and maps legacy mode IDs', () => {
  assert.equal(normalizeMode('ai-easy'), 'ai-easy');
  assert.equal(normalizeMode('ai-medium'), 'ai-medium');
  assert.equal(normalizeMode('ai-hard'), 'ai-hard');
  assert.equal(normalizeMode('ai-3p-easy'), 'ai-3p-easy');
  assert.equal(normalizeMode('ai-3p-medium'), 'ai-3p-medium');
  assert.equal(normalizeMode('ai-3p-hard'), 'ai-3p-hard');
  assert.equal(normalizeMode('local-2p'), 'local-2p');

  assert.equal(normalizeMode('ai-random'), 'ai-easy');
  assert.equal(normalizeMode('ai-fast'), 'ai-medium');
  assert.equal(normalizeMode('ai-trained'), 'ai-hard');
  assert.equal(normalizeMode('ai-3p'), 'ai-3p-hard');

  assert.equal(normalizeMode('unknown'), null);
  assert.equal(normalizeMode(null), null);
  assert.equal(normalizeMode(123), null);
});

test('loadPrefs and savePrefs persist choices, migrate legacy speeds, and fall back safely on invalid/throwing storage', () => {
  const storage = createMemoryStorage();
  assert.deepEqual(loadPrefs(storage), DEFAULT_PREFS);

  for (const s of ['slow', 'normal', 'fast']) {
    assert.equal(savePrefs({ mode: 'ai-hard', preset: 'large', speed: s, animations: false }, storage), true);
    assert.deepEqual(loadPrefs(storage), { mode: 'ai-hard', preset: 'large', speed: s, animations: false });
  }

  // Partial / invalid fallback per field
  storage.setItem(PREFS_STORAGE_KEY, JSON.stringify({ mode: 'ai-3p-medium', preset: 'huge', speed: 99, animations: 'yes' }));
  assert.deepEqual(loadPrefs(storage), { mode: 'ai-3p-medium', preset: 'standard', speed: 'normal', animations: true });

  // Legacy speed migrations (1 -> slow, 2 -> normal, 4 -> normal, 8 -> fast)
  storage.setItem(PREFS_STORAGE_KEY, JSON.stringify({ mode: 'ai-trained', preset: 'small', speed: 1 }));
  assert.deepEqual(loadPrefs(storage), { mode: 'ai-hard', preset: 'small', speed: 'slow', animations: true });

  storage.setItem(PREFS_STORAGE_KEY, JSON.stringify({ mode: 'ai-trained', preset: 'small', speed: 2 }));
  assert.deepEqual(loadPrefs(storage), { mode: 'ai-hard', preset: 'small', speed: 'normal', animations: true });

  storage.setItem(PREFS_STORAGE_KEY, JSON.stringify({ mode: 'ai-trained', preset: 'small', speed: 4 }));
  assert.deepEqual(loadPrefs(storage), { mode: 'ai-hard', preset: 'small', speed: 'normal', animations: true });

  storage.setItem(PREFS_STORAGE_KEY, JSON.stringify({ mode: 'ai-trained', preset: 'small', speed: 8 }));
  assert.deepEqual(loadPrefs(storage), { mode: 'ai-hard', preset: 'small', speed: 'fast', animations: true });

  // Corrupt JSON
  storage.setItem(PREFS_STORAGE_KEY, '{not-json');
  assert.deepEqual(loadPrefs(storage), DEFAULT_PREFS);

  // Invalid savePrefs fields are normalized
  assert.equal(savePrefs({ mode: 'bogus', preset: 'nope', speed: 3, animations: 0 }, storage), true);
  assert.deepEqual(loadPrefs(storage), DEFAULT_PREFS);

  // Throwing storage
  const throwing = {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('quota'); },
  };
  assert.deepEqual(loadPrefs(throwing), DEFAULT_PREFS);
  assert.equal(savePrefs({ mode: 'ai-medium', preset: 'small', speed: 'slow', animations: false }, throwing), false);
});
