export const SPEED_MODES = Object.freeze(['slow', 'normal', 'fast']);

export const DEFAULT_SPEED_MODE = 'normal';

export const SPEED_PROFILES = Object.freeze({
  slow: Object.freeze({
    id: 'slow',
    label: 'Slow',
    baseDelayMs: 300,
    minDelayMs: 28,
    decay: 0.87,
    frameFloorMs: 16,
    maxBatch: 1,
    fxPace: 'slow',
    enableBadgeBounce: true,
    enableMergeSparkles: true,
    maxClashFxPerBatch: 1,
    showDudWhenBatched: true,
  }),
  normal: Object.freeze({
    id: 'normal',
    label: 'Normal',
    baseDelayMs: 85,
    minDelayMs: 16,
    decay: 0.78,
    frameFloorMs: 16,
    maxBatch: 8,
    fxPace: 'normal',
    enableBadgeBounce: true,
    enableMergeSparkles: true,
    maxClashFxPerBatch: 2,
    showDudWhenBatched: false,
  }),
  fast: Object.freeze({
    id: 'fast',
    label: 'Fast',
    baseDelayMs: 22,
    minDelayMs: 12,
    decay: 0.70,
    frameFloorMs: 12,
    maxBatch: 20,
    fxPace: 'fast',
    enableBadgeBounce: false,
    enableMergeSparkles: false,
    maxClashFxPerBatch: 1,
    showDudWhenBatched: false,
  }),
});

const LEGACY_SPEED_MAP = Object.freeze({
  1: 'slow',
  2: 'normal',
  4: 'normal',
  8: 'fast',
});

/**
 * Normalizes a speed identifier (or legacy numeric multiplier 1/2/4/8)
 * to one of 'slow' | 'normal' | 'fast', or returns null if invalid.
 */
export function normalizeSpeedMode(value) {
  if (typeof value === 'string') {
    const trimmed = value.trim().toLowerCase();
    if (SPEED_MODES.includes(trimmed)) return trimmed;
    if (Object.prototype.hasOwnProperty.call(LEGACY_SPEED_MAP, trimmed)) {
      return LEGACY_SPEED_MAP[trimmed];
    }
    return null;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    const key = String(value);
    if (Object.prototype.hasOwnProperty.call(LEGACY_SPEED_MAP, key)) {
      return LEGACY_SPEED_MAP[key];
    }
  }
  return null;
}

/**
 * Returns the speed profile for the given mode, falling back to DEFAULT_SPEED_MODE.
 */
export function getSpeedProfile(mode) {
  const normalized = normalizeSpeedMode(mode) ?? DEFAULT_SPEED_MODE;
  return SPEED_PROFILES[normalized];
}

/**
 * Computes the next tick delay and frame batch size using exponential speedup
 * based on consecutive ticks without an expansion.
 */
export function computeTickPlan(mode, noExpandStreak = 0) {
  const profile = getSpeedProfile(mode);
  const streak = Math.max(0, Math.floor(Number(noExpandStreak) || 0));
  const rawDelayMs = profile.baseDelayMs * Math.pow(profile.decay, streak);

  if (profile.maxBatch <= 1 || rawDelayMs >= profile.frameFloorMs) {
    return {
      delayMs: Math.max(profile.minDelayMs, Math.round(rawDelayMs)),
      batchSize: 1,
      rawDelayMs,
      streak,
      profile,
    };
  }

  const delayMs = Math.max(profile.minDelayMs, profile.frameFloorMs);
  const batchSize = Math.min(
    profile.maxBatch,
    Math.max(1, Math.round(profile.frameFloorMs / Math.max(rawDelayMs, 0.25)))
  );

  return {
    delayMs,
    batchSize,
    rawDelayMs,
    streak,
    profile,
  };
}

/**
 * Stateful controller tracking the active speed mode and non-expansion streak.
 */
export function createSpeedController(initialMode = DEFAULT_SPEED_MODE) {
  let mode = normalizeSpeedMode(initialMode) ?? DEFAULT_SPEED_MODE;
  let noExpandStreak = 0;

  return {
    getMode() {
      return mode;
    },
    setMode(nextMode) {
      const normalized = normalizeSpeedMode(nextMode);
      if (normalized) mode = normalized;
      return mode;
    },
    getProfile() {
      return SPEED_PROFILES[mode];
    },
    getNoExpandStreak() {
      return noExpandStreak;
    },
    reset() {
      noExpandStreak = 0;
    },
    recordEvent(event) {
      if (!event) return noExpandStreak;
      if (event.type === 'expand') {
        noExpandStreak = 0;
      } else {
        noExpandStreak += 1;
      }
      return noExpandStreak;
    },
    getPlan() {
      return computeTickPlan(mode, noExpandStreak);
    },
  };
}
