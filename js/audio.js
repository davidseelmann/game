// Self-contained procedural Web Audio synthesizer & guarded mobile haptics engine.
// Zero external audio files required.

import { JUICE_CONFIG } from './config.js';

// C Major Pentatonic across 3 octaves (C4..A6) for joyful, musical combo escalation.
export const PENTATONIC_HZ = Object.freeze([
  261.63, // C4
  293.66, // D4
  329.63, // E4
  392.00, // G4
  440.00, // A4
  523.25, // C5
  587.33, // D5
  659.25, // E5
  783.99, // G5
  880.00, // A5
  1046.50, // C6
  1174.66, // D6
  1318.51, // E6
  1567.98, // G6
  1760.00, // A6
]);

export function getPentatonicFreq(step = 0) {
  const idx = Math.max(0, Math.min(PENTATONIC_HZ.length - 1, Math.floor(step) || 0));
  return PENTATONIC_HZ[idx];
}

export class ToyboxAudio {
  constructor({ muted = false, hapticsEnabled = true } = {}) {
    this.muted = Boolean(muted);
    this.hapticsEnabled = hapticsEnabled !== false;
    this.ctx = null;
    this.masterGain = null;
    this.feverTimer = null;
    this.feverStep = 0;
    this.unlocked = false;

    this._onUnlock = () => this.unlock();
    this._onVisibility = () => this._handleVisibility();

    if (typeof window !== 'undefined') {
      window.addEventListener('pointerdown', this._onUnlock, { passive: true });
      window.addEventListener('touchstart', this._onUnlock, { passive: true });
      window.addEventListener('keydown', this._onUnlock, { passive: true });
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', this._onVisibility);
      }
    }
  }

  _ensureCtx() {
    if (this.muted) return null;
    if (typeof window === 'undefined') return null;
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return null;
    if (!this.ctx) {
      try {
        this.ctx = new AudioCtor();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = 0.42;
        this.masterGain.connect(this.ctx.destination);
      } catch {
        return null;
      }
    }
    return this.ctx;
  }

  unlock() {
    const ctx = this._ensureCtx();
    if (!ctx) return false;
    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      ctx.resume().catch(() => {});
    }
    this.unlocked = true;
    return true;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.muted) {
      this.stopFeverLoop();
      if (this.masterGain && this.ctx) {
        this.masterGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.02);
      }
    } else if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(0.42, this.ctx.currentTime, 0.02);
      this.unlock();
    }
  }

  setHapticsEnabled(enabled) {
    this.hapticsEnabled = Boolean(enabled);
  }

  _handleVisibility() {
    if (!this.ctx || typeof document === 'undefined') return;
    if (document.hidden) {
      this.stopFeverLoop();
      if (this.ctx.state === 'running' && typeof this.ctx.suspend === 'function') {
        this.ctx.suspend().catch(() => {});
      }
    } else if (!this.muted && this.unlocked && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  haptic(kind = 'tap') {
    if (!this.hapticsEnabled || !this.unlocked) return false;
    if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return false;
    const pattern = JUICE_CONFIG.haptics[kind] ?? JUICE_CONFIG.haptics.tap;
    try {
      return navigator.vibrate(pattern);
    } catch {
      return false;
    }
  }

  _tone({
    freq = 440,
    endFreq = null,
    type = 'sine',
    gain = 0.25,
    attack = 0.008,
    decay = 0.16,
    delay = 0,
  } = {}) {
    if (this.muted) return;
    const ctx = this._ensureCtx();
    if (!ctx || !this.masterGain) return;
    if (ctx.state === 'suspended') return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(40, freq), now);
    if (endFreq !== null && Number.isFinite(endFreq)) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + attack + decay);
    }

    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(gain, now + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, now + attack + decay);

    osc.connect(env);
    env.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + attack + decay + 0.02);
  }

  playButtonDown() {
    this._tone({ freq: 290, endFreq: 210, type: 'triangle', gain: 0.12, attack: 0.004, decay: 0.055 });
    this.haptic('tap');
  }

  playButtonUp() {
    this._tone({ freq: 430, endFreq: 560, type: 'sine', gain: 0.11, attack: 0.004, decay: 0.065 });
  }

  playPlace(step = 0) {
    const f = getPentatonicFreq(3 + (step % 5));
    // Tactile bubble boing + warm marimba note
    this._tone({ freq: f * 0.6, endFreq: f * 1.05, type: 'sine', gain: 0.24, attack: 0.006, decay: 0.13 });
    this._tone({ freq: f * 2, type: 'triangle', gain: 0.08, attack: 0.004, decay: 0.09, delay: 0.01 });
    this.haptic('place');
  }

  playExpand(step = 0) {
    const f = getPentatonicFreq(5 + (step % 6));
    this._tone({ freq: f * 0.85, endFreq: f, type: 'sine', gain: 0.075, attack: 0.005, decay: 0.075 });
  }

  playMerge() {
    this._tone({ freq: 523.25, type: 'triangle', gain: 0.16, attack: 0.006, decay: 0.14, delay: 0 });
    this._tone({ freq: 659.25, type: 'triangle', gain: 0.16, attack: 0.006, decay: 0.16, delay: 0.045 });
    this._tone({ freq: 783.99, type: 'sine', gain: 0.18, attack: 0.006, decay: 0.22, delay: 0.09 });
    this.haptic('merge');
  }

  playClashWin(step = 0, isFever = false) {
    const baseIdx = isFever ? Math.min(13, 7 + (step % 7)) : Math.min(11, 5 + (step % 7));
    const f = getPentatonicFreq(baseIdx);
    this._tone({ freq: 185, endFreq: 95, type: 'triangle', gain: 0.12, attack: 0.003, decay: 0.07 });
    this._tone({ freq: f, type: isFever ? 'triangle' : 'sine', gain: 0.16, attack: 0.005, decay: 0.15 });
    if (isFever) {
      this._tone({ freq: f * 1.5, type: 'sine', gain: 0.09, attack: 0.005, decay: 0.13, delay: 0.025 });
    }
    this.haptic('clash');
  }

  playGentleBonk() {
    // Soft playful cartoon wobble — never harsh or stressful
    this._tone({ freq: 240, endFreq: 165, type: 'sine', gain: 0.09, attack: 0.008, decay: 0.12 });
  }

  playGoldenCollect() {
    const notes = [587.33, 783.99, 987.77, 1174.66, 1567.98];
    notes.forEach((hz, i) => {
      this._tone({ freq: hz, type: 'sine', gain: 0.16, attack: 0.006, decay: 0.28, delay: i * 0.05 });
    });
    this.haptic('golden');
  }

  playFeverStart() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
    notes.forEach((hz, i) => {
      this._tone({ freq: hz, type: 'triangle', gain: 0.17, attack: 0.006, decay: 0.26, delay: i * 0.045 });
    });
    this.haptic('fever');
  }

  startFeverLoop() {
    if (this.feverTimer !== null || this.muted) return;
    const pattern = [0, 2, 4, 2, 5, 4, 7, 4];
    this.feverStep = 0;
    this.feverTimer = setInterval(() => {
      if (this.muted || (typeof document !== 'undefined' && document.hidden)) return;
      const note = getPentatonicFreq(5 + pattern[this.feverStep % pattern.length]);
      this._tone({ freq: note, type: 'sine', gain: 0.055, attack: 0.005, decay: 0.11 });
      if (this.feverStep % 2 === 0) {
        this._tone({ freq: 130.81, endFreq: 75, type: 'triangle', gain: 0.06, attack: 0.004, decay: 0.07 });
      }
      this.feverStep += 1;
    }, 220);
  }

  stopFeverLoop() {
    if (this.feverTimer !== null) {
      clearInterval(this.feverTimer);
      this.feverTimer = null;
    }
  }

  playStarReveal(starIndex = 0) {
    const f = getPentatonicFreq(5 + starIndex * 2);
    this._tone({ freq: f, type: 'triangle', gain: 0.22, attack: 0.006, decay: 0.26 });
    this._tone({ freq: f * 2, type: 'sine', gain: 0.12, attack: 0.006, decay: 0.30, delay: 0.03 });
    this.haptic('star');
  }

  playRoundEnd(won = false) {
    if (won) {
      const chord = [523.25, 659.25, 783.99, 1046.5];
      chord.forEach((hz, i) => {
        this._tone({ freq: hz, type: 'triangle', gain: 0.2, attack: 0.008, decay: 0.38, delay: i * 0.075 });
      });
    } else {
      // Encouraging, friendly bounce chord (never harsh)
      const notes = [392.0, 440.0, 523.25];
      notes.forEach((hz, i) => {
        this._tone({ freq: hz, type: 'sine', gain: 0.15, attack: 0.01, decay: 0.28, delay: i * 0.09 });
      });
    }
  }

  playUnlock() {
    const notes = [659.25, 783.99, 1046.5, 1318.51];
    notes.forEach((hz, i) => {
      this._tone({ freq: hz, type: 'sine', gain: 0.19, attack: 0.006, decay: 0.30, delay: i * 0.055 });
    });
    this.haptic('golden');
  }

  destroy() {
    this.stopFeverLoop();
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointerdown', this._onUnlock);
      window.removeEventListener('touchstart', this._onUnlock);
      window.removeEventListener('keydown', this._onUnlock);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', this._onVisibility);
      }
    }
    if (this.ctx && typeof this.ctx.close === 'function') {
      this.ctx.close().catch(() => {});
    }
  }
}
