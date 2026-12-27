import {
  computeAreas,
  countOwnedHexes,
  createGame,
  getLegalPlacements,
  placeMarker,
  runToCompletion,
  stepTick,
} from './engine.js';
import { chooseAIMove } from './ai.js';
import { BoardRenderer } from './renderer.js';

const SPEED_MS = {
  1: 320,
  2: 150,
  4: 65,
  8: 20,
};

const AI_DELAY_MS = 180;

const dom = {
  selectMode: document.getElementById('select-mode'),
  selectSize: document.getElementById('select-size'),
  btnRules: document.getElementById('btn-rules'),
  btnNewGame: document.getElementById('btn-new-game'),

  cardP1: document.getElementById('card-p1'),
  cardP2: document.getElementById('card-p2'),
  labelP1: document.getElementById('label-p1'),
  labelP2: document.getElementById('label-p2'),
  turnBadgeP1: document.getElementById('turn-badge-p1'),
  turnBadgeP2: document.getElementById('turn-badge-p2'),
  scoreP1: document.getElementById('score-p1'),
  scoreP2: document.getElementById('score-p2'),
  hexesP1: document.getElementById('hexes-p1'),
  hexesP2: document.getElementById('hexes-p2'),
  maxAreaP1: document.getElementById('max-area-p1'),
  maxAreaP2: document.getElementById('max-area-p2'),
  pipsP1: document.getElementById('pips-p1'),
  pipsP2: document.getElementById('pips-p2'),

  phaseLabel: document.getElementById('phase-label'),
  phaseDetail: document.getElementById('phase-detail'),
  progressFill: document.getElementById('progress-fill'),
  phaseMeta: document.getElementById('phase-meta'),

  hexBoard: document.getElementById('hex-board'),
  tickerDot: document.getElementById('ticker-dot'),
  tickerText: document.getElementById('ticker-text'),
  tickerBadge: document.getElementById('ticker-badge'),

  playbackControls: document.getElementById('playback-controls'),
  btnPlayPause: document.getElementById('btn-play-pause'),
  playPauseIcon: document.getElementById('play-pause-icon'),
  playPauseLabel: document.getElementById('play-pause-label'),
  speedButtons: Array.from(document.querySelectorAll('.btn-speed')),
  btnSkip: document.getElementById('btn-skip'),

  resultModal: document.getElementById('result-modal'),
  resultAccent: document.getElementById('result-accent'),
  resultEyebrow: document.getElementById('result-eyebrow'),
  resultTitle: document.getElementById('result-title'),
  resultNameP1: document.getElementById('result-name-p1'),
  resultNameP2: document.getElementById('result-name-p2'),
  resultScoreP1: document.getElementById('result-score-p1'),
  resultScoreP2: document.getElementById('result-score-p2'),
  statClashes: document.getElementById('stat-clashes'),
  statTicks: document.getElementById('stat-ticks'),
  statTiesP1Label: document.getElementById('stat-ties-p1-label'),
  statTiesP2Label: document.getElementById('stat-ties-p2-label'),
  statTiesP1: document.getElementById('stat-ties-p1'),
  statTiesP2: document.getElementById('stat-ties-p2'),
  statAreas: document.getElementById('stat-areas'),
  statHexes: document.getElementById('stat-hexes'),
  btnInspectBoard: document.getElementById('btn-inspect-board'),
  btnPlayAgain: document.getElementById('btn-play-again'),

  rulesModal: document.getElementById('rules-modal'),
  btnCloseRules: document.getElementById('btn-close-rules'),
  btnRulesGotIt: document.getElementById('btn-rules-got-it'),
};

let state = null;
let speed = 1;
let isPaused = false;
let isAIThinking = false;
let tickTimer = null;
let aiTimer = null;
let lastScores = { 1: 0, 2: 0 };

const renderer = new BoardRenderer(dom.hexBoard, {
  onHexClick: handleHexClick,
});

function isAIMode() {
  return state.mode === 'ai-trained' || state.mode === 'ai-fast' || state.mode === 'ai-random';
}

function getAIDifficulty() {
  if (state.mode === 'ai-random') return 'random';
  if (state.mode === 'ai-fast') return 'fast';
  return 'trained';
}

function getPlayerNames() {
  if (state.mode === 'local-2p') {
    return { 1: 'Player 1', 2: 'Player 2' };
  }
  if (state.mode === 'ai-random') {
    return { 1: 'You', 2: 'Random AI' };
  }
  if (state.mode === 'ai-fast') {
    return { 1: 'You', 2: 'Fast AI' };
  }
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
  lastScores = { 1: 0, 2: 0 };

  state = createGame({
    preset: dom.selectSize.value,
    mode: dom.selectMode.value,
  });

  hideModal(dom.resultModal);
  renderer.initBoard(state);
  setTicker('Select an open hex to place your first marker.', null, null);
  syncUI();
}

function handleHexClick(key) {
  if (!state || state.phase !== 'prep' || isAIThinking) return;
  if (isAIMode() && state.currentPlayer === 2) return;

  const result = placeMarker(state, key);
  if (!result.ok) return;

  const names = getPlayerNames();
  if (result.transitionedToFight) {
    const note = result.earlyTransition
      ? 'No legal hexes left — Auto-Fight begins!'
      : 'All markers placed — Auto-Fight begins!';
    setTicker(note, null, 'FIGHT');
    syncUI({ freshKey: result.key });
    scheduleNextTick(420);
    return;
  }

  setTicker(`${names[result.player]} placed a marker.`, result.player, null);
  syncUI({ freshKey: result.key });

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
      scheduleNextTick(360);
      return;
    }

    const result = placeMarker(state, aiKey);
    const names = getPlayerNames();

    if (result.transitionedToFight) {
      const note = result.earlyTransition
        ? `${names[2]} took the last open spot — Auto-Fight begins!`
        : 'All markers placed — Auto-Fight begins!';
      setTicker(note, null, 'FIGHT');
      syncUI({ freshKey: result.key });
      scheduleNextTick(480);
      return;
    }

    setTicker(`${names[2]} placed a marker. Your turn.`, 2, null);
    syncUI({ freshKey: result.key });
  }, AI_DELAY_MS);
}

function scheduleNextTick(delayOverride = null) {
  if (tickTimer !== null) {
    clearTimeout(tickTimer);
    tickTimer = null;
  }
  if (!state || state.phase !== 'fighting' || isPaused) return;

  const delay = delayOverride !== null ? delayOverride : SPEED_MS[speed] || 320;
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

  const names = getPlayerNames();
  updateTickerForEvent(event, names);
  const freshKey = event.type === 'expand' ? event.toKey : null;
  syncUI({ freshKey });
  renderer.playEventFX(event, { fastMode: speed >= 8 });

  if (event.finished || state.phase === 'finished') {
    finishGameUI();
    return;
  }

  scheduleNextTick();
}

function updateTickerForEvent(event, names) {
  if (event.type === 'expand') {
    if (event.merged) {
      setTicker(
        `<strong>${names[event.player]}</strong> merged ${event.mergedCount} areas!`,
        event.player,
        'MERGE'
      );
    } else {
      setTicker(
        `<strong>${names[event.player]}</strong> expanded into an open hex.`,
        event.player,
        null
      );
    }
    return;
  }

  if (event.type === 'self') {
    setTicker(
      `<strong>${names[event.player]}</strong> bumped own territory (no effect).`,
      event.player,
      '—'
    );
    return;
  }

  if (event.type === 'clash') {
    const winnerName = names[event.pointWinner];
    const winVerb = winnerName === 'You' ? 'win' : 'wins';
    const attackerName = names[event.player];
    const defenderName = names[3 - event.player];
    if (event.isTieWin) {
      setTicker(
        `Clash tie (${event.attackerSize} = ${event.defenderSize}) — <strong>${winnerName}</strong> ${winVerb} (attacker).`,
        event.pointWinner,
        `+1 ${shortLabel(event.pointWinner)}`
      );
    } else {
      setTicker(
        `<strong>${attackerName}</strong> (${event.attackerSize}) vs <strong>${defenderName}</strong> (${event.defenderSize}) — <strong>${winnerName}</strong> ${winVerb}.`,
        event.pointWinner,
        `+1 ${shortLabel(event.pointWinner)}`
      );
    }
  }
}

function shortLabel(player) {
  if (state.mode === 'local-2p') return player === 1 ? 'P1' : 'P2';
  return player === 1 ? 'You' : 'AI';
}

function setTicker(html, playerTone, badgeText) {
  dom.tickerText.innerHTML = html;
  dom.tickerDot.className = 'ticker-dot';
  if (playerTone === 1) dom.tickerDot.classList.add('is-p1');
  else if (playerTone === 2) dom.tickerDot.classList.add('is-p2');

  if (badgeText) {
    dom.tickerBadge.hidden = false;
    dom.tickerBadge.textContent = badgeText;
    dom.tickerBadge.className = 'ticker-badge';
    if (playerTone === 1) dom.tickerBadge.classList.add('is-p1');
    else if (playerTone === 2) dom.tickerBadge.classList.add('is-p2');
    else dom.tickerBadge.classList.add('is-neutral');
  } else {
    dom.tickerBadge.hidden = true;
    dom.tickerBadge.textContent = '';
  }
}

function renderPips(container, placed, total) {
  container.innerHTML = '';
  for (let i = 0; i < total; i++) {
    const pip = document.createElement('span');
    pip.className = i < placed ? 'pip is-filled' : 'pip';
    container.appendChild(pip);
  }
}

function bumpScore(el, player) {
  if (state.scores[player] !== lastScores[player]) {
    lastScores[player] = state.scores[player];
    el.classList.remove('is-bump');
    void el.offsetWidth;
    el.classList.add('is-bump');
  }
}

function syncUI({ freshKey = null } = {}) {
  const names = getPlayerNames();
  const areasInfo = computeAreas(state);
  const ownedCounts = countOwnedHexes(state);

  dom.labelP1.textContent = names[1];
  dom.labelP2.textContent = names[2];

  dom.scoreP1.textContent = String(state.scores[1]);
  dom.scoreP2.textContent = String(state.scores[2]);
  bumpScore(dom.scoreP1, 1);
  bumpScore(dom.scoreP2, 2);

  dom.hexesP1.textContent = String(ownedCounts[1]);
  dom.hexesP2.textContent = String(ownedCounts[2]);
  dom.maxAreaP1.textContent = String(areasInfo.largestByPlayer[1]);
  dom.maxAreaP2.textContent = String(areasInfo.largestByPlayer[2]);

  renderPips(dom.pipsP1, state.markersPlaced[1], state.markersPerPlayer);
  renderPips(dom.pipsP2, state.markersPlaced[2], state.markersPerPlayer);

  // Active / winner card indicators
  dom.cardP1.classList.toggle('is-active', state.phase === 'prep' && state.currentPlayer === 1);
  dom.cardP2.classList.toggle('is-active', state.phase === 'prep' && state.currentPlayer === 2);
  dom.cardP1.classList.toggle('is-winner', state.phase === 'finished' && state.winner === 1);
  dom.cardP2.classList.toggle('is-winner', state.phase === 'finished' && state.winner === 2);

  if (state.phase === 'prep') {
    const legalCount = getLegalPlacements(state).length;
    const totalPlaced = state.markersPlaced[1] + state.markersPlaced[2];
    const totalToPlace = state.markersPerPlayer * 2;
    dom.turnBadgeP1.textContent = state.mode === 'local-2p' ? 'Turn' : 'Your turn';
    dom.turnBadgeP2.textContent = isAIThinking ? 'Thinking' : state.mode === 'local-2p' ? 'Turn' : 'Waiting';

    dom.phaseLabel.textContent = 'Prep Phase';
    dom.phaseDetail.textContent = `${totalPlaced} / ${totalToPlace} placed`;
    dom.progressFill.style.width = `${Math.round((totalPlaced / totalToPlace) * 100)}%`;
    dom.phaseMeta.textContent = `${legalCount} open hexes left`;
  } else if (state.phase === 'fighting') {
    dom.turnBadgeP1.textContent = '';
    dom.turnBadgeP2.textContent = '';
    dom.phaseLabel.textContent = isPaused ? 'Paused' : 'Auto-Fight';
    dom.phaseDetail.textContent = `${state.filledCells} / ${state.totalCells} filled`;
    dom.progressFill.style.width = `${Math.round((state.filledCells / state.totalCells) * 100)}%`;
    dom.phaseMeta.textContent = `Tick ${state.tick} · ${state.stats.clashes} clashes`;
  } else {
    dom.turnBadgeP1.textContent = state.winner === 1 ? 'Winner' : state.winner === 0 ? 'Draw' : '';
    dom.turnBadgeP2.textContent = state.winner === 2 ? 'Winner' : state.winner === 0 ? 'Draw' : '';
    dom.phaseLabel.textContent = 'Finished';
    dom.phaseDetail.textContent = `${state.totalCells} / ${state.totalCells} filled`;
    dom.progressFill.style.width = '100%';
    dom.phaseMeta.textContent = `${state.tick} ticks · ${state.stats.clashes} clashes`;
  }

  // Playback controls
  const fighting = state.phase === 'fighting';
  dom.playbackControls.classList.toggle('is-inactive', !fighting);
  dom.btnPlayPause.disabled = !fighting;
  dom.btnSkip.disabled = !fighting;
  for (const btn of dom.speedButtons) {
    btn.disabled = !fighting;
    btn.classList.toggle('is-selected', Number(btn.dataset.speed) === speed);
  }
  dom.playPauseIcon.textContent = isPaused ? '▶' : '⏸';
  dom.playPauseLabel.textContent = isPaused ? 'Resume' : 'Pause';

  const interactive = state.phase === 'prep' && !isAIThinking && (!isAIMode() || state.currentPlayer === 1);
  renderer.render(state, areasInfo, { freshKey, interactive });
}

function finishGameUI() {
  clearTimers();
  isPaused = false;
  const names = getPlayerNames();
  const areasInfo = computeAreas(state);
  const ownedCounts = countOwnedHexes(state);

  let title = 'It’s a Draw';
  let accentClass = 'is-draw';
  let tickerMsg = `Game over — Draw (${state.scores[1]} – ${state.scores[2]}).`;
  let tickerTone = null;

  if (state.winner === 1) {
    title = state.mode === 'local-2p' ? 'Player 1 Wins' : 'You Win';
    accentClass = 'is-p1';
    const winVerb = names[1] === 'You' ? 'win' : 'wins';
    tickerMsg = `Game over — <strong>${names[1]}</strong> ${winVerb} ${state.scores[1]} – ${state.scores[2]}!`;
    tickerTone = 1;
  } else if (state.winner === 2) {
    title = `${names[2]} Wins`;
    accentClass = 'is-p2';
    tickerMsg = `Game over — <strong>${names[2]}</strong> wins ${state.scores[2]} – ${state.scores[1]}!`;
    tickerTone = 2;
  }

  setTicker(tickerMsg, tickerTone, 'FINAL');
  syncUI();

  dom.resultAccent.className = `result-accent ${accentClass}`;
  dom.resultEyebrow.textContent = `Board Complete · ${state.totalCells} Hexes`;
  dom.resultTitle.textContent = title;
  dom.resultNameP1.textContent = names[1];
  dom.resultNameP2.textContent = names[2];
  dom.resultScoreP1.textContent = String(state.scores[1]);
  dom.resultScoreP2.textContent = String(state.scores[2]);
  dom.statClashes.textContent = String(state.stats.clashes);
  dom.statTicks.textContent = String(state.tick);
  dom.statTiesP1Label.textContent = `${shortLabel(1)} Tie Wins`;
  dom.statTiesP2Label.textContent = `${shortLabel(2)} Tie Wins`;
  dom.statTiesP1.textContent = String(state.stats.tieWins[1]);
  dom.statTiesP2.textContent = String(state.stats.tieWins[2]);
  dom.statAreas.textContent = `${areasInfo.countByPlayer[1]} / ${areasInfo.countByPlayer[2]}`;
  dom.statHexes.textContent = `${ownedCounts[1]} / ${ownedCounts[2]}`;

  showModal(dom.resultModal);
}

function showModal(modal) {
  modal.hidden = false;
}

function hideModal(modal) {
  modal.hidden = true;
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
    scheduleNextTick(60);
  }
}

function handleSkipToEnd() {
  if (!state || state.phase !== 'fighting') return;
  clearTimers();
  isPaused = false;
  renderer.clearFX();
  runToCompletion(state);
  finishGameUI();
}

// Event bindings
dom.btnNewGame.addEventListener('click', startNewGame);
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

dom.btnInspectBoard.addEventListener('click', () => hideModal(dom.resultModal));
dom.btnPlayAgain.addEventListener('click', startNewGame);
dom.resultModal.addEventListener('click', (e) => {
  if (e.target === dom.resultModal) hideModal(dom.resultModal);
});

dom.btnRules.addEventListener('click', () => showModal(dom.rulesModal));
dom.btnCloseRules.addEventListener('click', () => hideModal(dom.rulesModal));
dom.btnRulesGotIt.addEventListener('click', () => hideModal(dom.rulesModal));
dom.rulesModal.addEventListener('click', (e) => {
  if (e.target === dom.rulesModal) hideModal(dom.rulesModal);
});

window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLSelectElement || e.target instanceof HTMLInputElement) return;
  if (e.key === 'Escape') {
    hideModal(dom.rulesModal);
    hideModal(dom.resultModal);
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
startNewGame();
