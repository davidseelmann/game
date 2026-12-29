// Persistent Toybox progression, unlockable themes & cosmetics, and living procedural mascots.

import { COSMETICS_CONFIG, JUICE_CONFIG, THEME_CONFIG, getCosmetic, getTheme } from './config.js';

export const TOYBOX_STORAGE_KEY = 'hexclash.toybox.v1';

export const DEFAULT_TOYBOX_STORE = Object.freeze({
  stars: 0,
  bestScore: 0,
  unlockedThemes: ['toybox'],
  activeTheme: 'toybox',
  unlockedCosmetics: ['none'],
  activeCosmetic: 'none',
  soundMuted: false,
  hapticsEnabled: true,
  onboardingDone: false,
});

function cloneDefaults() {
  return {
    ...DEFAULT_TOYBOX_STORE,
    unlockedThemes: [...DEFAULT_TOYBOX_STORE.unlockedThemes],
    unlockedCosmetics: [...DEFAULT_TOYBOX_STORE.unlockedCosmetics],
  };
}

function sanitizeStringList(list, validMap, requiredItem) {
  const out = new Set([requiredItem]);
  if (Array.isArray(list)) {
    for (const item of list) {
      if (typeof item === 'string' && Object.prototype.hasOwnProperty.call(validMap, item)) {
        out.add(item);
      }
    }
  }
  return Array.from(out);
}

export function loadToyboxStore(storage = globalThis.localStorage) {
  try {
    if (!storage || typeof storage.getItem !== 'function') {
      return cloneDefaults();
    }
    const raw = storage.getItem(TOYBOX_STORAGE_KEY);
    if (!raw) return cloneDefaults();
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      return cloneDefaults();
    }

    const stars = Number.isFinite(parsed.stars) && parsed.stars >= 0 ? Math.floor(parsed.stars) : 0;
    const bestScore = Number.isFinite(parsed.bestScore) && parsed.bestScore >= 0 ? Math.floor(parsed.bestScore) : 0;
    const unlockedThemes = sanitizeStringList(parsed.unlockedThemes, THEME_CONFIG, 'toybox');
    const activeTheme = unlockedThemes.includes(parsed.activeTheme) ? parsed.activeTheme : 'toybox';
    const unlockedCosmetics = sanitizeStringList(parsed.unlockedCosmetics, COSMETICS_CONFIG, 'none');
    const activeCosmetic = unlockedCosmetics.includes(parsed.activeCosmetic) ? parsed.activeCosmetic : 'none';
    const soundMuted = typeof parsed.soundMuted === 'boolean' ? parsed.soundMuted : false;
    const hapticsEnabled = typeof parsed.hapticsEnabled === 'boolean' ? parsed.hapticsEnabled : true;
    const onboardingDone = typeof parsed.onboardingDone === 'boolean' ? parsed.onboardingDone : false;

    return {
      stars,
      bestScore,
      unlockedThemes,
      activeTheme,
      unlockedCosmetics,
      activeCosmetic,
      soundMuted,
      hapticsEnabled,
      onboardingDone,
    };
  } catch {
    return cloneDefaults();
  }
}

export function saveToyboxStore(store, storage = globalThis.localStorage) {
  try {
    if (!storage || typeof storage.setItem !== 'function') {
      return false;
    }
    const s = store && typeof store === 'object' ? store : cloneDefaults();
    const unlockedThemes = sanitizeStringList(s.unlockedThemes, THEME_CONFIG, 'toybox');
    const unlockedCosmetics = sanitizeStringList(s.unlockedCosmetics, COSMETICS_CONFIG, 'none');
    const payload = {
      stars: Number.isFinite(s.stars) && s.stars >= 0 ? Math.floor(s.stars) : 0,
      bestScore: Number.isFinite(s.bestScore) && s.bestScore >= 0 ? Math.floor(s.bestScore) : 0,
      unlockedThemes,
      activeTheme: unlockedThemes.includes(s.activeTheme) ? s.activeTheme : 'toybox',
      unlockedCosmetics,
      activeCosmetic: unlockedCosmetics.includes(s.activeCosmetic) ? s.activeCosmetic : 'none',
      soundMuted: Boolean(s.soundMuted),
      hapticsEnabled: s.hapticsEnabled !== false,
      onboardingDone: Boolean(s.onboardingDone),
    };
    storage.setItem(TOYBOX_STORAGE_KEY, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function addStars(store, amount) {
  if (!store || !Number.isFinite(amount) || amount <= 0) return store?.stars || 0;
  store.stars = Math.floor((store.stars || 0) + amount);
  return store.stars;
}

export function recordBestScore(store, score) {
  if (!store || !Number.isFinite(score) || score <= 0) return false;
  const rounded = Math.floor(score);
  if (rounded > (store.bestScore || 0)) {
    store.bestScore = rounded;
    return true;
  }
  return false;
}

export function unlockTheme(store, themeId) {
  if (!store || !Object.prototype.hasOwnProperty.call(THEME_CONFIG, themeId)) {
    return { ok: false, reason: 'invalid' };
  }
  if (store.unlockedThemes.includes(themeId)) {
    store.activeTheme = themeId;
    return { ok: true, alreadyUnlocked: true, theme: getTheme(themeId) };
  }
  const theme = THEME_CONFIG[themeId];
  if ((store.stars || 0) < theme.cost) {
    return { ok: false, reason: 'insufficient_stars', needed: theme.cost - (store.stars || 0) };
  }
  store.stars -= theme.cost;
  store.unlockedThemes.push(themeId);
  store.activeTheme = themeId;
  return { ok: true, alreadyUnlocked: false, theme };
}

export function selectTheme(store, themeId) {
  if (!store || !store.unlockedThemes.includes(themeId)) return false;
  store.activeTheme = themeId;
  return true;
}

export function unlockCosmetic(store, cosmeticId) {
  if (!store || !Object.prototype.hasOwnProperty.call(COSMETICS_CONFIG, cosmeticId)) {
    return { ok: false, reason: 'invalid' };
  }
  if (store.unlockedCosmetics.includes(cosmeticId)) {
    store.activeCosmetic = cosmeticId;
    return { ok: true, alreadyUnlocked: true, cosmetic: getCosmetic(cosmeticId) };
  }
  const cosmetic = COSMETICS_CONFIG[cosmeticId];
  if ((store.stars || 0) < cosmetic.cost) {
    return { ok: false, reason: 'insufficient_stars', needed: cosmetic.cost - (store.stars || 0) };
  }
  store.stars -= cosmetic.cost;
  store.unlockedCosmetics.push(cosmeticId);
  store.activeCosmetic = cosmeticId;
  return { ok: true, alreadyUnlocked: false, cosmetic };
}

export function selectCosmetic(store, cosmeticId) {
  if (!store || !store.unlockedCosmetics.includes(cosmeticId)) return false;
  store.activeCosmetic = cosmeticId;
  return true;
}

export function hasAffordableUnlock(store) {
  if (!store) return false;
  const stars = store.stars || 0;
  for (const theme of Object.values(THEME_CONFIG)) {
    if (!store.unlockedThemes.includes(theme.id) && stars >= theme.cost) return true;
  }
  for (const cos of Object.values(COSMETICS_CONFIG)) {
    if (!store.unlockedCosmetics.includes(cos.id) && stars >= cos.cost) return true;
  }
  return false;
}

/**
 * Computes joyful 1-2-3 match rating stars plus currency stars earned.
 * Always awards at least 1 star for finishing so kids feel rewarded for trying.
 */
export function computeMatchStars({
  winner = 0,
  mode = 'ai-easy',
  myScore = 0,
  maxOppScore = 0,
  goldenClaimed = 0,
  feverCount = 0,
} = {}) {
  const isLocal2P = mode === 'local-2p';
  const won = isLocal2P ? winner === 1 || winner === 2 : winner === 1;
  const draw = winner === 0;
  const margin = myScore - maxOppScore;

  let ratingStars = 1;
  if (won && margin >= 10) {
    ratingStars = 3;
  } else if (won) {
    ratingStars = 2;
  } else if (draw) {
    ratingStars = 2;
  } else if (myScore >= Math.max(10, Math.floor(maxOppScore * 0.72))) {
    ratingStars = 2;
  }

  const winBonus = won ? 3 : draw ? 2 : 1;
  const goldenBonus = Math.max(0, Math.floor(goldenClaimed)) * JUICE_CONFIG.goldenHex.bonusStars;
  const feverBonus = Math.max(0, Math.floor(feverCount)) * JUICE_CONFIG.combo.feverBonusStars;
  const totalEarned = ratingStars + winBonus + goldenBonus + feverBonus;

  return {
    ratingStars,
    winBonus,
    goldenBonus,
    feverBonus,
    totalEarned,
  };
}

function buildAccessoryMarkup(cosmeticId) {
  switch (cosmeticId) {
    case 'crown':
      return `<g class="mascot-acc mascot-acc-crown">
        <path d="M16 12L19 3L25 8L30 1L35 8L41 3L44 12Z" fill="#FFD43B" stroke="#161214" stroke-width="2.6" stroke-linejoin="round"/>
        <rect x="16" y="10.5" width="28" height="4" rx="1.6" fill="#E58E00" stroke="#161214" stroke-width="2"/>
        <circle cx="30" cy="12.5" r="1.6" fill="#FFFDF0"/>
      </g>`;
    case 'party':
      return `<g class="mascot-acc mascot-acc-party">
        <path d="M20 13L30 0L40 13Z" fill="#FF5E9C" stroke="#161214" stroke-width="2.5" stroke-linejoin="round"/>
        <path d="M24 8L36 8" stroke="#FFF066" stroke-width="2.6" stroke-linecap="round"/>
        <circle cx="30" cy="1.8" r="3.4" fill="#FFF066" stroke="#161214" stroke-width="2"/>
      </g>`;
    case 'halo':
      return `<g class="mascot-acc mascot-acc-halo">
        <ellipse cx="30" cy="6" rx="13" ry="3.8" fill="none" stroke="#161214" stroke-width="5.2"/>
        <ellipse cx="30" cy="6" rx="13" ry="3.8" fill="none" stroke="#FFF066" stroke-width="2.8"/>
      </g>`;
    case 'rainbow':
      return `<g class="mascot-acc mascot-acc-rainbow">
        <path d="M14 14A16 13 0 0 1 46 14" fill="none" stroke="#FF5E7E" stroke-width="3.2" stroke-linecap="round"/>
        <path d="M17.5 14A12.5 10 0 0 1 42.5 14" fill="none" stroke="#FFD93D" stroke-width="3" stroke-linecap="round"/>
        <path d="M21 14A9 7 0 0 1 39 14" fill="none" stroke="#4DFFF0" stroke-width="2.6" stroke-linecap="round"/>
      </g>`;
    default:
      return '';
  }
}

/**
 * Generates a glossy, expressive toy shield mascot SVG with blinking/tracking eyes.
 */
export function buildMascotSVG(player = 1, { cosmeticId = 'none', theme = null, size = 56 } = {}) {
  const th = theme || getTheme('toybox');
  const pPalette = player === 2 ? th.p2 : player === 3 ? th.p3 : th.p1;
  const bodyOuter = pPalette.grad[1];
  const bodyInner = pPalette.grad[2];
  const bodyHi = pPalette.grad[0];
  const showCosmetic = player === 1 ? cosmeticId : 'none';
  const accMarkup = buildAccessoryMarkup(showCosmetic);
  const shadesMarkup = showCosmetic === 'shades'
    ? `<g class="mascot-shades">
        <polygon points="15,24 27,24 25.5,33 17,33" fill="#182033" stroke="#161214" stroke-width="2.2" stroke-linejoin="round"/>
        <polygon points="33,24 45,24 43,33 34.5,33" fill="#182033" stroke="#161214" stroke-width="2.2" stroke-linejoin="round"/>
        <line x1="27" y1="27" x2="33" y2="27" stroke="#161214" stroke-width="2.8"/>
        <path d="M17.5 25.8L21 25.8L18.5 31" stroke="#FFF066" stroke-width="1.6" stroke-linecap="round"/>
        <path d="M35.5 25.8L39 25.8L36.5 31" stroke="#FFF066" stroke-width="1.6" stroke-linecap="round"/>
      </g>`
    : '';

  const blushColor = player === 1 ? '#FFBAC4' : player === 2 ? '#A6F9FF' : '#C8FFAA';
  const browStroke = player === 2 ? '#053B5E' : player === 3 ? '#074518' : '#6B100A';

  return `<svg class="mascot-svg mascot-p${player}" viewBox="0 0 60 62" width="${size}" height="${size}" fill="none" aria-hidden="true">
    ${accMarkup}
    <g class="mascot-body">
      <path d="M30 8L51 15.5V31.5C51 44.5 41.8 54.6 30 59C18.2 54.6 9 44.5 9 31.5V15.5L30 8Z" fill="${bodyOuter}" stroke="#161214" stroke-width="3.8" stroke-linejoin="round"/>
      <path d="M30 13L46 18.8V31C46 41.2 38.8 49.4 30 53.3C21.2 49.4 14 41.2 14 31V18.8L30 13Z" fill="${bodyInner}"/>
      <path d="M30 13L46 18.8V24.5C39 22 21 22 14 24.5V18.8L30 13Z" fill="${bodyHi}" opacity="0.72"/>
      <!-- Curved top-left glossy toy pill specular highlight -->
      <path d="M16.5 20.5C18.8 18 22.4 16.5 26 16" stroke="#FFFFFF" stroke-width="3.2" stroke-linecap="round" opacity="0.72"/>
      <circle cx="19" cy="24.5" r="1.4" fill="#FFFFFF" opacity="0.6"/>
      <!-- Rosy toy cheeks -->
      <ellipse cx="18.2" cy="36.2" rx="3.4" ry="2.1" fill="${blushColor}" opacity="0.58"/>
      <ellipse cx="41.8" cy="36.2" rx="3.4" ry="2.1" fill="${blushColor}" opacity="0.58"/>
      <!-- Expressive normal eyes -->
      <g class="mascot-eyes-normal">
        <g class="mascot-eye">
          <ellipse cx="22.5" cy="29.5" rx="5.1" ry="5.6" fill="#FFFFFF" stroke="#161214" stroke-width="2.1"/>
          <circle class="mascot-pupil" cx="22.5" cy="30" r="2.8" fill="#161214"/>
          <circle class="mascot-spark" cx="21.2" cy="28.3" r="1.25" fill="#FFFFFF"/>
        </g>
        <g class="mascot-eye">
          <ellipse cx="37.5" cy="29.5" rx="5.1" ry="5.6" fill="#FFFFFF" stroke="#161214" stroke-width="2.1"/>
          <circle class="mascot-pupil" cx="37.5" cy="30" r="2.8" fill="#161214"/>
          <circle class="mascot-spark" cx="36.2" cy="28.3" r="1.25" fill="#FFFFFF"/>
        </g>
        <!-- Blinking eyelids -->
        <ellipse class="mascot-lid" cx="22.5" cy="29.5" rx="5.2" ry="5.7" fill="${bodyOuter}" stroke="#161214" stroke-width="2.1"/>
        <ellipse class="mascot-lid" cx="37.5" cy="29.5" rx="5.2" ry="5.7" fill="${bodyOuter}" stroke="#161214" stroke-width="2.1"/>
      </g>
      <!-- Happy crescent eyes (wins / fever) -->
      <g class="mascot-eyes-happy">
        <path d="M18 31C19.6 26.2 25.4 26.2 27 31" stroke="#161214" stroke-width="3" stroke-linecap="round"/>
        <path d="M33 31C34.6 26.2 40.4 26.2 42 31" stroke="#161214" stroke-width="3" stroke-linecap="round"/>
      </g>
      ${shadesMarkup}
      <!-- Subtle joyful brow accents -->
      <path d="M18.2 22.8Q22.5 21 26.4 22.5" stroke="${browStroke}" stroke-width="1.6" stroke-linecap="round" opacity="0.45"/>
      <path d="M33.6 22.5Q37.5 21 41.8 22.8" stroke="${browStroke}" stroke-width="1.6" stroke-linecap="round" opacity="0.45"/>
      <!-- Mouth -->
      <path class="mascot-mouth" d="M24.2 38.8Q30 44.2 35.8 38.8" stroke="#161214" stroke-width="2.8" stroke-linecap="round" fill="none"/>
      <path class="mascot-mouth-happy" d="M23 37.8Q30 46.8 37 37.8Z" fill="#FFF066" stroke="#161214" stroke-width="2.4" stroke-linejoin="round"/>
      <circle class="mascot-mouth-oh" cx="30" cy="40.5" r="3.4" fill="#3B0B14" stroke="#161214" stroke-width="2"/>
    </g>
  </svg>`;
}

/**
 * Animates procedural mascot eyes (randomized blinking, pointer tracking, emotion states).
 */
export function createMascotAnimator(root = document) {
  let targetX = null;
  let targetY = null;
  let blinkTimer = null;
  let emotionTimer = null;
  let destroyed = false;

  const getMascots = () => Array.from(root.querySelectorAll('.mascot-svg'));

  function updatePupils() {
    if (destroyed || targetX === null || targetY === null) return;
    const mascots = getMascots();
    for (const svg of mascots) {
      const rect = svg.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = targetX - cx;
      const dy = targetY - cy;
      const dist = Math.hypot(dx, dy) || 1;
      const maxMove = 1.9;
      const factor = Math.min(1, dist / 220);
      const ox = (dx / dist) * maxMove * factor;
      const oy = (dy / dist) * maxMove * factor;
      const pupils = svg.querySelectorAll('.mascot-pupil, .mascot-spark');
      for (const p of pupils) {
        p.style.transform = `translate(${ox.toFixed(2)}px, ${oy.toFixed(2)}px)`;
      }
    }
  }

  function scheduleNextBlink() {
    if (destroyed) return;
    const delay = 2100 + Math.random() * 2900;
    blinkTimer = setTimeout(() => {
      if (destroyed) return;
      const mascots = getMascots();
      if (mascots.length > 0) {
        const pick = mascots[Math.floor(Math.random() * mascots.length)];
        pick.classList.add('is-blinking');
        setTimeout(() => pick.classList.remove('is-blinking'), 140);
      }
      scheduleNextBlink();
    }, delay);
  }

  const onPointerMove = (e) => {
    targetX = e.clientX;
    targetY = e.clientY;
    updatePupils();
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerdown', onPointerMove, { passive: true });
  }
  scheduleNextBlink();

  return {
    lookAt(x, y) {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      targetX = x;
      targetY = y;
      updatePupils();
    },
    setMood(mood = 'normal', durationMs = 0, selector = '.mascot-svg') {
      const nodes = Array.from(root.querySelectorAll(selector));
      for (const svg of nodes) {
        svg.classList.remove('is-happy', 'is-surprised', 'is-thinking');
        if (mood === 'happy' || mood === 'surprised' || mood === 'thinking') {
          svg.classList.add(`is-${mood}`);
        }
      }
      if (emotionTimer) {
        clearTimeout(emotionTimer);
        emotionTimer = null;
      }
      if (durationMs > 0 && mood !== 'normal') {
        emotionTimer = setTimeout(() => {
          emotionTimer = null;
          for (const svg of Array.from(root.querySelectorAll(selector))) {
            svg.classList.remove('is-happy', 'is-surprised', 'is-thinking');
          }
        }, durationMs);
      }
    },
    destroy() {
      destroyed = true;
      if (blinkTimer) clearTimeout(blinkTimer);
      if (emotionTimer) clearTimeout(emotionTimer);
      if (typeof window !== 'undefined') {
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerdown', onPointerMove);
      }
    },
  };
}
