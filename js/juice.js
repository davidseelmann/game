// Tactile micro-interactions, sparkle bursts, flying stars/trophies, and victory confetti.

const MAX_LIVE_PARTICLES = 44;

let activeVfxEngine = null;
let activeAudioEngine = null;

export function setVfxEngine(engine) {
  activeVfxEngine = engine || null;
}

export function setAudioEngine(audio) {
  activeAudioEngine = audio || null;
}

const reducedMotionQuery =
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;

function prefersReducedMotion() {
  return Boolean(reducedMotionQuery && reducedMotionQuery.matches);
}

function getOverlay() {
  let el = document.getElementById('fx-overlay');
  if (!el) {
    el = document.createElement('div');
    el.id = 'fx-overlay';
    el.className = 'fx-overlay';
    el.setAttribute('aria-hidden', 'true');
    document.body.appendChild(el);
  }
  return el;
}

function enforceParticleBudget(overlay, incomingCount) {
  while (overlay.childElementCount + incomingCount > MAX_LIVE_PARTICLES && overlay.firstChild) {
    overlay.removeChild(overlay.firstChild);
  }
}

/**
 * Triggers a quick squash-and-stretch spring bounce on a button element.
 */
export function bounceElement(el, className = 'is-bouncing', durationMs = 340) {
  if (!el) return;
  el.classList.remove(className);
  // Force reflow so rapid consecutive taps re-trigger the spring cleanly
  void el.offsetWidth;
  el.classList.add(className);
  if (el._bounceTimer) clearTimeout(el._bounceTimer);
  el._bounceTimer = setTimeout(() => {
    el.classList.remove(className);
    el._bounceTimer = null;
  }, durationMs);
}

/**
 * Triggers a crisp scale pop-flash on a counter/resource badge.
 */
export function popCounter(el, { big = false } = {}) {
  if (!el || prefersReducedMotion()) return;
  if (big) {
    el.classList.remove('is-popping');
    bounceElement(el, 'is-popping-big', 340);
  } else {
    el.classList.remove('is-popping-big');
    bounceElement(el, 'is-popping', 290);
  }
}

/**
 * Spawns a floating +delta score badge inside a score card's floater container.
 */
export function spawnScoreDeltaFloater(containerEl, delta, { player = 1, big = false } = {}) {
  if (!containerEl || !Number.isFinite(delta) || delta <= 0) return;
  if (prefersReducedMotion()) return;

  while (containerEl.childElementCount >= 3 && containerEl.firstChild) {
    containerEl.removeChild(containerEl.firstChild);
  }

  const badge = document.createElement('span');
  badge.className = `score-delta-float is-p${player}${big ? ' is-big' : ''} text-stroke`;
  badge.textContent = `+${Math.round(delta)}`;
  containerEl.appendChild(badge);
  setTimeout(() => badge.remove(), 660);
}

/**
 * Launches a glowing score orb along a curved Bezier arc from a clash point to a score counter.
 */
export function spawnScoreOrb(fromX, fromY, targetEl, {
  color = '#FFF066',
  amount = 1,
  duration = 300,
  onArrive = null,
} = {}) {
  if (activeVfxEngine) {
    activeVfxEngine.spawnOrb(fromX, fromY, targetEl, { color, icon: 'orb', amount, duration, onArrive });
    return;
  }
  if (!targetEl || !Number.isFinite(fromX) || !Number.isFinite(fromY)) return;
  if (prefersReducedMotion()) {
    if (typeof onArrive === 'function') onArrive();
    return;
  }

  const rect = targetEl.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return;

  const toX = rect.left + rect.width / 2;
  const toY = rect.top + rect.height / 2;
  const midX = (fromX + toX) / 2;
  const ctrlX = midX + (fromX < toX ? -24 : 24);
  const ctrlY = Math.min(fromY, toY) - 42 - Math.random() * 20;

  const overlay = getOverlay();
  enforceParticleBudget(overlay, 1);

  const orb = document.createElement('span');
  orb.className = 'fx-score-orb';
  const baseScale = amount > 1 ? Math.min(1.42, 1 + (amount - 1) * 0.14) : 1;
  orb.style.left = `${fromX.toFixed(1)}px`;
  orb.style.top = `${fromY.toFixed(1)}px`;
  orb.style.setProperty('--orb-color', color);
  overlay.appendChild(orb);

  const start = performance.now();

  const step = (now) => {
    const rawT = Math.min(1, (now - start) / duration);
    const t = 1 - Math.pow(1 - rawT, 2.2);
    const inv = 1 - t;

    const x = inv * inv * fromX + 2 * inv * t * ctrlX + t * t * toX;
    const y = inv * inv * fromY + 2 * inv * t * ctrlY + t * t * toY;
    const scale = baseScale * (0.72 + Math.sin(t * Math.PI) * 0.52);

    orb.style.transform = `translate3d(${(x - fromX).toFixed(1)}px, ${(y - fromY).toFixed(1)}px, 0) scale(${scale.toFixed(2)})`;
    orb.style.opacity = rawT > 0.86 ? ((1 - rawT) / 0.14).toFixed(2) : '1';

    if (rawT < 1) {
      requestAnimationFrame(step);
    } else {
      orb.remove();
      spawnSparkleBurst(toX, toY, { color, count: 3, spread: 20 });
      if (typeof onArrive === 'function') onArrive();
    }
  };

  requestAnimationFrame(step);
}

/**
 * Delegates tactile squash-and-stretch spring physics & procedural clicks to all juicy buttons.
 */
export function bindJuicyButtons(root = document) {
  const getBtn = (e) => (e.target instanceof Element ? e.target.closest('.btn-juicy, .btn-speed') : null);

  root.addEventListener('pointerdown', (e) => {
    const target = getBtn(e);
    if (!target || target.disabled) return;
    if (activeAudioEngine) activeAudioEngine.playButtonDown();
  }, { passive: true });

  const trigger = (e) => {
    const target = getBtn(e);
    if (!target || target.disabled) return;
    if (activeAudioEngine) activeAudioEngine.playButtonUp();
    if (prefersReducedMotion()) return;
    bounceElement(target, 'is-bouncing', 330);
  };

  root.addEventListener('pointerup', trigger, { passive: true });
  root.addEventListener('click', (e) => {
    // Only bounce on keyboard-activated clicks (pointerup already handled pointer taps)
    if (e.detail === 0) trigger(e);
  });
}

/**
 * Spawns a radial burst of crisp 4-point sparkles and candy dots.
 */
export function spawnSparkleBurst(x, y, { color = '#FFF066', count = 8, spread = 46 } = {}) {
  if (activeVfxEngine) {
    activeVfxEngine.spawnBurst(x, y, { color, count, spread: spread * 3.8 });
    return;
  }
  if (prefersReducedMotion() || !Number.isFinite(x) || !Number.isFinite(y)) return;
  const overlay = getOverlay();
  enforceParticleBudget(overlay, count);

  const colors = [color, '#FFFFFF', '#FFF066'];

  for (let i = 0; i < count; i++) {
    const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
    const dist = spread * (0.55 + Math.random() * 0.65);
    const tx = Math.cos(angle) * dist;
    const ty = Math.sin(angle) * dist - Math.random() * 14;
    const size = 9 + Math.random() * 9;
    const isStar = i % 2 === 0;
    const node = document.createElement('span');
    node.className = isStar ? 'fx-sparkle fx-sparkle-star' : 'fx-sparkle fx-sparkle-dot';
    node.style.left = `${x.toFixed(1)}px`;
    node.style.top = `${y.toFixed(1)}px`;
    node.style.width = `${size.toFixed(1)}px`;
    node.style.height = `${size.toFixed(1)}px`;
    node.style.color = colors[i % colors.length];
    node.style.setProperty('--tx', `${tx.toFixed(1)}px`);
    node.style.setProperty('--ty', `${ty.toFixed(1)}px`);
    node.style.setProperty('--rot', `${Math.round((Math.random() - 0.5) * 180)}deg`);
    node.style.setProperty('--dur', `${Math.round(360 + Math.random() * 180)}ms`);

    overlay.appendChild(node);
    setTimeout(() => node.remove(), 580);
  }
}

/**
 * Animates a glossy star or mini-trophy along a quadratic Bezier arc into targetEl.
 */
export function spawnFlyingStar(fromX, fromY, targetEl, {
  color = '#FFF066',
  icon = 'star',
  duration = 430,
  onArrive = null,
} = {}) {
  if (activeVfxEngine) {
    activeVfxEngine.spawnOrb(fromX, fromY, targetEl, {
      color,
      icon: icon === 'trophy' ? 'trophy' : 'star',
      amount: 1.4,
      duration,
      onArrive: () => {
        popCounter(targetEl);
        if (typeof onArrive === 'function') onArrive();
      },
    });
    return;
  }
  if (!targetEl || !Number.isFinite(fromX) || !Number.isFinite(fromY)) return;
  if (prefersReducedMotion()) {
    if (typeof onArrive === 'function') onArrive();
    return;
  }

  const rect = targetEl.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return;

  const toX = rect.left + rect.width / 2;
  const toY = rect.top + rect.height / 2;

  // Compute an energetic upward curved control point
  const midX = (fromX + toX) / 2;
  const ctrlX = midX + (fromX < toX ? -35 : 35);
  const ctrlY = Math.min(fromY, toY) - 68 - Math.random() * 32;

  const overlay = getOverlay();
  enforceParticleBudget(overlay, 1);

  const proj = document.createElement('span');
  proj.className = 'fx-flying-icon';
  if (icon === 'trophy') {
    proj.innerHTML = `<svg viewBox="0 0 28 28" width="26" height="26" fill="none">
      <path d="M8 5H20V12C20 15.8 17.3 18.8 14 18.8C10.7 18.8 8 15.8 8 12V5Z" fill="#FFC11A" stroke="#181210" stroke-width="2.4"/>
      <rect x="11.5" y="18.5" width="5" height="4" fill="#E58E00" stroke="#181210" stroke-width="1.8"/>
      <rect x="8.5" y="21.5" width="11" height="3.5" rx="1.4" fill="#B86B00" stroke="#181210" stroke-width="1.8"/>
      <path d="M10.5 7.5H13.5V14.5C11.8 13.7 10.5 12.2 10.5 10.4V7.5Z" fill="#FFF7A8"/>
    </svg>`;
  } else {
    proj.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none">
      <polygon points="12,1.8 15.2,8.4 22.4,9.4 17.2,14.5 18.4,21.6 12,18.2 5.6,21.6 6.8,14.5 1.6,9.4 8.8,8.4" fill="${color}" stroke="#181210" stroke-width="2.2" stroke-linejoin="round"/>
      <polygon points="12,5.4 13.8,9.2 18,9.8 12,13.5" fill="#FFFFFF" opacity="0.72"/>
    </svg>`;
  }
  proj.style.left = `${fromX.toFixed(1)}px`;
  proj.style.top = `${fromY.toFixed(1)}px`;
  overlay.appendChild(proj);

  const start = performance.now();

  const step = (now) => {
    const rawT = Math.min(1, (now - start) / duration);
    // Ease out cubic for snappy launch and confident arrival
    const t = 1 - Math.pow(1 - rawT, 2.2);
    const inv = 1 - t;

    const x = inv * inv * fromX + 2 * inv * t * ctrlX + t * t * toX;
    const y = inv * inv * fromY + 2 * inv * t * ctrlY + t * t * toY;
    const scale = 0.72 + Math.sin(t * Math.PI) * 0.65;
    const rot = t * (icon === 'trophy' ? 360 : 240);

    proj.style.transform = `translate3d(${(x - fromX).toFixed(1)}px, ${(y - fromY).toFixed(1)}px, 0) scale(${scale.toFixed(2)}) rotate(${rot.toFixed(0)}deg)`;
    proj.style.opacity = rawT > 0.88 ? ((1 - rawT) / 0.12).toFixed(2) : '1';

    if (rawT < 1) {
      requestAnimationFrame(step);
    } else {
      proj.remove();
      popCounter(targetEl);
      spawnSparkleBurst(toX, toY, { color, count: 4, spread: 26 });
      if (typeof onArrive === 'function') onArrive();
    }
  };

  requestAnimationFrame(step);
}

/**
 * Celebratory confetti + golden star fountain on match completion.
 */
export function spawnVictoryConfetti(originX, originY, teamColor = '#FFC11A') {
  if (activeVfxEngine) {
    activeVfxEngine.spawnConfetti(originX, originY, { count: 42, teamColor });
    return;
  }
  if (prefersReducedMotion()) return;
  const overlay = getOverlay();
  const count = 26;
  enforceParticleBudget(overlay, count);

  const palette = [teamColor, '#FFF066', '#5DF27F', '#66B8FF', '#FF7670', '#FFFFFF'];

  for (let i = 0; i < count; i++) {
    const node = document.createElement('span');
    const isStar = i % 5 === 0;
    node.className = isStar ? 'fx-confetti fx-sparkle-star' : 'fx-confetti';
    const spreadX = (Math.random() - 0.5) * 460;
    const peakY = -(110 + Math.random() * 190);
    const fallY = 180 + Math.random() * 240;
    const size = isStar ? 16 : 9 + Math.random() * 6;
    const dur = 950 + Math.random() * 550;
    const delay = Math.random() * 120;

    node.style.left = `${originX.toFixed(1)}px`;
    node.style.top = `${originY.toFixed(1)}px`;
    node.style.width = `${size.toFixed(1)}px`;
    node.style.height = `${(isStar ? size : size * 0.55).toFixed(1)}px`;
    node.style.background = isStar ? 'transparent' : palette[i % palette.length];
    node.style.color = palette[i % palette.length];
    node.style.setProperty('--cx', `${spreadX.toFixed(1)}px`);
    node.style.setProperty('--cy-peak', `${peakY.toFixed(1)}px`);
    node.style.setProperty('--cy-fall', `${fallY.toFixed(1)}px`);
    node.style.setProperty('--crot', `${Math.round((Math.random() > 0.5 ? 1 : -1) * (360 + Math.random() * 480))}deg`);
    node.style.setProperty('--dur', `${Math.round(dur)}ms`);
    node.style.animationDelay = `${Math.round(delay)}ms`;

    overlay.appendChild(node);
    setTimeout(() => node.remove(), dur + delay + 80);
  }
}
