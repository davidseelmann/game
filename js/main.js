import {
  computeAreas,
  countOwnedHexes,
  createGame,
  placeMarker,
  runToCompletion,
  stepTick,
} from './engine.js';
import { chooseAIMove } from './ai.js';
import { hexDistance, parseKey } from './hex.js';
import {
  AI_ELO,
  ELO_BOARD_PRESETS,
  ELO_HEX_COUNT_BY_PRESET,
  ELO_PLAYER_COUNTS,
  calculateEloChange,
  calculateMultiPlayerEloChange,
  formatElo,
  formatEloBucketTag,
  formatEloDelta,
  getDeltaSignClass,
  getEloBucketKey,
  getOpponentElo,
  loadAllBucketElos,
  normalizeEloPlayerCount,
  normalizeEloPreset,
  saveBucketElo,
} from './elo.js';
import { DEFAULT_PREFS, loadPrefs, savePrefs } from './prefs.js';
import { createSpeedController, normalizeSpeedMode } from './speed.js';
import {
  ACHIEVEMENTS,
  getAchievementSummary,
  loadAchievementStore,
  markAchievementsSeen,
  recordAchievementEvent,
  saveAchievementStore,
} from './achievements.js';
import { BoardRenderer } from './renderer.js';
import {
  bindJuicyButtons,
  bounceElement,
  popCounter,
  setAudioEngine,
  setVfxEngine,
  spawnFlyingStar,
  spawnScoreDeltaFloater,
  spawnScoreOrb,
  spawnSparkleBurst,
  spawnVictoryConfetti,
} from './juice.js';
import {
  COSMETICS_CONFIG,
  COSMETIC_ORDER,
  JUICE_CONFIG,
  THEME_CONFIG,
  THEME_ORDER,
  getCosmetic,
  getTheme,
} from './config.js';
import {
  addStars,
  buildMascotSVG,
  computeMatchStars,
  createMascotAnimator,
  hasAffordableUnlock,
  loadToyboxStore,
  recordBestScore,
  saveToyboxStore,
  selectCosmetic,
  selectTheme,
  unlockCosmetic,
  unlockTheme,
} from './wardrobe.js';
import { ToyboxAudio } from './audio.js';
import { ToyboxVFX } from './vfx-engine.js';
import {
  DEFAULT_SHARE_URL,
  buildShareSummary,
  copyMatchCard,
  downloadMatchCard,
  renderMatchShareCanvas,
  shareMatchCard,
} from './share.js';

const AI_DELAY_MS = 260;
const AI_FIRST_MOVE_DELAY_MS = 460;
const RULES_SEEN_KEY = 'hexclash.rulesSeen.v1';

const PLAYER_COLORS = {
  1: { spark: '#FF9457', clash: '#FFF066', confetti: '#FF8547' },
  2: { spark: '#61EFFF', clash: '#61EFFF', confetti: '#5CEBFF' },
  3: { spark: '#8EFF5E', clash: '#A8FF8C', confetti: '#52F56F' },
};

function hexToRgb(hex) {
  const clean = String(hex || '').replace('#', '');
  const full = clean.length === 3
    ? clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2]
    : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

function mixHex(hexA, hexB, t = 0.5) {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const k = Math.max(0, Math.min(1, t));
  const r = Math.round(a.r + (b.r - a.r) * k);
  const g = Math.round(a.g + (b.g - a.g) * k);
  const bl = Math.round(a.b + (b.b - a.b) * k);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${bl.toString(16).padStart(2, '0')}`;
}

function hexAlpha(hex, alpha = 1) {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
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

const dom = {
  appShell: document.querySelector('.app-shell'),
  boardHero: document.querySelector('.board-hero'),
  bgCanvas: document.getElementById('bg-canvas'),
  vfxCanvas: document.getElementById('vfx-canvas'),
  selectMode: document.getElementById('select-mode'),
  selectSize: document.getElementById('select-size'),
  btnRules: document.getElementById('btn-rules'),
  rulesBadge: document.getElementById('rules-badge'),
  btnNewGame: document.getElementById('btn-new-game'),

  btnWardrobe: document.getElementById('btn-wardrobe'),
  toyboxStarsCount: document.getElementById('toybox-stars-count'),
  wardrobeBadge: document.getElementById('wardrobe-badge'),
  btnSoundToggle: document.getElementById('btn-sound-toggle'),
  soundIconOn: document.getElementById('sound-icon-on'),
  soundIconOff: document.getElementById('sound-icon-off'),

  btnAchievements: document.getElementById('btn-achievements'),
  achCount: document.getElementById('ach-count'),
  achBadge: document.getElementById('ach-badge'),

  vsBadge: document.getElementById('vs-badge'),
  flankP1: document.getElementById('flank-p1'),
  flankP2: document.getElementById('flank-p2'),
  flankP3: document.getElementById('flank-p3'),
  emblemP1: document.querySelector('.emblem-p1 .emblem-mascot-host'),
  emblemP2: document.querySelector('.emblem-p2 .emblem-mascot-host'),
  emblemP3: document.querySelector('.emblem-p3 .emblem-mascot-host'),
  labelP1: document.getElementById('label-p1'),
  labelP2: document.getElementById('label-p2'),
  labelP3: document.getElementById('label-p3'),
  orderP1: document.getElementById('order-p1'),
  orderP2: document.getElementById('order-p2'),
  orderP3: document.getElementById('order-p3'),
  turnRibbonP1: document.getElementById('turn-ribbon-p1'),
  turnRibbonP2: document.getElementById('turn-ribbon-p2'),
  turnRibbonP3: document.getElementById('turn-ribbon-p3'),
  eloRowP1: document.getElementById('elo-row-p1'),
  eloTagP1: document.getElementById('elo-tag-p1'),
  eloP1: document.getElementById('elo-p1'),
  eloDeltaP1: document.getElementById('elo-delta-p1'),
  eloRowP2: document.getElementById('elo-row-p2'),
  eloTagP2: document.getElementById('elo-tag-p2'),
  eloP2: document.getElementById('elo-p2'),
  scoreWrapP1: document.getElementById('score-wrap-p1'),
  scoreWrapP2: document.getElementById('score-wrap-p2'),
  scoreWrapP3: document.getElementById('score-wrap-p3'),
  crownP1: document.getElementById('crown-p1'),
  crownP2: document.getElementById('crown-p2'),
  crownP3: document.getElementById('crown-p3'),
  scoreFloatersP1: document.getElementById('score-floaters-p1'),
  scoreFloatersP2: document.getElementById('score-floaters-p2'),
  scoreFloatersP3: document.getElementById('score-floaters-p3'),
  scoreP1: document.getElementById('score-p1'),
  scoreP2: document.getElementById('score-p2'),
  scoreP3: document.getElementById('score-p3'),
  scoreCaptionP1: document.getElementById('score-caption-p1'),
  scoreCaptionP2: document.getElementById('score-caption-p2'),
  scoreCaptionP3: document.getElementById('score-caption-p3'),
  scoreTug: document.getElementById('score-tug'),
  tugSegP1: document.getElementById('tug-seg-p1'),
  tugSegP2: document.getElementById('tug-seg-p2'),
  tugSegP3: document.getElementById('tug-seg-p3'),
  tugLeadPill: document.getElementById('tug-lead-pill'),
  hexesP1: document.getElementById('hexes-p1'),
  hexesP2: document.getElementById('hexes-p2'),
  hexesP3: document.getElementById('hexes-p3'),
  hexesLabelP1: document.getElementById('hexes-label-p1'),
  hexesLabelP2: document.getElementById('hexes-label-p2'),
  hexesLabelP3: document.getElementById('hexes-label-p3'),
  areasP1: document.getElementById('areas-p1'),
  areasP2: document.getElementById('areas-p2'),
  areasP3: document.getElementById('areas-p3'),
  areasLabelP1: document.getElementById('areas-label-p1'),
  areasLabelP2: document.getElementById('areas-label-p2'),
  areasLabelP3: document.getElementById('areas-label-p3'),
  pipsP1: document.getElementById('pips-p1'),
  pipsP2: document.getElementById('pips-p2'),
  pipsP3: document.getElementById('pips-p3'),

  turnToast: document.getElementById('turn-toast'),
  hexBoard: document.getElementById('hex-board'),
  btnShowResults: document.getElementById('btn-show-results'),
  btnFxToggle: document.getElementById('btn-fx-toggle'),
  fxIconOn: document.getElementById('fx-icon-on'),
  fxIconOff: document.getElementById('fx-icon-off'),
  btnSettings: document.getElementById('btn-settings'),
  settingsMenuDot: document.getElementById('settings-menu-dot'),

  railPrep: document.getElementById('rail-prep'),
  phaseLabel: document.getElementById('phase-label'),
  phaseDetail: document.getElementById('phase-detail'),
  progressFill: document.getElementById('progress-fill'),

  fightTransport: document.getElementById('fight-transport'),
  fightDockStatus: document.getElementById('fight-dock-status'),
  fightDockEyebrow: document.getElementById('fight-dock-eyebrow'),
  btnPlayPause: document.getElementById('btn-play-pause'),
  playPauseSvg: document.getElementById('play-pause-svg'),
  playPauseLabel: document.getElementById('play-pause-label'),
  btnSpeedCycle: document.getElementById('btn-speed-cycle'),
  speedCycleLabel: document.getElementById('speed-cycle-label'),
  btnSkip: document.getElementById('btn-skip'),
  fightCounter: document.getElementById('fight-counter'),

  finishedDock: document.getElementById('finished-dock'),
  btnReplay: document.getElementById('btn-replay'),
  btnShare: document.getElementById('btn-share'),
  btnPlayAgain: document.getElementById('btn-play-again'),

  verdictModal: document.getElementById('verdict-modal'),
  btnViewBoard: document.getElementById('btn-view-board'),
  verdictStars: document.getElementById('verdict-stars'),
  verdictTitle: document.getElementById('verdict-title'),
  verdictSubtitle: document.getElementById('verdict-subtitle'),
  verdictNewBest: document.getElementById('verdict-new-best'),
  verdictEloWrap: document.getElementById('verdict-elo-wrap'),
  verdictElo: document.getElementById('verdict-elo'),
  verdictEloMode: document.getElementById('verdict-elo-mode'),
  verdictStarsEarned: document.getElementById('verdict-stars-earned'),
  verdictScores: document.getElementById('verdict-scores'),
  verdictMeta: document.getElementById('verdict-meta'),
  btnVerdictReplay: document.getElementById('btn-verdict-replay'),
  btnVerdictPlayAgain: document.getElementById('btn-verdict-play-again'),
  btnVerdictShare: document.getElementById('btn-verdict-share'),

  settingsModal: document.getElementById('settings-modal'),
  btnCloseSettings: document.getElementById('btn-close-settings'),
  btnSettingsSound: document.getElementById('btn-settings-sound'),
  btnSettingsHaptics: document.getElementById('btn-settings-haptics'),
  btnSettingsFx: document.getElementById('btn-settings-fx'),
  btnSettingsWardrobe: document.getElementById('btn-settings-wardrobe'),
  settingsStarsBadge: document.getElementById('settings-stars-badge'),
  btnSettingsAchievements: document.getElementById('btn-settings-achievements'),
  settingsAchBadge: document.getElementById('settings-ach-badge'),
  btnSettingsRules: document.getElementById('btn-settings-rules'),
  btnSettingsNew: document.getElementById('btn-settings-new'),

  titleOverlay: document.getElementById('title-overlay'),
  titleMascotP1: document.getElementById('title-mascot-p1'),
  titleMascotP2: document.getElementById('title-mascot-p2'),
  btnTitleMode: document.getElementById('btn-title-mode'),
  titleModeLabel: document.getElementById('title-mode-label'),
  btnTitlePlay: document.getElementById('btn-title-play'),

  wardrobeModal: document.getElementById('wardrobe-modal'),
  btnCloseWardrobe: document.getElementById('btn-close-wardrobe'),
  wardrobeStarsValue: document.getElementById('wardrobe-stars-value'),
  wardrobeBestValue: document.getElementById('wardrobe-best-value'),
  btnWardrobeSound: document.getElementById('btn-wardrobe-sound'),
  btnWardrobeHaptics: document.getElementById('btn-wardrobe-haptics'),
  wardrobeTabs: Array.from(document.querySelectorAll('.wardrobe-tab')),
  wardrobeGrid: document.getElementById('wardrobe-grid'),

  shareModal: document.getElementById('share-modal'),
  btnCloseShare: document.getElementById('btn-close-share'),
  shareCanvas: document.getElementById('share-preview-canvas'),
  shareFeedback: document.getElementById('share-feedback'),
  btnShareNative: document.getElementById('btn-share-native'),
  btnShareDownload: document.getElementById('btn-share-download'),
  btnShareCopy: document.getElementById('btn-share-copy'),

  rulesModal: document.getElementById('rules-modal'),
  btnCloseRules: document.getElementById('btn-close-rules'),
  btnRulesGotIt: document.getElementById('btn-rules-got-it'),

  achModal: document.getElementById('achievements-modal'),
  btnCloseAch: document.getElementById('btn-close-achievements'),
  achProgressText: document.getElementById('ach-progress-text'),
  achProgressFill: document.getElementById('ach-progress-fill'),
  achStatCommon: document.getElementById('ach-stat-common'),
  achStatRare: document.getElementById('ach-stat-rare'),
  achStatEpic: document.getElementById('ach-stat-epic'),
  achFilterTabs: Array.from(document.querySelectorAll('.ach-tab:not(.wardrobe-tab)')),
  achList: document.getElementById('ach-list'),

  achToast: document.getElementById('ach-toast'),
  achToastIcon: document.getElementById('ach-toast-icon'),
  achToastRarity: document.getElementById('ach-toast-rarity'),
  achToastTitle: document.getElementById('ach-toast-title'),
};

const ICON_PAUSE = '<rect x="2.5" y="2" width="3" height="10" rx="0.8" /><rect x="8.5" y="2" width="3" height="10" rx="0.8" />';
const ICON_PLAY = '<polygon points="3,1.8 12,7 3,12.2" />';

const initialPrefs = loadPrefs();
const speedController = createSpeedController(initialPrefs.speed);
const toyboxStore = loadToyboxStore();
const audio = new ToyboxAudio({
  muted: toyboxStore.soundMuted,
  hapticsEnabled: toyboxStore.hapticsEnabled,
});
const vfx = new ToyboxVFX({
  bgCanvas: dom.bgCanvas,
  vfxCanvas: dom.vfxCanvas,
  theme: getTheme(toyboxStore.activeTheme),
});
setVfxEngine(vfx);
setAudioEngine(audio);
const mascotAnimator = createMascotAnimator(document);

let state = null;
let speed = speedController.getMode();
let animationsEnabled = initialPrefs.animations;
let isPaused = false;
let isAIThinking = false;
let isReplayMode = false;
let currentFightSeed = 1;
let currentSeedPlacements = [];
let fightRng = Math.random;
let lastMatchRecording = null;
let matchRecorded = false;
let tickTimer = null;
let aiTimer = null;
let toastTimer = null;
let toastHideTimer = null;
let modalCloseTimer = null;
let achModalCloseTimer = null;
let wardrobeCloseTimer = null;
let shareCloseTimer = null;
let shareFeedbackTimer = null;
let achToastTimer = null;
let achToastHideTimer = null;
const achToastQueue = [];
let achToastShowing = false;
let activeAchFilter = 'all';
let activeWardrobeTab = 'themes';
let bucketElos = loadAllBucketElos();
let lastDisplayedEloBucketKey = null;
let achStore = loadAchievementStore();
let lastEloChange = null;
let celebratedFinish = false;
let clashFxCounter = 0;
let prevTurnPlayer = null;
let displayedScores = { 1: 0, 2: 0, 3: 0 };
let scoreRafIds = { 1: null, 2: null, 3: null };
let currentLeader = null;
let scoringStreak = { 1: 0, 2: 0, 3: 0 };
let lastOrbTimeByPlayer = { 1: 0, 2: 0, 3: 0 };
let lastFloaterTimeByPlayer = { 1: 0, 2: 0, 3: 0 };
let lastMatchReward = null;
let lastIsNewBest = false;
let comboAudioStep = 0;
let bufferedHexKey = null;
let bufferedHexTime = 0;
let starRevealTimers = [];
let verdictDelayTimer = null;
let verdictDismissedToBoard = false;
let settingsCloseTimer = null;
let verdictCloseTimer = null;
let titleDismissed = false;
let lastShareSummaryText = '';
let newGameConfirmTimer = null;
let isNewGameConfirming = false;

const SPEED_CYCLE_ORDER = ['slow', 'normal', 'fast'];
const SPEED_LABEL_BY_MODE = { slow: '1x', normal: '2x', fast: '4x' };
const SPEED_NAME_BY_MODE = { slow: 'Slow', normal: 'Normal', fast: 'Fast' };

const renderer = new BoardRenderer(dom.hexBoard, {
  onHexClick: handleHexClick,
});

function hasSeenRules() {
  try {
    return globalThis.localStorage?.getItem(RULES_SEEN_KEY) === '1';
  } catch {
    return false;
  }
}

function dismissRulesBadge() {
  if (dom.rulesBadge) dom.rulesBadge.hidden = true;
  try {
    globalThis.localStorage?.setItem(RULES_SEEN_KEY, '1');
  } catch {
    // ignore storage restrictions
  }
}

function syncSettingsMenuDot() {
  if (!dom.settingsMenuDot) return;
  const hasMeta = (achStore.unseenCount > 0) || hasAffordableUnlock(toyboxStore);
  dom.settingsMenuDot.hidden = !hasMeta;
}

function syncAchievementHeader() {
  const summary = getAchievementSummary(achStore);
  const label = `${summary.unlocked}/${summary.total}`;
  if (dom.achCount) {
    dom.achCount.textContent = label;
  }
  if (dom.settingsAchBadge) {
    dom.settingsAchBadge.textContent = label;
  }
  if (dom.achBadge) {
    dom.achBadge.hidden = !(achStore.unseenCount > 0);
  }
  syncSettingsMenuDot();
}

function showNextAchToast() {
  if (achToastShowing || achToastQueue.length === 0 || !dom.achToast) return;
  const item = achToastQueue.shift();
  achToastShowing = true;

  dom.achToast.className = `ach-toast rarity-${item.rarity}`;
  if (dom.achToastIcon) dom.achToastIcon.textContent = item.icon;
  if (dom.achToastRarity) dom.achToastRarity.textContent = `${item.rarity.toUpperCase()} UNLOCKED`;
  if (dom.achToastTitle) dom.achToastTitle.textContent = item.title;
  dom.achToast.hidden = false;

  if (achToastTimer !== null) clearTimeout(achToastTimer);
  if (achToastHideTimer !== null) clearTimeout(achToastHideTimer);

  achToastTimer = setTimeout(() => {
    achToastTimer = null;
    dom.achToast.classList.add('is-hiding');
    achToastHideTimer = setTimeout(() => {
      achToastHideTimer = null;
      dom.achToast.hidden = true;
      dom.achToast.classList.remove('is-hiding');
      achToastShowing = false;
      showNextAchToast();
    }, 220);
  }, 2200);
}

function handleAchievementEvent(eventName, payload = {}) {
  const newlyUnlocked = recordAchievementEvent(achStore, eventName, payload);
  if (newlyUnlocked.length > 0) {
    saveAchievementStore(achStore);
    syncAchievementHeader();
    // Queue up to 4 toasts per burst so massive match unlocks stay snappy
    const toShow = newlyUnlocked.slice(0, 4);
    for (const item of toShow) achToastQueue.push(item);
    showNextAchToast();
    if (dom.achModal && !dom.achModal.hidden) renderAchievementsModal();
  } else if (
    eventName === 'place_marker' ||
    eventName === 'match_complete' ||
    eventName === 'open_rules' ||
    eventName === 'watch_replay' ||
    eventName === 'use_speed_fast' ||
    eventName === 'use_speed_8x' ||
    eventName === 'use_pause' ||
    eventName === 'use_skip'
  ) {
    saveAchievementStore(achStore);
  }
}

function renderAchievementsModal() {
  if (!dom.achList) return;
  const summary = getAchievementSummary(achStore);
  const pct = summary.total > 0 ? Math.round((summary.unlocked / summary.total) * 100) : 0;

  if (dom.achProgressText) dom.achProgressText.textContent = `${summary.unlocked} / ${summary.total} Unlocked`;
  if (dom.achProgressFill) dom.achProgressFill.style.width = `${pct}%`;
  if (dom.achStatCommon) dom.achStatCommon.textContent = `C ${summary.common.unlocked}/${summary.common.total}`;
  if (dom.achStatRare) dom.achStatRare.textContent = `R ${summary.rare.unlocked}/${summary.rare.total}`;
  if (dom.achStatEpic) dom.achStatEpic.textContent = `E ${summary.epic.unlocked}/${summary.epic.total}`;

  for (const tab of dom.achFilterTabs) {
    tab.classList.toggle('is-active', tab.dataset.filter === activeAchFilter);
  }

  const filtered = ACHIEVEMENTS.filter((item) => {
    const isUnlocked = Boolean(achStore.unlocked[item.id]);
    if (activeAchFilter === 'unlocked') return isUnlocked;
    if (activeAchFilter === 'common' || activeAchFilter === 'rare' || activeAchFilter === 'epic') {
      return item.rarity === activeAchFilter;
    }
    return true;
  });

  // Sort unlocked first within current filter
  filtered.sort((a, b) => {
    const au = achStore.unlocked[a.id] ? 1 : 0;
    const bu = achStore.unlocked[b.id] ? 1 : 0;
    return bu - au;
  });

  dom.achList.innerHTML = '';
  if (filtered.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'ach-empty';
    empty.textContent = 'No achievements unlocked in this filter yet — keep clashing!';
    dom.achList.appendChild(empty);
    return;
  }

  const frag = document.createDocumentFragment();
  for (const item of filtered) {
    const unlocked = Boolean(achStore.unlocked[item.id]);
    const card = document.createElement('div');
    card.className = `ach-card rarity-${item.rarity}${unlocked ? ' is-unlocked' : ''}`;
    card.setAttribute('role', 'listitem');

    const icon = document.createElement('span');
    icon.className = 'ach-icon';
    icon.textContent = item.icon;
    icon.setAttribute('aria-hidden', 'true');

    const copy = document.createElement('div');
    copy.className = 'ach-card-copy';

    const head = document.createElement('div');
    head.className = 'ach-card-head';

    const title = document.createElement('span');
    title.className = 'ach-card-title';
    title.textContent = item.title;

    const tag = document.createElement('span');
    tag.className = `ach-rarity-tag rarity-${item.rarity}`;
    tag.textContent = item.rarity;

    head.append(title, tag);

    const desc = document.createElement('p');
    desc.className = 'ach-card-desc';
    desc.textContent = item.desc;

    copy.append(head, desc);
    card.append(icon, copy);
    frag.appendChild(card);
  }
  dom.achList.appendChild(frag);
}

function openAchievementsModal() {
  markAchievementsSeen(achStore);
  saveAchievementStore(achStore);
  syncAchievementHeader();
  if (achModalCloseTimer !== null) {
    clearTimeout(achModalCloseTimer);
    achModalCloseTimer = null;
  }
  renderAchievementsModal();
  dom.achModal.classList.remove('is-closing');
  dom.achModal.hidden = false;
}

function closeAchievementsModal() {
  if (!dom.achModal || dom.achModal.hidden || dom.achModal.classList.contains('is-closing')) return;
  dom.achModal.classList.add('is-closing');
  achModalCloseTimer = setTimeout(() => {
    achModalCloseTimer = null;
    dom.achModal.hidden = true;
    dom.achModal.classList.remove('is-closing');
  }, 160);
}

function openRulesModal() {
  dismissRulesBadge();
  handleAchievementEvent('open_rules');
  if (modalCloseTimer !== null) {
    clearTimeout(modalCloseTimer);
    modalCloseTimer = null;
  }
  dom.rulesModal.classList.remove('is-closing');
  dom.rulesModal.hidden = false;
}

function closeRulesModal() {
  if (dom.rulesModal.hidden || dom.rulesModal.classList.contains('is-closing')) return;
  dom.rulesModal.classList.add('is-closing');
  modalCloseTimer = setTimeout(() => {
    modalCloseTimer = null;
    dom.rulesModal.hidden = true;
    dom.rulesModal.classList.remove('is-closing');
  }, 160);
}

function evaluatePrepSnapshot() {
  if (!state) return;
  const areasInfo = computeAreas(state);
  const p1Areas = areasInfo.areas.filter((a) => a.owner === 1);
  const maxClusterSize = p1Areas.reduce((m, a) => Math.max(m, a.size), 0);
  const p1Keys = [];
  for (const [key, owner] of state.cells.entries()) {
    if (owner === 1) p1Keys.push(key);
  }
  let allOnRim = p1Keys.length > 0;
  let allInner = p1Keys.length > 0;
  let oppAdjacentCount = 0;

  for (const key of p1Keys) {
    const coord = state.coordMap.get(key) || parseKey(key);
    const dist = hexDistance(coord, { q: 0, r: 0 });
    if (dist !== state.radius) allOnRim = false;
    if (dist > 2) allInner = false;
    const ns = state.neighborMap.get(key) || [];
    if (ns.some((nk) => {
      const o = state.cells.get(nk);
      return o !== null && o !== 1;
    })) {
      oppAdjacentCount += 1;
    }
  }

  handleAchievementEvent('prep_complete', {
    clusterCount: p1Areas.length,
    maxClusterSize,
    totalPlaced: p1Keys.length,
    allOnRim,
    allInner,
    oppAdjacentCount,
  });
}

function clearTurnToast() {
  if (toastTimer !== null) {
    clearTimeout(toastTimer);
    toastTimer = null;
  }
  if (toastHideTimer !== null) {
    clearTimeout(toastHideTimer);
    toastHideTimer = null;
  }
  if (dom.turnToast) {
    dom.turnToast.hidden = true;
    dom.turnToast.classList.remove('is-hiding', 'is-p1', 'is-p2', 'is-p3');
  }
}

function showTurnToast(player, { thinking = false, opening = false, autoHideMs = 800 } = {}) {
  if (!dom.turnToast) return;
  clearTurnToast();

  const is3P = is3PMode();
  const ranked1v1 = isRanked1v1Mode();
  const names = getPlayerNames();
  const oppLabel = (names[player] || 'Bot').toUpperCase();
  dom.turnToast.className = `turn-toast is-p${player}`;
  if (opening && thinking) {
    dom.turnToast.innerHTML = `${oppLabel} GOES 1ST<span class="thinking-dots" aria-hidden="true"><span>.</span><span>.</span><span>.</span></span>`;
  } else if (opening && !thinking) {
    dom.turnToast.textContent = (ranked1v1 || is3P) ? 'YOU GO 1ST!' : `${oppLabel} GOES 1ST!`;
  } else if (thinking) {
    dom.turnToast.innerHTML = `${oppLabel} THINKING<span class="thinking-dots" aria-hidden="true"><span>.</span><span>.</span><span>.</span></span>`;
  } else if (player === 1) {
    dom.turnToast.textContent = (ranked1v1 || is3P) ? 'YOUR TURN!' : 'P1 TURN!';
  } else {
    dom.turnToast.textContent = `${oppLabel} TURN!`;
  }

  dom.turnToast.hidden = false;

  if (!thinking && autoHideMs > 0) {
    toastTimer = setTimeout(() => {
      toastTimer = null;
      if (!dom.turnToast || dom.turnToast.hidden) return;
      dom.turnToast.classList.add('is-hiding');
      toastHideTimer = setTimeout(() => {
        toastHideTimer = null;
        if (dom.turnToast) {
          dom.turnToast.hidden = true;
          dom.turnToast.classList.remove('is-hiding');
        }
      }, 190);
    }, autoHideMs);
  }
}

function cancelScoreAnim(player) {
  if (scoreRafIds[player] !== null) {
    cancelAnimationFrame(scoreRafIds[player]);
    scoreRafIds[player] = null;
  }
}

function animateScoreTo(el, player, targetVal, { big = false } = {}) {
  if (!el) return;
  const startVal = displayedScores[player] ?? 0;
  if (targetVal === startVal && el.textContent === String(targetVal)) return;

  cancelScoreAnim(player);

  if (targetVal === 0 || Math.abs(targetVal - startVal) === 1) {
    displayedScores[player] = targetVal;
    el.textContent = String(targetVal);
    if (targetVal > startVal) popCounter(el, { big });
    return;
  }

  const duration = 220;
  const startTime = performance.now();
  const step = (now) => {
    const t = Math.min(1, (now - startTime) / duration);
    const eased = 1 - Math.pow(1 - t, 2.2);
    const current = Math.round(startVal + (targetVal - startVal) * eased);
    displayedScores[player] = current;
    el.textContent = String(current);
    if (t < 1) {
      scoreRafIds[player] = requestAnimationFrame(step);
    } else {
      scoreRafIds[player] = null;
      displayedScores[player] = targetVal;
      el.textContent = String(targetVal);
      popCounter(el, { big });
    }
  };
  scoreRafIds[player] = requestAnimationFrame(step);
}

function applyActiveThemeAndCosmetic() {
  const theme = getTheme(toyboxStore.activeTheme);
  const cosmetic = getCosmetic(toyboxStore.activeCosmetic);
  const root = document.documentElement;
  if (root && root.style) {
    root.style.setProperty('--bg-top', theme.bgTop);
    root.style.setProperty('--bg-mid', theme.bgMid);
    root.style.setProperty('--bg-deep', theme.bgDeep);
    root.style.setProperty('--arena-glow', theme.ambientGlow);
    for (const p of [1, 2, 3]) {
      const pal = theme[`p${p}`];
      if (!pal) continue;
      root.style.setProperty(`--p${p}-hi`, pal.grad[0]);
      root.style.setProperty(`--p${p}-mid`, pal.grad[1]);
      root.style.setProperty(`--p${p}-lo`, pal.grad[2]);
      root.style.setProperty(`--p${p}-lip`, pal.depth);
      root.style.setProperty(`--p${p}-stroke`, pal.stroke);
      root.style.setProperty(`--p${p}-halo`, pal.halo);
      root.style.setProperty(`--p${p}-spark`, pal.spark);
      root.style.setProperty(`--p${p}-card-top`, mixHex(pal.grad[2], '#101522', 0.40));
      root.style.setProperty(`--p${p}-card-mid`, mixHex(pal.depth, '#0e1320', 0.45));
      root.style.setProperty(`--p${p}-card-bot`, mixHex(pal.depth, '#080c16', 0.68));
      root.style.setProperty(`--p${p}-card-lip`, mixHex(pal.depth, '#050810', 0.72));
      root.style.setProperty(`--p${p}-card-inset`, hexAlpha(pal.grad[0], 0.40));
      root.style.setProperty(`--p${p}-glow`, hexAlpha(pal.grad[1], 0.56));
      root.style.setProperty(`--p${p}-glow-strong`, hexAlpha(pal.grad[0], 0.80));
      root.style.setProperty(`--p${p}-chip-top`, pal.badge[1]);
      root.style.setProperty(`--p${p}-chip-bot`, pal.depth);
    }
  }
  PLAYER_COLORS[1] = { spark: theme.p1.spark, clash: theme.p1.clash, confetti: theme.p1.confetti };
  PLAYER_COLORS[2] = { spark: theme.p2.spark, clash: theme.p2.clash, confetti: theme.p2.confetti };
  PLAYER_COLORS[3] = { spark: theme.p3.spark, clash: theme.p3.clash, confetti: theme.p3.confetti };
  renderer.applyTheme(theme);
  vfx.setTheme(theme);
  vfx.setRainbowTrail(cosmetic.rainbowTrail);

  if (dom.emblemP1) dom.emblemP1.innerHTML = buildMascotSVG(1, { cosmeticId: cosmetic.id, theme, size: 54 });
  if (dom.emblemP2) dom.emblemP2.innerHTML = buildMascotSVG(2, { theme, size: 54 });
  if (dom.emblemP3) dom.emblemP3.innerHTML = buildMascotSVG(3, { theme, size: 54 });
  if (dom.titleMascotP1) dom.titleMascotP1.innerHTML = buildMascotSVG(1, { cosmeticId: cosmetic.id, theme, size: 78 });
  if (dom.titleMascotP2) dom.titleMascotP2.innerHTML = buildMascotSVG(2, { theme, size: 78 });
}

function syncSoundAndHapticsUI() {
  const unmuted = !toyboxStore.soundMuted;
  if (dom.soundIconOn) dom.soundIconOn.hidden = !unmuted;
  if (dom.soundIconOff) dom.soundIconOff.hidden = unmuted;
  if (dom.btnSoundToggle) {
    dom.btnSoundToggle.setAttribute('aria-pressed', String(unmuted));
    dom.btnSoundToggle.classList.toggle('is-muted', !unmuted);
  }
  if (dom.btnWardrobeSound) {
    dom.btnWardrobeSound.textContent = unmuted ? '🔊 SFX ON' : '🔇 SFX OFF';
    dom.btnWardrobeSound.setAttribute('aria-pressed', String(unmuted));
  }
  if (dom.btnWardrobeHaptics) {
    dom.btnWardrobeHaptics.textContent = toyboxStore.hapticsEnabled ? '📳 Buzz ON' : '📳 Buzz OFF';
    dom.btnWardrobeHaptics.setAttribute('aria-pressed', String(toyboxStore.hapticsEnabled));
  }
  if (dom.btnSettingsSound) {
    dom.btnSettingsSound.textContent = unmuted ? '🔊 SFX ON' : '🔇 SFX OFF';
    dom.btnSettingsSound.setAttribute('aria-pressed', String(unmuted));
  }
  if (dom.btnSettingsHaptics) {
    dom.btnSettingsHaptics.textContent = toyboxStore.hapticsEnabled ? '📳 Buzz ON' : '📳 Buzz OFF';
    dom.btnSettingsHaptics.setAttribute('aria-pressed', String(toyboxStore.hapticsEnabled));
  }
}

function syncTitleModeLabel() {
  if (!dom.titleModeLabel) return;
  const modeOpt = dom.selectMode?.selectedOptions?.[0];
  const modeLabel = modeOpt ? modeOpt.textContent.trim() : 'vs Easy';
  const preset = normalizeEloPreset(state?.preset || dom.selectSize?.value);
  const hexCount = ELO_HEX_COUNT_BY_PRESET[preset] || 61;
  dom.titleModeLabel.textContent = `${modeLabel} · ${hexCount} Hex`;
}

function syncSpeedCycleUI() {
  if (!dom.btnSpeedCycle) return;
  const label = SPEED_LABEL_BY_MODE[speed] || '2x';
  const name = SPEED_NAME_BY_MODE[speed] || 'Normal';
  if (dom.speedCycleLabel) dom.speedCycleLabel.textContent = label;
  dom.btnSpeedCycle.setAttribute('aria-label', `Speed ${name} (${label}), tap to cycle`);
  dom.btnSpeedCycle.title = `Clash speed: ${name} (${label})`;
}

function cycleSpeed() {
  const idx = SPEED_CYCLE_ORDER.indexOf(speed);
  const next = SPEED_CYCLE_ORDER[(idx + 1) % SPEED_CYCLE_ORDER.length] || DEFAULT_PREFS.speed;
  speed = normalizeSpeedMode(next) ?? DEFAULT_PREFS.speed;
  speedController.setMode(speed);
  persistCurrentPrefs();
  if (speed === 'fast') handleAchievementEvent('use_speed_fast');
  syncSpeedCycleUI();
  syncUI();
  if (state && state.phase === 'fighting' && !isPaused) {
    scheduleNextTick();
  }
}

function openSettingsModal() {
  if (!dom.settingsModal) return;
  if (settingsCloseTimer !== null) {
    clearTimeout(settingsCloseTimer);
    settingsCloseTimer = null;
  }
  syncSoundAndHapticsUI();
  syncFxToggleUI();
  dom.settingsModal.classList.remove('is-closing');
  dom.settingsModal.hidden = false;
}

function closeSettingsModal() {
  if (!dom.settingsModal || dom.settingsModal.hidden || dom.settingsModal.classList.contains('is-closing')) return;
  dom.settingsModal.classList.add('is-closing');
  settingsCloseTimer = setTimeout(() => {
    settingsCloseTimer = null;
    dom.settingsModal.hidden = true;
    dom.settingsModal.classList.remove('is-closing');
  }, 160);
}

function openVerdictModal() {
  if (!dom.verdictModal || !state || state.phase !== 'finished') return;
  if (verdictCloseTimer !== null) {
    clearTimeout(verdictCloseTimer);
    verdictCloseTimer = null;
  }
  verdictDismissedToBoard = false;
  if (dom.btnShowResults) dom.btnShowResults.hidden = true;
  dom.verdictModal.classList.remove('is-closing');
  dom.verdictModal.hidden = false;
}

function closeVerdictModalToBoard() {
  if (!dom.verdictModal) return;
  verdictDismissedToBoard = true;
  if (dom.btnShowResults && state && state.phase === 'finished') {
    dom.btnShowResults.hidden = false;
  }
  if (dom.verdictModal.hidden || dom.verdictModal.classList.contains('is-closing')) return;
  dom.verdictModal.classList.add('is-closing');
  verdictCloseTimer = setTimeout(() => {
    verdictCloseTimer = null;
    dom.verdictModal.hidden = true;
    dom.verdictModal.classList.remove('is-closing');
  }, 160);
}

function hideVerdictModalImmediate() {
  if (verdictCloseTimer !== null) {
    clearTimeout(verdictCloseTimer);
    verdictCloseTimer = null;
  }
  if (dom.verdictModal) {
    dom.verdictModal.hidden = true;
    dom.verdictModal.classList.remove('is-closing');
  }
  if (dom.btnShowResults) dom.btnShowResults.hidden = true;
}

function revealVerdictStars() {
  clearStarRevealTimers();
  const starCount = lastMatchReward ? lastMatchReward.ratingStars : 0;
  const starEls = dom.verdictStars ? Array.from(dom.verdictStars.querySelectorAll('.v-star')) : [];
  for (const sEl of starEls) sEl.classList.remove('is-earned', 'is-pop');
  if (dom.verdictStars) {
    dom.verdictStars.hidden = starCount <= 0;
  }
  if (starCount <= 0) return;
  for (let i = 0; i < starCount; i++) {
    const tId = setTimeout(() => {
      const sEl = starEls[i];
      if (sEl) {
        sEl.classList.add('is-earned', 'is-pop');
        const sr = sEl.getBoundingClientRect();
        if (sr.width > 0) {
          vfx.spawnBurst(sr.left + sr.width / 2, sr.top + sr.height / 2, {
            color: '#FFE04A',
            count: 9,
            spread: 110,
          });
        }
      }
      audio.playStarReveal(i);
    }, 180 + i * 210);
    starRevealTimers.push(tId);
  }
}

function syncToyboxStarsUI() {
  const starText = String(toyboxStore.stars || 0);
  if (dom.toyboxStarsCount) dom.toyboxStarsCount.textContent = starText;
  if (dom.settingsStarsBadge) dom.settingsStarsBadge.textContent = starText;
  if (dom.wardrobeBadge) dom.wardrobeBadge.hidden = !hasAffordableUnlock(toyboxStore);
  if (dom.wardrobeStarsValue) dom.wardrobeStarsValue.textContent = starText;
  if (dom.wardrobeBestValue) dom.wardrobeBestValue.textContent = String(toyboxStore.bestScore || 0);
  syncSettingsMenuDot();
}

function clearStarRevealTimers() {
  for (const id of starRevealTimers) clearTimeout(id);
  starRevealTimers = [];
}

function triggerPlacementJuice(key, player) {
  renderer.playPlaceFX(key, player);
  if (animationsEnabled) renderer.flashTile(key);
  const pt = renderer.getHexClientPoint(key);
  const color = (PLAYER_COLORS[player] || PLAYER_COLORS[1]).spark;
  audio.playPlace(comboAudioStep++);
  if (pt) {
    mascotAnimator.lookAt(pt.x, pt.y);
    mascotAnimator.setMood('surprised', 260, `.mascot-p${player}`);
    vfx.spawnDustPuff(pt.x, pt.y);
    vfx.spawnRing(pt.x, pt.y, { color, maxR: 48, lineWidth: 5, duration: 0.3 });
    spawnSparkleBurst(pt.x, pt.y, {
      color,
      count: JUICE_CONFIG.particles.placeCount,
      spread: 38,
    });
  }
}

function triggerVictoryCelebration() {
  if (celebratedFinish || !state || state.phase !== 'finished') return;
  celebratedFinish = true;

  const isLocal2P = state.mode === 'local-2p';
  const isPlayerVictory =
    (!isLocal2P && state.winner === 1) ||
    (isLocal2P && (state.winner === 1 || state.winner === 2));

  audio.playRoundEnd(isPlayerVictory);

  const boardRect = dom.hexBoard.getBoundingClientRect();
  const originX = boardRect.left + boardRect.width / 2;
  const originY = boardRect.top + boardRect.height * 0.44;
  const teamColor = (PLAYER_COLORS[state.winner] || PLAYER_COLORS[1]).confetti;

  // Hold on the final board for ~0.8s so the finish registers before opening verdict modal
  clearStarRevealTimers();
  if (verdictDelayTimer !== null) {
    clearTimeout(verdictDelayTimer);
    verdictDelayTimer = null;
  }
  const starEls = dom.verdictStars ? Array.from(dom.verdictStars.querySelectorAll('.v-star')) : [];
  for (const sEl of starEls) sEl.classList.remove('is-earned', 'is-pop');
  verdictDelayTimer = setTimeout(() => {
    verdictDelayTimer = null;
    if (!state || state.phase !== 'finished' || verdictDismissedToBoard) return;
    openVerdictModal();
    revealVerdictStars();
  }, 800);

  if (isPlayerVictory) {
    mascotAnimator.setMood('happy', 3500, '.mascot-p1');
    spawnVictoryConfetti(originX, originY, teamColor);
    if (lastIsNewBest) {
      setTimeout(() => {
        vfx.spawnConfetti(originX, originY - 30, { count: JUICE_CONFIG.particles.newBestCount, rainbow: true });
      }, 280);
    }
  } else {
    mascotAnimator.setMood('happy', 2200, `.mascot-p${state.winner || 2}`);
  }

  if (!isReplayMode && isRankedMode() && lastEloChange && lastEloChange.delta > 0 && dom.eloP1) {
    for (let i = 0; i < 3; i++) {
      setTimeout(() => {
        spawnFlyingStar(
          originX + (i - 1) * 34,
          originY - 12,
          dom.eloP1,
          { color: '#FFF066', icon: 'trophy', duration: 540 }
        );
      }, i * 115);
    }
  }

  if (!isReplayMode && lastMatchReward && lastMatchReward.totalEarned > 0 && dom.toyboxStarsCount) {
    setTimeout(() => {
      spawnFlyingStar(originX, originY, dom.toyboxStarsCount, {
        color: '#FFE04A',
        icon: 'star',
        duration: 520,
      });
    }, 340);
  }
}

function is3PMode() {
  return typeof state.mode === 'string' && state.mode.startsWith('ai-3p');
}

function isRanked1v1Mode() {
  return (
    state.mode === 'ai-easy' ||
    state.mode === 'ai-medium' ||
    state.mode === 'ai-hard' ||
    state.mode === 'ai-trained' ||
    state.mode === 'ai-fast' ||
    state.mode === 'ai-random'
  );
}

function isRankedMode() {
  return isRanked1v1Mode() || is3PMode();
}

function isComputerPlayer(p) {
  if (is3PMode()) return p === 2 || p === 3;
  if (isRanked1v1Mode()) return p === 2;
  return false;
}

function getAIDifficulty() {
  if (state.mode === 'ai-easy' || state.mode === 'ai-3p-easy') return 'easy';
  if (state.mode === 'ai-medium' || state.mode === 'ai-3p-medium') return 'medium';
  if (state.mode === 'ai-random') return 'random';
  if (state.mode === 'ai-fast') return 'fast';
  return 'hard';
}

function getPlayerNames() {
  if (is3PMode()) return { 1: 'You', 2: 'Bot 1', 3: 'Bot 2' };
  if (state.mode === 'local-2p') return { 1: 'P1', 2: 'P2' };
  if (state.mode === 'ai-easy' || state.mode === 'ai-random') return { 1: 'You', 2: 'Easy Bot' };
  if (state.mode === 'ai-medium' || state.mode === 'ai-fast') return { 1: 'You', 2: 'Med Bot' };
  return { 1: 'You', 2: 'Hard Bot' };
}

function getPlateNames() {
  return getPlayerNames();
}

function getActiveEloBucket() {
  return {
    numPlayers: normalizeEloPlayerCount(is3PMode() ? 3 : 2),
    preset: normalizeEloPreset(state?.preset),
  };
}

function getActivePlayerElo() {
  const bucket = getActiveEloBucket();
  const key = getEloBucketKey(bucket.numPlayers, bucket.preset);
  return bucketElos[key] ?? 2000;
}

function setActivePlayerElo(rating) {
  const bucket = getActiveEloBucket();
  const key = getEloBucketKey(bucket.numPlayers, bucket.preset);
  bucketElos[key] = rating;
  saveBucketElo(rating, bucket);
}

function formatAllBucketsTooltip(activeKey) {
  const lines = [];
  for (const n of ELO_PLAYER_COUNTS) {
    const parts = ELO_BOARD_PRESETS.map((p) => {
      const key = getEloBucketKey(n, p);
      const val = formatElo(bucketElos[key] ?? 2000);
      const label = `${ELO_HEX_COUNT_BY_PRESET[p]}: ${val}`;
      return key === activeKey ? `[${label}]` : label;
    });
    lines.push(`${n}P  ${parts.join('  •  ')}`);
  }
  return lines.join('\n');
}

function getScoreEl(player) {
  if (player === 1) return dom.scoreP1;
  if (player === 2) return dom.scoreP2;
  return dom.scoreP3;
}

function getFlankEl(player) {
  if (player === 1) return dom.flankP1;
  if (player === 2) return dom.flankP2;
  return dom.flankP3;
}

function getScoreWrapEl(player) {
  if (player === 1) return dom.scoreWrapP1;
  if (player === 2) return dom.scoreWrapP2;
  return dom.scoreWrapP3;
}

function getScoreFloatersEl(player) {
  if (player === 1) return dom.scoreFloatersP1;
  if (player === 2) return dom.scoreFloatersP2;
  return dom.scoreFloatersP3;
}

function getCrownEl(player) {
  if (player === 1) return dom.crownP1;
  if (player === 2) return dom.crownP2;
  return dom.crownP3;
}

function getScoreCaptionEl(player) {
  if (player === 1) return dom.scoreCaptionP1;
  if (player === 2) return dom.scoreCaptionP2;
  return dom.scoreCaptionP3;
}

function getOrderEl(player) {
  if (player === 1) return dom.orderP1;
  if (player === 2) return dom.orderP2;
  return dom.orderP3;
}

function getShortLeaderLabel(player) {
  const names = getPlayerNames();
  return (names[player] || `P${player}`).toUpperCase();
}

function clearTimers() {
  if (tickTimer !== null) {
    clearTimeout(tickTimer);
    tickTimer = null;
  }
  if (aiTimer !== null) {
    clearTimeout(aiTimer);
    aiTimer = null;
  }
  if (verdictDelayTimer !== null) {
    clearTimeout(verdictDelayTimer);
    verdictDelayTimer = null;
  }
  cancelScoreAnim(1);
  cancelScoreAnim(2);
  cancelScoreAnim(3);
  clearTurnToast();
}

function resetLiveScoreJuice() {
  currentLeader = null;
  scoringStreak = { 1: 0, 2: 0, 3: 0 };
  lastOrbTimeByPlayer = { 1: 0, 2: 0, 3: 0 };
  lastFloaterTimeByPlayer = { 1: 0, 2: 0, 3: 0 };
  for (const p of [1, 2, 3]) {
    const fl = getScoreFloatersEl(p);
    if (fl) fl.innerHTML = '';
    const wrap = getScoreWrapEl(p);
    if (wrap) wrap.classList.remove('is-scoring', 'is-hot');
    const flank = getFlankEl(p);
    if (flank) flank.classList.remove('is-leading', 'is-lead-flip');
  }
  if (dom.scoreTug) dom.scoreTug.classList.remove('is-lead-shift');
}

function resetNewGameConfirm() {
  if (newGameConfirmTimer !== null) {
    clearTimeout(newGameConfirmTimer);
    newGameConfirmTimer = null;
  }
  isNewGameConfirming = false;
  if (dom.btnNewGame) {
    dom.btnNewGame.classList.remove('is-confirming');
    const full = dom.btnNewGame.querySelector('.label-full');
    const short = dom.btnNewGame.querySelector('.label-short');
    if (full) full.textContent = 'New Game';
    if (short) short.textContent = 'New';
  }
}

function handleNewGameClick() {
  if (!state || state.phase !== 'prep' || state.filledCells === 0 || isNewGameConfirming) {
    resetNewGameConfirm();
    startNewGame();
    return;
  }
  isNewGameConfirming = true;
  if (dom.btnNewGame) {
    dom.btnNewGame.classList.add('is-confirming');
    const full = dom.btnNewGame.querySelector('.label-full');
    const short = dom.btnNewGame.querySelector('.label-short');
    if (full) full.textContent = 'Confirm?';
    if (short) short.textContent = 'Sure?';
  }
  newGameConfirmTimer = setTimeout(() => {
    resetNewGameConfirm();
  }, 2600);
}

function startNewGame() {
  resetNewGameConfirm();
  clearTimers();
  clearStarRevealTimers();
  hideVerdictModalImmediate();
  verdictDismissedToBoard = false;
  speedController.reset();
  isPaused = false;
  isAIThinking = false;
  isReplayMode = false;
  matchRecorded = false;
  lastMatchRecording = null;
  lastMatchReward = null;
  lastIsNewBest = false;
  comboAudioStep = 0;
  bufferedHexKey = null;
  currentFightSeed = ((Math.random() * 0x7fffffff) | 0) || 1;
  currentSeedPlacements = [];
  fightRng = mulberry32(currentFightSeed);
  lastEloChange = null;
  celebratedFinish = false;
  clashFxCounter = 0;
  prevTurnPlayer = null;
  displayedScores = { 1: 0, 2: 0, 3: 0 };
  dom.scoreP1.textContent = '0';
  dom.scoreP2.textContent = '0';
  if (dom.scoreP3) dom.scoreP3.textContent = '0';
  resetLiveScoreJuice();

  const mode = dom.selectMode.value;
  state = createGame({
    preset: dom.selectSize.value,
    mode,
    numPlayers: mode.startsWith('ai-3p') ? 3 : 2,
    randomizeOrder: true,
  });

  renderer.initBoard(state);
  syncUI();
  prevTurnPlayer = state.currentPlayer;
  if (isComputerPlayer(state.currentPlayer)) {
    queueAIMove(AI_FIRST_MOVE_DELAY_MS, { opening: true });
  } else {
    showTurnToast(state.currentPlayer, { opening: true, autoHideMs: 1100 });
  }
}

function startReplay() {
  if (!lastMatchRecording) return;
  const rec = lastMatchRecording;
  handleAchievementEvent('watch_replay');

  clearTimers();
  clearStarRevealTimers();
  hideVerdictModalImmediate();
  verdictDismissedToBoard = false;
  speedController.reset();
  isReplayMode = true;
  isPaused = false;
  isAIThinking = false;
  celebratedFinish = false;
  clashFxCounter = 0;
  prevTurnPlayer = null;
  displayedScores = { 1: 0, 2: 0, 3: 0 };
  dom.scoreP1.textContent = '0';
  dom.scoreP2.textContent = '0';
  if (dom.scoreP3) dom.scoreP3.textContent = '0';
  resetLiveScoreJuice();

  state = createGame({
    preset: rec.preset,
    mode: rec.mode,
    numPlayers: rec.numPlayers,
    turnOrder: rec.turnOrder,
  });

  for (const p of rec.seedPlacements) {
    placeMarker(state, p.key);
  }

  fightRng = mulberry32(rec.fightSeed);
  renderer.initBoard(state);
  syncUI();

  if (state.phase === 'fighting') {
    scheduleNextTick(320);
  }
}

function recordMatchCompletionIfNeeded() {
  if (!state || state.phase !== 'finished' || isReplayMode || matchRecorded) {
    return;
  }
  matchRecorded = true;

  // Snapshot exact replay recording including starting turn order
  lastMatchRecording = {
    preset: state.preset,
    mode: state.mode,
    numPlayers: state.numPlayers || 2,
    turnOrder: Array.isArray(state.turnOrder) ? state.turnOrder.slice() : null,
    seedPlacements: currentSeedPlacements.slice(),
    fightSeed: currentFightSeed,
  };

  const oppElo = getOpponentElo(state.mode);
  const activeElo = getActivePlayerElo();
  if (isRanked1v1Mode() && lastEloChange === null) {
    lastEloChange = calculateEloChange({
      playerElo: activeElo,
      pointsScored: state.scores[1],
      pointsLost: state.scores[2],
      opponentElo: oppElo,
    });
    setActivePlayerElo(lastEloChange.newElo);
  } else if (is3PMode() && lastEloChange === null) {
    lastEloChange = calculateMultiPlayerEloChange({
      playerElo: activeElo,
      pointsScored: state.scores[1],
      opponents: [
        { pointsLost: state.scores[2], opponentElo: oppElo },
        { pointsLost: state.scores[3], opponentElo: oppElo },
      ],
    });
    setActivePlayerElo(lastEloChange.newElo);
  }

  const areasInfo = computeAreas(state);
  const ownedCounts = countOwnedHexes(state);
  const n = state.numPlayers || 2;
  const myScore = state.scores[1] || 0;
  let maxOppScore = 0;
  let sumOppScores = 0;
  let maxOppTiles = 0;
  for (let p = 2; p <= n; p++) {
    const sc = state.scores[p] || 0;
    if (sc > maxOppScore) maxOppScore = sc;
    sumOppScores += sc;
    const tc = ownedCounts[p] || 0;
    if (tc > maxOppTiles) maxOppTiles = tc;
  }

  // Star progression (1 star per win only) + New Best tracking
  lastMatchReward = computeMatchStars({
    winner: state.winner,
    mode: state.mode,
    myScore,
    maxOppScore,
  });
  if (lastMatchReward.totalEarned > 0) {
    addStars(toyboxStore, lastMatchReward.totalEarned);
  }
  lastIsNewBest = recordBestScore(toyboxStore, myScore);
  saveToyboxStore(toyboxStore);
  syncToyboxStarsUI();

  handleAchievementEvent('match_complete', {
    mode: state.mode,
    preset: state.preset,
    isPlayerWin: state.winner === 1,
    isLoss: state.winner !== 0 && state.winner !== 1,
    isDraw: state.winner === 0,
    myScore,
    maxOppScore,
    sumOppScores,
    myTiles: ownedCounts[1] || 0,
    maxOppTiles,
    totalCells: state.totalCells,
    myAreas: areasInfo.countByPlayer[1] || 0,
    myLargestArea: areasInfo.largestByPlayer[1] || 0,
    clashes: state.stats.clashes,
    rounds: state.round,
    merges: state.stats.merges,
    myTieWins: state.stats.tieWins[1] || 0,
    eloDelta: lastEloChange ? lastEloChange.delta : 0,
    newElo: lastEloChange ? lastEloChange.newElo : getActivePlayerElo(),
  });
}

function recordPlacementAchievement(key, player) {
  if (player !== 1) return;
  const coord = state.coordMap.get(key) || parseKey(key);
  const dist = hexDistance(coord, { q: 0, r: 0 });
  const ns = state.neighborMap.get(key) || [];
  const adjacentToOpp = ns.some((nk) => {
    const o = state.cells.get(nk);
    return o !== null && o !== 1;
  });
  handleAchievementEvent('place_marker', {
    isCenter: coord.q === 0 && coord.r === 0,
    isRim: dist === state.radius,
    adjacentToOpp,
  });
}

function handleHexClick(key) {
  if (!state || state.phase !== 'prep') return;
  if (isAIThinking || isComputerPlayer(state.currentPlayer)) {
    // 110ms kid-forgiving input buffer during Computer turn finish
    bufferedHexKey = key;
    bufferedHexTime = performance.now();
    return;
  }

  const result = placeMarker(state, key);
  if (!result.ok) return;

  if (!toyboxStore.onboardingDone && result.player === 1) {
    toyboxStore.onboardingDone = true;
    saveToyboxStore(toyboxStore);
    renderer.renderHintHex(null);
  }

  currentSeedPlacements.push({ key, player: result.player });
  recordPlacementAchievement(key, result.player);

  const bounceKeys = new Set([key]);

  if (result.transitionedToFight) {
    evaluatePrepSnapshot();
    speedController.reset();
    clearTurnToast();
    syncUI({ bounceAreaKeys: bounceKeys });
    triggerPlacementJuice(key, result.player);
    scheduleNextTick(360);
    return;
  }

  syncUI({ bounceAreaKeys: bounceKeys });
  triggerPlacementJuice(key, result.player);

  if (isComputerPlayer(state.currentPlayer)) {
    queueAIMove();
  } else if (state.phase === 'prep') {
    showTurnToast(state.currentPlayer, { autoHideMs: 800 });
  }
}

function queueAIMove(delayMs = AI_DELAY_MS, { opening = false } = {}) {
  isAIThinking = true;
  const activeComputer = state.currentPlayer;
  syncUI();
  showTurnToast(activeComputer, { thinking: true, opening });

  aiTimer = setTimeout(() => {
    aiTimer = null;
    if (!state || state.phase !== 'prep' || !isComputerPlayer(state.currentPlayer)) {
      isAIThinking = false;
      syncUI();
      return;
    }

    const aiKey = chooseAIMove(state, getAIDifficulty());
    isAIThinking = false;
    if (!aiKey) {
      clearTurnToast();
      state.phase = 'fighting';
      speedController.reset();
      syncUI();
      scheduleNextTick(300);
      return;
    }

    const result = placeMarker(state, aiKey);
    currentSeedPlacements.push({ key: aiKey, player: result.player });
    const bounceKeys = new Set([aiKey]);
    syncUI({ bounceAreaKeys: bounceKeys });
    triggerPlacementJuice(aiKey, result.player);

    if (result.transitionedToFight) {
      evaluatePrepSnapshot();
      speedController.reset();
      clearTurnToast();
      scheduleNextTick(380);
    } else if (state.phase === 'prep' && isComputerPlayer(state.currentPlayer)) {
      queueAIMove();
    } else if (state.phase === 'prep') {
      showTurnToast(state.currentPlayer, { autoHideMs: 800 });
      // Consume buffered tap if player tapped just before AI finished
      if (
        bufferedHexKey &&
        performance.now() - bufferedHexTime <= JUICE_CONFIG.controls.tapBufferMs &&
        state.cells.get(bufferedHexKey) === null
      ) {
        const keyToPlay = bufferedHexKey;
        bufferedHexKey = null;
        setTimeout(() => handleHexClick(keyToPlay), 40);
      } else {
        bufferedHexKey = null;
      }
    }
  }, delayMs);
}

function scheduleNextTick(delayOverride = null) {
  if (tickTimer !== null) {
    clearTimeout(tickTimer);
    tickTimer = null;
  }
  if (!state || state.phase !== 'fighting' || isPaused) return;

  const plan = speedController.getPlan();
  const delay = delayOverride !== null ? delayOverride : plan.delayMs;
  tickTimer = setTimeout(() => {
    tickTimer = null;
    runTickStep();
  }, delay);
}

function runTickStep() {
  if (!state || state.phase !== 'fighting' || isPaused) return;

  const plan = speedController.getPlan();
  const { profile, batchSize } = plan;

  const events = [];
  for (let i = 0; i < batchSize; i++) {
    const ev = stepTick(state, fightRng);
    if (!ev) break;
    speedController.recordEvent(ev);
    events.push(ev);
    if (ev.type === 'expand' || ev.finished || state.phase === 'finished') {
      break;
    }
  }

  if (events.length === 0) {
    syncUI();
    return;
  }

  const gainedByPlayer = { 1: 0, 2: 0, 3: 0 };
  const lastClashByWinner = { 1: null, 2: null, 3: null };
  const bigScorePlayers = new Set();
  const numPlayers = state.numPlayers || 2;

  for (const ev of events) {
    if (ev.type === 'expand') {
      if (ev.player === 1) {
        audio.playExpand(comboAudioStep++);
      }
      if (ev.merged) {
        audio.playMerge();
        vfx.triggerHitstop(JUICE_CONFIG.hitstop.mergeMs);
        const mergePt = renderer.getHexClientPoint(ev.toKey);
        if (mergePt) {
          vfx.spawnRing(mergePt.x, mergePt.y, { color: '#FFF066', maxR: 52, lineWidth: 4, duration: 0.32 });
          vfx.spawnPopup(mergePt.x, mergePt.y - 8, 'MERGE!', { color: '#FFF275', size: 13, duration: 0.62, vy: -42, tag: 'merge' });
        }
      }
    } else if (ev.type === 'clash' && ev.pointWinner >= 1 && ev.pointWinner <= numPlayers) {
      const w = ev.pointWinner;
      gainedByPlayer[w] = (gainedByPlayer[w] || 0) + 1;
      lastClashByWinner[w] = ev;
      scoringStreak[w] = (scoringStreak[w] || 0) + 1;
      for (let p = 1; p <= numPlayers; p++) {
        if (p !== w) scoringStreak[p] = 0;
      }
    } else if (ev.type === 'clash' && !ev.pointWinner && ev.player === 1 && profile.fxPace === 'slow') {
      audio.playGentleBonk();
    }
  }

  const now = performance.now();
  const floaterMinGap = profile.fxPace === 'slow' ? 0 : profile.fxPace === 'fast' ? 110 : 45;
  const orbMinGap = profile.fxPace === 'slow' ? 0 : profile.fxPace === 'fast' ? 220 : 85;
  const orbDuration = profile.fxPace === 'slow' ? 310 : profile.fxPace === 'fast' ? 210 : 260;

  for (let p = 1; p <= numPlayers; p++) {
    const gain = gainedByPlayer[p] || 0;
    if (gain <= 0) continue;
    const isBig = gain >= 3 || (scoringStreak[p] || 0) >= 3;
    if (isBig) bigScorePlayers.add(p);

    if (p === 1 || isBig) {
      audio.playClashWin(comboAudioStep++);
      if (isBig) {
        vfx.triggerHitstop(JUICE_CONFIG.hitstop.bigClashMs);
        if (p === 1) mascotAnimator.setMood('happy', 650, '.mascot-p1');
      } else {
        vfx.triggerHitstop(JUICE_CONFIG.hitstop.clashMs);
      }
    }

    const wrap = getScoreWrapEl(p);
    if (wrap) bounceElement(wrap, 'is-scoring', 300);

    if (now - (lastFloaterTimeByPlayer[p] || 0) >= floaterMinGap) {
      lastFloaterTimeByPlayer[p] = now;
      spawnScoreDeltaFloater(getScoreFloatersEl(p), gain, { player: p, big: isBig });
    }

    if (animationsEnabled && lastClashByWinner[p] && now - (lastOrbTimeByPlayer[p] || 0) >= orbMinGap) {
      const clashEv = lastClashByWinner[p];
      const pA = renderer.getHexClientPoint(clashEv.fromKey);
      const pB = renderer.getHexClientPoint(clashEv.toKey);
      const targetEl = getScoreEl(p);
      if (pA && pB && targetEl) {
        lastOrbTimeByPlayer[p] = now;
        const midX = (pA.x + pB.x) / 2;
        const midY = (pA.y + pB.y) / 2;
        spawnScoreOrb(
          midX,
          midY,
          targetEl,
          {
            color: (PLAYER_COLORS[p] || PLAYER_COLORS[1]).clash,
            amount: gain,
            duration: orbDuration,
          }
        );
        if (isBig) {
          vfx.spawnRing(midX, midY, { color: (PLAYER_COLORS[p] || PLAYER_COLORS[1]).clash, maxR: 58, lineWidth: 5, duration: 0.34 });
          vfx.spawnBurst(midX, midY, { color: (PLAYER_COLORS[p] || PLAYER_COLORS[1]).spark, count: 10, spread: 165, speedLines: true });
        }
      }
    }
  }

  const lastEvent = events[events.length - 1];
  const bounceKeys =
    animationsEnabled && profile.enableBadgeBounce && lastEvent.type === 'expand'
      ? new Set([lastEvent.toKey])
      : null;

  syncUI({ bounceAreaKeys: bounceKeys, bigScorePlayers });

  if (animationsEnabled) {
    if (events.length === 1) {
      if (lastEvent.type === 'clash') {
        renderer.playEventFX(lastEvent, { pace: profile.fxPace });
      } else if (lastEvent.type === 'expand') {
        renderer.playClaimPopFX(lastEvent.toKey, lastEvent.player);
        if (lastEvent.merged && profile.enableMergeSparkles) {
          const mergePt = renderer.getHexClientPoint(lastEvent.toKey);
          if (mergePt) {
            spawnSparkleBurst(mergePt.x, mergePt.y, { color: '#FFF066', count: 8, spread: 42 });
          }
        }
      }
    } else {
      const clashEvents = events.filter((ev) => ev.type === 'clash');
      const toShow = clashEvents.slice(-profile.maxClashFxPerBatch);
      for (const clashEv of toShow) {
        renderer.playEventFX(clashEv, { pace: profile.fxPace });
      }
      if (lastEvent.type === 'expand') {
        renderer.playClaimPopFX(lastEvent.toKey, lastEvent.player);
        if (lastEvent.merged && profile.enableMergeSparkles) {
          const mergePt = renderer.getHexClientPoint(lastEvent.toKey);
          if (mergePt) {
            spawnSparkleBurst(mergePt.x, mergePt.y, { color: '#FFF066', count: 8, spread: 42 });
          }
        }
      }
    }
  }

  if (lastEvent.finished || state.phase === 'finished') {
    clearTimers();
    isPaused = false;
    syncUI();
    triggerVictoryCelebration();
    return;
  }

  scheduleNextTick();
}

function renderPips(container, placed, total) {
  if (!container) return;
  if (container.childElementCount !== total) {
    container.innerHTML = '';
    for (let i = 0; i < total; i++) {
      const pip = document.createElement('span');
      pip.className = 'pip';
      container.appendChild(pip);
    }
  }

  const pips = container.children;
  for (let i = 0; i < total; i++) {
    const pip = pips[i];
    const shouldFill = i < placed;
    const wasFilled = pip.classList.contains('is-filled');
    pip.classList.toggle('is-filled', shouldFill);
    if (shouldFill && !wasFilled) {
      bounceElement(pip, 'is-pip-pop', 360);
    } else if (!shouldFill) {
      pip.classList.remove('is-pip-pop');
    }
  }
}

function syncUI({ bounceAreaKeys = null, bigScorePlayers = null } = {}) {
  recordMatchCompletionIfNeeded();

  const names = getPlayerNames();
  const areasInfo = computeAreas(state);
  const ownedCounts = countOwnedHexes(state);
  const is3P = is3PMode();
  const ranked1v1 = isRanked1v1Mode();
  const numPlayers = state.numPlayers || 2;

  if (dom.appShell) {
    dom.appShell.classList.toggle('is-3p', is3P);
  }
  if (dom.flankP3) {
    dom.flankP3.hidden = !is3P;
  }

  const plateNames = getPlateNames();
  dom.labelP1.textContent = plateNames[1];
  dom.labelP2.textContent = plateNames[2];
  if (is3P && dom.labelP3) dom.labelP3.textContent = plateNames[3];

  animateScoreTo(dom.scoreP1, 1, state.scores[1], { big: Boolean(bigScorePlayers?.has(1)) });
  animateScoreTo(dom.scoreP2, 2, state.scores[2], { big: Boolean(bigScorePlayers?.has(2)) });
  if (is3P) animateScoreTo(dom.scoreP3, 3, state.scores[3] || 0, { big: Boolean(bigScorePlayers?.has(3)) });

  const h1 = ownedCounts[1];
  const h2 = ownedCounts[2];
  const a1 = areasInfo.countByPlayer[1];
  const a2 = areasInfo.countByPlayer[2];
  dom.hexesP1.textContent = String(h1);
  dom.hexesP2.textContent = String(h2);
  dom.areasP1.textContent = String(a1);
  dom.areasP2.textContent = String(a2);
  if (dom.hexesLabelP1) dom.hexesLabelP1.textContent = h1 === 1 ? 'Tile' : 'Tiles';
  if (dom.hexesLabelP2) dom.hexesLabelP2.textContent = h2 === 1 ? 'Tile' : 'Tiles';
  if (dom.areasLabelP1) dom.areasLabelP1.textContent = a1 === 1 ? 'Area' : 'Areas';
  if (dom.areasLabelP2) dom.areasLabelP2.textContent = a2 === 1 ? 'Area' : 'Areas';

  renderPips(dom.pipsP1, state.markersPlaced[1], state.markersPerPlayer);
  renderPips(dom.pipsP2, state.markersPlaced[2], state.markersPerPlayer);

  if (is3P) {
    const h3 = ownedCounts[3] || 0;
    const a3 = areasInfo.countByPlayer[3] || 0;
    if (dom.hexesP3) dom.hexesP3.textContent = String(h3);
    if (dom.areasP3) dom.areasP3.textContent = String(a3);
    if (dom.hexesLabelP3) dom.hexesLabelP3.textContent = h3 === 1 ? 'Tile' : 'Tiles';
    if (dom.areasLabelP3) dom.areasLabelP3.textContent = a3 === 1 ? 'Area' : 'Areas';
    renderPips(dom.pipsP3, state.markersPlaced[3] || 0, state.markersPerPlayer);
  }

  const isPrep = state.phase === 'prep';
  const isFighting = state.phase === 'fighting';
  const isFinished = state.phase === 'finished';

  if (dom.appShell) {
    dom.appShell.classList.toggle('is-active-match', isPrep || isFighting);
  }
  if (!isPrep && isNewGameConfirming) {
    resetNewGameConfirm();
  }

  if (dom.pipsP1) dom.pipsP1.hidden = !isPrep;
  if (dom.pipsP2) dom.pipsP2.hidden = !isPrep;
  if (dom.pipsP3) dom.pipsP3.hidden = !isPrep || !is3P;

  // Starting turn-order badges (shown cleanly during Prep)
  const turnOrder = Array.isArray(state.turnOrder) && state.turnOrder.length === numPlayers
    ? state.turnOrder
    : Array.from({ length: numPlayers }, (_, i) => i + 1);
  const rankLabels = ['1ST', '2ND', '3RD'];
  for (let p = 1; p <= 3; p++) {
    const orderEl = getOrderEl(p);
    if (!orderEl) continue;
    if (!isPrep || p > numPlayers) {
      orderEl.hidden = true;
      continue;
    }
    const rank = turnOrder.indexOf(p);
    orderEl.hidden = false;
    orderEl.textContent = rankLabels[rank >= 0 ? rank : p - 1] || `${rank + 1}TH`;
    orderEl.classList.toggle('is-first', rank === 0);
  }

  // Live scoring dominance metrics (leader crown, lead/behind/tied badges, meters, tug bar)
  let totalScore = 0;
  let maxScore = -Infinity;
  let runnerUpScore = -Infinity;
  let leader = null;
  let leadersCount = 0;
  for (let p = 1; p <= numPlayers; p++) {
    const sc = state.scores[p] || 0;
    totalScore += sc;
    if (sc > maxScore) {
      runnerUpScore = maxScore;
      maxScore = sc;
      leader = p;
      leadersCount = 1;
    } else if (sc === maxScore) {
      runnerUpScore = sc;
      leadersCount += 1;
    } else if (sc > runnerUpScore) {
      runnerUpScore = sc;
    }
  }
  const uniqueLeader = (totalScore > 0 && leadersCount === 1) ? leader : null;
  const leadGap = uniqueLeader !== null ? maxScore - Math.max(0, runnerUpScore) : 0;

  if (isFighting && currentLeader !== null && uniqueLeader !== null && uniqueLeader !== currentLeader) {
    const newLeaderFlank = getFlankEl(uniqueLeader);
    if (newLeaderFlank) bounceElement(newLeaderFlank, 'is-lead-flip', 460);
    if (dom.scoreTug) bounceElement(dom.scoreTug, 'is-lead-shift', 420);
    const wrap = getScoreWrapEl(uniqueLeader);
    if (animationsEnabled && wrap) {
      const rect = wrap.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        spawnSparkleBurst(rect.left + rect.width / 2, rect.top + rect.height / 2, {
          color: '#FFD43B',
          count: 8,
          spread: 44,
        });
      }
    }
  }
  currentLeader = isFighting ? uniqueLeader : null;

  for (let p = 1; p <= numPlayers; p++) {
    const flank = getFlankEl(p);
    const crown = getCrownEl(p);
    const wrap = getScoreWrapEl(p);
    const caption = getScoreCaptionEl(p);
    const sc = state.scores[p] || 0;
    const isLeading = (isFighting || isFinished) && uniqueLeader === p;

    if (flank) flank.classList.toggle('is-leading', isLeading);
    if (crown) crown.hidden = !isLeading;
    if (wrap) wrap.classList.toggle('is-hot', isFighting && (scoringStreak[p] || 0) >= 3);

    if (caption) {
      caption.classList.remove('is-lead', 'is-behind', 'is-tied');
      if (isPrep || totalScore === 0 || uniqueLeader === null) {
        caption.textContent = 'PTS';
      } else if (uniqueLeader === p) {
        caption.textContent = `+${leadGap}`;
        caption.classList.add('is-lead');
      } else {
        caption.textContent = `-${maxScore - sc}`;
        caption.classList.add('is-behind');
      }
    }
  }

  if (dom.scoreTug) {
    dom.scoreTug.hidden = isPrep;
    if (!isPrep) {
      const segs = [dom.tugSegP1, dom.tugSegP2, dom.tugSegP3];
      for (let i = 0; i < 3; i++) {
        const seg = segs[i];
        const p = i + 1;
        if (!seg) continue;
        if (p > numPlayers) {
          seg.hidden = true;
          continue;
        }
        seg.hidden = false;
        const sc = state.scores[p] || 0;
        const grow = totalScore === 0 ? 1 : (sc > 0 ? Math.max(sc / totalScore, 0.03) : 0);
        seg.style.flexGrow = String(grow);
      }
      if (dom.tugLeadPill) {
        dom.tugLeadPill.classList.remove('is-p1', 'is-p2', 'is-p3', 'is-tied');
        if (totalScore === 0) {
          dom.tugLeadPill.textContent = 'CLASH!';
          dom.tugLeadPill.classList.add('is-tied');
        } else if (uniqueLeader === null) {
          dom.tugLeadPill.textContent = 'TIED';
          dom.tugLeadPill.classList.add('is-tied');
        } else {
          dom.tugLeadPill.textContent = `${getShortLeaderLabel(uniqueLeader)} +${leadGap}`;
          dom.tugLeadPill.classList.add(`is-p${uniqueLeader}`);
        }
      }
    }
  }

  const p1Active = isPrep && state.currentPlayer === 1;
  const p2Active = isPrep && state.currentPlayer === 2;
  const p3Active = is3P && isPrep && state.currentPlayer === 3;
  const p1Win = isFinished && state.winner === 1;
  const p2Win = isFinished && state.winner === 2;
  const p3Win = is3P && isFinished && state.winner === 3;

  if (!is3P && isPrep && prevTurnPlayer !== null && prevTurnPlayer !== state.currentPlayer && dom.vsBadge) {
    bounceElement(dom.vsBadge, 'is-vs-pulsing', 360);
  }
  prevTurnPlayer = isPrep ? state.currentPlayer : null;

  dom.flankP1.classList.toggle('is-active', p1Active);
  dom.flankP2.classList.toggle('is-active', p2Active);
  dom.flankP1.classList.toggle('is-winner', p1Win);
  dom.flankP2.classList.toggle('is-winner', p2Win);
  dom.flankP1.classList.toggle('is-inactive', (isPrep && !p1Active) || (isFinished && state.winner !== 0 && !p1Win));
  dom.flankP2.classList.toggle('is-inactive', (isPrep && !p2Active) || (isFinished && state.winner !== 0 && !p2Win));

  if (dom.flankP3) {
    dom.flankP3.classList.toggle('is-active', p3Active);
    dom.flankP3.classList.toggle('is-winner', p3Win);
    dom.flankP3.classList.toggle('is-inactive', (isPrep && !p3Active) || (isFinished && state.winner !== 0 && !p3Win));
  }

  if (dom.turnRibbonP1) {
    dom.turnRibbonP1.textContent = (ranked1v1 || is3P) ? 'YOUR TURN!' : 'P1 TURN!';
    dom.turnRibbonP1.hidden = !p1Active;
  }
  if (dom.turnRibbonP2) {
    dom.turnRibbonP2.textContent = (ranked1v1 || is3P) ? 'THINKING...' : 'P2 TURN!';
    dom.turnRibbonP2.hidden = !p2Active;
  }
  if (dom.turnRibbonP3) {
    dom.turnRibbonP3.textContent = 'THINKING...';
    dom.turnRibbonP3.hidden = !p3Active;
  }

  if (ranked1v1 || is3P) {
    const bucket = getActiveEloBucket();
    const bucketKey = getEloBucketKey(bucket.numPlayers, bucket.preset);
    const hexCount = ELO_HEX_COUNT_BY_PRESET[bucket.preset];
    const bucketTag = formatEloBucketTag(bucket.numPlayers, bucket.preset);
    const activeElo = getActivePlayerElo();
    const oppElo = getOpponentElo(state.mode);
    const diff = getAIDifficulty();
    const oppTag = is3P
      ? (diff === 'easy' ? '2× Easy Bot' : diff === 'medium' ? '2× Med Bot' : '2× Hard Bot')
      : (diff === 'easy' || diff === 'random' ? 'Easy Bot' : diff === 'medium' || diff === 'fast' ? 'Med Bot' : 'Hard Bot');
    dom.eloRowP1.hidden = false;
    dom.eloRowP2.hidden = false;
    dom.eloRowP1.setAttribute('aria-label', `Your ${bucket.numPlayers}P ${hexCount}-Hex Elo rating`);
    dom.eloRowP1.title = formatAllBucketsTooltip(bucketKey);
    dom.eloRowP2.setAttribute(
      'aria-label',
      is3P ? `Bots Elo rating (${oppElo} each)` : `${oppTag} Elo rating (${oppElo})`
    );
    if (dom.eloTagP1) dom.eloTagP1.textContent = bucketTag;
    if (dom.eloTagP2) dom.eloTagP2.textContent = oppTag;
    dom.eloP1.textContent = formatElo(activeElo);
    if (lastDisplayedEloBucketKey !== null && lastDisplayedEloBucketKey !== bucketKey) {
      popCounter(dom.eloP1);
    }
    lastDisplayedEloBucketKey = bucketKey;
    dom.eloP2.textContent = formatElo(oppElo);

    if (isFinished && lastEloChange) {
      const deltaText = formatEloDelta(lastEloChange.delta);
      const signClass = getDeltaSignClass(lastEloChange.delta);
      dom.eloDeltaP1.hidden = false;
      dom.eloDeltaP1.textContent = deltaText;
      dom.eloDeltaP1.className = `elo-delta ${signClass}`;
      if (dom.verdictEloWrap) dom.verdictEloWrap.hidden = false;
      dom.verdictElo.textContent = `${deltaText} ELO`;
      dom.verdictElo.className = `verdict-elo ${signClass}`;
      if (dom.verdictEloMode) {
        dom.verdictEloMode.textContent = `${bucket.numPlayers}P · ${hexCount} Hex`;
      }
      if (is3P && Array.isArray(lastEloChange.matchups) && lastEloChange.matchups.length >= 2) {
        const [m1, m2] = lastEloChange.matchups;
        dom.verdictElo.title = `vs Bot 1: ${formatEloDelta(m1.rawDelta)} • vs Bot 2: ${formatEloDelta(m2.rawDelta)}`;
      } else {
        dom.verdictElo.removeAttribute('title');
      }
    } else {
      dom.eloDeltaP1.hidden = true;
      if (dom.verdictEloWrap) dom.verdictEloWrap.hidden = true;
      dom.verdictElo.removeAttribute('title');
    }
  } else {
    dom.eloRowP1.hidden = true;
    dom.eloRowP2.hidden = true;
    dom.eloDeltaP1.hidden = true;
    if (dom.verdictEloWrap) dom.verdictEloWrap.hidden = true;
    dom.verdictElo.removeAttribute('title');
  }

  syncSpeedCycleUI();
  syncTitleModeLabel();

  if (dom.btnRules) dom.btnRules.hidden = !isPrep;
  if (dom.btnNewGame) dom.btnNewGame.hidden = !isPrep;
  if (dom.railPrep) dom.railPrep.hidden = !isPrep;
  if (dom.fightTransport) dom.fightTransport.hidden = !isFighting;
  if (dom.finishedDock) dom.finishedDock.hidden = !isFinished;
  if (dom.btnShowResults) dom.btnShowResults.hidden = !(isFinished && verdictDismissedToBoard);

  if (dom.fightDockStatus) dom.fightDockStatus.hidden = !isFighting;
  if (dom.fightDockEyebrow) {
    dom.fightDockEyebrow.textContent = isReplayMode ? 'Replay' : 'Clash';
    dom.fightDockEyebrow.classList.toggle('rail-eyebrow-replay', isReplayMode);
    dom.fightDockEyebrow.classList.toggle('rail-eyebrow-battle', !isReplayMode);
  }
  if (dom.btnReplay) dom.btnReplay.hidden = !(isFinished && lastMatchRecording);
  if (dom.btnVerdictReplay) dom.btnVerdictReplay.hidden = !(isFinished && lastMatchRecording);
  if (dom.btnShare) dom.btnShare.hidden = !isFinished;
  if (dom.btnPlayAgain) dom.btnPlayAgain.hidden = !isFinished;

  if (isFinished) {
    if (dom.verdictNewBest) dom.verdictNewBest.hidden = !(lastIsNewBest && !isReplayMode);
    if (dom.verdictStarsEarned) {
      const earned = lastMatchReward ? lastMatchReward.totalEarned : 0;
      dom.verdictStarsEarned.hidden = isReplayMode || earned <= 0;
      dom.verdictStarsEarned.textContent = `+${earned}⭐`;
    }
  } else {
    if (dom.verdictNewBest) dom.verdictNewBest.hidden = true;
    if (dom.verdictStarsEarned) dom.verdictStarsEarned.hidden = true;
  }

  if (isPrep) {
    let totalPlaced = 0;
    for (let p = 1; p <= numPlayers; p++) totalPlaced += state.markersPlaced[p] || 0;
    const totalToPlace = state.markersPerPlayer * numPlayers;
    dom.phaseLabel.textContent = 'Prep';
    dom.phaseDetail.textContent = `${totalPlaced} / ${totalToPlace}`;
    dom.progressFill.style.width = `${Math.round((totalPlaced / totalToPlace) * 100)}%`;
  } else if (isFighting) {
    dom.fightCounter.textContent = `${state.filledCells} / ${state.totalCells}`;
    dom.playPauseSvg.innerHTML = isPaused ? ICON_PLAY : ICON_PAUSE;
    dom.playPauseLabel.textContent = isPaused ? 'Resume' : 'Pause';
    dom.btnPlayPause.classList.toggle('btn-emerald', isPaused);
    dom.btnPlayPause.classList.toggle('btn-royal', !isPaused);
    dom.btnPlayPause.setAttribute('aria-label', isPaused ? 'Resume auto-fight' : 'Pause auto-fight');
  } else {
    const isLocal2P = state.mode === 'local-2p';
    const hasEloWrap = Boolean(dom.verdictEloWrap && !dom.verdictEloWrap.hidden);
    const starCount = lastMatchReward ? lastMatchReward.ratingStars : 0;
    if (dom.verdictStars) {
      dom.verdictStars.hidden = starCount <= 0;
    }
    if (state.winner === 1) {
      dom.verdictTitle.textContent = isLocal2P ? 'P1 WINS!' : 'YOU WIN!';
    } else if (state.winner === 2) {
      dom.verdictTitle.textContent = isLocal2P ? 'P2 WINS!' : 'DEFEAT';
    } else if (state.winner === 3 && is3P) {
      dom.verdictTitle.textContent = 'DEFEAT';
    } else {
      dom.verdictTitle.textContent = 'DRAW!';
    }
    if (dom.verdictSubtitle) {
      if (state.winner === 0) {
        dom.verdictSubtitle.textContent = hasEloWrap ? 'Even match' : `Even match · ${state.totalCells} Hex`;
      } else if (!isLocal2P && state.winner >= 2) {
        dom.verdictSubtitle.textContent = `${names[state.winner]} won`;
      } else if (isLocal2P) {
        dom.verdictSubtitle.textContent = `Local 2P · ${state.totalCells} Hex`;
      } else {
        dom.verdictSubtitle.textContent = `Defeated ${names[2]}${is3P ? ' & ' + names[3] : ''}`;
      }
    }
    if (dom.verdictScores) {
      dom.verdictScores.innerHTML = '';
      for (let p = 1; p <= numPlayers; p++) {
        const isWin = state.winner === p;
        const isLoss = state.winner !== 0 && !isWin;
        const chip = document.createElement('div');
        chip.className = `verdict-score-chip is-p${p}${isWin ? ' is-winner' : ''}${isLoss ? ' is-loser' : ''}`;
        const head = document.createElement('div');
        head.className = 'vsc-head';
        if (isWin) {
          const crown = document.createElement('span');
          crown.className = 'vsc-crown';
          crown.setAttribute('aria-hidden', 'true');
          crown.innerHTML = '<svg viewBox="0 0 24 18" width="16" height="12" fill="none"><path d="M2 15.5L4.2 5.2L8.8 9.8L12 2L15.2 9.8L19.8 5.2L22 15.5H2Z" fill="#FFD43B" stroke="#14161F" stroke-width="2.2" stroke-linejoin="round"/><rect x="3" y="14.2" width="18" height="2.6" rx="1.2" fill="#E58E00" stroke="#14161F" stroke-width="1.6"/></svg>';
          head.appendChild(crown);
        }
        const label = document.createElement('span');
        label.className = 'vsc-name';
        label.textContent = getShortLeaderLabel(p);
        head.appendChild(label);
        const val = document.createElement('strong');
        val.className = 'vsc-val text-stroke';
        val.textContent = String(state.scores[p] || 0);
        chip.append(head, val);
        dom.verdictScores.appendChild(chip);
      }
    }
    const tiesStr = is3P
      ? `${state.stats.tieWins[1]}/${state.stats.tieWins[2]}/${state.stats.tieWins[3]}`
      : `${state.stats.tieWins[1]}/${state.stats.tieWins[2]}`;
    dom.verdictMeta.textContent = `${state.stats.clashes} Clashes • ${state.round} Rounds • ${tiesStr} Ties`;
  }

  const interactive = isPrep && !isAIThinking && !isComputerPlayer(state.currentPlayer);
  renderer.render(state, areasInfo, { interactive, bounceAreaKeys });

  // Diegetic first-tap hint on player's very first move
  if (interactive && !toyboxStore.onboardingDone && state.cells.get('0,0') === null) {
    renderer.renderHintHex('0,0');
  } else if (interactive && !toyboxStore.onboardingDone) {
    const firstEmpty = Array.from(state.cells.entries()).find(([, o]) => o === null);
    renderer.renderHintHex(firstEmpty ? firstEmpty[0] : null);
  } else {
    renderer.renderHintHex(null);
  }
}

function togglePause() {
  if (!state || state.phase !== 'fighting') return;
  isPaused = !isPaused;
  if (isPaused) {
    handleAchievementEvent('use_pause');
    if (tickTimer !== null) {
      clearTimeout(tickTimer);
      tickTimer = null;
    }
    syncUI();
  } else {
    syncUI();
    scheduleNextTick(50);
  }
}

function handleSkipToEnd() {
  if (!state || state.phase !== 'fighting') return;
  handleAchievementEvent('use_skip');
  clearTimers();
  isPaused = false;
  renderer.clearFX();
  runToCompletion(state, fightRng);
  syncUI();
  triggerVictoryCelebration();
}

function syncFxToggleUI() {
  if (dom.btnFxToggle) {
    dom.btnFxToggle.classList.toggle('is-on', animationsEnabled);
    dom.btnFxToggle.classList.toggle('is-off', !animationsEnabled);
    dom.btnFxToggle.setAttribute('aria-pressed', String(animationsEnabled));
    dom.btnFxToggle.title = animationsEnabled ? 'Board FX ON' : 'Board FX OFF';
  }
  if (dom.fxIconOn) dom.fxIconOn.hidden = !animationsEnabled;
  if (dom.fxIconOff) dom.fxIconOff.hidden = animationsEnabled;
  if (dom.btnSettingsFx) {
    dom.btnSettingsFx.textContent = animationsEnabled ? '✨ FX ON' : '✨ FX OFF';
    dom.btnSettingsFx.setAttribute('aria-pressed', String(animationsEnabled));
  }
}

function persistCurrentPrefs() {
  savePrefs({
    mode: dom.selectMode.value,
    preset: dom.selectSize.value,
    speed,
    animations: animationsEnabled,
  });
}

function renderWardrobeModal() {
  if (!dom.wardrobeGrid) return;
  syncToyboxStarsUI();
  syncSoundAndHapticsUI();

  const unlockedThemesCount = toyboxStore.unlockedThemes.length;
  const unlockedCosCount = toyboxStore.unlockedCosmetics.length;
  for (const tab of dom.wardrobeTabs) {
    const key = tab.dataset.wtab;
    tab.classList.toggle('is-active', key === activeWardrobeTab);
    if (key === 'themes') {
      tab.textContent = `Themes (${unlockedThemesCount}/${THEME_ORDER.length})`;
    } else if (key === 'cosmetics') {
      tab.textContent = `Accessories (${unlockedCosCount}/${COSMETIC_ORDER.length})`;
    }
  }

  dom.wardrobeGrid.innerHTML = '';
  const frag = document.createDocumentFragment();
  const stars = toyboxStore.stars || 0;

  if (activeWardrobeTab === 'themes') {
    for (const id of THEME_ORDER) {
      const theme = THEME_CONFIG[id];
      const unlocked = toyboxStore.unlockedThemes.includes(id);
      const equipped = toyboxStore.activeTheme === id;
      const canAfford = stars >= theme.cost;

      const card = document.createElement('button');
      card.type = 'button';
      card.className = `wardrobe-card${unlocked ? ' is-unlocked' : ''}${equipped ? ' is-equipped' : ''}${!unlocked && canAfford ? ' is-affordable' : ''}`;
      card.setAttribute('role', 'listitem');

      const swatch = document.createElement('div');
      swatch.className = 'w-swatch-row';
      swatch.innerHTML = theme.swatch.map((c) => `<span class="w-dot" style="background:${c}"></span>`).join('');

      const title = document.createElement('strong');
      title.className = 'w-card-title text-stroke';
      title.textContent = `${theme.icon} ${theme.name}`;

      const cta = document.createElement('span');
      cta.className = `w-card-cta${equipped ? ' is-on' : ''}`;
      cta.textContent = equipped ? 'EQUIPPED' : unlocked ? 'EQUIP' : `⭐ ${theme.cost}`;

      card.append(swatch, title, cta);
      card.addEventListener('click', () => {
        if (unlocked) {
          selectTheme(toyboxStore, id);
          saveToyboxStore(toyboxStore);
          applyActiveThemeAndCosmetic();
          audio.playButtonUp();
          renderWardrobeModal();
        } else {
          const res = unlockTheme(toyboxStore, id);
          if (res.ok) {
            saveToyboxStore(toyboxStore);
            applyActiveThemeAndCosmetic();
            audio.playUnlock();
            const r = card.getBoundingClientRect();
            vfx.spawnConfetti(r.left + r.width / 2, r.top + r.height / 2, { count: 22, rainbow: true });
            renderWardrobeModal();
          } else {
            audio.playGentleBonk();
            bounceElement(card, 'is-shake-nope', 280);
          }
        }
      });
      frag.appendChild(card);
    }
  } else {
    for (const id of COSMETIC_ORDER) {
      const cos = COSMETICS_CONFIG[id];
      const unlocked = toyboxStore.unlockedCosmetics.includes(id);
      const equipped = toyboxStore.activeCosmetic === id;
      const canAfford = stars >= cos.cost;

      const card = document.createElement('button');
      card.type = 'button';
      card.className = `wardrobe-card${unlocked ? ' is-unlocked' : ''}${equipped ? ' is-equipped' : ''}${!unlocked && canAfford ? ' is-affordable' : ''}`;
      card.setAttribute('role', 'listitem');

      const preview = document.createElement('div');
      preview.className = 'w-mascot-preview';
      preview.innerHTML = buildMascotSVG(1, { cosmeticId: id, theme: getTheme(toyboxStore.activeTheme), size: 52 });

      const title = document.createElement('strong');
      title.className = 'w-card-title text-stroke';
      title.textContent = cos.name;

      const desc = document.createElement('span');
      desc.className = 'w-card-desc';
      desc.textContent = cos.desc || '';

      const cta = document.createElement('span');
      cta.className = `w-card-cta${equipped ? ' is-on' : ''}`;
      cta.textContent = equipped ? 'EQUIPPED' : unlocked ? 'EQUIP' : `⭐ ${cos.cost}`;

      card.append(preview, title, desc, cta);
      card.addEventListener('click', () => {
        if (unlocked) {
          selectCosmetic(toyboxStore, id);
          saveToyboxStore(toyboxStore);
          applyActiveThemeAndCosmetic();
          audio.playButtonUp();
          renderWardrobeModal();
        } else {
          const res = unlockCosmetic(toyboxStore, id);
          if (res.ok) {
            saveToyboxStore(toyboxStore);
            applyActiveThemeAndCosmetic();
            audio.playUnlock();
            const r = card.getBoundingClientRect();
            vfx.spawnConfetti(r.left + r.width / 2, r.top + r.height / 2, { count: 22, rainbow: true });
            renderWardrobeModal();
          } else {
            audio.playGentleBonk();
            bounceElement(card, 'is-shake-nope', 280);
          }
        }
      });
      frag.appendChild(card);
    }
  }
  dom.wardrobeGrid.appendChild(frag);
}

function openWardrobeModal() {
  if (!dom.wardrobeModal) return;
  if (wardrobeCloseTimer !== null) {
    clearTimeout(wardrobeCloseTimer);
    wardrobeCloseTimer = null;
  }
  renderWardrobeModal();
  dom.wardrobeModal.classList.remove('is-closing');
  dom.wardrobeModal.hidden = false;
}

function closeWardrobeModal() {
  if (!dom.wardrobeModal || dom.wardrobeModal.hidden || dom.wardrobeModal.classList.contains('is-closing')) return;
  dom.wardrobeModal.classList.add('is-closing');
  wardrobeCloseTimer = setTimeout(() => {
    wardrobeCloseTimer = null;
    dom.wardrobeModal.hidden = true;
    dom.wardrobeModal.classList.remove('is-closing');
  }, 160);
}

function showShareFeedback(msg) {
  if (!dom.shareFeedback) return;
  dom.shareFeedback.textContent = msg;
  dom.shareFeedback.hidden = false;
  if (shareFeedbackTimer) clearTimeout(shareFeedbackTimer);
  shareFeedbackTimer = setTimeout(() => {
    shareFeedbackTimer = null;
    if (dom.shareFeedback) dom.shareFeedback.hidden = true;
  }, 1800);
}

function openShareModal() {
  if (!dom.shareModal || !dom.shareCanvas || !state || state.phase !== 'finished') return;
  if (shareCloseTimer !== null) {
    clearTimeout(shareCloseTimer);
    shareCloseTimer = null;
  }
  const names = getPlayerNames();
  const areasInfo = computeAreas(state);
  const verdictTitle = dom.verdictTitle ? dom.verdictTitle.textContent : 'HEXCLASH';
  const modeOption = dom.selectMode?.selectedOptions?.[0];
  const modeLabel = modeOption ? modeOption.textContent : state.mode;
  const eloText = (dom.verdictEloWrap && !dom.verdictEloWrap.hidden)
    ? `${dom.verdictElo.textContent}${dom.verdictEloMode?.textContent ? ` (${dom.verdictEloMode.textContent})` : ''}`
    : '';
  const ratingStars = lastMatchReward ? lastMatchReward.ratingStars : 0;
  const starsEarned = !isReplayMode && lastMatchReward ? lastMatchReward.totalEarned : 0;

  lastShareSummaryText = buildShareSummary({
    verdictTitle,
    modeLabel,
    totalCells: state.totalCells,
    scores: state.scores,
    numPlayers: state.numPlayers || 2,
    starsEarned,
    ratingStars,
    eloText,
    shareUrl: DEFAULT_SHARE_URL,
  });

  renderMatchShareCanvas(dom.shareCanvas, {
    state,
    areasInfo,
    names,
    verdictTitle,
    modeLabel,
    ratingStars,
    starsEarned,
    isNewBest: lastIsNewBest && !isReplayMode,
    eloText,
    theme: getTheme(toyboxStore.activeTheme),
    shareUrl: DEFAULT_SHARE_URL,
  });

  if (dom.shareFeedback) dom.shareFeedback.hidden = true;
  dom.shareModal.classList.remove('is-closing');
  dom.shareModal.hidden = false;
}

function closeShareModal() {
  if (!dom.shareModal || dom.shareModal.hidden || dom.shareModal.classList.contains('is-closing')) return;
  dom.shareModal.classList.add('is-closing');
  shareCloseTimer = setTimeout(() => {
    shareCloseTimer = null;
    dom.shareModal.hidden = true;
    dom.shareModal.classList.remove('is-closing');
  }, 160);
}

function toggleSound() {
  toyboxStore.soundMuted = !toyboxStore.soundMuted;
  audio.setMuted(toyboxStore.soundMuted);
  saveToyboxStore(toyboxStore);
  syncSoundAndHapticsUI();
  if (!toyboxStore.soundMuted) {
    audio.playButtonUp();
  }
}

function toggleHaptics() {
  toyboxStore.hapticsEnabled = !toyboxStore.hapticsEnabled;
  audio.setHapticsEnabled(toyboxStore.hapticsEnabled);
  saveToyboxStore(toyboxStore);
  syncSoundAndHapticsUI();
  if (toyboxStore.hapticsEnabled) audio.haptic('tap');
}

function dismissTitleOverlay() {
  if (titleDismissed) return;
  titleDismissed = true;
  audio.unlock();
  audio.playUnlock();
  if (dom.btnTitlePlay) {
    const r = dom.btnTitlePlay.getBoundingClientRect();
    vfx.spawnConfetti(r.left + r.width / 2, r.top + r.height / 2, { count: 28, rainbow: true });
  }
  if (dom.titleOverlay) {
    dom.titleOverlay.classList.add('is-leaving');
    setTimeout(() => {
      dom.titleOverlay.hidden = true;
    }, 260);
  }
}

function toggleFx() {
  animationsEnabled = !animationsEnabled;
  if (!animationsEnabled) {
    renderer.clearFX();
  }
  persistCurrentPrefs();
  syncFxToggleUI();
}

// Kid-forgiving magnetic pointer hit-test & hover/drag aim preview on #hex-board
if (dom.hexBoard) {
  dom.hexBoard.addEventListener('pointerdown', (e) => {
    if (!titleDismissed) return;
    if (!state || state.phase !== 'prep') return;
    const hitCell = e.target instanceof Element ? e.target.closest('.hex-cell') : null;
    if (hitCell) return; // direct click will fire normally
    const nearestKey = renderer.findNearestLegalHex(
      e.clientX,
      e.clientY,
      state,
      JUICE_CONFIG.controls.magnetSnapRadiusFactor
    );
    if (nearestKey) {
      handleHexClick(nearestKey);
    }
  });
  dom.hexBoard.addEventListener('pointermove', (e) => {
    if (
      titleDismissed &&
      state &&
      state.phase === 'prep' &&
      !isAIThinking &&
      !isComputerPlayer(state.currentPlayer)
    ) {
      const nearestKey = renderer.findNearestLegalHex(
        e.clientX,
        e.clientY,
        state,
        JUICE_CONFIG.controls.magnetSnapRadiusFactor
      );
      renderer.setAimedHex(nearestKey);
    } else {
      renderer.setAimedHex(null);
    }
  });
  const clearAim = () => renderer.setAimedHex(null);
  dom.hexBoard.addEventListener('pointerleave', clearAim);
  dom.hexBoard.addEventListener('pointerup', clearAim);
  dom.hexBoard.addEventListener('pointercancel', clearAim);
}

// Event bindings
if (dom.btnTitlePlay) dom.btnTitlePlay.addEventListener('click', dismissTitleOverlay);
if (dom.btnTitleMode) dom.btnTitleMode.addEventListener('click', openSettingsModal);
if (dom.btnSoundToggle) dom.btnSoundToggle.addEventListener('click', toggleSound);
if (dom.btnWardrobeSound) dom.btnWardrobeSound.addEventListener('click', toggleSound);
if (dom.btnWardrobeHaptics) dom.btnWardrobeHaptics.addEventListener('click', toggleHaptics);
if (dom.btnWardrobe) dom.btnWardrobe.addEventListener('click', openWardrobeModal);
if (dom.btnCloseWardrobe) dom.btnCloseWardrobe.addEventListener('click', closeWardrobeModal);
if (dom.wardrobeModal) {
  dom.wardrobeModal.addEventListener('click', (e) => {
    if (e.target === dom.wardrobeModal) closeWardrobeModal();
  });
}
for (const tab of dom.wardrobeTabs) {
  tab.addEventListener('click', () => {
    activeWardrobeTab = tab.dataset.wtab || 'themes';
    renderWardrobeModal();
  });
}

if (dom.btnSettings) dom.btnSettings.addEventListener('click', openSettingsModal);
if (dom.btnCloseSettings) dom.btnCloseSettings.addEventListener('click', closeSettingsModal);
if (dom.settingsModal) {
  dom.settingsModal.addEventListener('click', (e) => {
    if (e.target === dom.settingsModal) closeSettingsModal();
  });
}
if (dom.btnSettingsSound) dom.btnSettingsSound.addEventListener('click', toggleSound);
if (dom.btnSettingsHaptics) dom.btnSettingsHaptics.addEventListener('click', toggleHaptics);
if (dom.btnSettingsFx) dom.btnSettingsFx.addEventListener('click', toggleFx);
if (dom.btnSettingsWardrobe) {
  dom.btnSettingsWardrobe.addEventListener('click', () => {
    closeSettingsModal();
    openWardrobeModal();
  });
}
if (dom.btnSettingsAchievements) {
  dom.btnSettingsAchievements.addEventListener('click', () => {
    closeSettingsModal();
    openAchievementsModal();
  });
}
if (dom.btnSettingsRules) {
  dom.btnSettingsRules.addEventListener('click', () => {
    closeSettingsModal();
    openRulesModal();
  });
}
if (dom.btnSettingsNew) {
  dom.btnSettingsNew.addEventListener('click', () => {
    closeSettingsModal();
    startNewGame();
  });
}

if (dom.btnViewBoard) dom.btnViewBoard.addEventListener('click', closeVerdictModalToBoard);
if (dom.verdictModal) {
  dom.verdictModal.addEventListener('click', (e) => {
    if (e.target === dom.verdictModal) closeVerdictModalToBoard();
  });
}
if (dom.btnShowResults) {
  dom.btnShowResults.addEventListener('click', () => {
    openVerdictModal();
    const starCount = lastMatchReward ? lastMatchReward.ratingStars : 0;
    const stars = dom.verdictStars ? Array.from(dom.verdictStars.querySelectorAll('.v-star')) : [];
    if (stars.filter((s) => s.classList.contains('is-earned')).length < starCount) {
      revealVerdictStars();
    }
  });
}
if (dom.btnVerdictReplay) dom.btnVerdictReplay.addEventListener('click', startReplay);
if (dom.btnVerdictPlayAgain) dom.btnVerdictPlayAgain.addEventListener('click', startNewGame);
if (dom.btnVerdictShare) dom.btnVerdictShare.addEventListener('click', openShareModal);

if (dom.btnShare) dom.btnShare.addEventListener('click', openShareModal);
if (dom.btnCloseShare) dom.btnCloseShare.addEventListener('click', closeShareModal);
if (dom.shareModal) {
  dom.shareModal.addEventListener('click', (e) => {
    if (e.target === dom.shareModal) closeShareModal();
  });
}
if (dom.btnShareNative) {
  dom.btnShareNative.addEventListener('click', async () => {
    const res = await shareMatchCard(dom.shareCanvas, lastShareSummaryText, DEFAULT_SHARE_URL);
    if (res.ok) {
      showShareFeedback(res.method === 'download' ? 'Saved PNG!' : 'Shared! 🎉');
      audio.playUnlock();
    }
  });
}
if (dom.btnShareDownload) {
  dom.btnShareDownload.addEventListener('click', async () => {
    const ok = await downloadMatchCard(dom.shareCanvas, `hexclash-${state?.totalCells || 61}.png`);
    if (ok) {
      showShareFeedback('Saved PNG! 📸');
      audio.playButtonUp();
    }
  });
}
if (dom.btnShareCopy) {
  dom.btnShareCopy.addEventListener('click', async () => {
    const res = await copyMatchCard(dom.shareCanvas, lastShareSummaryText, DEFAULT_SHARE_URL);
    if (res.ok) {
      showShareFeedback(res.mode === 'image' ? 'Image copied! 📋' : 'Score copied! 📋');
      audio.playButtonUp();
    }
  });
}

dom.btnNewGame.addEventListener('click', handleNewGameClick);
document.addEventListener('click', (e) => {
  if (!isNewGameConfirming || !dom.btnNewGame) return;
  if (e.target instanceof Node && !dom.btnNewGame.contains(e.target)) {
    resetNewGameConfirm();
  }
});
dom.btnPlayAgain.addEventListener('click', startNewGame);
if (dom.btnReplay) dom.btnReplay.addEventListener('click', startReplay);
if (dom.btnFxToggle) dom.btnFxToggle.addEventListener('click', toggleFx);
dom.selectMode.addEventListener('change', () => {
  persistCurrentPrefs();
  startNewGame();
});
dom.selectSize.addEventListener('change', () => {
  persistCurrentPrefs();
  startNewGame();
});

dom.btnPlayPause.addEventListener('click', togglePause);
dom.btnSkip.addEventListener('click', handleSkipToEnd);
if (dom.btnSpeedCycle) dom.btnSpeedCycle.addEventListener('click', cycleSpeed);

dom.btnRules.addEventListener('click', openRulesModal);
dom.btnCloseRules.addEventListener('click', closeRulesModal);
dom.btnRulesGotIt.addEventListener('click', closeRulesModal);
dom.rulesModal.addEventListener('click', (e) => {
  if (e.target === dom.rulesModal) closeRulesModal();
});

if (dom.btnAchievements) dom.btnAchievements.addEventListener('click', openAchievementsModal);
if (dom.btnCloseAch) dom.btnCloseAch.addEventListener('click', closeAchievementsModal);
if (dom.achModal) {
  dom.achModal.addEventListener('click', (e) => {
    if (e.target === dom.achModal) closeAchievementsModal();
  });
}
for (const tab of dom.achFilterTabs) {
  tab.addEventListener('click', () => {
    activeAchFilter = tab.dataset.filter || 'all';
    renderAchievementsModal();
  });
}

// Visibility hardening: pause game tick timer when tab/app goes to background
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (tickTimer !== null) {
      clearTimeout(tickTimer);
      tickTimer = null;
    }
  } else if (state && state.phase === 'fighting' && !isPaused && tickTimer === null) {
    scheduleNextTick(120);
  }
});

window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLSelectElement || e.target instanceof HTMLInputElement) return;
  if (!titleDismissed && dom.settingsModal?.hidden !== false && (e.code === 'Space' || e.key === 'Enter')) {
    e.preventDefault();
    dismissTitleOverlay();
    return;
  }
  if (e.key === 'Escape') {
    if (dom.shareModal && !dom.shareModal.hidden) {
      closeShareModal();
      return;
    }
    closeRulesModal();
    closeAchievementsModal();
    closeWardrobeModal();
    closeSettingsModal();
    if (dom.verdictModal && !dom.verdictModal.hidden) {
      closeVerdictModalToBoard();
    }
    return;
  }
  const modalOpen =
    !dom.rulesModal.hidden ||
    (dom.achModal && !dom.achModal.hidden) ||
    (dom.wardrobeModal && !dom.wardrobeModal.hidden) ||
    (dom.shareModal && !dom.shareModal.hidden) ||
    (dom.settingsModal && !dom.settingsModal.hidden) ||
    (dom.verdictModal && !dom.verdictModal.hidden);
  if (e.code === 'Space' && state && state.phase === 'fighting' && !modalOpen) {
    e.preventDefault();
    togglePause();
  } else if ((e.key === 'r' || e.key === 'R') && !e.metaKey && !e.ctrlKey && !e.altKey) {
    startNewGame();
  }
});

// Boot
bindJuicyButtons(document);
dom.selectMode.value = initialPrefs.mode;
dom.selectSize.value = initialPrefs.preset;
applyActiveThemeAndCosmetic();
syncSoundAndHapticsUI();
syncToyboxStarsUI();
syncFxToggleUI();
syncSpeedCycleUI();
syncTitleModeLabel();
syncAchievementHeader();
if (dom.rulesBadge && hasSeenRules()) {
  dom.rulesBadge.hidden = true;
}
startNewGame();
