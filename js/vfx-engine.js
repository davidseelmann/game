// Zero-GC procedural background texture caching, object-pooled VFX canvas engine,
// damped spring physics, hitstop freeze frames, and trauma camera shake.

import { JUICE_CONFIG, getTheme } from './config.js';

const RAINBOW_COLORS = ['#FF5E7E', '#FF9F43', '#FFE04A', '#4CE87A', '#35C8FF', '#9B72FF'];

/**
 * Second-order damped harmonic spring for physical overshoot & bounce settle.
 */
export class Spring1D {
  constructor(initial = 0, { stiffness = 420, damping = 20 } = {}) {
    this.value = initial;
    this.target = initial;
    this.velocity = 0;
    this.stiffness = stiffness;
    this.damping = damping;
  }

  impulse(v) {
    this.velocity += v;
  }

  snap(val) {
    this.value = val;
    this.target = val;
    this.velocity = 0;
  }

  step(rawDt) {
    const dt = Math.min(Math.max(0, rawDt), JUICE_CONFIG.dtMax);
    const force = (this.target - this.value) * this.stiffness;
    const accel = force - this.velocity * this.damping;
    this.velocity += accel * dt;
    this.value += this.velocity * dt;
    if (Math.abs(this.target - this.value) < 0.0005 && Math.abs(this.velocity) < 0.0005) {
      this.value = this.target;
      this.velocity = 0;
    }
    return this.value;
  }
}

export class ToyboxVFX {
  constructor({ bgCanvas = null, vfxCanvas = null, shakeTarget = null, theme = null } = {}) {
    this.bgCanvas = bgCanvas;
    this.bgCtx = bgCanvas ? bgCanvas.getContext('2d') : null;
    this.vfxCanvas = vfxCanvas;
    this.vfxCtx = vfxCanvas ? vfxCanvas.getContext('2d') : null;
    this.shakeTarget = shakeTarget;
    this.theme = theme || getTheme('toybox');

    this.width = 0;
    this.height = 0;
    this.dpr = 1;
    this.time = 0;
    this.running = false;
    this.rafId = null;
    this.lastTs = 0;
    this.pausedByVisibility = false;

    // Offscreen cached procedural background texture
    this.patternCache = null;

    // Hitstop + trauma-based camera shake + zoom punch
    this.hitstopRemaining = 0;
    this.trauma = 0;
    this.kickX = 0;
    this.kickY = 0;
    this.zoomSpring = new Spring1D(0, JUICE_CONFIG.spring.zoom);
    this.rainbowTrailEnabled = false;
    this.reducedMotion = Boolean(
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );

    // Pre-allocated ambient background actors (clouds/bubbles + motes)
    this.clouds = Array.from({ length: 7 }, (_, i) => ({
      x: Math.random(),
      y: 0.08 + (i / 7) * 0.84,
      r: 44 + Math.random() * 58,
      speed: 0.006 + Math.random() * 0.011,
      phase: Math.random() * Math.PI * 2,
    }));

    this.motes = Array.from({ length: 24 }, () => ({
      x: Math.random(),
      y: Math.random(),
      r: 1.5 + Math.random() * 3.4,
      vy: 0.008 + Math.random() * 0.018,
      vx: (Math.random() - 0.5) * 0.006,
      phase: Math.random() * Math.PI * 2,
      twinkle: 1.2 + Math.random() * 2.2,
    }));

    // Zero-GC pre-allocated VFX pools
    const pCfg = JUICE_CONFIG.particles;
    this.particles = Array.from({ length: pCfg.poolSize }, () => ({
      active: false,
      kind: 'dot', // 'dot' | 'star' | 'confetti' | 'dust' | 'line'
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      size: 6,
      rot: 0,
      vrot: 0,
      life: 0,
      maxLife: 0.6,
      gravity: 0,
      drag: 0.96,
      color: '#FFF066',
    }));
    this.particleCursor = 0;

    this.rings = Array.from({ length: pCfg.ringPoolSize }, () => ({
      active: false,
      x: 0,
      y: 0,
      r: 8,
      maxR: 60,
      lineWidth: 6,
      life: 0,
      maxLife: 0.35,
      color: '#FFF066',
    }));
    this.ringCursor = 0;

    this.orbs = Array.from({ length: pCfg.orbPoolSize }, () => ({
      active: false,
      fromX: 0,
      fromY: 0,
      ctrlX: 0,
      ctrlY: 0,
      toX: 0,
      toY: 0,
      t: 0,
      duration: 0.32,
      scale: 1,
      rot: 0,
      icon: 'orb', // 'orb' | 'star' | 'trophy'
      color: '#FFF066',
      rainbow: false,
      onArrive: null,
      trailX: new Float32Array(pCfg.trailLength),
      trailY: new Float32Array(pCfg.trailLength),
      trailCount: 0,
    }));
    this.orbCursor = 0;

    this.popups = Array.from({ length: pCfg.popupPoolSize }, () => ({
      active: false,
      tag: '',
      spawnOrder: 0,
      text: '',
      x: 0,
      y: 0,
      vy: -56,
      color: '#FFF066',
      size: 18,
      life: 0,
      maxLife: 0.78,
      scaleSpring: new Spring1D(0.2, JUICE_CONFIG.spring.popup),
    }));
    this.popupCursor = 0;
    this.popupSeq = 0;

    this._onResize = () => this.resize();
    this._onVisibility = () => this._handleVisibility();
    this._tick = (ts) => this._loop(ts);

    if (typeof window !== 'undefined') {
      window.addEventListener('resize', this._onResize, { passive: true });
      document.addEventListener('visibilitychange', this._onVisibility);
      this.resize();
      this.start();
    }
  }

  _handleVisibility() {
    if (document.hidden) {
      this.pausedByVisibility = true;
      if (this.rafId !== null) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
      this._resetShakeTransform();
    } else if (this.pausedByVisibility) {
      this.pausedByVisibility = false;
      this.lastTs = performance.now();
      if (this.running && this.rafId === null) {
        this.rafId = requestAnimationFrame(this._tick);
      }
    }
  }

  setTheme(theme) {
    if (!theme) return;
    this.theme = theme;
    this._rebuildPatternCache();
  }

  setRainbowTrail(enabled) {
    this.rainbowTrailEnabled = Boolean(enabled);
  }

  setShakeTarget(el) {
    this.shakeTarget = el;
  }

  resize() {
    if (typeof window === 'undefined') return;
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.dpr = Math.min(2, window.devicePixelRatio || 1);

    if (this.bgCanvas) {
      this.bgCanvas.width = Math.max(1, Math.floor(this.width * this.dpr));
      this.bgCanvas.height = Math.max(1, Math.floor(this.height * this.dpr));
      this.bgCanvas.style.width = `${this.width}px`;
      this.bgCanvas.style.height = `${this.height}px`;
    }
    if (this.vfxCanvas) {
      this.vfxCanvas.width = Math.max(1, Math.floor(this.width * this.dpr));
      this.vfxCanvas.height = Math.max(1, Math.floor(this.height * this.dpr));
      this.vfxCanvas.style.width = `${this.width}px`;
      this.vfxCanvas.style.height = `${this.height}px`;
    }
    this._rebuildPatternCache();
  }

  _rebuildPatternCache() {
    if (typeof document === 'undefined' || !this.bgCtx) return;
    const w = Math.max(1, Math.floor(this.width));
    const h = Math.max(1, Math.floor(this.height));
    const off = document.createElement('canvas');
    off.width = Math.floor(w * this.dpr);
    off.height = Math.floor(h * this.dpr);
    const ctx = off.getContext('2d');
    if (!ctx) return;

    ctx.scale(this.dpr, this.dpr);
    const th = this.theme;

    // 1. Soft atmospheric sky/storybook radial backdrop
    const grad = ctx.createRadialGradient(w * 0.5, h * 0.45, Math.min(w, h) * 0.08, w * 0.5, h * 0.5, Math.max(w, h) * 0.85);
    grad.addColorStop(0, th.bgTop);
    grad.addColorStop(0.56, th.bgMid);
    grad.addColorStop(1, th.bgDeep);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // 2. Subtle procedural surface tile pattern
    const patCanvas = document.createElement('canvas');
    patCanvas.width = 48;
    patCanvas.height = 48;
    const pctx = patCanvas.getContext('2d');
    if (pctx) {
      pctx.fillStyle = th.patternColor;
      pctx.strokeStyle = th.patternColor;
      if (th.pattern === 'polka') {
        pctx.beginPath();
        pctx.arc(12, 12, 4.2, 0, Math.PI * 2);
        pctx.arc(36, 36, 4.2, 0, Math.PI * 2);
        pctx.fill();
      } else if (th.pattern === 'bubbles') {
        pctx.lineWidth = 1.6;
        pctx.beginPath();
        pctx.arc(14, 14, 6.5, 0, Math.PI * 2);
        pctx.stroke();
        pctx.beginPath();
        pctx.arc(38, 34, 4.2, 0, Math.PI * 2);
        pctx.stroke();
      } else if (th.pattern === 'stripes') {
        pctx.lineWidth = 6;
        pctx.beginPath();
        pctx.moveTo(-12, 48);
        pctx.lineTo(48, -12);
        pctx.moveTo(12, 60);
        pctx.lineTo(60, 12);
        pctx.stroke();
      } else if (th.pattern === 'hearts') {
        const drawHeart = (hx, hy, s) => {
          pctx.beginPath();
          pctx.moveTo(hx, hy + s * 0.45);
          pctx.bezierCurveTo(hx - s, hy - s * 0.25, hx - s * 0.55, hy - s, hx, hy - s * 0.35);
          pctx.bezierCurveTo(hx + s * 0.55, hy - s, hx + s, hy - s * 0.25, hx, hy + s * 0.45);
          pctx.fill();
        };
        drawHeart(12, 14, 5.5);
        drawHeart(36, 36, 4.5);
      } else if (th.pattern === 'snow') {
        pctx.lineWidth = 1.4;
        const drawFlake = (fx, fy, r) => {
          pctx.beginPath();
          pctx.moveTo(fx - r, fy);
          pctx.lineTo(fx + r, fy);
          pctx.moveTo(fx, fy - r);
          pctx.lineTo(fx, fy + r);
          pctx.moveTo(fx - r * 0.7, fy - r * 0.7);
          pctx.lineTo(fx + r * 0.7, fy + r * 0.7);
          pctx.moveTo(fx + r * 0.7, fy - r * 0.7);
          pctx.lineTo(fx - r * 0.7, fy + r * 0.7);
          pctx.stroke();
        };
        drawFlake(14, 14, 5);
        drawFlake(36, 36, 3.6);
      } else if (th.pattern === 'hexes') {
        pctx.lineWidth = 1.5;
        pctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const ang = (Math.PI / 3) * i;
          const px = 24 + Math.cos(ang) * 14;
          const py = 24 + Math.sin(ang) * 14;
          if (i === 0) pctx.moveTo(px, py);
          else pctx.lineTo(px, py);
        }
        pctx.closePath();
        pctx.stroke();
      } else if (th.pattern === 'waves') {
        pctx.lineWidth = 2;
        pctx.beginPath();
        pctx.moveTo(0, 14);
        pctx.quadraticCurveTo(12, 6, 24, 14);
        pctx.quadraticCurveTo(36, 22, 48, 14);
        pctx.moveTo(0, 38);
        pctx.quadraticCurveTo(12, 30, 24, 38);
        pctx.quadraticCurveTo(36, 46, 48, 38);
        pctx.stroke();
      } else if (th.pattern === 'grid') {
        pctx.lineWidth = 1.2;
        pctx.beginPath();
        pctx.moveTo(0, 0.6);
        pctx.lineTo(48, 0.6);
        pctx.moveTo(0.6, 0);
        pctx.lineTo(0.6, 48);
        pctx.stroke();
      } else if (th.pattern === 'stars') {
        const drawStar = (sx, sy, r) => {
          pctx.beginPath();
          pctx.moveTo(sx, sy - r);
          pctx.lineTo(sx + r * 0.28, sy - r * 0.28);
          pctx.lineTo(sx + r, sy);
          pctx.lineTo(sx + r * 0.28, sy + r * 0.28);
          pctx.lineTo(sx, sy + r);
          pctx.lineTo(sx - r * 0.28, sy + r * 0.28);
          pctx.lineTo(sx - r, sy);
          pctx.lineTo(sx - r * 0.28, sy - r * 0.28);
          pctx.closePath();
          pctx.fill();
        };
        drawStar(12, 12, 5.2);
        drawStar(36, 34, 3.8);
      } else if (th.pattern === 'halftone') {
        pctx.beginPath();
        pctx.arc(12, 12, 2.2, 0, Math.PI * 2);
        pctx.arc(36, 12, 1.4, 0, Math.PI * 2);
        pctx.arc(24, 36, 2.8, 0, Math.PI * 2);
        pctx.fill();
      } else if (th.pattern === 'diamonds') {
        pctx.beginPath();
        pctx.moveTo(24, 14);
        pctx.lineTo(34, 24);
        pctx.lineTo(24, 34);
        pctx.lineTo(14, 24);
        pctx.closePath();
        pctx.fill();
      } else {
        // dots
        pctx.beginPath();
        pctx.arc(12, 12, 2.4, 0, Math.PI * 2);
        pctx.arc(36, 36, 2.4, 0, Math.PI * 2);
        pctx.fill();
      }
      const pattern = ctx.createPattern(patCanvas, 'repeat');
      if (pattern) {
        ctx.fillStyle = pattern;
        ctx.fillRect(0, 0, w, h);
      }
    }

    // 3. Soft center stage spotlight + warm vignette
    const glow = ctx.createRadialGradient(w * 0.5, h * 0.52, 0, w * 0.5, h * 0.52, Math.min(w, h) * 0.55);
    glow.addColorStop(0, th.ambientGlow);
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);

    const vig = ctx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.34, w * 0.5, h * 0.5, Math.max(w, h) * 0.78);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(4,8,18,0.52)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);

    this.patternCache = off;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.lastTs = performance.now();
    this.rafId = requestAnimationFrame(this._tick);
  }

  stop() {
    this.running = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this._resetShakeTransform();
  }

  destroy() {
    this.stop();
    if (typeof window !== 'undefined') {
      window.removeEventListener('resize', this._onResize);
      document.removeEventListener('visibilitychange', this._onVisibility);
    }
  }

  triggerHitstop(ms) {
    if (this.reducedMotion || !Number.isFinite(ms) || ms <= 0) return;
    const sec = ms / 1000;
    if (sec > this.hitstopRemaining) {
      this.hitstopRemaining = Math.min(0.08, sec);
    }
  }

  addTrauma() {
    this.trauma = 0;
    this.kickX = 0;
    this.kickY = 0;
  }

  zoomPunch() {
    // Screen shake and zoom punch intentionally disabled for steady board readability
  }

  _resetShakeTransform() {
    if (this.shakeTarget) {
      this.shakeTarget.style.transform = '';
    }
  }

  _allocParticle() {
    const p = this.particles[this.particleCursor];
    this.particleCursor = (this.particleCursor + 1) % this.particles.length;
    return p;
  }

  _allocRing() {
    const r = this.rings[this.ringCursor];
    this.ringCursor = (this.ringCursor + 1) % this.rings.length;
    return r;
  }

  _allocOrb() {
    const o = this.orbs[this.orbCursor];
    this.orbCursor = (this.orbCursor + 1) % this.orbs.length;
    return o;
  }

  _allocPopup() {
    const pop = this.popups[this.popupCursor];
    this.popupCursor = (this.popupCursor + 1) % this.popups.length;
    return pop;
  }

  spawnRing(x, y, { color = '#FFF066', maxR = 54, lineWidth = 6, duration = 0.34 } = {}) {
    if (this.reducedMotion || !Number.isFinite(x) || !Number.isFinite(y)) return;
    const r = this._allocRing();
    r.active = true;
    r.x = x;
    r.y = y;
    r.r = 8;
    r.maxR = maxR;
    r.lineWidth = lineWidth;
    r.life = 0;
    r.maxLife = duration;
    r.color = color;
  }

  spawnBurst(x, y, { color = '#FFF066', count = 10, spread = 160, rainbow = false, speedLines = false } = {}) {
    if (this.reducedMotion || !Number.isFinite(x) || !Number.isFinite(y)) return;
    const useRainbow = rainbow || this.rainbowTrailEnabled;
    const baseColors = [color, '#FFFFFF', '#FFF066'];

    for (let i = 0; i < count; i++) {
      const p = this._allocParticle();
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
      const spd = spread * (0.45 + Math.random() * 0.85);
      p.active = true;
      p.kind = speedLines && i % 3 === 0 ? 'line' : i % 2 === 0 ? 'star' : 'dot';
      p.x = x;
      p.y = y;
      p.vx = Math.cos(angle) * spd;
      p.vy = Math.sin(angle) * spd - 35;
      p.size = p.kind === 'line' ? 14 + Math.random() * 10 : 6 + Math.random() * 7;
      p.rot = angle;
      p.vrot = (Math.random() - 0.5) * 8;
      p.life = 0;
      p.maxLife = 0.36 + Math.random() * 0.28;
      p.gravity = p.kind === 'line' ? 0 : 210;
      p.drag = 0.93;
      p.color = useRainbow ? RAINBOW_COLORS[i % RAINBOW_COLORS.length] : baseColors[i % baseColors.length];
    }
  }

  spawnDustPuff(x, y, { count = JUICE_CONFIG.particles.dustCount, color = 'rgba(255,255,255,0.75)' } = {}) {
    if (this.reducedMotion || !Number.isFinite(x) || !Number.isFinite(y)) return;
    for (let i = 0; i < count; i++) {
      const p = this._allocParticle();
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const spd = 48 + Math.random() * 52;
      p.active = true;
      p.kind = 'dust';
      p.x = x + Math.cos(angle) * 6;
      p.y = y + Math.sin(angle) * 6;
      p.vx = Math.cos(angle) * spd;
      p.vy = Math.sin(angle) * spd - 12;
      p.size = 7 + Math.random() * 7;
      p.rot = 0;
      p.vrot = 0;
      p.life = 0;
      p.maxLife = 0.34 + Math.random() * 0.16;
      p.gravity = -30;
      p.drag = 0.89;
      p.color = color;
    }
  }

  spawnConfetti(x, y, { count = 34, teamColor = '#FFC11A', rainbow = false } = {}) {
    if (this.reducedMotion || !Number.isFinite(x) || !Number.isFinite(y)) return;
    const palette = rainbow
      ? RAINBOW_COLORS
      : [teamColor, '#FFF066', '#5DF27F', '#66B8FF', '#FF7670', '#FFFFFF'];

    for (let i = 0; i < count; i++) {
      const p = this._allocParticle();
      const angle = -Math.PI / 2 + (Math.random() - 0.5) * 1.9;
      const spd = 220 + Math.random() * 340;
      p.active = true;
      p.kind = i % 5 === 0 ? 'star' : 'confetti';
      p.x = x + (Math.random() - 0.5) * 28;
      p.y = y + (Math.random() - 0.5) * 14;
      p.vx = Math.cos(angle) * spd;
      p.vy = Math.sin(angle) * spd - 80;
      p.size = p.kind === 'star' ? 9 + Math.random() * 6 : 8 + Math.random() * 6;
      p.rot = Math.random() * Math.PI * 2;
      p.vrot = (Math.random() - 0.5) * 13;
      p.life = 0;
      p.maxLife = 1.0 + Math.random() * 0.7;
      p.gravity = 430;
      p.drag = 0.985;
      p.color = palette[i % palette.length];
    }
  }

  spawnOrb(fromX, fromY, targetEl, {
    color = '#FFF066',
    icon = 'orb',
    amount = 1,
    duration = 320,
    onArrive = null,
  } = {}) {
    if (!targetEl || !Number.isFinite(fromX) || !Number.isFinite(fromY)) return;
    if (this.reducedMotion) {
      if (typeof onArrive === 'function') onArrive();
      return;
    }
    const rect = targetEl.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return;

    const toX = rect.left + rect.width / 2;
    const toY = rect.top + rect.height / 2;
    const midX = (fromX + toX) / 2;
    const o = this._allocOrb();
    o.active = true;
    o.fromX = fromX;
    o.fromY = fromY;
    o.ctrlX = midX + (fromX < toX ? -36 : 36);
    o.ctrlY = Math.min(fromY, toY) - 62 - Math.random() * 28;
    o.toX = toX;
    o.toY = toY;
    o.t = 0;
    o.duration = Math.max(0.16, duration / 1000);
    o.scale = amount > 1 ? Math.min(1.45, 1 + (amount - 1) * 0.14) : 1;
    o.rot = 0;
    o.icon = icon;
    o.color = color;
    o.rainbow = this.rainbowTrailEnabled;
    o.onArrive = onArrive;
    o.trailCount = 0;
  }

  spawnPopup(x, y, text, { color = '#FFF066', size = 18, duration = 0.8, vy = -58, tag = '' } = {}) {
    if (this.reducedMotion || !Number.isFinite(x) || !Number.isFinite(y) || !text) return;
    const clampedX = Math.max(58, Math.min(this.width - 58, x));
    const clampedY = Math.max(46, Math.min(this.height - 46, y));

    let pop = null;
    if (tag) {
      for (let i = 0; i < this.popups.length; i++) {
        if (this.popups[i].active && this.popups[i].tag === tag) {
          pop = this.popups[i];
          break;
        }
      }
    }

    if (!pop) {
      const maxActive = JUICE_CONFIG.particles.maxActivePopups || 2;
      let activeCount = 0;
      let oldest = null;
      for (let i = 0; i < this.popups.length; i++) {
        const candidate = this.popups[i];
        if (!candidate.active) continue;
        activeCount += 1;
        if (!oldest || candidate.spawnOrder < oldest.spawnOrder) {
          oldest = candidate;
        }
      }
      if (activeCount >= maxActive && oldest) {
        pop = oldest;
      } else {
        pop = this._allocPopup();
      }
    }

    pop.active = true;
    pop.tag = tag || '';
    pop.spawnOrder = ++this.popupSeq;
    pop.text = String(text);
    pop.x = clampedX;
    pop.y = clampedY;
    pop.vy = vy;
    pop.color = color;
    pop.size = size;
    pop.life = 0;
    pop.maxLife = duration;
    pop.scaleSpring.snap(0.32);
    pop.scaleSpring.target = 1.04;
    pop.scaleSpring.impulse(12);
  }

  _loop(ts) {
    if (!this.running || this.pausedByVisibility) return;
    this.rafId = requestAnimationFrame(this._tick);

    const rawDt = (ts - this.lastTs) / 1000;
    this.lastTs = ts;
    const dt = Math.min(JUICE_CONFIG.dtMax, Math.max(0.001, rawDt));

    // Hitstop pauses gameplay VFX physics briefly while keeping shake crisp
    if (this.hitstopRemaining > 0) {
      this.hitstopRemaining = Math.max(0, this.hitstopRemaining - dt);
      this._updateShake(dt);
      this._drawBackground();
      this._drawVFX(0);
      return;
    }

    this.time += dt;
    this._updateShake(dt);
    this._updateCloudsAndMotes(dt);
    this._updatePools(dt);
    this._drawBackground();
    this._drawVFX(dt);
  }

  _updateShake() {
    this.trauma = 0;
    this.kickX = 0;
    this.kickY = 0;
    if (this.shakeTarget && this.shakeTarget.style.transform) {
      this.shakeTarget.style.transform = '';
    }
  }

  _updateCloudsAndMotes(dt) {
    for (let i = 0; i < this.clouds.length; i++) {
      const c = this.clouds[i];
      c.x += c.speed * dt;
      if (c.x > 1.18) c.x = -0.18;
    }
    for (let i = 0; i < this.motes.length; i++) {
      const m = this.motes[i];
      m.y -= m.vy * dt;
      m.x += Math.sin(this.time * 0.8 + m.phase) * m.vx * dt;
      if (m.y < -0.04) {
        m.y = 1.04;
        m.x = Math.random();
      }
    }
  }

  _updatePools(dt) {
    // Particles
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        continue;
      }
      const dragPow = Math.pow(p.drag, dt * 60);
      p.vx *= dragPow;
      p.vy = p.vy * dragPow + p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vrot * dt;
    }

    // Rings
    for (let i = 0; i < this.rings.length; i++) {
      const r = this.rings[i];
      if (!r.active) continue;
      r.life += dt;
      if (r.life >= r.maxLife) {
        r.active = false;
      }
    }

    // Orbs with motion ribbon trail
    const trailLen = JUICE_CONFIG.particles.trailLength;
    for (let i = 0; i < this.orbs.length; i++) {
      const o = this.orbs[i];
      if (!o.active) continue;
      o.t += dt / o.duration;
      const rawT = Math.min(1, o.t);
      const t = 1 - Math.pow(1 - rawT, 2.2);
      const inv = 1 - t;
      const x = inv * inv * o.fromX + 2 * inv * t * o.ctrlX + t * t * o.toX;
      const y = inv * inv * o.fromY + 2 * inv * t * o.ctrlY + t * t * o.toY;
      o.rot = t * (o.icon === 'trophy' ? Math.PI * 2 : Math.PI * 1.4);

      const shiftMax = Math.min(o.trailCount, trailLen - 1);
      for (let k = shiftMax; k >= 1; k--) {
        o.trailX[k] = o.trailX[k - 1];
        o.trailY[k] = o.trailY[k - 1];
      }
      o.trailX[0] = x;
      o.trailY[0] = y;
      if (o.trailCount < trailLen) o.trailCount += 1;

      if (rawT >= 1) {
        o.active = false;
        this.spawnBurst(o.toX, o.toY, { color: o.color, count: 4, spread: 90, rainbow: o.rainbow });
        const cb = o.onArrive;
        o.onArrive = null;
        if (typeof cb === 'function') cb();
      }
    }

    // Spring popups
    for (let i = 0; i < this.popups.length; i++) {
      const pop = this.popups[i];
      if (!pop.active) continue;
      pop.life += dt;
      if (pop.life >= pop.maxLife) {
        pop.active = false;
        continue;
      }
      pop.y += pop.vy * dt;
      pop.vy *= Math.pow(0.25, dt);
      pop.scaleSpring.step(dt);
    }
  }

  _drawBackground() {
    const ctx = this.bgCtx;
    if (!ctx) return;
    const w = this.width;
    const h = this.height;

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (this.patternCache) {
      ctx.drawImage(this.patternCache, 0, 0);
    } else {
      ctx.fillStyle = this.theme.bgMid;
      ctx.fillRect(0, 0, this.bgCanvas.width, this.bgCanvas.height);
    }
    ctx.scale(this.dpr, this.dpr);

    // Subtle rotating sunburst rays
    ctx.save();
    ctx.translate(w * 0.5, h * 0.52);
    ctx.rotate(this.time * 0.03);
    const maxR = Math.max(w, h) * 0.9;
    const rays = 14;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.024)';
    for (let i = 0; i < rays; i++) {
      const a0 = (Math.PI * 2 * i) / rays;
      const a1 = a0 + Math.PI / (rays * 2.2);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a0) * maxR, Math.sin(a0) * maxR);
      ctx.lineTo(Math.cos(a1) * maxR, Math.sin(a1) * maxR);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // Soft drifting clouds / bubbles parallax layer
    ctx.fillStyle = this.theme.cloudColor;
    for (let i = 0; i < this.clouds.length; i++) {
      const c = this.clouds[i];
      const cx = c.x * w;
      const cy = c.y * h + Math.sin(this.time * 0.4 + c.phase) * 8;
      if (this.theme.pattern === 'bubbles') {
        ctx.beginPath();
        ctx.arc(cx, cy, c.r * 0.48, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.16)';
        ctx.beginPath();
        ctx.arc(cx - c.r * 0.16, cy - c.r * 0.16, c.r * 0.12, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = this.theme.cloudColor;
      } else {
        ctx.beginPath();
        ctx.ellipse(cx, cy, c.r, c.r * 0.44, 0, 0, Math.PI * 2);
        ctx.ellipse(cx - c.r * 0.4, cy + c.r * 0.08, c.r * 0.56, c.r * 0.34, 0, 0, Math.PI * 2);
        ctx.ellipse(cx + c.r * 0.42, cy + c.r * 0.1, c.r * 0.52, c.r * 0.32, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Floating twinkling ambient motes
    for (let i = 0; i < this.motes.length; i++) {
      const m = this.motes[i];
      const alpha = 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(this.time * m.twinkle + m.phase));
      ctx.globalAlpha = alpha * 0.65;
      ctx.fillStyle = this.theme.moteColor;
      ctx.beginPath();
      ctx.arc(m.x * w, m.y * h, m.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  _drawStar(ctx, x, y, outerR, rot) {
    const innerR = outerR * 0.46;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = rot + (i * Math.PI) / 4;
      const r = i % 2 === 0 ? outerR : innerR;
      const px = x + Math.cos(a) * r;
      const py = y + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }

  _drawVFX() {
    const ctx = this.vfxCtx;
    if (!ctx) return;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.vfxCanvas.width, this.vfxCanvas.height);
    ctx.scale(this.dpr, this.dpr);

    // Shockwave rings
    for (let i = 0; i < this.rings.length; i++) {
      const r = this.rings[i];
      if (!r.active) continue;
      const t = r.life / r.maxLife;
      const eased = 1 - Math.pow(1 - t, 2.4);
      const radius = 8 + (r.maxR - 8) * eased;
      ctx.save();
      ctx.globalAlpha = (1 - t) * 0.92;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = Math.max(1, r.lineWidth * (1 - t));
      ctx.beginPath();
      ctx.arc(r.x, r.y, radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Orbs & glowing ribbon trails
    for (let i = 0; i < this.orbs.length; i++) {
      const o = this.orbs[i];
      if (!o.active || o.trailCount === 0) continue;
      const alpha = o.t > 0.86 ? Math.max(0, (1 - o.t) / 0.14) : 1;

      if (o.trailCount >= 2) {
        for (let k = o.trailCount - 1; k >= 1; k--) {
          const frac = 1 - k / o.trailCount;
          ctx.save();
          ctx.globalAlpha = alpha * frac * 0.72;
          ctx.strokeStyle = o.rainbow ? RAINBOW_COLORS[(k + Math.floor(this.time * 12)) % RAINBOW_COLORS.length] : o.color;
          ctx.lineWidth = Math.max(1.5, 9 * o.scale * frac);
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(o.trailX[k], o.trailY[k]);
          ctx.lineTo(o.trailX[k - 1], o.trailY[k - 1]);
          ctx.stroke();
          ctx.restore();
        }
      }

      const x = o.trailX[0];
      const y = o.trailY[0];
      const pop = (0.82 + Math.sin(Math.min(1, o.t) * Math.PI) * 0.52) * o.scale;
      ctx.save();
      ctx.globalAlpha = alpha;
      if (o.icon === 'star' || o.icon === 'trophy') {
        const outerR = (o.icon === 'trophy' ? 13 : 11) * pop;
        this._drawStar(ctx, x, y, outerR, o.rot);
        ctx.fillStyle = o.color;
        ctx.fill();
        ctx.lineWidth = 2.4;
        ctx.strokeStyle = '#14161F';
        ctx.stroke();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(x - outerR * 0.16, y - outerR * 0.2, outerR * 0.18, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const rad = 7.5 * pop;
        ctx.fillStyle = o.color;
        ctx.strokeStyle = '#14161F';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(x, y, rad, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(x - rad * 0.3, y - rad * 0.3, rad * 0.34, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Particles
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      const t = p.life / p.maxLife;
      const alpha = Math.max(0, 1 - Math.pow(t, 1.8));
      const scale = p.kind === 'dust' ? 0.65 + t * 0.85 : 1 - t * 0.35;

      ctx.save();
      ctx.globalAlpha = alpha * (p.kind === 'dust' ? 0.55 : 1);
      ctx.fillStyle = p.color;
      ctx.strokeStyle = p.color;

      if (p.kind === 'star') {
        this._drawStar(ctx, p.x, p.y, p.size * scale, p.rot);
        ctx.fill();
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = 'rgba(20,22,31,0.65)';
        ctx.stroke();
      } else if (p.kind === 'confetti') {
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        const w = p.size * 1.1;
        const h = p.size * 0.52 * Math.max(0.25, Math.abs(Math.cos(p.rot * 1.6)));
        ctx.fillRect(-w / 2, -h / 2, w, h);
        ctx.lineWidth = 1.1;
        ctx.strokeStyle = 'rgba(20,22,31,0.5)';
        ctx.strokeRect(-w / 2, -h / 2, w, h);
      } else if (p.kind === 'line') {
        ctx.translate(p.x, p.y);
        ctx.rotate(Math.atan2(p.vy, p.vx));
        ctx.lineWidth = 3 * scale;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-p.size * 0.6, 0);
        ctx.lineTo(p.size * 0.6, 0);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(1, p.size * 0.5 * scale), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Comic-outlined spring popups
    for (let i = 0; i < this.popups.length; i++) {
      const pop = this.popups[i];
      if (!pop.active) continue;
      const t = pop.life / pop.maxLife;
      const alpha = t > 0.65 ? Math.max(0, (1 - t) / 0.35) : 1;
      const sc = Math.max(0.1, pop.scaleSpring.value);

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(pop.x, pop.y);
      ctx.scale(sc, sc);
      ctx.font = `900 ${pop.size}px "Lilita One", "Arial Rounded MT Bold", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 6;
      ctx.strokeStyle = '#12151F';
      ctx.strokeText(pop.text, 0, 2);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, 0, 0);
      ctx.restore();
    }

    ctx.restore();
  }
}
