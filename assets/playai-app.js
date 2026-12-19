(function () {
  function getUrlParameter(sParam) {
    var sPageURL = window.location.search.substring(1);
    var sURLVariables = sPageURL.split('&');
    for (var i = 0; i < sURLVariables.length; i += 1) {
      var sParameterName = sURLVariables[i].split('=');
      if (sParameterName[0] === sParam) {
        return sParameterName[1] === undefined ? true : decodeURIComponent(sParameterName[1]);
      }
    }
    return false;
  }
  window.getUrlParameter = getUrlParameter;

  let isGameAlreadySetup = false;
  let isGameBootstrapped = false;
  let aiGameStartedAt = Date.now();
  let aiStatsSent = false;
  let aiAnalysisToken = 0;
  let aiGameFinished = false;

  const aiAnalysisPanelEl = document.getElementById('analysis-panel');
  const aiAnalysisStatusEl = document.getElementById('analysis-status');
  const aiAnalysisSummaryEl = document.getElementById('analysis-summary');
  const aiAnalysisListEl = document.getElementById('analysis-list');
  const aiAnalysisOpenBtn = document.getElementById('analysis-open');
  const aiAnalysisCloseBtn = document.getElementById('analysis-close');
  const aiResignOfferBtn = document.getElementById('ai-resign-offer');
  const aiResignConfirmOverlayEl = document.getElementById('resign-confirm-overlay');
  const aiResignConfirmBtn = document.getElementById('resign-confirm');
  const aiResignCancelBtn = document.getElementById('resign-cancel');
  const aiGameStatusEl = document.getElementById('game-status');
  let aiAnalysisLoaded = false;
  let aiAnalysisLoading = false;
  let aiAnalysisReasonLabel = 'game over';
  let aiAnalysisSelectedPly = null;
  let aiAnalysisBestMoveUci = '';
  let aiAnalysisPlayedMoveUci = '';

  window.AI_LEVEL = Number.parseInt(window.AI_LEVEL || getUrlParameter('AI_LEVEL'), 10) || 1;
  window.playerColor = window.playerColor || getUrlParameter('PLAYER_COLOR') || 'white';

  function setAILevel(aiLevel) {
    window.AI_LEVEL = aiLevel;
  }

  function setPlayerColor(color) {
    window.playerColor = color;
  }

  function getAiMoveCount() {
    return Array.isArray(window['-sotredStates-']) ? window['-sotredStates-'].length : 0;
  }

  function setAiRematchVisible(visible) {
    const button = document.getElementById('ai-rematch');
    if (!button) return;
    button.style.display = visible ? '' : 'none';
  }

  function setAiTakebackVisible(visible) {
    if (!window.buttonTakeback) return;
    window.buttonTakeback.style.display = visible ? '' : 'none';
  }

  function setAiAnalysisVisible(visible) {
    if (!aiAnalysisPanelEl) return;
    aiAnalysisPanelEl.classList.toggle('hidden', !visible);
  }

  function setAiAnalysisStatus(text) {
    if (aiAnalysisStatusEl) aiAnalysisStatusEl.textContent = text || '';
  }

  function setAiAnalysisButtonVisible(visible) {
    if (!aiAnalysisOpenBtn) return;
    aiAnalysisOpenBtn.style.display = visible ? '' : 'none';
  }

  function setAiResignVisible(visible) {
    if (!aiResignOfferBtn) return;
    aiResignOfferBtn.style.display = visible ? '' : 'none';
  }

  function showAiResignConfirm() {
    if (!aiResignConfirmOverlayEl) return;
    aiResignConfirmOverlayEl.classList.remove('hidden');
  }

  function hideAiResignConfirm() {
    if (!aiResignConfirmOverlayEl) return;
    aiResignConfirmOverlayEl.classList.add('hidden');
  }

  function setAiGameStatus(title, subtitle) {
    if (!aiGameStatusEl) return;
    if (subtitle) {
      aiGameStatusEl.innerHTML = `<span class="status-main">${title}</span><span class="status-sub">${subtitle}</span>`;
      return;
    }
    aiGameStatusEl.textContent = title || '';
  }

  function applyAiFinishedState() {
    if (window.cg) {
      if (typeof window.cg.setAutoShapes === 'function') {
        window.cg.setAutoShapes([]);
      }
      window.cg.set({
        movable: {
          color: undefined,
          dests: new Map(),
        },
        viewOnly: true,
      });
    }
    if (window.state) window.state.viewOnly = true;
    setAiTakebackVisible(false);
    setAiResignVisible(false);
    setAiRematchVisible(true);
    setAiAnalysisButtonVisible(true);
    if (typeof window.updateStoryButtonStates === 'function') {
      window.updateStoryButtonStates();
    }
  }

  function applyAiResign() {
    if (aiGameFinished) return;
    aiGameFinished = true;
    hideAiResignConfirm();
    setAiGameStatus('You Lose', '(You resigned)');
    aiAnalysisReasonLabel = 'resign';
    aiAnalysisLoaded = false;
    aiAnalysisLoading = false;
    reportAiStats('resign', window.playerColor === 'white' ? 'black' : 'white');
    applyAiFinishedState();
  }

  function parseUciMove(uci) {
    if (typeof uci !== 'string') return null;
    const match = uci.trim().match(/^([a-h][1-8])([a-h][1-8])([qrbn])?$/i);
    if (!match) return null;
    return {
      orig: match[1].toLowerCase(),
      dest: match[2].toLowerCase(),
    };
  }

  function syncAiAnalysisSuggestionArrow() {
    if (!window.cg || typeof window.cg.setAutoShapes !== 'function') return;
    if (
      aiAnalysisSelectedPly === null ||
      aiAnalysisSelectedPly !== window.currentRenderedStateIndex ||
      (!aiAnalysisBestMoveUci && !aiAnalysisPlayedMoveUci)
    ) {
      window.cg.setAutoShapes([]);
      return;
    }
    const shapes = [];
    const playedMove = parseUciMove(aiAnalysisPlayedMoveUci);
    const bestMove = parseUciMove(aiAnalysisBestMoveUci);
    if (playedMove) {
      shapes.push({ orig: playedMove.orig, dest: playedMove.dest, brush: 'red' });
    }
    if (bestMove) {
      shapes.push({ orig: bestMove.orig, dest: bestMove.dest, brush: 'green' });
    }
    if (!shapes.length) {
      window.cg.setAutoShapes([]);
      return;
    }
    window.cg.setAutoShapes(shapes);
  }

  function resetAiAnalysisPanel() {
    aiAnalysisToken += 1;
    aiAnalysisLoaded = false;
    aiAnalysisLoading = false;
    aiAnalysisReasonLabel = 'game over';
    aiAnalysisSelectedPly = null;
    aiAnalysisBestMoveUci = '';
    aiAnalysisPlayedMoveUci = '';
    setAiAnalysisVisible(false);
    setAiAnalysisButtonVisible(false);
    setAiAnalysisStatus('');
    if (aiAnalysisSummaryEl) aiAnalysisSummaryEl.textContent = '';
    if (aiAnalysisListEl) aiAnalysisListEl.innerHTML = '';
    syncAiAnalysisSuggestionArrow();
  }

  function getAiMoveHistory() {
    if (!window.chess || typeof window.chess.history !== 'function') return [];
    try {
      return window.chess.history();
    } catch {
      return [];
    }
  }

  function renderAiAnalysisResult(result) {
    if (!aiAnalysisPanelEl) return;
    const issues = Array.isArray(result.issues) ? result.issues : [];
    const inaccuracies = Number(result.inaccuracies) || 0;
    const mistakes = Number(result.mistakes) || 0;
    const blunders = Number(result.blunders) || 0;
    const total = Number(result.analyzedPlies) || 0;

    function getAnalysisAttributionHtml() {
      return `<div class="analysis-attribution">Analysis powered by <a href="https://github.com/nmrugg/stockfish.js/" target="_blank" rel="noopener noreferrer">Stockfish.js</a> open-source software licensed under <a href="https://www.gnu.org/licenses/gpl-3.0.en.html" target="_blank" rel="noopener noreferrer">GPLv3</a>.</div>`;
    }

    if (aiAnalysisSummaryEl) {
      aiAnalysisSummaryEl.textContent = `${total} plies analyzed • ${inaccuracies} inaccuracies • ${mistakes} mistakes • ${blunders} blunders`;
    }
    if (aiAnalysisListEl) {
      if (!issues.length) {
        aiAnalysisListEl.innerHTML = `<div class="analysis-item"><span class="analysis-item-meta">No major errors found.</span></div>${getAnalysisAttributionHtml()}`;
      } else {
        aiAnalysisListEl.innerHTML = issues
          .map(
            (issue) =>
              `<div class="analysis-item quality-${issue.quality}">
                <button class="analysis-move-btn" type="button" data-ply="${issue.ply}" data-best-move="${issue.bestMoveUci || ''}" data-played-move="${issue.playedMoveUci || ''}">
                  <span class="analysis-item-meta">${issue.moveLabel} ${issue.playedSan}</span>
                </button>
                <span class="analysis-item-detail">${issue.quality} • best ${issue.bestSan}</span>
              </div>`
          )
          .join('') + getAnalysisAttributionHtml();
      }
    }
  }

  async function runAiPostGameAnalysis(reasonLabel) {
    if (!aiAnalysisPanelEl || !window.CMGPostGameAnalysis) return;
    const moveHistory = getAiMoveHistory();
    if (!moveHistory.length) {
      resetAiAnalysisPanel();
      return;
    }
    const runToken = ++aiAnalysisToken;
    aiAnalysisLoading = true;
    setAiAnalysisVisible(true);
    setAiAnalysisStatus(`Analyzing game (${reasonLabel})...`);
    if (aiAnalysisSummaryEl) aiAnalysisSummaryEl.textContent = '';
    if (aiAnalysisListEl) aiAnalysisListEl.innerHTML = '';
    try {
      const result = await window.CMGPostGameAnalysis.analyzeGame(moveHistory, {
        depth: 10,
        maxPlies: 100,
      });
      if (runToken !== aiAnalysisToken) return;
      aiAnalysisLoading = false;
      aiAnalysisLoaded = true;
      setAiAnalysisStatus('Analysis ready');
      renderAiAnalysisResult(result);
    } catch (error) {
      if (runToken !== aiAnalysisToken) return;
      aiAnalysisLoading = false;
      aiAnalysisLoaded = false;
      setAiAnalysisStatus('Analysis unavailable');
      if (aiAnalysisSummaryEl) aiAnalysisSummaryEl.textContent = '';
      if (aiAnalysisListEl) aiAnalysisListEl.innerHTML = '';
      if (window.console && typeof window.console.warn === 'function') {
        window.console.warn('[analysis] AI post-game analysis failed', error);
      }
    }
  }

  function reportAiStats(reason, winnerColor) {
    if (aiStatsSent) return;
    aiStatsSent = true;
    const payload = {
      reason,
      winnerColor: winnerColor || null,
      movesCount: getAiMoveCount(),
      durationMs: Math.max(0, Date.now() - aiGameStartedAt),
      level: Number.isFinite(window.AI_LEVEL) ? window.AI_LEVEL : null,
    };
    const body = JSON.stringify(payload);
    try {
      if (navigator.sendBeacon) {
        const blob = new Blob([body], { type: 'application/json' });
        navigator.sendBeacon(window.ChessRuntime.apiUrl('/api/ai_stats'), blob);
        return;
      }
    } catch (_) {}
    fetch(window.ChessRuntime.apiUrl('/api/ai_stats'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: true,
    }).catch(() => {});
  }

  function createReadyApi() {
    return {
      delay: 1000,
      getState: function () {
        return window.state;
      },
      ResetGame: function () {
        if (typeof window.ResetGame === 'function') window.ResetGame();
      },
      resetCounters: function () {
        MOVES_NUM = 1;
        RND_COUNT = 1;
      },
    };
  }

  function createDoGameReset(api) {
    return function doGameReset() {
      aiGameStartedAt = Date.now();
      aiStatsSent = false;
      aiGameFinished = false;
      resetAiAnalysisPanel();
      setAiRematchVisible(false);
      setAiResignVisible(true);
      hideAiResignConfirm();
      setAiGameStatus('Your move');
      window['-sotredStates-'] = [];
      window.actualStoredState = null;
      window.currentRenderedStateIndex = 0;
      window.previouslyStoredSan = null;

      if (window.chess && typeof window.chess.reset === 'function') {
        window.chess.reset();
      }

    if (window.cg && window.chess) {
      if (typeof window.cg.setAutoShapes === 'function') {
        window.cg.setAutoShapes([]);
      }
      window.cg.set({
        fen: window.chess.fen(),
        turnColor: toColor(window.chess),
          check: false,
          lastMove: false,
          movable: {
            color: window.playerColor,
            dests: toDests(window.chess),
          },
          viewOnly: false,
        });
      }

      if (api && typeof api.resetCounters === 'function') api.resetCounters();
      if (api && typeof api.ResetGame === 'function') api.ResetGame();

      if (typeof window.storeActualState === 'function') {
        window.storeActualState();
      }
      if (typeof window.renderStoryStatesList === 'function') {
        window.renderStoryStatesList();
      }
      if (typeof window.updateStoryButtonStates === 'function') {
        window.updateStoryButtonStates();
      }

      const currentState =
        api && typeof api.getState === 'function' ? api.getState() : api && api.state ? api.state : window.state;
      if (window.playerColor === 'black' && typeof window._proceedAIMove === 'function') {
        setTimeout(window._proceedAIMove, (api && api.delay) || 1000);
      }
      if (currentState && window.playerColor !== currentState.orientation && typeof window.toggleOrientation$1 === 'function') {
        window.toggleOrientation$1();
      }
    };
  }

  function checkGameReadyForStart() {
    if (!isGameAlreadySetup || isGameBootstrapped || typeof window.Chessground !== 'function' || typeof window.Chess !== 'function') return;
    const boardRoot = document.getElementById('play-vs-ai');
    if (!boardRoot) return;
    isGameBootstrapped = true;
    window.chess = new window.Chess();
    window.cg = window.Chessground(boardRoot, {
      check: false,
      movable: {
        color: window.playerColor,
        free: false,
        dests: toDests(window.chess),
      },
    });
    window.cg.set({
      movable: {
        events: {
          after: typeof window.aiPlay === 'function' ? window.aiPlay() : undefined,
        },
      },
    });
    ensureOverlayCanvas();
    resetAiAnalysisPanel();

    const isAiRail = document.body && document.body.dataset && document.body.dataset.mode === 'ai-rail';
    if (!isAiRail) {
      const lichessGround = document.getElementsByClassName('lichess_ground')[0];
      if (lichessGround) {
        lichessGround.style.display = 'block';
        const blueMerida = document.getElementsByClassName('blue merida')[0];
        if (blueMerida && blueMerida.parentNode) {
          blueMerida.parentNode.insertBefore(lichessGround, blueMerida.parentNode.firstChild);
        }
      }
    }

    if (typeof window.doGameReset === 'function') {
      window.doGameReset();
    }
  }

  window.setupGame = function setupGame(aiLevel, color) {
    setAILevel(aiLevel);
    setPlayerColor(color);
    isGameAlreadySetup = true;
    if (!window.__cgReadyApi) {
      window.__cgReadyApi = createReadyApi();
    }
    if (typeof window.doGameReset !== 'function') {
      window.doGameReset = createDoGameReset(window.__cgReadyApi);
    }
    checkGameReadyForStart();
  };

  window.__cgOnReady = function onChessgroundReady(api) {
    window.__cgReadyApi = api;
    window.__cgLoaded = true;
    window.doGameReset = createDoGameReset(api);
    checkGameReadyForStart();
  };

  if (!window.__cgReadyApi) {
    window.__cgReadyApi = createReadyApi();
  }
  window.__cgLoaded = true;
  window.doGameReset = createDoGameReset(window.__cgReadyApi);

  window.__cgOnUpdateBounds = function onUpdateBounds(bounds) {
    resizeOverlayCanvas(bounds);
  };

  function cloneMap(map) {
    let newMap = new Map();
    for (let [key, value] of map) {
      newMap.set(key, JSON.parse(JSON.stringify(value)));
    }
    return newMap;
  }

  function setEnabled(button, glowed) {
    if (!button) return;
    if (button.classList.contains('rail-action-btn')) {
      button.classList.remove('disabled', 'button', 'glowed');
      button.style.pointerEvents = '';
      return;
    }
    if (button.classList.contains('disabled')) {
      button.classList.remove('button', 'disabled');
    }
    if (glowed) {
      button.classList.add('button', 'glowed');
    } else {
      button.classList.add('button');
    }
    button.style.pointerEvents = '';
  }

  function setDisabled(button, glowed) {
    if (!button) return;
    if (button.classList.contains('rail-action-btn')) {
      button.classList.add('disabled');
      button.classList.remove('button', 'glowed');
      button.style.pointerEvents = 'none';
      return;
    }
    if (glowed) {
      if (button.classList.contains('glowed')) {
        button.classList.remove('button', 'glowed');
      }
    } else {
      if (button.classList.contains('button')) {
        button.classList.remove('button');
      }
    }
    button.classList.add('button', 'disabled');
    button.style.pointerEvents = 'none';
  }

  window['-sotredStates-'] = [];
  window.actualStoredState = null;
  window.currentRenderedStateIndex = 0;
  window.previouslyStoredSan = null;

  window.cloneCurrentState = function cloneCurrentState() {
    const state = window['-state-'];
    if (!state) return null;

    const storedState = {
      check: typeof state.check === 'undefined' ? false : state.check,
      lastMove: state.lastMove ? state.lastMove.slice() : state.lastMove,
      movable: {
        color: state.movable.color,
        dests: state.movable.dests ? cloneMap(state.movable.dests) : state.movable.dests,
      },
      orientation: state.orientation,
      pieceKey: state.pieceKey,
      pieces: cloneMap(state.pieces),
      premovable: JSON.parse(JSON.stringify(state.premovable)),
      turnColor: state.turnColor,
      viewOnly: state.viewOnly,
    };

    for (let value of storedState.pieces.values()) {
      if (value.roleBeforePromotion) {
        value.role = value.roleBeforePromotion;
        delete value.roleBeforePromotion;
      }
    }
    for (let value of state.pieces.values()) {
      if (value.roleBeforePromotion) {
        delete value.roleBeforePromotion;
      }
    }
    return storedState;
  };

  window.storeCurrentState = function storeCurrentState() {
    const state = window.cloneCurrentState();
    if (!state) return;
    window['-sotredStates-'].push(state);
    window.currentRenderedStateIndex = window['-sotredStates-'].length;
    if (typeof window.doAutoScroll === 'function') {
      window.doAutoScroll(window['-sotredStates-'].length + 1);
    }
  };

  window.storeActualState = function storeActualState() {
    window.actualStoredState = window.cloneCurrentState();
  };

  window.renderStoryState = function renderStoryState(_state, isActual) {
    if (!_state || !window.state) return;
    const showActual = isActual === true;
    const state = window.state;
    state.check = typeof _state.check === 'undefined' ? false : _state.check;
    state.lastMove = _state.lastMove;
    state.movable.color = _state.movable.color;
    state.movable.dests = _state.movable.dests;
    state.orientation = _state.orientation;
    state.pieceKey = _state.pieceKey;
    state.pieces = _state.pieces;
    state.premovable = _state.premovable;
    state.turnColor = _state.turnColor;
    state.selectable = { enabled: showActual };
    state.viewOnly = !showActual;

    if (typeof window.redrawAll === 'function') {
      window.redrawAll();
    }
    syncAiAnalysisSuggestionArrow();
    window.renderStoryStatesList();
    window.updateStoryButtonStates();
  };

  window.revertActualState = function revertActualState() {
    window.currentRenderedStateIndex = window['-sotredStates-'].length;
    if (window.actualStoredState) {
      window.renderStoryState(window.actualStoredState, true);
    }
    syncAiAnalysisSuggestionArrow();
  };

  window.undoLastStoredState = function undoLastStoredState() {
    if (window['-sotredStates-'].length === 0) return;
    if (window.currentRenderedStateIndex !== window['-sotredStates-'].length) return;
    const lastState = window['-sotredStates-'].pop();
    window.currentRenderedStateIndex = window['-sotredStates-'].length;
    if (!window.state || !lastState) return;

    const state = window.state;
    state.check = typeof lastState.check === 'undefined' ? false : lastState.check;
    state.lastMove = lastState.lastMove;
    state.movable.color = lastState.movable.color;
    state.movable.dests = lastState.movable.dests;
    state.orientation = lastState.orientation;
    state.pieceKey = lastState.pieceKey;
    state.pieces = lastState.pieces;
    state.premovable = lastState.premovable;
    state.turnColor = lastState.turnColor;
    state.selectable = { enabled: true };
    delete state.selected;
    state.viewOnly = lastState.viewOnly;

    if (typeof window.undo === 'function') {
      window.undo();
    }
    if (typeof window.UnmakeLastMove === 'function') {
      window.UnmakeLastMove();
    }
    if (typeof window.redrawAll === 'function') {
      window.redrawAll();
    }

    window.storeActualState();
    if (window.actualStoredState) {
      window.actualStoredState.san = lastState.san;
      window.previouslyStoredSan = window.actualStoredState.san;
    }

    window.renderStoryStatesList();
    window.updateStoryButtonStates();

    if (window.__cgReadyApi && typeof window.__cgReadyApi.resetCounters === 'function') {
      window.__cgReadyApi.resetCounters();
    }
    syncAiAnalysisSuggestionArrow();
  };

  window.renderCurrentStoryState = function renderCurrentStoryState() {
    const state = window['-sotredStates-'][window.currentRenderedStateIndex];
    window.renderStoryState(state);
  };

  window.firstStoryState = function firstStoryState() {
    if (window['-sotredStates-'].length === 0) return;
    window.currentRenderedStateIndex = 0;
    window.renderCurrentStoryState();
  };

  window.prevStoryState = function prevStoryState() {
    if (window['-sotredStates-'].length === 0) return;
    if (window.currentRenderedStateIndex <= 0) return;
    window.currentRenderedStateIndex -= 1;
    window.renderCurrentStoryState();
  };

  window.nextStoryState = function nextStoryState() {
    if (window['-sotredStates-'].length === 0) return;
    if (window.currentRenderedStateIndex >= window['-sotredStates-'].length) return;
    window.currentRenderedStateIndex += 1;
    if (window.currentRenderedStateIndex === window['-sotredStates-'].length) {
      window.revertActualState();
    } else {
      window.renderCurrentStoryState();
    }
  };

  window.showStoryStateByIndex = function showStoryStateByIndex(index) {
    if (index === window['-sotredStates-'].length) {
      window.revertActualState();
      return;
    }
    window.currentRenderedStateIndex = index;
    window.renderCurrentStoryState();
  };

  window.generateMoveInnerHTML = function generateMoveInnerHTML(index, san) {
    return `
      <move ${index === window.currentRenderedStateIndex ? 'class="active"' : ''} onclick="(function(){
        window.showStoryStateByIndex(${index});
      })();">
        ${san}
      </move>
    `;
  };

  // Captured pieces follow the board on screen (chessground's piece map), including while
  // stepping through earlier moves.
  window.updateCapturedPieces = function updateCapturedPieces() {
    if (!window.CapturedPieces) return;
    window.CapturedPieces.renderFromPieces(window.state && window.state.pieces, window.playerColor);
  };

  window.renderStoryStatesList = function renderStoryStatesList() {
    window.updateCapturedPieces();
    const movesDiv = document.getElementsByClassName('moves')[0];
    if (!movesDiv) return;
    const sotredStates = window['-sotredStates-'].slice();
    sotredStates.push(window.actualStoredState);
    let innerHTML = '';
    for (let i = 1; i < sotredStates.length; i += 1) {
      let index = Math.floor(i / 2) + 1;
      if (i % 2 === 1) {
        innerHTML += `
          <turn>
            <index>${index}</index>
            ${window.generateMoveInnerHTML(i, sotredStates[i].san)}
        `;
      } else {
        innerHTML += `
            ${window.generateMoveInnerHTML(i, sotredStates[i].san)}
          </turn>
        `;
      }
    }
    if (sotredStates.length > 0 && sotredStates.length % 2 === 0) {
      innerHTML += `
            <move></move>
          </turn>
      `;
    }
    movesDiv.innerHTML = innerHTML;
  };

  window.storeSan = function storeSan(san) {
    if (window.previouslyStoredSan && window['-sotredStates-'].length > 0) {
      window['-sotredStates-'][window['-sotredStates-'].length - 1].san = window.previouslyStoredSan;
    }
    if (window.actualStoredState) {
      window.actualStoredState.san = san;
    }
    window.previouslyStoredSan = san;
    window.renderStoryStatesList();
    window.updateStoryButtonStates();
  };

  window.updateStoryButtonStates = function updateStoryButtonStates() {
    setEnabled(window.buttonFirstStoryState);
    setEnabled(window.buttonPrevStoryState);
    setEnabled(window.buttonNextStoryState);
    setEnabled(window.buttonActualStoryState, true);

    if (window.currentRenderedStateIndex <= 0) {
      setDisabled(window.buttonFirstStoryState);
      setDisabled(window.buttonPrevStoryState);
    }
    if (window.currentRenderedStateIndex >= window['-sotredStates-'].length) {
      setDisabled(window.buttonNextStoryState);
      setDisabled(window.buttonActualStoryState, true);
    }

    var butonRematch = document.getElementById('buton-rematch');
    const takebackEligible =
      !aiGameFinished &&
      window.currentRenderedStateIndex === window['-sotredStates-'].length &&
      window['-sotredStates-'].length >= 2;
    if (takebackEligible) {
      setAiTakebackVisible(true);
      setEnabled(window.buttonTakeback);
      if (butonRematch) setEnabled(butonRematch);
    } else {
      setAiTakebackVisible(false);
      setDisabled(window.buttonTakeback);
      if (butonRematch) setDisabled(butonRematch);
    }

    const canResign =
      !aiGameFinished && window.currentRenderedStateIndex === window['-sotredStates-'].length;
    setAiResignVisible(canResign);
  };

  const GRID_SIZE = 8;
  const FIRST_MOVE = false;
  const AI_DELAY = 1000;
  const BOARD_SQUARES = [];
  for (const file of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']) {
    for (let rank = 1; rank <= 8; rank += 1) {
      BOARD_SQUARES.push(`${file}${rank}`);
    }
  }

  function toDests(chessInstance) {
    const dests = new Map();
    BOARD_SQUARES.forEach((s) => {
      const moves = chessInstance.moves({ square: s, verbose: true });
      if (moves.length) dests.set(s, moves.map((m) => m.to));
    });
    return dests;
  }

  function toColor(chessInstance) {
    return chessInstance.turn() === 'w' ? 'white' : 'black';
  }

  function getLegalMoves(chessInstance) {
    if (!chessInstance || typeof chessInstance.moves !== 'function') return [];
    return chessInstance.moves({ verbose: true });
  }

  function isCurrentSideInCheck(chessInstance) {
    if (!chessInstance) return !!window.g_inCheck;
    if (typeof chessInstance.inCheck === 'function') return chessInstance.inCheck();
    if (typeof chessInstance.isCheck === 'function') return chessInstance.isCheck();
    if (typeof chessInstance.in_check === 'function') return chessInstance.in_check();
    return !!window.g_inCheck;
  }

  function getCheckedColor(chessInstance) {
    if (!isCurrentSideInCheck(chessInstance)) return undefined;
    return chessInstance.turn() === 'w' ? 'white' : 'black';
  }

  function parsePosFromNumNumToCharNum(xPos, yPos) {
    var chars = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    return window['-state-'].orientation === 'black'
      ? chars[chars.length - 1 - xPos] + (yPos + 1)
      : chars[xPos] + (GRID_SIZE - yPos);
  }

  function parsePosFromCharNumToNumNum(charNumPos) {
    var char = charNumPos[0];
    var num = parseInt(charNumPos[1], 10);
    var chars = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    return window['-state-'].orientation === 'black'
      ? {
          x: 7 - (chars.length - 1 - chars.indexOf(char)),
          y: 7 - (num - 1),
        }
      : {
          x: chars.indexOf(char),
          y: GRID_SIZE - num,
        };
  }

  function chooseMove(moves) {
    if (!moves || !moves.length) return null;
    return FIRST_MOVE ? moves[0] : moves[Math.floor(Math.random() * moves.length)];
  }

  function aiRandomizeHelper(actual, low, aim, high) {
    if (actual > high) return false;
    if (actual < low) return true;
    return Math.random() < aim;
  }

  function redrawBoardForNewPromotiedPiece(dest, promotionPiece) {
    if (!window.state || !window.state.pieces) return;
    let piece = window.state.pieces.get(dest);
    if (!piece) return;
    if (window.playerColor !== window.state.turnColor) {
      piece.roleBeforePromotion = piece.role;
    }
    piece.role = {
      q: 'queen',
      r: 'rook',
      b: 'bishop',
      n: 'knight',
    }[promotionPiece];
    if (typeof window.redrawAll === 'function') {
      window.redrawAll();
    }
  }

  window._proceedPlayerMove = function proceedPlayerMove(orig, dest, promotionPiece) {
    const chess = window.chess;
    const cg = window.cg;
    if (!chess || !cg) return;

    if (promotionPiece) {
      redrawBoardForNewPromotiedPiece(dest, promotionPiece);
    }

    let selectedMove;
    let candidateMoves = chess.moves({ verbose: true }).filter((m) => m.from === orig && m.to === dest);
    if (promotionPiece) {
      selectedMove = candidateMoves.find((m) => m.promotion === promotionPiece);
    } else {
      selectedMove = candidateMoves[0];
    }
    if (!selectedMove) {
      selectedMove = FIRST_MOVE
        ? candidateMoves[0]
        : candidateMoves[Math.floor(Math.random() * candidateMoves.length)];
    }
    if (!selectedMove) return;

    chess.move(selectedMove.san);
    cg.set({ check: getCheckedColor(chess) });
    window.storeActualState();

    if (window.state) window.state.viewOnly = true;
    setDisabled(window.buttonFlip, false);
    window.storeSan(selectedMove.san);

    MOVES_NUM += 1;
    const fromAsNumNum = parsePosFromCharNumToNumNum(orig);
    const toAsNumNum = parsePosFromCharNumToNumNum(dest);
    let moves = window.GenerateValidMoves();
    let move = null;
    for (let i = 0; i < moves.length; i += 1) {
      if (
        (moves[i] & 0xff) === window.MakeSquare(fromAsNumNum.y, fromAsNumNum.x) &&
        ((moves[i] >> 8) & 0xff) === window.MakeSquare(toAsNumNum.y, toAsNumNum.x)
      ) {
        move = moves[i];
      }
    }
    const garboMoveApplied = move && typeof window.MakeMove === 'function'
      ? window.MakeMove(move, promotionPiece)
      : false;
    if (!garboMoveApplied && typeof window.InitializeFromFen === 'function') {
      if (window.console && typeof window.console.warn === 'function') {
        window.console.warn('[ai] player move did not sync to Garbo move; syncing from chess.js FEN', selectedMove.san);
      }
      window.InitializeFromFen(chess.fen());
    }
  };

  window._proceedAIMove = function proceedAIMove() {
    const chess = window.chess;
    const cg = window.cg;
    if (!chess || !cg) return;
    const t0 = Date.now();
    const animDurationRequresWaiting = 250;
    const minTimeout = Math.max(AI_DELAY - animDurationRequresWaiting, 0);

    let parsedAiLevel = window.AI_LEVEL;
    let aiLevel = Number.isNaN(parsedAiLevel) ? 1 : parsedAiLevel;
    let maxPly = 1;
    let randYN = 'n';
    let timeout = 40;

    if (aiLevel === 1) {
      randYN = aiRandomizeHelper(RND_COUNT / MOVES_NUM, 0.5, 0.6, 0.7) ? 'y' : 'n';
      maxPly = 1;
      timeout = minTimeout;
    } else if (aiLevel === 2) {
      randYN = aiRandomizeHelper(RND_COUNT / MOVES_NUM, 0.3, 0.45, 0.6) ? 'y' : 'n';
      maxPly = 1;
      timeout = minTimeout;
    } else if (aiLevel === 3) {
      randYN = aiRandomizeHelper(RND_COUNT / MOVES_NUM, 0.2, 0.3, 0.4) ? 'y' : 'n';
      maxPly = 1;
      timeout = minTimeout;
    } else if (aiLevel === 4) {
      maxPly = 1;
      timeout = minTimeout;
    } else if (aiLevel === 5) {
      maxPly = 3;
      timeout = minTimeout;
    } else if (aiLevel === 6) {
      maxPly = 10;
      timeout = minTimeout + 250;
    } else if (aiLevel === 7) {
      maxPly = 20;
      timeout = minTimeout + 500;
    } else if (aiLevel === 8) {
      maxPly = 50;
      timeout = minTimeout + 500;
    } else {
      maxPly = 99;
      timeout = minTimeout + 1000;
    }

    const onSearchCompleted = (bestMove) => {
      const t1 = Date.now();
      let remainingDelay = AI_DELAY - (t1 - t0);
      if (remainingDelay < 0) remainingDelay = 0;

      function applyAiChessMove(move, promotionPieceAI, syncGarboFromFen) {
        if (!move) return false;

        chess.move(move.san);
        cg.move(move.from, move.to);
        cg.set({
          turnColor: toColor(chess),
          check: getCheckedColor(chess),
          movable: {
            color: toColor(chess),
            dests: toDests(chess),
          },
        });
        cg.playPremove();

        if (promotionPieceAI || move.promotion) redrawBoardForNewPromotiedPiece(move.to, promotionPieceAI || move.promotion);

        if (syncGarboFromFen && typeof window.InitializeFromFen === 'function') {
          window.InitializeFromFen(chess.fen());
        }

        window.storeActualState();
        window.storeSan(move.san);

        if (window.state) window.state.viewOnly = false;
        setEnabled(window.buttonFlip, false);
        if (typeof window.redrawAll === 'function') {
          window.redrawAll();
        }

        setTimeout(() => {
          if (getLegalMoves(chess).length === 0) {
            window.showWinnerMessage(false);
          }
        }, 500);
        return true;
      }

      function useFallbackAiMove(reason) {
        const legalMoves = getLegalMoves(chess);
        if (!legalMoves.length) {
          setTimeout(() => window.showWinnerMessage(true), 100);
          return true;
        }

        const fallbackMove = chooseMove(legalMoves);
        if (window.console && typeof window.console.warn === 'function') {
          window.console.warn('[ai] using legal fallback move after search issue', {
            reason: reason || 'unknown',
            move: fallbackMove && fallbackMove.san,
          });
        }
        setTimeout(() => {
          applyAiChessMove(fallbackMove, fallbackMove && fallbackMove.promotion, true);
        }, remainingDelay);
        return true;
      }

      if (bestMove == null || bestMove === 0) {
        useFallbackAiMove('no engine move');
        return;
      }

      let aiFromX = (bestMove & 0xf) - 4;
      let aiFromY = ((bestMove >> 4) & 0xf) - 2;
      let aiToX = ((bestMove >> 8) & 0xf) - 4;
      let aiToY = ((bestMove >> 12) & 0xf) - 2;
      if (window['-state-'].orientation === 'black') {
        aiFromY = 7 - aiFromY;
        aiToY = 7 - aiToY;
        aiFromX = 7 - aiFromX;
        aiToX = 7 - aiToX;
      }

      const flags = bestMove & 0xff0000;
      let promotionPieceAI;
      const moveflagPromotion = 0x10 << 16;
      const moveflagPromoteKnight = 0x20 << 16;
      const moveflagPromoteQueen = 0x40 << 16;
      const moveflagPromoteBishop = 0x80 << 16;
      if (flags & moveflagPromotion) {
        if (flags & moveflagPromoteKnight) promotionPieceAI = 'n';
        else if (flags & moveflagPromoteQueen) promotionPieceAI = 'q';
        else if (flags & moveflagPromoteBishop) promotionPieceAI = 'b';
        else promotionPieceAI = 'r';
      }

      setTimeout(() => {
        const posFrom = parsePosFromNumNumToCharNum(aiFromX, aiFromY);
        const posTo = parsePosFromNumNumToCharNum(aiToX, aiToY);

        let moves = chess.moves({ verbose: true }).filter((m) => m.from === posFrom && m.to === posTo);
        let move = promotionPieceAI ? moves.find((m) => m.promotion === promotionPieceAI) : moves[0];
        if (!move) {
          move = chooseMove(moves);
        }
        if (!move) {
          useFallbackAiMove('engine move did not map to chess.js move');
          return;
        }

        const garboMoveApplied = typeof window.MakeMove === 'function' ? window.MakeMove(bestMove) : false;
        if (!garboMoveApplied && window.console && typeof window.console.warn === 'function') {
          window.console.warn('[ai] engine move rejected; syncing Garbo from chess.js FEN', move.san);
        }
        applyAiChessMove(move, promotionPieceAI, !garboMoveApplied);
      }, remainingDelay);
    };

    if (randYN === 'y') RND_COUNT += 1;
    setTimeout(() => {
      if (getLegalMoves(chess).length === 0) {
        setTimeout(() => window.showWinnerMessage(true), 100);
      } else {
        window.SetupRnd(randYN, timeout);
        window.Search(onSearchCompleted, maxPly, null);
      }
    }, animDurationRequresWaiting);
  };

  window.aiPlay = function aiPlay() {
    return (orig, dest) => {
      let promotionPiece;
      const proceed = () => {
        window._proceedPlayerMove(orig, dest, promotionPiece);
        window._proceedAIMove();
      };

      const availableMoves = window.chess.moves({ verbose: true });
      const availablePromoMoves = availableMoves.filter(
        (m) => m.from === orig && m.to === dest && m.promotion !== undefined
      );
      if (availablePromoMoves.length > 0) {
        window.showPawnPromotionUI((selectedPiece) => {
          promotionPiece = selectedPiece;
          proceed();
        });
      } else {
        proceed();
      }
    };
  };

  let pawnPromotionUICanvas = null;
  let onPromoPieceSelectedCallback = null;
  let promoChoiceRects = [];
  let overlayMode = '';

  function getBoardOverlayContainer() {
    return document.querySelector('#play-vs-ai cg-container');
  }

  function drawPromotionOverlay() {
    if (!pawnPromotionUICanvas) return;
    const canvas = pawnPromotionUICanvas;
    const ctx = canvas.getContext('2d');
    const width = canvas.width;
    const height = canvas.height;
    const prefix = window.playerColor === 'white' ? 'w' : 'b';

    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = prefix === 'b' ? 'rgba(255,255,255,0.75)' : 'rgba(0,0,0,0.75)';
    ctx.fillRect(0, 0, width, height);

    const cellW = width * 0.28;
    const cellH = height * 0.28;
    const leftX = width * 0.14;
    const rightX = width * 0.56;
    const topY = height * 0.14;
    const bottomY = height * 0.50;

    promoChoiceRects = [
      { piece: 'q', x: leftX, y: topY, w: cellW, h: cellH, img: `${prefix}Q` },
      { piece: 'r', x: rightX, y: topY, w: cellW, h: cellH, img: `${prefix}R` },
      { piece: 'b', x: leftX, y: bottomY, w: cellW, h: cellH, img: `${prefix}B` },
      { piece: 'n', x: rightX, y: bottomY, w: cellW, h: cellH, img: `${prefix}N` },
    ];

    promoChoiceRects.forEach((choice) => {
      const image = new Image();
      image.onload = function () {
        ctx.drawImage(image, choice.x, choice.y, choice.w, choice.h);
      };
      image.src = `assets/images/pieces/merida/${choice.img}.svg`;
    });
  }

  function resizeOverlayCanvas(bounds) {
    if (!pawnPromotionUICanvas) return;
    const container = getBoardOverlayContainer();
    if (!container) return;
    const rect = bounds
      ? { width: bounds.width, height: bounds.height }
      : container.getBoundingClientRect();
    const width = Math.max(1, Math.floor(rect.width || 0));
    const height = Math.max(1, Math.floor(rect.height || 0));
    if (pawnPromotionUICanvas.width !== width) pawnPromotionUICanvas.width = width;
    if (pawnPromotionUICanvas.height !== height) pawnPromotionUICanvas.height = height;
    if (overlayMode === 'promotion') {
      drawPromotionOverlay();
    }
  }

  function ensureOverlayCanvas() {
    const container = getBoardOverlayContainer();
    if (!container) return null;
    if (pawnPromotionUICanvas && pawnPromotionUICanvas.parentElement !== container) {
      pawnPromotionUICanvas.parentElement.removeChild(pawnPromotionUICanvas);
      pawnPromotionUICanvas = null;
    }
    if (!pawnPromotionUICanvas) {
      pawnPromotionUICanvas = document.createElement('canvas');
      pawnPromotionUICanvas.id = 'pawnPromotionUI';
      pawnPromotionUICanvas.style.position = 'absolute';
      pawnPromotionUICanvas.style.inset = '0';
      pawnPromotionUICanvas.style.width = '100%';
      pawnPromotionUICanvas.style.height = '100%';
      pawnPromotionUICanvas.style.zIndex = -1;
      pawnPromotionUICanvas.style.display = 'none';
      pawnPromotionUICanvas.addEventListener('click', function (event) {
        if (overlayMode !== 'promotion' || !onPromoPieceSelectedCallback) return;
        const x = event.offsetX;
        const y = event.offsetY;
        const hit = promoChoiceRects.find((choice) => x >= choice.x && x <= choice.x + choice.w && y >= choice.y && y <= choice.y + choice.h);
        if (!hit) return;
        const callback = onPromoPieceSelectedCallback;
        onPromoPieceSelectedCallback = null;
        window.hidePawnPromotionUI();
        callback(hit.piece);
      });
      container.appendChild(pawnPromotionUICanvas);
      window.ppuCanvas = pawnPromotionUICanvas;
    }
    resizeOverlayCanvas();
    return pawnPromotionUICanvas;
  }

  window.showPawnPromotionUI = function showPawnPromotionUI(onSelected) {
    const canvas = ensureOverlayCanvas();
    if (!canvas) return;
    overlayMode = 'promotion';
    drawPromotionOverlay();
    canvas.style.zIndex = 99;
    canvas.style.display = 'block';
    onPromoPieceSelectedCallback = onSelected;
  };

  window.hidePawnPromotionUI = function hidePawnPromotionUI() {
    if (!pawnPromotionUICanvas) return;
    overlayMode = '';
    pawnPromotionUICanvas.style.zIndex = -1;
    pawnPromotionUICanvas.style.display = 'none';
  };

  window.createElementByOutherHTML = function createElementByOutherHTML(str) {
    var elem = document.createElement('div');
    elem.innerHTML = str;
    return elem;
  };

  window.showCheckmateLabel = function showCheckmateLabel(whiteWins) {
    var inCheck = isCurrentSideInCheck(window.chess);
    var p = window.createElementByOutherHTML(
      '<p class="status ' + (inCheck ? (whiteWins ? 'white' : 'black') : 'draw') + '"></p>'
    );
    var r = document.getElementsByClassName('replay')[0];
    var bb = document.getElementsByClassName('board-buttons')[0];
    if (!r || !bb) return;
    r.insertBefore(p, bb);
  };

  window.hideCheckmateLabel = function hideCheckmateLabel() {
    var p = document.getElementsByClassName('status')[0];
    if (p && p.parentElement) p.parentElement.removeChild(p);
  };

  window.createRematchButton = function createRematchButton() {
    const e = window.createElementByOutherHTML(
      '<div class="follow_up"><a class="button" id="buton-rematch">Rematch</a><a class="button"></a></div>'
    );
    const cb = document.getElementsByClassName('control buttons')[0];
    if (!cb) return;
    cb.appendChild(e);

    let br = document.getElementById('buton-rematch');
    if (!br) return;
    br.addEventListener('click', function () {
      if (br.parentElement) br.parentElement.removeChild(br);

      if (typeof window.hideWinnerMessage === 'function') window.hideWinnerMessage();

      while (window['-sotredStates-'] && window['-sotredStates-'].length > 0) {
        if (typeof window.undoLastStoredState === 'function') {
          window.undoLastStoredState();
          window.undoLastStoredState();
        } else {
          break;
        }
      }
      if (typeof window.doGameReset === 'function') window.doGameReset();
    });
  };

  window.isWinnerMessageVisible = false;
  window.showWinnerMessage = function showWinnerMessage(youWin) {
    const canvas = ensureOverlayCanvas();
    if (!canvas) return;
    window.isWinnerMessageVisible = true;
    overlayMode = 'winner';
    canvas.style.zIndex = 99;
    canvas.style.display = 'block';

    let lines = youWin ? ['CHECKMATE', 'YOU WIN!'] : ['CHECKMATE'];
    let size = youWin ? 30 : 30;
    const inCheck = isCurrentSideInCheck(window.chess);

    if (!inCheck) {
      lines = ['STALEMATE'];
      size = 30;
    }

    if (inCheck) {
      setAiGameStatus(youWin ? 'Checkmate - You Win!' : 'Checkmate - You Lose');
    } else {
      setAiGameStatus('Draw', '(Stalemate)');
    }

    /* without animation
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.rect(0, 0, canvas.width, canvas.height);
    ctx.fill();

    ctx.font = size + 'px Verdana';
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const centerX = canvas.width / 2;
    const centerY = canvas.height / 2;
    ctx.fillText(message, centerX, centerY);
    ctx.strokeStyle = '#FFFFFF';
    ctx.strokeText(message, centerX, centerY);
    */
      

    const ctx = canvas.getContext('2d');

    let start = null;
    const duration = 500; // ms

    function easeOutBack(t) {
      const c1 = 1.70158;
      const c2 = c1 * 1.525;
      return 1 + c2 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
    }

    function easeOutCubic(t) {
      return 1 - Math.pow(1 - t, 3);
    }

    function animateText(timestamp) {
      if (!start) start = timestamp;
      const elapsed = timestamp - start;
      let t = Math.min(elapsed / duration, 1); // 0 → 1

      // apply easing
      const scale = 0.2 + (1 - 0.2) * easeOutBack(t);
      const alpha = easeOutCubic(t); // smoother fade

      ctx.clearRect(0, 0, canvas.width, canvas.height);

      // overlay stays constant
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.save();

      ctx.globalAlpha = alpha;

      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.scale(scale, scale);
      ctx.font = size + 'px Verdana';
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const lineHeight = size * 1.05;
      const startY = -((lines.length - 1) * lineHeight) / 2;
      ctx.strokeStyle = '#FFFFFF';
      for (let i = 0; i < lines.length; i += 1) {
        const y = startY + (i * lineHeight);
        ctx.fillText(lines[i], 0, y);
        ctx.strokeText(lines[i], 0, y);
      }

      ctx.restore();

      if (t < 1) {
        requestAnimationFrame(animateText);
      }
    }

    requestAnimationFrame(animateText);

   

    window.createRematchButton();
    aiGameFinished = true;
    if (window.buttonTakeback) {
      window.buttonTakeback.style.display = 'none';
    }
    setAiResignVisible(false);
    setAiRematchVisible(true);
    setAiAnalysisButtonVisible(true);
    if (inCheck) {
      const winner = youWin ? window.playerColor : window.playerColor === 'white' ? 'black' : 'white';
      reportAiStats('checkmate', winner);
      aiAnalysisReasonLabel = 'checkmate';
      aiAnalysisLoaded = false;
      aiAnalysisLoading = false;
    } else {
      reportAiStats('stalemate', null);
      aiAnalysisReasonLabel = 'stalemate';
      aiAnalysisLoaded = false;
      aiAnalysisLoading = false;
    }
  };

  window.hideWinnerMessage = function hideWinnerMessage() {
    if (!window.isWinnerMessageVisible) return;
    window.isWinnerMessageVisible = false;
    aiGameFinished = false;
    const canvas = ensureOverlayCanvas();
    if (!canvas) return;
    overlayMode = '';
    canvas.style.display = 'block';
    canvas.style.zIndex = -1;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    window.hideCheckmateLabel();
    var follow_up = document.getElementsByClassName('follow_up')[0];
    if (follow_up && follow_up.parentElement) follow_up.parentElement.removeChild(follow_up);
    if (window.buttonTakeback) {
      setAiTakebackVisible(true);
    }
    setAiResignVisible(true);
    setAiRematchVisible(false);
    if (typeof window.updateStoryButtonStates === 'function') {
      window.updateStoryButtonStates();
    }
  };

  window.addEventListener('beforeunload', function () {
    if (window.isWinnerMessageVisible) return;
    if (aiStatsSent) return;
    if (getAiMoveCount() <= 0) return;
    reportAiStats('abandon', null);
  });

  function removeAllTheUnneededUI() {
    var div_play_vs_ai = document.getElementById('play-vs-ai');
    var lichess_ground = document.getElementsByClassName('lichess_ground')[0];
    if (!div_play_vs_ai || !lichess_ground) return;
    div_play_vs_ai.appendChild(lichess_ground);
    lichess_ground.style.display = 'none';

    var div_moves = document.getElementsByClassName('moves')[0];
    if (div_moves) div_moves.style.height = '195px';

    const elementClassesToBeRemoved = [
      'content is2d',
      'clock',
      'resign-confirm',
      'moretime hint--bottom-left',
      'clock_bottom',
      'username',
      'cemetery',
    ];
    for (let c of elementClassesToBeRemoved) {
      var el = document.getElementsByClassName(c)[0];
      if (el && el.parentElement) el.parentElement.removeChild(el);
    }

    // Keep right rail alignment consistent with legacy AI layout.
    const tableWrap = document.getElementsByClassName('table_wrap')[0];
    if (tableWrap) tableWrap.style.height = '509px';

    setupBackToHomeButton();
  }

  function setupBackToHomeButton() {
    const backtohomeBtn = document.getElementById('backtohomeBtn');
    const backandrematch = document.getElementById('backandrematch');
    let backtohmPop = document.getElementById('backtohmPop');
    if (!backtohomeBtn || !backandrematch || !backtohmPop || !backtohmPop.parentElement) return;

    backtohmPop.parentElement.removeChild(backtohmPop);
    backandrematch.appendChild(backtohmPop);

    function doBackToHomeAction() {
      window.location = '/';
    }

    var buttonAbort = document.getElementsByClassName('button hint--bottom abort')[0];
    if (buttonAbort) {
      buttonAbort.addEventListener('click', function () {
        doBackToHomeAction();
      });
    }

    var butonKeepplaying = document.getElementsByClassName('keepplaying')[0];
    if (butonKeepplaying) {
      butonKeepplaying.addEventListener('click', function () {
        backtohomeBtn.style.display = 'block';
        backtohmPop.style.display = 'none';
      });
    }

    backtohomeBtn.addEventListener('click', function () {
      if (window.isWinnerMessageVisible) {
        doBackToHomeAction();
      } else {
        backtohomeBtn.style.display = 'none';
        backtohmPop.style.display = 'block';
      }
    });
  }

  function applyAiTakeback() {
    const sotredStates = window['-sotredStates-'];
    if (!sotredStates || sotredStates.length < 2) return;

    const lastState = sotredStates[sotredStates.length - 1];
    const currentPlayerColor = window.playerColor;
    if (
      (lastState.turnColor === 'black' && currentPlayerColor === 'white') ||
      (lastState.turnColor === 'white' && currentPlayerColor === 'black')
    ) {
      window.undoLastStoredState();
      window.undoLastStoredState();
      if (typeof window.hideWinnerMessage === 'function') window.hideWinnerMessage();
    }
  }

  window.bindAiRailControls = function () {
    if (typeof window.doAutoScroll !== 'function') {
      window.doAutoScroll = function () {
        const moves = document.querySelector('.moves');
        if (moves) moves.scrollTop = moves.scrollHeight;
      };
    }
    window.buttonFirstStoryState = document.getElementById('move-first');
    window.buttonPrevStoryState = document.getElementById('move-prev');
    window.buttonNextStoryState = document.getElementById('move-next');
    const moveLast = document.getElementById('move-last');
    const moveLive = document.getElementById('move-live');
    const aiTakeback = document.getElementById('ai-takeback');
    const aiResign = document.getElementById('ai-resign-offer');
    const aiRematch = document.getElementById('ai-rematch');
    const backToChessHome = document.getElementById('back-to-chess-home');
    window.buttonActualStoryState = moveLast;
    window.buttonTakeback = aiTakeback;
    window.buttonRematch = aiRematch;
    window.buttonFlip = null;
    setAiTakebackVisible(false);

    if (backToChessHome) {
      backToChessHome.addEventListener('click', () => {
        window.location.href = 'index.html';
      });
    }

    if (window.buttonFirstStoryState) {
      window.buttonFirstStoryState.addEventListener('click', () => window.firstStoryState());
    }
    if (window.buttonPrevStoryState) {
      window.buttonPrevStoryState.addEventListener('click', () => window.prevStoryState());
    }
    if (window.buttonNextStoryState) {
      window.buttonNextStoryState.addEventListener('click', () => window.nextStoryState());
    }
    if (moveLast) {
      moveLast.addEventListener('click', () => window.revertActualState());
    }
    if (moveLive) {
      moveLive.addEventListener('click', () => window.revertActualState());
    }
    if (aiTakeback) {
      aiTakeback.addEventListener('click', applyAiTakeback);
    }
    if (aiResign) {
      aiResign.addEventListener('click', () => {
        if (aiGameFinished) return;
        showAiResignConfirm();
      });
    }
    if (aiRematch) {
      aiRematch.addEventListener('click', () => {
        if (typeof window.hideWinnerMessage === 'function') window.hideWinnerMessage();
        if (typeof window.doGameReset === 'function') window.doGameReset();
      });
    }
    if (aiAnalysisOpenBtn) {
      aiAnalysisOpenBtn.addEventListener('click', () => {
        const moveHistory = getAiMoveHistory();
        if (!moveHistory.length) return;
        if (aiAnalysisLoaded || aiAnalysisLoading) {
          setAiAnalysisVisible(true);
          return;
        }
        runAiPostGameAnalysis(aiAnalysisReasonLabel);
      });
    }
    if (aiAnalysisCloseBtn) {
      aiAnalysisCloseBtn.addEventListener('click', () => setAiAnalysisVisible(false));
    }
    if (aiResignCancelBtn) {
      aiResignCancelBtn.addEventListener('click', hideAiResignConfirm);
    }
    if (aiResignConfirmBtn) {
      aiResignConfirmBtn.addEventListener('click', applyAiResign);
    }
    if (aiAnalysisListEl) {
      aiAnalysisListEl.addEventListener('click', (event) => {
        const target = event.target;
        if (!(target instanceof HTMLElement)) return;
        const moveBtn = target.closest('.analysis-move-btn');
        if (!moveBtn) return;
        const ply = Number.parseInt(moveBtn.getAttribute('data-ply') || '', 10);
        if (!Number.isFinite(ply)) return;
        aiAnalysisSelectedPly = ply;
        aiAnalysisBestMoveUci = moveBtn.getAttribute('data-best-move') || '';
        aiAnalysisPlayedMoveUci = moveBtn.getAttribute('data-played-move') || '';
        if (typeof window.showStoryStateByIndex === 'function') {
          window.showStoryStateByIndex(ply);
        }
      });
    }

    window.renderStoryStatesList();
    window.updateStoryButtonStates();
  };

  window.addEventListener('load', function () {
    if (!document.getElementById('play-vs-ai')) return;
    if (document.body && document.body.dataset && document.body.dataset.mode === 'ai-rail') return;
    removeAllTheUnneededUI();

    window.buttonTakeback = document.getElementsByClassName('button hint--bottom takeback-yes')[0];
    if (window.buttonTakeback) {
      window.buttonTakeback.onclick = applyAiTakeback;
    }

    window.buttonFlip = document.getElementsByClassName('button flip hint--top')[0];
    if (window.buttonFlip) {
      window.buttonFlip.onclick = function () {
        if (window.state.viewOnly) return;
        window.toggleOrientation$1();
      };
    }

    window.renderStoryStatesList();
    window.updateStoryButtonStates();
  });
})();
