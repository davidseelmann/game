import {
  computeAreas,
  countOwnedHexes,
  createGame,
  placeMarker,
  runToCompletion,
  stepTick,
} from './engine.js';
import { chooseAIMove } from './ai.js';
import {
  AI_ELO,
  calculateEloChange,
  formatElo,
  formatEloDelta,
  getDeltaSignClass,
  loadPlayerElo,
  savePlayerElo,
} from './elo.js';
import { BoardRenderer } from './renderer.js';
import {
  bindJuicyButtons,
  popCounter,
  spawnFlyingStar,
  spawnSparkleBurst,
  spawnVictoryConfetti,
} from './juice.js';

const SPEED_MS = {
  1: 220,
  2: 110,
  4: 45,
  8: 14,
};

const AI_DELAY_MS = 180;
const RULES_SEEN_KEY = 'hexclash.rules.seen.v1';

const dom = {
  selectMode: document.getElementById('select-mode'),
  selectSize: document.getElementById('select-size'),
  btnRules: document.getElementById('btn-rules'),
  rulesBadge: document.getElementById('rules-badge'),
  btnNewGame: document.getElementById('btn-new-game'),

  flankP1: document.getElementById('flank-p1'),
  flankP2: document.getElementById('flank-p2'),
  labelP1: document.getElementById('label-p1'),
  labelP2: document.getElementById('label-p2'),
  eloRowP1: document.getElementById('elo-row-p1'),
  eloP1: document.getElementById('elo-p1'),
  eloDeltaP1: document.getElementById('elo-delta-p1'),
  eloRowP2: document.getElementById('elo-row-p2'),
  eloP2: document.getElementById('elo-p2'),
  scoreP1: document.getElementById('score-p1'),
  scoreP2: document.getElementById('score-p2'),
  hexesP1: document.getElementById('hexes-p1'),
  hexesP2: document.getElementById('hexes-p2'),
  areasP1: document.getElementById('areas-p1'),
  areasP2: document.getElementById('areas-p2'),
  pipsP1: document.getElementById('pips-p1'),
  pipsP2: document.getElementById('pips-p2'),

  hexBoard: document.getElementById('hex-board'),

  railPrep: document.getElementById('rail-prep'),
  phaseLabel: document.getElementById('phase-label'),
  phaseDetail: document.getElementById('phase-detail'),
  progressFill: document.getElementById('progress-fill'),

  railFight: document.getElementById('rail-fight'),
  btnPlayPause: document.getElementById('btn-play-pause'),
  playPauseSvg: document.getElementById('play-pause-svg'),
  playPauseLabel: document.getElementById('play-pause-label'),
  speedButtons: Array.from(document.querySelectorAll('.btn-speed')),
  btnSkip: document.getElementById('btn-skip'),
  fightCounter: document.getElementById('fight-counter'),

  railVerdict: document.getElementById('rail-verdict'),
  verdictSwatch: document.getElementById('verdict-swatch'),
  verdictTitle: document.getElementById('verdict-title'),
  verdictEloSep: document.getElementById('verdict-elo-sep'),
  verdictElo: document.getElementById('verdict-elo'),
  verdictMeta: document.getElementById('verdict-meta'),
  btnPlayAgain: document.getElementById('btn-play-again'),

  rulesModal: document.getElementById('rules-modal'),
  btnCloseRules: document.getElementById('btn-close-rules'),
  btnRulesGotIt: document.getElementById('btn-rules-got-it'),
};

const ICON_PAUSE = '<rect x="2.5" y="2" width="3" height="10" rx="0.8" /><rect x="8.5" y="2" width="3" height="10" rx="0.8" />';
const ICON_PLAY = '<polygon points="3,1.8 12,7 3,12.2" />';

let state = null;
let speed = 1;
let isPaused = false;
let isAIThinking = false;
let tickTimer = null;
let aiTimer = null;
let playerElo = loadPlayerElo();
let lastEloChange = null;
let celebratedFinish = false;
let clashFxCounter = 0;

const renderer = new BoardRenderer(dom.hexBoard, {
  onHexClick: handleHexClick,
});

function hasSeenRules() {
  try {
    return globalThis.sessionStorage?.getItem(RULES_SEEN_KEY) === '1';
  } catch {
    return false;
  }
}

function dismissRulesBadge() {
  if (dom.rulesBadge) dom.rulesBadge.hidden = true;
  try {
    globalThis.sessionStorage?.setItem(RULES_SEEN_KEY, '1');
  } catch {
    // ignore storage restriction
  }
}

function triggerPlacementJuice(key, player) {
  renderer.playPlaceFX(key, player);
  const pt = renderer.getHexClientPoint(key);
  if (pt) {
    spawnSparkleBurst(pt.x, pt.y, {
      color: player === 1 ? '#FF9457' : '#61EFFF',
      count: 7,
      spread: 38,
    });
  }
}

function triggerVictoryCelebration() {
  if (celebratedFinish || !state || state.phase !== 'finished') return;
  celebratedFinish = true;

  const boardRect = dom.hexBoard.getBoundingClientRect();
  const originX = boardRect.left + boardRect.width / 2;
  const originY = boardRect.top + boardRect.height * 0.44;
  const teamColor = state.winner === 1 ? '#FF8547' : state.winner === 2 ? '#5CEBFF' : '#FFC11A';

  spawnVictoryConfetti(originX, originY, teamColor);

  if (isAIMode() && lastEloChange && lastEloChange.delta > 0 && dom.eloP1) {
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
}

function isAIMode() {
  return state.mode === 'ai-trained' || state.mode === 'ai-fast' || state.mode === 'ai-random';
}

function getAIDifficulty() {
  if (state.mode === 'ai-random') return 'random';
  if (state.mode === 'ai-fast') return 'fast';
  return 'trained';
}

function getPlayerNames() {
  if (state.mode === 'local-2p') return { 1: 'Player 1', 2: 'Player 2' };
  if (state.mode === 'ai-random') return { 1: 'You', 2: 'Random AI' };
  if (state.mode === 'ai-fast') return { 1: 'You', 2: 'Fast AI' };
  return { 1: 'You', 2: 'Trained AI' };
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
}

function startNewGame() {
  clearTimers();
  isPaused = false;
  isAIThinking = false;
  lastEloChange = null;
  celebratedFinish = false;
  clashFxCounter = 0;

  state = createGame({
    preset: dom.selectSize.value,
    mode: dom.selectMode.value,
  });

  renderer.initBoard(state);
  syncUI();
}

function applyFinalEloIfNeeded() {
  if (!state || state.phase !== 'finished' || !isAIMode() || lastEloChange !== null) {
    return;
  }
  lastEloChange = calculateEloChange({
    playerElo,
    pointsScored: state.scores[1],
    pointsLost: state.scores[2],
    opponentElo: AI_ELO,
  });
  playerElo = lastEloChange.newElo;
  savePlayerElo(playerElo);
}

function handleHexClick(key) {
  if (!state || state.phase !== 'prep' || isAIThinking) return;
  if (isAIMode() && state.currentPlayer === 2) return;

  const result = placeMarker(state, key);
  if (!result.ok) return;

  if (result.transitionedToFight) {
    syncUI();
    triggerPlacementJuice(key, result.player);
    scheduleNextTick(360);
    return;
  }

  syncUI();
  triggerPlacementJuice(key, result.player);

  if (isAIMode() && state.currentPlayer === 2) {
    queueAIMove();
  }
}

function queueAIMove() {
  isAIThinking = true;
  syncUI();

  aiTimer = setTimeout(() => {
    aiTimer = null;
    if (!state || state.phase !== 'prep' || state.currentPlayer !== 2) {
      isAIThinking = false;
      syncUI();
      return;
    }

    const aiKey = chooseAIMove(state, getAIDifficulty());
    isAIThinking = false;
    if (!aiKey) {
      state.phase = 'fighting';
      syncUI();
      scheduleNextTick(300);
      return;
    }

    const result = placeMarker(state, aiKey);
    syncUI();
    triggerPlacementJuice(aiKey, result.player);

    if (result.transitionedToFight) {
      scheduleNextTick(400);
    }
  }, AI_DELAY_MS);
}

function scheduleNextTick(delayOverride = null) {
  if (tickTimer !== null) {
    clearTimeout(tickTimer);
    tickTimer = null;
  }
  if (!state || state.phase !== 'fighting' || isPaused) return;

  const delay = delayOverride !== null ? delayOverride : SPEED_MS[speed] || 300;
  tickTimer = setTimeout(() => {
    tickTimer = null;
    runOneTick();
  }, delay);
}

function runOneTick() {
  if (!state || state.phase !== 'fighting' || isPaused) return;

  const event = stepTick(state);
  if (!event) {
    syncUI();
    return;
  }

  syncUI();
  renderer.playEventFX(event, { fastMode: speed >= 8 });

  // Juice FX throttled cleanly at fast speeds so 4x/8x remain butter-smooth
  if (speed <= 4) {
    if (event.type === 'expand' && event.merged) {
      const mergePt = renderer.getHexClientPoint(event.toKey);
      if (mergePt) {
        spawnSparkleBurst(mergePt.x, mergePt.y, { color: '#FFF066', count: 8, spread: 44 });
      }
    } else if (event.type === 'clash') {
      clashFxCounter += 1;
      const shouldSpawnArc = speed <= 2 || clashFxCounter % 2 === 1;
      const pA = renderer.getHexClientPoint(event.fromKey);
      const pB = renderer.getHexClientPoint(event.toKey);
      if (pA && pB && shouldSpawnArc) {
        const midX = (pA.x + pB.x) / 2;
        const midY = (pA.y + pB.y) / 2;
        const winnerColor = event.pointWinner === 1 ? '#FFF066' : '#61EFFF';
        const targetEl = event.pointWinner === 1 ? dom.scoreP1 : dom.scoreP2;
        spawnSparkleBurst(midX, midY, { color: winnerColor, count: speed <= 2 ? 7 : 4, spread: 38 });
        spawnFlyingStar(midX, midY, targetEl, {
          color: winnerColor,
          duration: speed <= 2 ? 420 : 280,
        });
      } else {
        popCounter(event.pointWinner === 1 ? dom.scoreP1 : dom.scoreP2);
      }
    }
  }

  if (event.finished || state.phase === 'finished') {
    clearTimers();
    isPaused = false;
    syncUI();
    triggerVictoryCelebration();
    return;
  }

  scheduleNextTick();
}

function renderPips(container, placed, total) {
  container.innerHTML = '';
  for (let i = 0; i < total; i++) {
    const pip = document.createElement('span');
    pip.className = i < placed ? 'pip is-filled' : 'pip';
    container.appendChild(pip);
  }
}

function syncUI() {
  applyFinalEloIfNeeded();

  const names = getPlayerNames();
  const areasInfo = computeAreas(state);
  const ownedCounts = countOwnedHexes(state);
  const aiMode = isAIMode();

  dom.labelP1.textContent = names[1];
  dom.labelP2.textContent = names[2];

  dom.scoreP1.textContent = String(state.scores[1]);
  dom.scoreP2.textContent = String(state.scores[2]);

  dom.hexesP1.textContent = String(ownedCounts[1]);
  dom.hexesP2.textContent = String(ownedCounts[2]);
  dom.areasP1.textContent = String(areasInfo.countByPlayer[1]);
  dom.areasP2.textContent = String(areasInfo.countByPlayer[2]);

  renderPips(dom.pipsP1, state.markersPlaced[1], state.markersPerPlayer);
  renderPips(dom.pipsP2, state.markersPlaced[2], state.markersPerPlayer);

  dom.flankP1.classList.toggle('is-active', state.phase === 'prep' && state.currentPlayer === 1);
  dom.flankP2.classList.toggle('is-active', state.phase === 'prep' && state.currentPlayer === 2);
  dom.flankP1.classList.toggle('is-winner', state.phase === 'finished' && state.winner === 1);
  dom.flankP2.classList.toggle('is-winner', state.phase === 'finished' && state.winner === 2);

  // Switch fixed-height bottom rail cleanly (0px layout shift)
  const isPrep = state.phase === 'prep';
  const isFighting = state.phase === 'fighting';
  const isFinished = state.phase === 'finished';

  if (aiMode) {
    dom.eloRowP1.hidden = false;
    dom.eloRowP2.hidden = false;
    dom.eloP1.textContent = formatElo(playerElo);
    dom.eloP2.textContent = formatElo(AI_ELO);

    if (isFinished && lastEloChange) {
      const deltaText = formatEloDelta(lastEloChange.delta);
      const signClass = getDeltaSignClass(lastEloChange.delta);
      dom.eloDeltaP1.hidden = false;
      dom.eloDeltaP1.textContent = deltaText;
      dom.eloDeltaP1.className = `elo-delta ${signClass}`;
      dom.verdictEloSep.hidden = false;
      dom.verdictElo.hidden = false;
      dom.verdictElo.textContent = `${deltaText} Elo`;
      dom.verdictElo.className = `verdict-elo ${signClass}`;
    } else {
      dom.eloDeltaP1.hidden = true;
      dom.verdictEloSep.hidden = true;
      dom.verdictElo.hidden = true;
    }
  } else {
    dom.eloRowP1.hidden = true;
    dom.eloRowP2.hidden = true;
    dom.eloDeltaP1.hidden = true;
    dom.verdictEloSep.hidden = true;
    dom.verdictElo.hidden = true;
  }

  dom.railPrep.hidden = !isPrep;
  dom.railFight.hidden = !isFighting;
  dom.railVerdict.hidden = !isFinished;

  if (isPrep) {
    const totalPlaced = state.markersPlaced[1] + state.markersPlaced[2];
    const totalToPlace = state.markersPerPlayer * 2;
    dom.phaseLabel.textContent = 'Prep';
    dom.phaseDetail.textContent = `${totalPlaced} / ${totalToPlace} placed`;
    dom.progressFill.style.width = `${Math.round((totalPlaced / totalToPlace) * 100)}%`;
  } else if (isFighting) {
    dom.fightCounter.textContent = `${state.filledCells} / ${state.totalCells}`;
    dom.playPauseSvg.innerHTML = isPaused ? ICON_PLAY : ICON_PAUSE;
    dom.playPauseLabel.textContent = isPaused ? 'Resume' : 'Pause';
    dom.btnPlayPause.classList.toggle('btn-emerald', isPaused);
    dom.btnPlayPause.classList.toggle('btn-royal', !isPaused);
    dom.btnPlayPause.setAttribute('aria-label', isPaused ? 'Resume auto-fight' : 'Pause auto-fight');
    for (const btn of dom.speedButtons) {
      btn.classList.toggle('is-selected', Number(btn.dataset.speed) === speed);
    }
  } else {
    dom.verdictSwatch.className = 'verdict-swatch';
    if (state.winner === 1) {
      dom.verdictSwatch.classList.add('is-p1');
      dom.verdictTitle.textContent = state.mode === 'local-2p' ? 'Player 1 Wins' : 'You Win';
    } else if (state.winner === 2) {
      dom.verdictSwatch.classList.add('is-p2');
      dom.verdictTitle.textContent = `${names[2]} Wins`;
    } else {
      dom.verdictTitle.textContent = 'Draw';
    }
    dom.verdictMeta.textContent = `${state.stats.clashes} clashes · ${state.round} rounds · ${state.stats.tieWins[1]}/${state.stats.tieWins[2]} ties`;
  }

  const p1Ribbon = dom.flankP1.querySelector('.turn-ribbon');
  const p2Ribbon = dom.flankP2.querySelector('.turn-ribbon');
  if (p1Ribbon) p1Ribbon.textContent = aiMode ? 'YOUR TURN!' : 'P1 TURN!';
  if (p2Ribbon) p2Ribbon.textContent = aiMode ? 'THINKING!' : 'P2 TURN!';

  const interactive = isPrep && !isAIThinking && (!aiMode || state.currentPlayer === 1);
  renderer.render(state, areasInfo, { interactive });
}

function togglePause() {
  if (!state || state.phase !== 'fighting') return;
  isPaused = !isPaused;
  if (isPaused) {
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
  clearTimers();
  isPaused = false;
  renderer.clearFX();
  runToCompletion(state);
  syncUI();
  triggerVictoryCelebration();
}

// Event bindings
dom.btnNewGame.addEventListener('click', startNewGame);
dom.btnPlayAgain.addEventListener('click', startNewGame);
dom.selectMode.addEventListener('change', startNewGame);
dom.selectSize.addEventListener('change', startNewGame);

dom.btnPlayPause.addEventListener('click', togglePause);
dom.btnSkip.addEventListener('click', handleSkipToEnd);

for (const btn of dom.speedButtons) {
  btn.addEventListener('click', () => {
    speed = Number(btn.dataset.speed) || 1;
    syncUI();
    if (state && state.phase === 'fighting' && !isPaused) {
      scheduleNextTick();
    }
  });
}

dom.btnRules.addEventListener('click', () => {
  dismissRulesBadge();
  dom.rulesModal.hidden = false;
});
dom.btnCloseRules.addEventListener('click', () => { dom.rulesModal.hidden = true; });
dom.btnRulesGotIt.addEventListener('click', () => { dom.rulesModal.hidden = true; });
dom.rulesModal.addEventListener('click', (e) => {
  if (e.target === dom.rulesModal) dom.rulesModal.hidden = true;
});

window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLSelectElement || e.target instanceof HTMLInputElement) return;
  if (e.key === 'Escape') {
    dom.rulesModal.hidden = true;
    return;
  }
  if (e.code === 'Space' && state && state.phase === 'fighting' && dom.rulesModal.hidden) {
    e.preventDefault();
    togglePause();
  } else if ((e.key === 'r' || e.key === 'R') && !e.metaKey && !e.ctrlKey && !e.altKey) {
    startNewGame();
  }
});

// Boot
bindJuicyButtons(document);
if (dom.rulesBadge && hasSeenRules()) {
  dom.rulesBadge.hidden = true;
}
startNewGame();
