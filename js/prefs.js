export const PREFS_STORAGE_KEY = 'hexclash.prefs.v1';

export const DEFAULT_PREFS = Object.freeze({
  mode: 'ai-easy',
  preset: 'standard',
  speed: 4,
  animations: true,
});

export const VALID_MODES = Object.freeze([
  'ai-easy',
  'ai-medium',
  'ai-hard',
  'ai-3p-easy',
  'ai-3p-medium',
  'ai-3p-hard',
  'local-2p',
]);

export const VALID_PRESETS = Object.freeze(['small', 'standard', 'large']);
export const VALID_SPEEDS = Object.freeze([1, 2, 4, 8]);

const LEGACY_MODE_MAP = Object.freeze({
  'ai-random': 'ai-easy',
  'ai-fast': 'ai-medium',
  'ai-trained': 'ai-hard',
  'ai-3p': 'ai-3p-hard',
});

/**
 * Normalizes a mode identifier, mapping legacy mode IDs to current equivalents.
 * Returns null if the mode is invalid.
 */
export function normalizeMode(mode) {
  if (typeof mode !== 'string') return null;
  if (VALID_MODES.includes(mode)) return mode;
  if (Object.prototype.hasOwnProperty.call(LEGACY_MODE_MAP, mode)) {
    return LEGACY_MODE_MAP[mode];
  }
  return null;
}

/**
 * Loads persisted player preferences (opponent mode, board size, playback speed, selection animations).
 * Falls back per-field to DEFAULT_PREFS on missing, invalid, or throwing storage.
 */
export function loadPrefs(storage = globalThis.localStorage) {
  try {
    if (!storage || typeof storage.getItem !== 'function') {
      return { ...DEFAULT_PREFS };
    }
    const raw = storage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      return { ...DEFAULT_PREFS };
    }

    const mode = normalizeMode(parsed.mode) ?? DEFAULT_PREFS.mode;
    const preset = VALID_PRESETS.includes(parsed.preset) ? parsed.preset : DEFAULT_PREFS.preset;
    const speedNum = Number(parsed.speed);
    const speed = VALID_SPEEDS.includes(speedNum) ? speedNum : DEFAULT_PREFS.speed;
    const animations = typeof parsed.animations === 'boolean' ? parsed.animations : DEFAULT_PREFS.animations;

    return { mode, preset, speed, animations };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

/**
 * Persists player preferences safely, normalizing each field against valid values.
 */
export function savePrefs(prefs, storage = globalThis.localStorage) {
  try {
    if (!storage || typeof storage.setItem !== 'function') {
      return false;
    }
    const input = prefs && typeof prefs === 'object' ? prefs : {};
    const mode = normalizeMode(input.mode) ?? DEFAULT_PREFS.mode;
    const preset = VALID_PRESETS.includes(input.preset) ? input.preset : DEFAULT_PREFS.preset;
    const speedNum = Number(input.speed);
    const speed = VALID_SPEEDS.includes(speedNum) ? speedNum : DEFAULT_PREFS.speed;
    const animations = typeof input.animations === 'boolean' ? input.animations : DEFAULT_PREFS.animations;

    storage.setItem(PREFS_STORAGE_KEY, JSON.stringify({ mode, preset, speed, animations }));
    return true;
  } catch {
    return false;
  }
}
