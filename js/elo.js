export const DEFAULT_ELO = 2000;
export const AI_ELO = 2000;
export const ELO_K = 20;
export const POINTS_PER_CHESS_GAME = 100;
export const WIN_BONUS_POINTS = 100;
export const ELO_STORAGE_KEY = 'hexclash.elo.v2';
export const ELO_3P_STORAGE_KEY = 'hexclash.elo.3p.v2';

export const AI_ELO_BY_DIFFICULTY = Object.freeze({
  easy: 1800,
  medium: 1900,
  hard: 2000,
});

/**
 * Returns the calibrated Elo rating for an AI mode or difficulty identifier.
 */
export function getOpponentElo(modeOrDifficulty) {
  switch (modeOrDifficulty) {
    case 'easy':
    case 'ai-easy':
    case 'ai-3p-easy':
    case 'random':
    case 'ai-random':
      return AI_ELO_BY_DIFFICULTY.easy;
    case 'medium':
    case 'ai-medium':
    case 'ai-3p-medium':
    case 'fast':
    case 'ai-fast':
      return AI_ELO_BY_DIFFICULTY.medium;
    case 'hard':
    case 'ai-hard':
    case 'ai-3p-hard':
    case 'trained':
    case 'ai-trained':
    case 'ai-3p':
      return AI_ELO_BY_DIFFICULTY.hard;
    default:
      return AI_ELO;
  }
}

/**
 * Standard chess expected score for playerElo vs opponentElo.
 */
export function expectedScore(playerElo, opponentElo = AI_ELO) {
  return 1 / (1 + 10 ** ((opponentElo - playerElo) / 400));
}

function computeSingleMatchup({
  playerElo,
  pointsScored,
  pointsLost,
  opponentElo = AI_ELO,
  kFactor = ELO_K,
}) {
  const expected = expectedScore(playerElo, opponentElo);
  const bonusScored = pointsScored > pointsLost ? WIN_BONUS_POINTS : 0;
  const bonusLost = pointsLost > pointsScored ? WIN_BONUS_POINTS : 0;
  const winFraction = (pointsScored + bonusScored) / POINTS_PER_CHESS_GAME;
  const lossFraction = (pointsLost + bonusLost) / POINTS_PER_CHESS_GAME;
  const rawDelta =
    winFraction * kFactor * (1 - expected) +
    lossFraction * kFactor * (0 - expected);

  return {
    opponentElo,
    pointsScored,
    pointsLost,
    expected,
    winFraction,
    lossFraction,
    rawDelta,
  };
}

/**
 * Calculates the fractional chess-style Elo change for a completed game.
 * Each point scored is 1% of a K-factor chess win; each point lost is 1% of a chess loss.
 * The winner also receives WIN_BONUS_POINTS (100 extra points, i.e., one full chess win/loss).
 */
export function calculateEloChange({
  playerElo,
  pointsScored,
  pointsLost,
  opponentElo = AI_ELO,
  kFactor = ELO_K,
}) {
  const { expected, winFraction, lossFraction, rawDelta } = computeSingleMatchup({
    playerElo,
    pointsScored,
    pointsLost,
    opponentElo,
    kFactor,
  });
  const newElo = Math.max(0, playerElo + rawDelta);
  const delta = newElo - playerElo;

  return {
    previousElo: playerElo,
    newElo,
    delta,
    expected,
    winFraction,
    lossFraction,
  };
}

/**
 * Calculates the Elo change for a multiplayer game by scoring the player
 * against each opponent individually using the same pre-match rating.
 */
export function calculateMultiPlayerEloChange({
  playerElo,
  pointsScored,
  opponents = [],
  kFactor = ELO_K,
}) {
  const matchups = [];
  let totalRawDelta = 0;

  for (const opp of opponents) {
    const matchup = computeSingleMatchup({
      playerElo,
      pointsScored,
      pointsLost: opp.pointsLost,
      opponentElo: opp.opponentElo ?? AI_ELO,
      kFactor,
    });
    matchups.push(matchup);
    totalRawDelta += matchup.rawDelta;
  }

  const newElo = Math.max(0, playerElo + totalRawDelta);
  const delta = newElo - playerElo;

  return {
    previousElo: playerElo,
    newElo,
    delta,
    matchups,
  };
}

/**
 * Formats an Elo rating to an integer when whole, otherwise 1 decimal place.
 */
export function formatElo(elo) {
  const rounded = Math.round(elo * 10) / 10;
  const normalized = Object.is(rounded, -0) ? 0 : rounded;
  return Number.isInteger(normalized) ? String(normalized) : normalized.toFixed(1);
}

/**
 * Formats an Elo delta with an explicit sign and 1 decimal place (or '0.0').
 */
export function formatEloDelta(delta) {
  const rounded = Math.round(delta * 10) / 10;
  if (rounded > 0) return `+${rounded.toFixed(1)}`;
  if (rounded < 0) return rounded.toFixed(1);
  return '0.0';
}

/**
 * Returns the CSS semantic class for an Elo delta.
 */
export function getDeltaSignClass(delta) {
  const rounded = Math.round(delta * 10) / 10;
  if (rounded > 0) return 'is-gain';
  if (rounded < 0) return 'is-loss';
  return 'is-neutral';
}

/**
 * Loads the persisted player Elo rating, falling back to DEFAULT_ELO.
 */
export function loadPlayerElo(storage = globalThis.localStorage, storageKey = ELO_STORAGE_KEY) {
  try {
    if (!storage || typeof storage.getItem !== 'function') {
      return DEFAULT_ELO;
    }
    const raw = storage.getItem(storageKey);
    if (!raw) return DEFAULT_ELO;
    const parsed = JSON.parse(raw);
    const rating = parsed?.rating;
    if (typeof rating !== 'number' || !Number.isFinite(rating) || rating < 0) {
      return DEFAULT_ELO;
    }
    return rating;
  } catch {
    return DEFAULT_ELO;
  }
}

/**
 * Persists the player Elo rating at full floating-point precision.
 */
export function savePlayerElo(rating, storage = globalThis.localStorage, storageKey = ELO_STORAGE_KEY) {
  try {
    if (!storage || typeof storage.setItem !== 'function') {
      return false;
    }
    if (typeof rating !== 'number' || !Number.isFinite(rating) || rating < 0) {
      return false;
    }
    storage.setItem(storageKey, JSON.stringify({ rating }));
    return true;
  } catch {
    return false;
  }
}

/**
 * Loads the persisted 3P player Elo rating, falling back to DEFAULT_ELO.
 */
export function loadPlayer3PElo(storage = globalThis.localStorage) {
  return loadPlayerElo(storage, ELO_3P_STORAGE_KEY);
}

/**
 * Persists the 3P player Elo rating at full floating-point precision.
 */
export function savePlayer3PElo(rating, storage = globalThis.localStorage) {
  return savePlayerElo(rating, storage, ELO_3P_STORAGE_KEY);
}
