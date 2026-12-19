(function () {
  if (typeof window.doAutoScroll !== 'function') {
    window.doAutoScroll = function () {};
  }

  const statusEl = document.getElementById('match-status');
  const playerIdEl = document.getElementById('player-id');
  const gameStatusEl = document.getElementById('game-status');
  const newMatchBtn = document.getElementById('new-match');
  const backToChessHomeBtn = document.getElementById('back-to-chess-home');
  const boardEl = document.getElementById('board');
  const boardResultOverlayEl = document.getElementById('board-result-overlay');
  const boardResultTextEl = document.getElementById('board-result-text');
  const promotionOverlayEl = document.getElementById('promotion-overlay');
  const promotionButtons = Array.from(document.querySelectorAll('.promotion-btn'));
  const resignConfirmOverlayEl = document.getElementById('resign-confirm-overlay');
  const resignConfirmBtn = document.getElementById('resign-confirm');
  const resignCancelBtn = document.getElementById('resign-cancel');
  const mode = document.body.dataset.mode || 'random';
  const createPrivateBtn = document.getElementById('create-private');
  const joinPrivateBtn = document.getElementById('join-private');
  const joinCodeInput = document.getElementById('join-code');
  const privateCodeEl = document.getElementById('private-code');
  const privateCodeWrap = document.getElementById('private-code-wrap');
  const friendModal = document.getElementById('friend-modal');
  const friendModalClose = document.getElementById('friend-modal-close');
  const friendModalStatus = document.getElementById('friend-modal-status');
  const cancelPrivateBtn = document.getElementById('cancel-private');
  const copyCodeBtn = document.getElementById('copy-code');
  const friendMinutesInput = document.getElementById('friend-minutes');
  const friendIncrementInput = document.getElementById('friend-increment');
  const friendMinutesValueEl = document.getElementById('friend-minutes-value');
  const friendIncrementValueEl = document.getElementById('friend-increment-value');
  const friendColorButtons = Array.from(document.querySelectorAll('.friend-color-btn'));
  const movesListEl = document.getElementById('moves-list');
  const opponentTimeEl = document.getElementById('opponent-time');
  const playerTimeEl = document.getElementById('player-time');
  const turnStatusEl = document.getElementById('turn-status');
  const moveLiveBtn = document.getElementById('move-live');
  const moveFirstBtn = document.getElementById('move-first');
  const movePrevBtn = document.getElementById('move-prev');
  const moveNextBtn = document.getElementById('move-next');
  const moveLastBtn = document.getElementById('move-last');
  const takebackOfferBtn = document.getElementById('takeback-offer');
  const resignOfferBtn = document.getElementById('resign-offer');
  const takebackPanel = document.getElementById('takeback-panel');
  const takebackText = document.getElementById('takeback-text');
  const takebackCancelBtn = document.getElementById('takeback-cancel');
  const takebackAcceptBtn = document.getElementById('takeback-accept');
  const takebackDeclineBtn = document.getElementById('takeback-decline');
  const analysisPanelEl = document.getElementById('analysis-panel');
  const analysisStatusEl = document.getElementById('analysis-status');
  const analysisSummaryEl = document.getElementById('analysis-summary');
  const analysisListEl = document.getElementById('analysis-list');
  const analysisOpenBtn = document.getElementById('analysis-open');
  const analysisCloseBtn = document.getElementById('analysis-close');

  function setRematchVisible(visible) {
    if (!newMatchBtn) return;
    newMatchBtn.style.display = visible ? '' : 'none';
  }

  function setTakebackVisible(visible) {
    if (!takebackOfferBtn) return;
    takebackOfferBtn.style.display = visible ? '' : 'none';
  }

  function setResignVisible(visible) {
    if (!resignOfferBtn) return;
    resignOfferBtn.style.display = visible ? '' : 'none';
  }

  setRematchVisible(false);
  setTakebackVisible(false);
  setResignVisible(false);

  const playerId = Math.random().toString(36).slice(2, 10);
  playerIdEl.textContent = playerId;

  const chess = new Chess();
  const cg = Chessground(boardEl, {
    orientation: 'white',
    movable: {
      color: null,
      free: false,
      dests: new Map(),
    },
  });

  const squares = [];
  for (const file of ['a','b','c','d','e','f','g','h']) {
    for (let rank = 1; rank <= 8; rank++) {
      squares.push(`${file}${rank}`);
    }
  }

  function toDests(chess) {
    const dests = new Map();
    squares.forEach((s) => {
      const moves = chess.moves({ square: s, verbose: true });
      if (moves.length) dests.set(s, moves.map((m) => m.to));
    });
    return dests;
  }

  function toColor(chess) {
    return chess.turn() === 'w' ? 'white' : 'black';
  }

  // The bundled chess.js writes an en-passant square after every double pawn push, while the
  // server's newer chess.js only does when a capture is possible. Compare ignoring that field,
  // otherwise a duplicate "live" entry is appended and the board stays view-only.
  function isSameFen(a, b) {
    if (a === b) return true;
    if (!a || !b) return false;
    const partsA = a.split(' ');
    const partsB = b.split(' ');
    partsA[3] = '-';
    partsB[3] = '-';
    return partsA.join(' ') === partsB.join(' ');
  }

  function buildFenHistoryFromMoves(moves) {
    const history = [];
    const replay = new Chess();
    history.push(replay.fen());
    for (const san of moves || []) {
      const applied = replay.move(san);
      if (!applied) break;
      history.push(replay.fen());
    }
    return history;
  }

  function getCheckedColor(chessInstance) {
    const inCheck =
      (typeof chessInstance.isCheck === 'function' && chessInstance.isCheck()) ||
      (typeof chessInstance.in_check === 'function' && chessInstance.in_check());
    if (!inCheck) return undefined;
    return chessInstance.turn() === 'w' ? 'white' : 'black';
  }

  function getCheckedColorFromFen(fen) {
    try {
      const tmp = new Chess(fen);
      return getCheckedColor(tmp) || false;
    } catch {
      return false;
    }
  }

  let socket;
  let gameId = null;
  let myColor = null;
  let awaitingServerMove = false;
  let moveHistory = [];
  let fenHistory = [];
  let viewIndex = 0;
  let clockState = null;
  let clockTimer = null;
  let takebackPending = false;
  let takebackIncoming = false;
  let rematchPending = false;
  let rematchIncoming = false;
  let resignPending = false;
  let gameFinished = false;
  let boardResultHideTimer = null;
  let analysisRunToken = 0;
  let analysisLastMoves = [];
  let analysisReasonLabel = 'game over';
  let analysisLoaded = false;
  let analysisLoading = false;
  let analysisSelectedPly = null;
  let analysisBestMoveUci = '';
  let analysisPlayedMoveUci = '';
  let pendingPromotionMove = null;
  let premoveQueued = false;
  // Random mode can resume a matched game after redirect from landing page.
  // Track only the current resume handshake so later game errors are unaffected.
  let resumeInFlight = false;
  let explicitLeaveInFlight = false;
  let unloadLeaveSent = false;
  let reconnectTimer = null;
  let reconnectAttempts = 0;
  let friendSelectedColor = 'random';
  const FRIEND_SETTINGS_KEY = 'cmg_chess_friend_settings_v1';
  const premoveEvents = {
    set: () => {
      premoveQueued = true;
      updateMovable();
    },
    unset: () => {
      premoveQueued = false;
      updateMovable();
    },
  };

  function getReconnectToken() {
    return sessionStorage.getItem('chess_reconnect_token');
  }

  function shouldAutoReconnectRandom() {
    return !!getReconnectToken();
  }

  function readFriendSettings() {
    try {
      const raw = localStorage.getItem(FRIEND_SETTINGS_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  }

  function writeFriendSettings() {
    if (!friendMinutesInput || !friendIncrementInput) return;
    try {
      localStorage.setItem(
        FRIEND_SETTINGS_KEY,
        JSON.stringify({
          minutes: Number(friendMinutesInput.value),
          increment: Number(friendIncrementInput.value),
          color: friendSelectedColor,
        })
      );
    } catch (_) {}
  }

  function clearReconnect() {
    sessionStorage.removeItem('chess_reconnect_token');
  }

  function sendLeaveBeacon(token) {
    if (!token || unloadLeaveSent) return;
    unloadLeaveSent = true;
    if (navigator && typeof navigator.sendBeacon === 'function') {
      try {
        const payload = JSON.stringify({ token });
        const blob = new Blob([payload], { type: 'application/json' });
        navigator.sendBeacon(window.ChessRuntime.apiUrl('/api/leave_game'), blob);
        return;
      } catch (_) {}
    }
    if (typeof fetch !== 'function') return;
    try {
      fetch(window.ChessRuntime.apiUrl('/api/leave_game'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
        keepalive: true,
      });
    } catch (_) {}
  }

  function leaveCurrentGame() {
    const token = getReconnectToken();
    explicitLeaveInFlight = true;
    clearReconnect();
    if (token) {
      sendLeaveBeacon(token);
    }
    if (socket && socket.readyState === WebSocket.OPEN && gameId) {
      try {
        socket.send(JSON.stringify({ type: 'leave_game', gameId }));
      } catch (_) {}
    }
  }

  function leaveMatchAndGoHome() {
    leaveCurrentGame();
    window.location.href = 'index.html';
  }

  function leaveOnUnload() {
    const token = getReconnectToken();
    if (!token) return;
    explicitLeaveInFlight = true;
    clearReconnect();
    sendLeaveBeacon(token);
  }

  window.leaveMatchAndGoHome = leaveMatchAndGoHome;
  if (backToChessHomeBtn) {
    backToChessHomeBtn.addEventListener('click', leaveMatchAndGoHome);
  }
  window.addEventListener('pagehide', (event) => {
    if (event && event.persisted) return;
    leaveOnUnload();
  });
  window.addEventListener('beforeunload', () => {
    leaveOnUnload();
  });

  function setStatus(text) {
    statusEl.textContent = text;
  }

  function clearPremove() {
    premoveQueued = false;
    if (cg && typeof cg.cancelPremove === 'function') {
      cg.cancelPremove();
    }
  }

  function executeQueuedPremove() {
    if (!premoveQueued || !cg || typeof cg.playPremove !== 'function') return false;
    const played = cg.playPremove();
    if (!played) premoveQueued = false;
    return played;
  }

  function setGameStatus(title, subtitle) {
    if (!gameStatusEl) return;
    if (subtitle) {
      gameStatusEl.innerHTML = `<span class="status-main">${title}</span><span class="status-sub">${subtitle}</span>`;
      return;
    }
    gameStatusEl.textContent = title || '';
  }


  function showBoardResult(title, subtitle) {
    if (!boardResultOverlayEl || !boardResultTextEl) return;
    if (boardResultHideTimer) {
      clearTimeout(boardResultHideTimer);
      boardResultHideTimer = null;
    }
    if (subtitle) {
      boardResultTextEl.innerHTML = `<span class="board-result-main">${title}</span><span class="board-result-subtext">${subtitle}</span>`;
    } else {
      boardResultTextEl.textContent = title || '';
    }
    boardResultOverlayEl.classList.remove('hidden');
    // Keep board readable after end-state message.
    boardResultHideTimer = setTimeout(() => {
      hideBoardResult();
    }, 5000);
  }

  function hideBoardResult() {
    if (!boardResultOverlayEl || !boardResultTextEl) return;
    if (boardResultHideTimer) {
      clearTimeout(boardResultHideTimer);
      boardResultHideTimer = null;
    }
    boardResultTextEl.textContent = '';
    boardResultOverlayEl.classList.add('hidden');
  }

  function setAnalysisVisible(visible) {
    if (!analysisPanelEl) return;
    analysisPanelEl.classList.toggle('hidden', !visible);
  }

  function setAnalysisStatus(text) {
    if (analysisStatusEl) analysisStatusEl.textContent = text || '';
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

  function syncAnalysisSuggestionArrow() {
    if (!cg || typeof cg.setAutoShapes !== 'function') return;
    if (
      analysisSelectedPly === null ||
      analysisSelectedPly !== viewIndex ||
      (!analysisBestMoveUci && !analysisPlayedMoveUci)
    ) {
      cg.setAutoShapes([]);
      return;
    }
    const shapes = [];
    const playedMove = parseUciMove(analysisPlayedMoveUci);
    const bestMove = parseUciMove(analysisBestMoveUci);
    if (playedMove) {
      shapes.push({ orig: playedMove.orig, dest: playedMove.dest, brush: 'red' });
    }
    if (bestMove) {
      shapes.push({ orig: bestMove.orig, dest: bestMove.dest, brush: 'green' });
    }
    if (!shapes.length) {
      cg.setAutoShapes([]);
      return;
    }
    cg.setAutoShapes(shapes);
  }

  function setAnalysisButtonVisible(visible) {
    if (!analysisOpenBtn) return;
    analysisOpenBtn.style.display = visible ? '' : 'none';
  }

  function resetAnalysisPanel() {
    analysisRunToken += 1;
    analysisLastMoves = [];
    analysisReasonLabel = 'game over';
    analysisLoaded = false;
    analysisLoading = false;
    analysisSelectedPly = null;
    analysisBestMoveUci = '';
    analysisPlayedMoveUci = '';
    setAnalysisVisible(false);
    setAnalysisButtonVisible(false);
    setAnalysisStatus('');
    if (analysisSummaryEl) analysisSummaryEl.textContent = '';
    if (analysisListEl) analysisListEl.innerHTML = '';
    syncAnalysisSuggestionArrow();
  }

  function getAnalysisAttributionHtml() {
    return `<div class="analysis-attribution">Analysis powered by <a href="https://github.com/nmrugg/stockfish.js/" target="_blank" rel="noopener noreferrer">Stockfish.js</a> open-source software licensed under <a href="https://www.gnu.org/licenses/gpl-3.0.en.html" target="_blank" rel="noopener noreferrer">GPLv3</a>.</div>`;
  }

  function renderAnalysisResult(result) {
    if (!analysisPanelEl) return;
    const issues = Array.isArray(result.issues) ? result.issues : [];
    const inaccuracies = Number(result.inaccuracies) || 0;
    const mistakes = Number(result.mistakes) || 0;
    const blunders = Number(result.blunders) || 0;
    const total = Number(result.analyzedPlies) || 0;
    if (analysisSummaryEl) {
      analysisSummaryEl.textContent = `${total} plies analyzed • ${inaccuracies} inaccuracies • ${mistakes} mistakes • ${blunders} blunders`;
    }
    if (analysisListEl) {
      if (!issues.length) {
        analysisListEl.innerHTML = `<div class="analysis-item"><span class="analysis-item-meta">No major errors found.</span></div>${getAnalysisAttributionHtml()}`;
      } else {
        analysisListEl.innerHTML = issues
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

  async function runPostGameAnalysis(reasonLabel) {
    if (!analysisPanelEl || !window.CMGPostGameAnalysis) return;
    if (!analysisLastMoves.length) return;
    const runToken = ++analysisRunToken;
    analysisLoading = true;
    setAnalysisVisible(true);
    setAnalysisStatus(`Analyzing game (${reasonLabel})...`);
    if (analysisSummaryEl) analysisSummaryEl.textContent = '';
    if (analysisListEl) analysisListEl.innerHTML = '';
    try {
      const result = await window.CMGPostGameAnalysis.analyzeGame(analysisLastMoves, {
        depth: 10,
        maxPlies: 100,
      });
      if (runToken !== analysisRunToken) return;
      analysisLoading = false;
      analysisLoaded = true;
      setAnalysisStatus('Analysis ready');
      renderAnalysisResult(result);
    } catch (error) {
      if (runToken !== analysisRunToken) return;
      analysisLoading = false;
      analysisLoaded = false;
      setAnalysisStatus('Analysis unavailable');
      if (analysisSummaryEl) analysisSummaryEl.textContent = '';
      if (analysisListEl) analysisListEl.innerHTML = '';
      if (window.console && typeof window.console.warn === 'function') {
        window.console.warn('[analysis] post-game analysis failed', error);
      }
    }
  }

  function startPostGameAnalysis(reasonLabel) {
    if (!analysisPanelEl) return;
    analysisLastMoves = moveHistory.slice();
    analysisReasonLabel = reasonLabel || 'game over';
    if (!analysisLastMoves.length) {
      resetAnalysisPanel();
      return;
    }
    analysisLoaded = false;
    analysisLoading = false;
    setAnalysisVisible(false);
    setAnalysisButtonVisible(true);
    setAnalysisStatus('');
    if (analysisSummaryEl) analysisSummaryEl.textContent = '';
    if (analysisListEl) analysisListEl.innerHTML = '';
  }

  function showResignConfirm() {
    if (!resignConfirmOverlayEl) return;
    resignConfirmOverlayEl.classList.remove('hidden');
  }

  function hideResignConfirm() {
    if (!resignConfirmOverlayEl) return;
    resignConfirmOverlayEl.classList.add('hidden');
  }

  function showModal() {
    if (friendModal) friendModal.style.display = 'flex';
  }

  function hideModal() {
    if (friendModal) friendModal.style.display = 'none';
  }

  function setModalStatus(text) {
    if (friendModalStatus) friendModalStatus.textContent = text || '';
  }

  function renderPromotionChoices() {
    if (!promotionButtons.length) return;
    const prefix = myColor === 'black' ? 'b' : 'w';
    const map = { q: 'Q', r: 'R', b: 'B', n: 'N' };
    promotionButtons.forEach((btn) => {
      const piece = btn.dataset.piece;
      const suffix = map[piece];
      if (!suffix) return;
      btn.innerHTML = `<img src="assets/images/pieces/merida/${prefix}${suffix}.svg" alt="${btn.getAttribute('aria-label') || ''}" />`;
    });
  }

  function setFriendSelectedColor(color) {
    friendSelectedColor = color;
    if (friendColorButtons.length) {
      friendColorButtons.forEach((b) => {
        b.classList.toggle('active', b.dataset.color === color);
      });
    }
    writeFriendSettings();
  }

  function canMove() {
    if (!gameId || !myColor) return false;
    if (gameFinished) return false;
    if (awaitingServerMove) return false;
    if (pendingPromotionMove) return false;
    return toColor(chess) === myColor;
  }

  function showPromotionOverlay() {
    if (!promotionOverlayEl) return;
    promotionOverlayEl.classList.remove('hidden');
  }

  function hidePromotionOverlay() {
    if (!promotionOverlayEl) return;
    promotionOverlayEl.classList.add('hidden');
    pendingPromotionMove = null;
  }

  function isLiveView() {
    return !!fenHistory.length && viewIndex === fenHistory.length - 1;
  }

  function setTakebackPanel(modeText, buttons = {}) {
    if (!takebackPanel || !takebackText) return;
    takebackPanel.classList.remove('hidden');
    takebackText.textContent = modeText || '';

    setOfferButtonState(takebackCancelBtn, !!buttons.cancel);
    setOfferButtonState(takebackAcceptBtn, !!buttons.accept);
    setOfferButtonState(takebackDeclineBtn, !!buttons.decline);
  }

  function setOfferButtonState(button, enabled) {
    if (!button) return;
    button.classList.toggle('hidden', !enabled);
    button.disabled = !enabled;
  }

  function disableOfferButtons() {
    [takebackCancelBtn, takebackAcceptBtn, takebackDeclineBtn].forEach((button) => {
      if (button) button.disabled = true;
    });
  }

  function hideTakebackPanel() {
    if (!takebackPanel) return;
    takebackPanel.classList.add('hidden');
    if (takebackText) takebackText.textContent = '';
    setOfferButtonState(takebackCancelBtn, false);
    setOfferButtonState(takebackAcceptBtn, false);
    setOfferButtonState(takebackDeclineBtn, false);
  }

  function setRematchPanel(modeText, buttons = {}) {
    if (!takebackPanel || !takebackText) return;
    takebackPanel.classList.remove('hidden');
    takebackText.textContent = modeText || '';
    // A full-rail analysis overlay must never intercept rematch controls.
    setAnalysisVisible(false);
    setOfferButtonState(takebackCancelBtn, !!buttons.cancel);
    setOfferButtonState(takebackAcceptBtn, !!buttons.accept);
    setOfferButtonState(takebackDeclineBtn, !!buttons.decline);
  }

  function hideRematchPanel() {
    if (!takebackPanel) return;
    if (!rematchPending && !rematchIncoming) return;
    hideTakebackPanel();
  }

  function updateTakebackOfferButton() {
    if (!takebackOfferBtn) return;
    const canOffer =
      !!gameId &&
      isLiveView() &&
      !gameFinished &&
      !takebackPending &&
      !takebackIncoming &&
      moveHistory.length > 0;
    takebackOfferBtn.style.display = canOffer ? '' : 'none';
    takebackOfferBtn.disabled = !canOffer;
    takebackOfferBtn.classList.toggle('disabled', !canOffer);
  }

  function updateResignOfferButton() {
    if (!resignOfferBtn) return;
    const canResign = !!gameId && isLiveView() && !gameFinished && !resignPending;
    resignOfferBtn.disabled = !canResign;
    resignOfferBtn.classList.toggle('disabled', !canResign);
  }

  function applyBoardState(config) {
    // Clear sticky square decorations first, then apply the target state.
    cg.set({ check: false, lastMove: false });
    if (typeof cg.setAutoShapes === 'function') cg.setAutoShapes([]);
    cg.set(config);
    syncAnalysisSuggestionArrow();
  }

  function updateMovable() {
    // When user is browsing history (not live ply), board is read-only.
    if (fenHistory.length && viewIndex < fenHistory.length - 1) {
      clearPremove();
      const fen = fenHistory[viewIndex];
      const turnColor = fen && fen.split(' ')[1] === 'b' ? 'black' : 'white';
      applyBoardState({
        fen,
        movable: { color: null, dests: new Map() },
        viewOnly: true,
        turnColor,
        check: getCheckedColorFromFen(fen),
        premovable: {
          enabled: false,
          showDests: true,
          castle: true,
          events: premoveEvents,
        },
      });
      return;
    }
    if (gameFinished) {
      applyBoardState({
        fen: chess.fen(),
        viewOnly: true,
        turnColor: toColor(chess),
        check: getCheckedColor(chess),
        movable: { color: null, dests: new Map() },
      });
      updateTakebackOfferButton();
      updateResignOfferButton();
      return;
    }
    if (!gameId || !myColor) {
      clearPremove();
      applyBoardState({
        fen: chess.fen(),
        viewOnly: false,
        movable: { color: null, dests: new Map() },
        check: getCheckedColor(chess),
        premovable: {
          enabled: false,
          showDests: true,
          castle: true,
          events: premoveEvents,
        },
      });
      return;
    }
    if (pendingPromotionMove) {
      clearPremove();
      applyBoardState({
        fen: chess.fen(),
        viewOnly: true,
        turnColor: toColor(chess),
        check: getCheckedColor(chess),
        movable: { color: null, dests: new Map() },
        premovable: {
          enabled: false,
          showDests: true,
          castle: true,
          events: premoveEvents,
        },
      });
      return;
    }
    if (canMove()) {
      applyBoardState({
        fen: chess.fen(),
        viewOnly: false,
        turnColor: toColor(chess),
        check: getCheckedColor(chess),
        movable: {
          color: myColor,
          dests: toDests(chess),
        },
        premovable: {
          enabled: false,
          showDests: true,
          castle: true,
          events: premoveEvents,
        },
      });
      setGameStatus('Your move');
    } else {
      applyBoardState({
        fen: chess.fen(),
        viewOnly: false,
        turnColor: toColor(chess),
        check: getCheckedColor(chess),
        movable: {
          color: awaitingServerMove ? null : myColor,
          dests: new Map(),
        },
        premovable: {
          enabled: !awaitingServerMove && isLiveView() && !gameFinished,
          showDests: true,
          castle: true,
          events: premoveEvents,
        },
      });
      if (premoveQueued) {
        setGameStatus('Premove enabled', 'Click anywhere to cancel');
      } else {
        setGameStatus('Waiting for opponent');
      }
    }
    updateTakebackOfferButton();
    updateResignOfferButton();
  }

  const EMPTY_BOARD_FEN = '8/8/8/8/8/8/8/8';

  function resetBoard() {
    chess.reset();
    moveHistory = [];
    fenHistory = [chess.fen()];
    viewIndex = 0;
    // No color yet (lobby): show an empty board so pieces appear only once we know which side the player is on.
    cg.set({ fen: myColor ? chess.fen() : EMPTY_BOARD_FEN, orientation: myColor || 'white', check: false, viewOnly: false });
    updateMovable();
    renderMoves();
    setClockState(null);
    updateViewButtons();
    takebackPending = false;
    takebackIncoming = false;
    rematchPending = false;
    rematchIncoming = false;
    resignPending = false;
    gameFinished = false;
    clearPremove();
    hideTakebackPanel();
    hideBoardResult();
    hideResignConfirm();
    hidePromotionOverlay();
    resetAnalysisPanel();
    updateTakebackOfferButton();
    updateResignOfferButton();
  }

  function formatMs(ms) {
    const safe = Math.max(0, Math.floor(ms));
    const totalSeconds = Math.floor(safe / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }

  function setClockState(clock) {
    clockState = clock;
    if (!clockState || !opponentTimeEl || !playerTimeEl || !turnStatusEl) {
      if (clockTimer) clearInterval(clockTimer);
      clockTimer = null;
      return;
    }
    updateClockDisplay();
    if (!clockTimer) {
      // Client-side ticking; server is source of truth on every move.
      clockTimer = setInterval(updateClockDisplay, 200);
    }
  }

  function freezeClock(clock) {
    if (clock && myColor && opponentTimeEl && playerTimeEl) {
      const opponentColor = myColor === 'white' ? 'black' : 'white';
      const myMs = myColor === 'white' ? clock.whiteMs : clock.blackMs;
      const oppMs = opponentColor === 'white' ? clock.whiteMs : clock.blackMs;
      playerTimeEl.textContent = formatMs(myMs);
      opponentTimeEl.textContent = formatMs(oppMs);
    }
    if (clockTimer) clearInterval(clockTimer);
    clockTimer = null;
    clockState = null;
    if (playerTimeEl) playerTimeEl.classList.remove('active');
    if (opponentTimeEl) opponentTimeEl.classList.remove('active');
  }

  // Clock timestamps (`lastTs`) are in server time, but Date.now() is the device clock. A device
  // that is a few seconds off would show the running clock wrong, and the display would jump by
  // that error on every move. Estimate the offset from server timestamps instead: each sample
  // is (server time - device time at receipt) = true offset - one-way latency, so the largest
  // recent sample is the most accurate.
  const SERVER_OFFSET_SAMPLES = 8;
  let serverOffsetSamples = [];
  let serverOffsetMs = 0;

  function noteServerTime(serverTime) {
    if (typeof serverTime !== 'number' || !Number.isFinite(serverTime)) return;
    serverOffsetSamples.push(serverTime - Date.now());
    if (serverOffsetSamples.length > SERVER_OFFSET_SAMPLES) serverOffsetSamples.shift();
    serverOffsetMs = Math.max(...serverOffsetSamples);
  }

  function getRemaining(clock, color) {
    if (!clock) return 0;
    const base = color === 'white' ? clock.whiteMs : clock.blackMs;
    if (clock.turn !== color) return base;
    return base - (Date.now() + serverOffsetMs - clock.lastTs);
  }

  function updateClockDisplay() {
    if (!clockState || !opponentTimeEl || !playerTimeEl || !turnStatusEl) return;
    if (!myColor) return;
    const opponentColor = myColor === 'white' ? 'black' : 'white';
    const myRemaining = getRemaining(clockState, myColor);
    const oppRemaining = getRemaining(clockState, opponentColor);
    playerTimeEl.textContent = formatMs(myRemaining);
    opponentTimeEl.textContent = formatMs(oppRemaining);
    const myTurn = clockState.turn === myColor;
    turnStatusEl.textContent = 'You';
    playerTimeEl.classList.toggle('active', myTurn);
    opponentTimeEl.classList.toggle('active', !myTurn);
  }

  function setViewIndex(nextIndex) {
    if (!fenHistory.length) return;
    viewIndex = Math.max(0, Math.min(nextIndex, fenHistory.length - 1));
    const fen = fenHistory[viewIndex];
    // Live view is always the last fen in history.
    const isLive = viewIndex === fenHistory.length - 1;
    if (!isLive) {
      const turnColor = fen && fen.split(' ')[1] === 'b' ? 'black' : 'white';
      applyBoardState({
        fen,
        turnColor,
        check: getCheckedColorFromFen(fen),
        viewOnly: true,
        movable: { color: null, dests: new Map() },
      });
    } else {
      // Ensure board state is exactly synced before restoring live interactivity.
      chess.load(fen);
      updateMovable();
    }
    renderMoves();
    updateViewButtons();
    updateTakebackOfferButton();
    updateResignOfferButton();
  }

  function updateViewButtons() {
    const hasHistory = fenHistory.length > 0;
    const atStart = viewIndex <= 0;
    const atEnd = viewIndex >= fenHistory.length - 1;
    if (moveLiveBtn) moveLiveBtn.disabled = !hasHistory || atEnd;
    if (moveFirstBtn) moveFirstBtn.disabled = !hasHistory || atStart;
    if (movePrevBtn) movePrevBtn.disabled = !hasHistory || atStart;
    if (moveNextBtn) moveNextBtn.disabled = !hasHistory || atEnd;
    if (moveLastBtn) moveLastBtn.disabled = !hasHistory || atEnd;
  }

  // Captured pieces follow the position on screen, so stepping through history updates them too.
  function updateCaptured() {
    if (!window.CapturedPieces) return;
    const fen = fenHistory[viewIndex] || chess.fen();
    window.CapturedPieces.renderFromFen(myColor ? fen : null, myColor);
  }

  function renderMoves() {
    updateCaptured();
    if (!movesListEl) return;
    let html = '';
    const lastIndex = moveHistory.length - 1;
    for (let i = 0; i < moveHistory.length; i += 2) {
      const turnIndex = Math.floor(i / 2) + 1;
      const whiteMove = moveHistory[i] || '';
      const blackMove = moveHistory[i + 1] || '';
      const activeMoveIndex = viewIndex - 1;
      const whiteActive = i === activeMoveIndex ? ' active' : '';
      const blackActive = i + 1 === activeMoveIndex ? ' active' : '';
      html += `<turn>` +
        `<index>${turnIndex}</index>` +
        `<move class="${whiteMove ? 'move' : 'empty'}${whiteActive}" data-index="${i + 1}">${whiteMove}</move>` +
        `<move class="${blackMove ? 'move' : 'empty'}${blackActive}" data-index="${i + 2}">${blackMove}</move>` +
        `</turn>`;
    }
    if (moveHistory.length === 0) {
      html = `<turn><index>1</index><move class="empty"></move><move class="empty"></move></turn>`;
    }
    movesListEl.innerHTML = html;
    movesListEl.scrollTop = movesListEl.scrollHeight;
  }

  function connect() {
    const wsUrl = window.ChessRuntime.websocketUrl('/ws');
    // createSocket picks WebSocket or HTTP long-polling; stale cached config.js falls back to WebSocket.
    socket = window.ChessRuntime.createSocket ? window.ChessRuntime.createSocket('/ws') : new WebSocket(wsUrl);

    socket.addEventListener('open', () => {
      reconnectAttempts = 0;
      const reconnectToken = getReconnectToken();
      if (reconnectToken) {
        resumeInFlight = true;
        socket.send(JSON.stringify({ type: 'resume', token: reconnectToken }));
        return;
      }
      if (mode === 'random') {
        window.location.href = 'index.html';
        return;
      }
      setStatus('Ready to create or join a game.');
      showModal();
    });

    socket.addEventListener('message', (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch (err) {
        return;
      }
      noteServerTime(msg.serverTime);

      if (msg.type === 'matched') {
        resumeInFlight = false;
        gameId = msg.gameId;
        myColor = msg.color;
        awaitingServerMove = false;
        rematchPending = false;
        rematchIncoming = false;
        resignPending = false;
        gameFinished = false;
        setRematchVisible(false);
        setTakebackVisible(true);
        setResignVisible(true);
        hideResignConfirm();
        hidePromotionOverlay();
        renderPromotionChoices();
        if (msg.reconnectToken) {
          // Persist token so page reload/redirect can reattach to same slot.
          sessionStorage.setItem('chess_reconnect_token', msg.reconnectToken);
        }
        setStatus(`Matched vs ${msg.opponentId} (${myColor})`);
        cg.set({ orientation: myColor });
        resetBoard();
        hideModal();
        return;
      }
      if (msg.type === 'private_created') {
        if (privateCodeEl) privateCodeEl.textContent = msg.code;
        if (privateCodeWrap) privateCodeWrap.classList.remove('hidden');
        setModalStatus('');
        setStatus('Waiting for friend to join...');
        return;
      }
      if (msg.type === 'private_cancelled') {
        if (privateCodeWrap) privateCodeWrap.classList.add('hidden');
        if (privateCodeEl) privateCodeEl.textContent = '----';
        setModalStatus('');
        return;
      }

      if (msg.type === 'state') {
        if (msg.gameId !== gameId) return;
        resumeInFlight = false;
        setRematchVisible(false);
        hideBoardResult();
        resetAnalysisPanel();
        hideResignConfirm();
        hidePromotionOverlay();
        resignPending = false;
        chess.load(msg.fen);
        moveHistory = Array.isArray(msg.moves) ? msg.moves.slice() : [];
        fenHistory = buildFenHistoryFromMoves(moveHistory);
        if (!fenHistory.length) fenHistory = [msg.fen];
        if (!isSameFen(fenHistory[fenHistory.length - 1], msg.fen)) {
          fenHistory.push(msg.fen);
        }
        viewIndex = fenHistory.length - 1;
        if (msg.clock) setClockState(msg.clock);
        cg.set({ fen: msg.fen });
        updateMovable();
        executeQueuedPremove();
        renderMoves();
        updateViewButtons();
        updateTakebackOfferButton();
        updateResignOfferButton();
        return;
      }

      if (msg.type === 'move') {
        if (msg.gameId !== gameId) return;
        setRematchVisible(false);
        hideBoardResult();
        resetAnalysisPanel();
        hideResignConfirm();
        hidePromotionOverlay();
        chess.load(msg.fen);
        if (Array.isArray(msg.moves)) {
          moveHistory = msg.moves.slice();
          fenHistory = buildFenHistoryFromMoves(moveHistory);
          if (!isSameFen(fenHistory[fenHistory.length - 1], msg.fen)) {
            fenHistory.push(msg.fen);
          }
        } else if (msg.san) {
          moveHistory.push(msg.san);
          if (!isSameFen(fenHistory[fenHistory.length - 1], msg.fen)) {
            fenHistory.push(msg.fen);
          }
        }
        viewIndex = fenHistory.length - 1;
        if (msg.clock) setClockState(msg.clock);
        cg.set({ fen: msg.fen, lastMove: [msg.from, msg.to] });
        awaitingServerMove = false;
        takebackPending = false;
        takebackIncoming = false;
        rematchPending = false;
        rematchIncoming = false;
        resignPending = false;
        hideTakebackPanel();
        updateMovable();
        if (!msg.gameOver) {
          executeQueuedPremove();
        }
        renderMoves();
        updateViewButtons();
        updateResignOfferButton();
        if (msg.gameOver) {
          let label = 'Game over';
          let boardLabel = 'Game over';
          let analysisReason = 'game over';
          if (msg.gameOver.type === 'checkmate') {
            label = msg.gameOver.winner === myColor ? 'Checkmate - You Win!' : 'Checkmate - You Lose';
            boardLabel = msg.gameOver.winner === myColor ? 'CHECKMATE\nYou Win!' : 'CHECKMATE';
            if(msg.gameOver.winner === myColor) {
              showBoardResult("CHECKMATE", "You Win!");
            } else {
              showBoardResult("CHECKMATE");
            }
            analysisReason = 'checkmate';
            setGameStatus(label);
          } else if (msg.gameOver.type === 'stalemate') {
            label = 'Draw (stalemate)';
            boardLabel = 'Stalemate';
            analysisReason = 'stalemate';
            setGameStatus("Draw", "(Stalemate)");
            showBoardResult(boardLabel);
          } else if (msg.gameOver.type === 'draw') {
            label = 'Draw';
            analysisReason = 'draw';
            setGameStatus(label);
            showBoardResult("Draw", "(Game Over)");
          }
          freezeClock(msg.clock);
          gameFinished = true;
          awaitingServerMove = false;
          clearReconnect();
          setRematchVisible(true);
          setTakebackVisible(false);
          setResignVisible(false);
          cg.set({ viewOnly: true, movable: { color: null, dests: new Map() } });
          startPostGameAnalysis(analysisReason);
        }
        return;
      }

      if (msg.type === 'takeback_offer_sent') {
        takebackPending = true;
        takebackIncoming = false;
        setTakebackPanel('Takeback offer sent', { cancel: true });
        updateTakebackOfferButton();
        return;
      }

      if (msg.type === 'takeback_offer_received') {
        takebackIncoming = true;
        takebackPending = false;
        setTakebackPanel('Opponent proposes a takeback', { accept: true, decline: true });
        updateTakebackOfferButton();
        return;
      }

      if (msg.type === 'takeback_offer_cancelled') {
        takebackPending = false;
        takebackIncoming = false;
        hideTakebackPanel();
        setGameStatus(canMove() ? 'Your move' : 'Waiting for opponent');
        updateTakebackOfferButton();
        return;
      }

      if (msg.type === 'rematch_offer_sent') {
        rematchPending = true;
        rematchIncoming = false;
        setRematchPanel('Rematch offer sent', { cancel: true });
        return;
      }

      if (msg.type === 'rematch_offer_received') {
        rematchIncoming = true;
        rematchPending = false;
        setRematchPanel('Opponent proposes a rematch', { accept: true, decline: true });
        return;
      }

      if (msg.type === 'rematch_offer_cancelled') {
        rematchPending = false;
        rematchIncoming = false;
        hideTakebackPanel();
        return;
      }

      if (msg.type === 'rematch_declined') {
        rematchPending = false;
        rematchIncoming = false;
        hideTakebackPanel();
        setGameStatus('Rematch declined');
        return;
      }

      if (msg.type === 'takeback_declined') {
        takebackPending = false;
        takebackIncoming = false;
        hideTakebackPanel();
        setGameStatus('Takeback declined');
        updateTakebackOfferButton();
        return;
      }

      if (msg.type === 'takeback_applied') {
        if (msg.gameId !== gameId) return;
        chess.load(msg.fen);
        moveHistory = Array.isArray(msg.moves) ? msg.moves.slice() : [];
        fenHistory = buildFenHistoryFromMoves(moveHistory);
        if (!fenHistory.length) fenHistory = [msg.fen];
        if (!isSameFen(fenHistory[fenHistory.length - 1], msg.fen)) {
          fenHistory.push(msg.fen);
        }
        viewIndex = fenHistory.length - 1;
        if (msg.clock) setClockState(msg.clock);
        cg.set({ fen: msg.fen, check: getCheckedColor(chess) });
        takebackPending = false;
        takebackIncoming = false;
        hideTakebackPanel();
        awaitingServerMove = false;
        clearPremove();
        updateMovable();
        renderMoves();
        updateViewButtons();
        setGameStatus('Takeback accepted');
        return;
      }

      if (msg.type === 'timeout') {
        if (msg.gameId !== gameId) return;
        freezeClock(msg.clock);
        if(msg.winner === myColor) {
          setGameStatus("You Win!", "(Opponent timed out)");
          showBoardResult("TIMEOUT", "YOU WIN");
        } else {
          setGameStatus("Opponent Wins", "(You timed out)");
          showBoardResult("TIMEOUT", "YOU LOSE");
        }
        gameFinished = true;
        awaitingServerMove = false;
        clearReconnect();
        setRematchVisible(true);
        setTakebackVisible(false);
        setResignVisible(false);
        hideTakebackPanel();
        hidePromotionOverlay();
        takebackPending = false;
        takebackIncoming = false;
        resignPending = false;
        clearPremove();
        cg.set({ viewOnly: true, movable: { color: null, dests: new Map() } });
        startPostGameAnalysis('timeout');
        return;
      }

      if (msg.type === 'resigned') {
        if (msg.gameId !== gameId) return;
        if (msg.resignedColor === myColor) {
          setGameStatus('You Lose', '(You Resigned)');
          hideBoardResult();
        } else {
          setGameStatus('You Win', '(Opponent Resigned)');
          showBoardResult("OPPONENT RESIGNED");
        }
        freezeClock(msg.clock);
        gameFinished = true;
        awaitingServerMove = false;
        clearReconnect();
        setRematchVisible(true);
        setTakebackVisible(false);
        setResignVisible(false);
        hideTakebackPanel();
        hideResignConfirm();
        hidePromotionOverlay();
        takebackPending = false;
        takebackIncoming = false;
        resignPending = false;
        clearPremove();
        cg.set({ viewOnly: true, movable: { color: null, dests: new Map() } });
        startPostGameAnalysis('resign');
        return;
      }

      if (msg.type === 'opponent_disconnected') {
        if (gameFinished) return;
        setGameStatus('Opponent disconnected', 'Waiting for them to reconnect...');
        return;
      }

      if (msg.type === 'opponent_reconnected') {
        if (gameFinished) return;
        updateMovable();
        return;
      }

      if (msg.type === 'opponent_left') {
        if (gameFinished) return;

        if(msg.winner === myColor) {
          setGameStatus("You Win!","(Opponent Left)");
        }
        showBoardResult('Opponent left');
        freezeClock();
        gameId = null;
        myColor = null;
        gameFinished = true;
        awaitingServerMove = false;
        clearReconnect();
        setRematchVisible(false);
        setTakebackVisible(false);
        setResignVisible(false);
        hideTakebackPanel();
        hideResignConfirm();
        hidePromotionOverlay();
        takebackPending = false;
        takebackIncoming = false;
        resignPending = false;
        clearPremove();
        cg.set({ viewOnly: true, movable: { color: null, dests: new Map() } });
        startPostGameAnalysis('Opponent left');
        return;
      }

      if (msg.type === 'error') {
        if (mode === 'friend' && friendModal && friendModal.style.display !== 'none') {
          setModalStatus(msg.message || 'Invalid code.');
        } else {
          setGameStatus(msg.message || 'Move rejected');
        }
        if (mode === 'random' && resumeInFlight) {
          // Resume failed (stale token or expired game). Do not auto-queue.
          resumeInFlight = false;
          clearReconnect();
          window.location.href = 'index.html';
          return;
        }
        if (mode === 'friend' && resumeInFlight) {
          resumeInFlight = false;
          clearReconnect();
          gameId = null;
          myColor = null;
          resetBoard();
          setStatus('Ready to create or join a game.');
          showModal();
          setModalStatus('Previous game is no longer available.');
          return;
        }
        awaitingServerMove = false;
        clearPremove();
        updateMovable();
        updateResignOfferButton();
        if (rematchIncoming) {
          setRematchPanel('Opponent proposes a rematch', { accept: true, decline: true });
        } else if (rematchPending) {
          setRematchPanel('Rematch offer sent', { cancel: true });
        } else if (takebackIncoming) {
          setTakebackPanel('Opponent proposes a takeback', { accept: true, decline: true });
        } else if (takebackPending) {
          setTakebackPanel('Takeback offer sent', { cancel: true });
        }
      }
    });

    socket.addEventListener('close', () => {
      if (explicitLeaveInFlight) {
        return;
      }
      resumeInFlight = false;
      // Never leave offer controls visible when their socket can no longer send.
      rematchPending = false;
      rematchIncoming = false;
      takebackPending = false;
      takebackIncoming = false;
      hideTakebackPanel();
      if (!shouldAutoReconnectRandom()) {
        if (mode === 'friend') {
          setStatus('Connection lost. Create or join a game when ready.');
          showModal();
          return;
        }
        setStatus('Connection lost. Start a new match when ready.');
        return;
      }
      setStatus('Disconnected. Reconnecting...');
      setGameStatus('Connection lost', 'Reconnecting...');
      awaitingServerMove = false;
      setTakebackVisible(false);
      setResignVisible(false);
      hideResignConfirm();
      hidePromotionOverlay();
      resignPending = false;
      clearPremove();
      // Keep the position on screen (read-only). The server holds the game for a
      // grace period and `resume` restores it; wiping the board here looked like
      // the match had been destroyed.
      cg.set({ viewOnly: true, movable: { color: null, dests: new Map() } });
      // Cap stays well under the server's 45s reconnect grace window.
      // Falls back to a fixed delay if a stale cached config.js predates reconnectDelay.
      const retryDelay = window.ChessRuntime.reconnectDelay
        ? window.ChessRuntime.reconnectDelay(reconnectAttempts++, 8000)
        : 1000;
      scheduleReconnect(retryDelay);
    });
  }

  function scheduleReconnect(delayMs) {
    if (reconnectTimer) clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, delayMs);
  }

  // Background tabs/iframes throttle timers to ~1/min, so retry as soon as the
  // page is visible again instead of waiting for the next throttled tick.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (!reconnectTimer || explicitLeaveInFlight) return;
    reconnectAttempts = 0;
    scheduleReconnect(0);
  });

  cg.set({
    premovable: {
      enabled: true,
      showDests: true,
      castle: true,
      events: premoveEvents,
    },
    movable: {
      events: {
        after: (orig, dest, meta) => {
          // Validate locally first to avoid avoidable server rejects.
          if (!canMove() || !socket || socket.readyState !== WebSocket.OPEN) {
            updateMovable();
            return;
          }
          const moves = chess.moves({ square: orig, verbose: true });
          const possible = moves.filter((m) => m.to === dest);
          if (!possible.length) {
            updateMovable();
            return;
          }
          const promotionMoves = possible.filter((m) => m.promotion);
          if (promotionMoves.length) {
            pendingPromotionMove = {
              from: orig,
              to: dest,
              options: new Set(promotionMoves.map((m) => m.promotion)),
            };
            showPromotionOverlay();
            updateMovable();
            return;
          }
          awaitingServerMove = true;
          premoveQueued = false;
          socket.send(
            JSON.stringify({
              type: 'move',
              gameId,
              from: orig,
              to: dest,
            })
          );
          if (meta && meta.premove) {
            setGameStatus('Premove sent');
          }
        },
      },
    },
  });

  document.addEventListener(
    'click',
    (event) => {
      if (!premoveQueued || !isLiveView()) return;
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      if (boardEl && boardEl.contains(target)) return;
      clearPremove();
      updateMovable();
    },
    true
  );

  newMatchBtn.addEventListener('click', () => {
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      setGameStatus('Connection lost. Return to Chess Home to start a new match.');
      return;
    }
    if (socket && socket.readyState === WebSocket.OPEN) {
      if (gameFinished && gameId) {
        if (rematchPending) {
          socket.send(JSON.stringify({ type: 'rematch_cancel', gameId }));
        } else if (!rematchIncoming) {
          socket.send(JSON.stringify({ type: 'rematch_offer', gameId }));
        }
        return;
      }
      if (mode === 'random') {
        leaveMatchAndGoHome();
        return;
      } else {
        socket.send(JSON.stringify({ type: 'create_private' }));
        setStatus('Creating private game...');
      }
      setGameStatus('');
      gameId = null;
      myColor = null;
      awaitingServerMove = false;
      setResignVisible(false);
      hideResignConfirm();
      resetBoard();
    }
  });

  if (moveLiveBtn) moveLiveBtn.addEventListener('click', () => setViewIndex(fenHistory.length - 1));
  if (moveFirstBtn) moveFirstBtn.addEventListener('click', () => setViewIndex(0));
  if (movePrevBtn) movePrevBtn.addEventListener('click', () => setViewIndex(viewIndex - 1));
  if (moveNextBtn) moveNextBtn.addEventListener('click', () => setViewIndex(viewIndex + 1));
  if (moveLastBtn) moveLastBtn.addEventListener('click', () => setViewIndex(fenHistory.length - 1));

  if (movesListEl) {
    movesListEl.addEventListener('click', (event) => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      const moveEl = target.closest('move');
      if (!moveEl) return;
      const index = parseInt(moveEl.getAttribute('data-index') || '', 10);
      if (Number.isNaN(index)) return;
      setViewIndex(index);
    });
  }

  if (analysisOpenBtn) {
    analysisOpenBtn.addEventListener('click', () => {
      if (!analysisLastMoves.length) return;
      if (analysisLoaded || analysisLoading) {
        setAnalysisVisible(true);
        return;
      }
      runPostGameAnalysis(analysisReasonLabel);
    });
  }

  if (analysisCloseBtn) {
    analysisCloseBtn.addEventListener('click', () => {
      setAnalysisVisible(false);
    });
  }

    if (analysisListEl) {
      analysisListEl.addEventListener('click', (event) => {
        const target = event.target;
        if (!(target instanceof HTMLElement)) return;
        const moveBtn = target.closest('.analysis-move-btn');
        if (!moveBtn) return;
        const ply = Number.parseInt(moveBtn.getAttribute('data-ply') || '', 10);
        if (!Number.isFinite(ply)) return;
        analysisSelectedPly = ply;
        analysisBestMoveUci = moveBtn.getAttribute('data-best-move') || '';
        analysisPlayedMoveUci = moveBtn.getAttribute('data-played-move') || '';
        setViewIndex(ply);
      });
    }

  if (takebackOfferBtn) {
    takebackOfferBtn.addEventListener('click', () => {
      if (!socket || socket.readyState !== WebSocket.OPEN || !gameId) return;
      if (takebackPending || takebackIncoming) return;
      socket.send(JSON.stringify({ type: 'takeback_offer', gameId }));
    });
  }

  if (resignOfferBtn) {
    resignOfferBtn.addEventListener('click', () => {
      if (!gameId || gameFinished || !isLiveView()) return;
      showResignConfirm();
    });
  }

  if (resignCancelBtn) {
    resignCancelBtn.addEventListener('click', () => {
      hideResignConfirm();
    });
  }

  if (resignConfirmBtn) {
    resignConfirmBtn.addEventListener('click', () => {
      if (!socket || socket.readyState !== WebSocket.OPEN || !gameId) return;
      if (gameFinished || resignPending) return;
      resignPending = true;
      hideResignConfirm();
      updateResignOfferButton();
      socket.send(JSON.stringify({ type: 'resign', gameId }));
    });
  }

  if (promotionButtons.length) {
    promotionButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!pendingPromotionMove || !socket || socket.readyState !== WebSocket.OPEN || !gameId) return;
        const piece = btn.dataset.piece;
        if (!piece || !pendingPromotionMove.options.has(piece)) return;
        const { from, to } = pendingPromotionMove;
        pendingPromotionMove = null;
        hidePromotionOverlay();
        awaitingServerMove = true;
        socket.send(
          JSON.stringify({
            type: 'move',
            gameId,
            from,
            to,
            promotion: piece,
          })
        );
      });
    });
  }

  if (takebackCancelBtn) {
    takebackCancelBtn.addEventListener('click', () => {
      if (!socket || socket.readyState !== WebSocket.OPEN || !gameId) {
        setGameStatus('Connection lost. Unable to send response.');
        hideTakebackPanel();
        return;
      }
      disableOfferButtons();
      if (rematchPending) {
        socket.send(JSON.stringify({ type: 'rematch_cancel', gameId }));
      } else {
        socket.send(JSON.stringify({ type: 'takeback_cancel', gameId }));
      }
    });
  }

  if (takebackAcceptBtn) {
    takebackAcceptBtn.addEventListener('click', () => {
      if (!socket || socket.readyState !== WebSocket.OPEN || !gameId) {
        setGameStatus('Connection lost. Unable to accept offer.');
        hideTakebackPanel();
        return;
      }
      disableOfferButtons();
      if (takebackText) takebackText.textContent = rematchIncoming ? 'Accepting rematch...' : 'Accepting takeback...';
      if (rematchIncoming) {
        socket.send(JSON.stringify({ type: 'rematch_response', gameId, accept: true }));
      } else {
        socket.send(JSON.stringify({ type: 'takeback_response', gameId, accept: true }));
      }
    });
  }

  if (takebackDeclineBtn) {
    takebackDeclineBtn.addEventListener('click', () => {
      if (!socket || socket.readyState !== WebSocket.OPEN || !gameId) {
        setGameStatus('Connection lost. Unable to decline offer.');
        hideTakebackPanel();
        return;
      }
      disableOfferButtons();
      if (takebackText) takebackText.textContent = rematchIncoming ? 'Declining rematch...' : 'Declining takeback...';
      if (rematchIncoming) {
        socket.send(JSON.stringify({ type: 'rematch_response', gameId, accept: false }));
      } else {
        socket.send(JSON.stringify({ type: 'takeback_response', gameId, accept: false }));
      }
    });
  }

  if (createPrivateBtn) {
    createPrivateBtn.addEventListener('click', () => {
      if (socket && socket.readyState === WebSocket.OPEN) {
        const minutes = Number(friendMinutesInput?.value ?? 60);
        const increment = Number(friendIncrementInput?.value ?? 8);
        socket.send(JSON.stringify({
          type: 'create_private',
          minutes,
          increment,
          color: friendSelectedColor,
        }));
        setStatus('Creating private game...');
        if (privateCodeEl) privateCodeEl.textContent = '----';
        if (privateCodeWrap) privateCodeWrap.classList.add('hidden');
        setModalStatus('');
      }
    });
  }

  if (joinPrivateBtn) {
    joinPrivateBtn.addEventListener('click', () => {
      if (!socket || socket.readyState !== WebSocket.OPEN) return;
      const code = (joinCodeInput?.value || '').toUpperCase().trim();
      if (!code) return;
      socket.send(JSON.stringify({ type: 'join_private', code }));
      setStatus('Joining game...');
      setModalStatus('');
    });
  }

  if (cancelPrivateBtn) {
    cancelPrivateBtn.addEventListener('click', () => {
      leaveMatchAndGoHome();
    });
  }

  if (friendModalClose) {
    friendModalClose.addEventListener('click', () => {
      leaveMatchAndGoHome();
    });
  }

  if (copyCodeBtn) {
    copyCodeBtn.addEventListener('click', async () => {
      if (!privateCodeEl) return;
      const text = privateCodeEl.textContent || '';
      if (!text || text === '----') return;
      try {
        await navigator.clipboard.writeText(text);
        setModalStatus('Copied!');
        setTimeout(() => setModalStatus(''), 1000);
      } catch {
        setModalStatus('Copy failed.');
      }
    });
  }

  if (friendMinutesInput && friendMinutesValueEl) {
    friendMinutesInput.addEventListener('input', () => {
      friendMinutesValueEl.textContent = friendMinutesInput.value;
      if (createPrivateBtn) createPrivateBtn.disabled = Number(friendMinutesInput.value) <= 0;
      writeFriendSettings();
    });
    friendMinutesValueEl.textContent = friendMinutesInput.value;
    if (createPrivateBtn) createPrivateBtn.disabled = Number(friendMinutesInput.value) <= 0;
  }

  if (friendIncrementInput && friendIncrementValueEl) {
    friendIncrementInput.addEventListener('input', () => {
      friendIncrementValueEl.textContent = friendIncrementInput.value;
      writeFriendSettings();
    });
    friendIncrementValueEl.textContent = friendIncrementInput.value;
  }

  if (friendColorButtons.length) {
    friendColorButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        setFriendSelectedColor(btn.dataset.color || 'random');
      });
    });
  }

  if (mode === 'friend') {
    const saved = readFriendSettings();
    if (saved) {
      const minutes = Number(saved.minutes);
      const increment = Number(saved.increment);
      if (friendMinutesInput && Number.isFinite(minutes) && minutes >= 1 && minutes <= 150) {
        friendMinutesInput.value = String(minutes);
      }
      if (friendIncrementInput && Number.isFinite(increment) && increment >= 0 && increment <= 180) {
        friendIncrementInput.value = String(increment);
      }
      if (['random', 'white', 'black'].includes(saved.color)) {
        friendSelectedColor = saved.color;
      }
    }
    if (friendMinutesValueEl && friendMinutesInput) {
      friendMinutesValueEl.textContent = friendMinutesInput.value;
    }
    if (friendIncrementValueEl && friendIncrementInput) {
      friendIncrementValueEl.textContent = friendIncrementInput.value;
    }
    setFriendSelectedColor(friendSelectedColor);
    if (createPrivateBtn && friendMinutesInput) {
      createPrivateBtn.disabled = Number(friendMinutesInput.value) <= 0;
    }
  }

  resetBoard();
  connect();
})();
