(function () {
  const STORAGE_KEY = 'cmgPuzzles';
  const BAND_MIN = 600;
  const BAND_WIDTH = 200;
  const BAND_COUNT = 9; // 600-799 ... 2200-2399
  const START_RATING = 800;
  const MIN_RATING = 400;
  const MAX_RATING = 2400;
  const K_FACTOR = 32;
  const PICK_FROM_CLOSEST = 25;
  const OPPONENT_DELAY_MS = 500;
  const WRONG_MOVE_RESET_MS = 700;

  const RANKS = [
    { name: 'Pawn', icon: 'wP', color: '#c9407d', min: 0 },
    { name: 'Knight', icon: 'wN', color: '#7a5bc0', min: 900 },
    { name: 'Bishop', icon: 'wB', color: '#3c8a5a', min: 1200 },
    { name: 'Rook', icon: 'wR', color: '#3f72b8', min: 1500 },
    { name: 'Queen', icon: 'wQ', color: '#b8860b', min: 1800 },
    { name: 'King', icon: 'wK', color: '#c9751a', min: 2100 },
  ];

  // Friendly names for the tactic a puzzle teaches. Anything not listed (opening, short, crushing...) is not shown.
  const THEME_NAMES = {
    mateIn1: 'Mate in 1',
    mateIn2: 'Mate in 2',
    mateIn3: 'Mate in 3',
    mateIn4: 'Mate in 4',
    fork: 'Fork',
    pin: 'Pin',
    skewer: 'Skewer',
    hangingPiece: 'Hanging piece',
    discoveredAttack: 'Discovered attack',
    doubleCheck: 'Double check',
    backRankMate: 'Back-rank mate',
    smotheredMate: 'Smothered mate',
    attraction: 'Attraction',
    deflection: 'Deflection',
    sacrifice: 'Sacrifice',
    trappedPiece: 'Trapped piece',
    capturingDefender: 'Capture the defender',
    interference: 'Interference',
    clearance: 'Clearance',
    promotion: 'Promotion',
    advancedPawn: 'Advanced pawn',
    kingsideAttack: 'Kingside attack',
    queensideAttack: 'Queenside attack',
    exposedKing: 'Exposed king',
    xRayAttack: 'X-ray attack',
    defensiveMove: 'Defensive move',
    intermezzo: 'In-between move',
    equality: 'Equalize',
  };
  const THEME_PRIORITY = Object.keys(THEME_NAMES);

  const els = {
    board: document.getElementById('puzzle-board'),
    status: document.getElementById('puzzle-status'),
    banner: document.getElementById('status-banner'),
    rankIcon: document.getElementById('rank-icon'),
    rankName: document.getElementById('rank-name'),
    rankRating: document.getElementById('rank-rating'),
    rankFill: document.getElementById('rank-bar-fill'),
    rankNext: document.getElementById('rank-next'),
    statSolved: document.getElementById('stat-solved'),
    statRun: document.getElementById('stat-run'),
    statBest: document.getElementById('stat-best'),
    theme: document.getElementById('puzzle-theme'),
    nextBtn: document.getElementById('puzzle-next-btn'),
    hint: document.getElementById('puzzle-hint'),
    solution: document.getElementById('puzzle-solution'),
    home: document.getElementById('back-to-chess-home'),
  };

  let record;
  let chess;
  let cg;
  let puzzle; // { id, fen, moves, rating, themes }
  let moves = [];
  let step = 0;
  let playerColor = 'white';
  let locked = true;
  let finished = false;
  let misses = 0;
  let hinted = false;
  let startedAt = Date.now();
  let sessionSolved = 0;
  let run = 0;
  // Bumped whenever a different puzzle is loaded, so stale timers from the previous one do nothing.
  let session = 0;
  const bandCache = {};

  // ---- persistence ----

  function defaultRecord() {
    return { rating: START_RATING, seen: [], current: null, bestRun: 0 };
  }

  function loadRecord() {
    try {
      const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || 'null');
      if (parsed && typeof parsed.rating === 'number' && Array.isArray(parsed.seen)) {
        return Object.assign(defaultRecord(), parsed);
      }
    } catch (e) {
      // Fall through to a fresh record.
    }
    return defaultRecord();
  }

  function saveRecord() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(record));
    } catch (e) {
      // Storage can be blocked inside an iframe; progress just won't persist.
    }
  }

  // ---- rank / rating ----

  function rankIndexFor(rating) {
    let idx = 0;
    RANKS.forEach((r, i) => {
      if (rating >= r.min) idx = i;
    });
    return idx;
  }

  function renderRank() {
    const idx = rankIndexFor(record.rating);
    const rank = RANKS[idx];
    const next = RANKS[idx + 1];
    // The rank is shown with the same pieces as the board.
    els.rankIcon.style.background = rank.color;
    els.rankIcon.innerHTML =
      '<img src="assets/images/pieces/merida/' + rank.icon + '.svg" alt="" width="32" height="32" />';
    els.rankName.textContent = rank.name;
    els.rankRating.textContent = 'Puzzle rating ' + record.rating;
    if (next) {
      const pct = Math.max(0, Math.min(1, (record.rating - rank.min) / (next.min - rank.min)));
      els.rankFill.style.width = Math.round(pct * 100) + '%';
      els.rankNext.textContent = next.min - record.rating + ' points to ' + next.name;
    } else {
      els.rankFill.style.width = '100%';
      els.rankNext.textContent = 'Top rank!';
    }
  }

  function renderStats() {
    els.statSolved.textContent = String(sessionSolved);
    els.statRun.textContent = String(run);
    els.statBest.textContent = String(record.bestRun);
    // Nothing to report until the player has solved a puzzle.
    document.querySelector('.session-card').classList.toggle('hidden', sessionSolved === 0);
  }

  function applyResult(score) {
    // Elo-style update: beating a harder puzzle is worth more than beating an easy one.
    const expected = 1 / (1 + Math.pow(10, (puzzle.rating - record.rating) / 400));
    const delta = Math.round(K_FACTOR * (score - expected));
    const before = rankIndexFor(record.rating);
    record.rating = Math.max(MIN_RATING, Math.min(MAX_RATING, record.rating + delta));
    return { delta, promoted: rankIndexFor(record.rating) > before };
  }

  // ---- puzzle selection ----

  function bandIndexFor(rating) {
    return Math.max(0, Math.min(BAND_COUNT - 1, Math.floor((rating - BAND_MIN) / BAND_WIDTH)));
  }

  function loadBand(index) {
    if (!bandCache[index]) {
      const url = 'assets/practice/band-' + (BAND_MIN + index * BAND_WIDTH) + '.json';
      bandCache[index] = fetch(url).then((r) => {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      });
    }
    return bandCache[index];
  }

  async function collectUnseen(indexes) {
    const seen = new Set(record.seen);
    const pools = await Promise.all(indexes.map(loadBand));
    return pools.flat().filter((p) => !seen.has(p[0]));
  }

  async function chooseNext() {
    const center = bandIndexFor(record.rating);
    const near = [center - 1, center, center + 1].filter((i) => i >= 0 && i < BAND_COUNT);
    let candidates = await collectUnseen(near);
    if (!candidates.length) {
      // Played out the neighbourhood; look at every band before recycling anything.
      candidates = await collectUnseen(Array.from({ length: BAND_COUNT }, (_, i) => i));
    }
    if (!candidates.length) {
      record.seen = [];
      candidates = await collectUnseen(near);
    }
    candidates.sort((a, b) => Math.abs(a[3] - record.rating) - Math.abs(b[3] - record.rating));
    const pool = candidates.slice(0, PICK_FROM_CLOSEST);
    return pool[Math.floor(Math.random() * pool.length)];
  }

  function toPuzzle(raw) {
    return { id: raw[0], fen: raw[1], moves: raw[2].split(' '), rating: raw[3], themes: raw[4].split(' ') };
  }

  function themeText() {
    const picked = THEME_PRIORITY.filter((t) => puzzle.themes.indexOf(t) !== -1)
      .slice(0, 2)
      .map((t) => THEME_NAMES[t]);
    return picked.length ? 'You found: ' + picked.join(' · ') : '';
  }

  // ---- status ----

  function setStatus(text, tone) {
    els.status.textContent = text;
    els.banner.classList.remove('puzzle-correct', 'puzzle-wrong');
    if (tone) els.banner.classList.add('puzzle-' + tone);
  }

  function sideToMoveText() {
    return playerColor === 'white' ? 'Find White\u2019s best move' : 'Find Black\u2019s best move';
  }

  // ---- board ----

  function later(fn, ms) {
    const mine = session;
    window.setTimeout(() => {
      if (mine === session) fn();
    }, ms);
  }

  function toDests() {
    const dests = new Map();
    chess.moves({ verbose: true }).forEach((m) => {
      if (!dests.has(m.from)) dests.set(m.from, []);
      dests.get(m.from).push(m.to);
    });
    return dests;
  }

  function colorOf(turn) {
    return turn === 'w' ? 'white' : 'black';
  }

  function syncBoard(lastMove) {
    cg.set({
      fen: chess.fen(),
      turnColor: colorOf(chess.turn()),
      check: chess.in_check() ? colorOf(chess.turn()) : false,
      lastMove: lastMove || false,
      movable: {
        free: false,
        color: locked ? undefined : playerColor,
        dests: locked ? new Map() : toDests(),
      },
    });
  }

  function applyUci(uci) {
    const from = uci.slice(0, 2);
    const to = uci.slice(2, 4);
    chess.move({ from, to, promotion: uci.length > 4 ? uci[4] : undefined });
    syncBoard([from, to]);
  }

  function promotionFor(orig, dest) {
    const piece = chess.get(orig);
    if (!piece || piece.type !== 'p') return undefined;
    if (dest[1] !== '8' && dest[1] !== '1') return undefined;
    const expected = moves[step];
    // Use the solution's promotion piece when it is the same move, otherwise default to a queen.
    if (expected && expected.slice(0, 4) === orig + dest && expected.length > 4) return expected[4];
    return 'q';
  }

  function showHint() {
    cg.selectSquare(moves[step].slice(0, 2), true);
    hinted = true;
  }

  function onUserMove(orig, dest) {
    if (locked || finished) return;
    const promotion = promotionFor(orig, dest);
    const uci = orig + dest + (promotion || '');
    const made = chess.move({ from: orig, to: dest, promotion });
    if (!made) {
      syncBoard();
      return;
    }
    const isExpected = uci === moves[step];
    const isAlternateMate = !isExpected && chess.in_checkmate();
    if (!isExpected && !isAlternateMate) {
      chess.undo();
      misses += 1;
      locked = true;
      setStatus('Not the best move — try again', 'wrong');
      later(() => {
        locked = false;
        syncBoard();
        setStatus(sideToMoveText());
      }, WRONG_MOVE_RESET_MS);
      return;
    }
    syncBoard([orig, dest]);
    step += 1;
    if (isAlternateMate || step >= moves.length) {
      finish(misses === 0 && !hinted ? 'clean' : 'assisted');
      return;
    }
    locked = true;
    setStatus('Correct!', 'correct');
    later(() => {
      applyUci(moves[step]);
      step += 1;
      locked = false;
      syncBoard([moves[step - 1].slice(0, 2), moves[step - 1].slice(2, 4)]);
      setStatus('Keep going — find the next move');
    }, OPPONENT_DELAY_MS);
  }

  // Sends one anonymous event per finished puzzle so we can see how puzzles are performing.
  function reportPuzzleStats(kind, ratingBefore, ratingChange) {
    const body = JSON.stringify({
      result: kind,
      puzzleId: puzzle.id,
      puzzleRating: puzzle.rating,
      playerRating: ratingBefore,
      hinted: hinted,
      misses: misses,
      durationMs: Math.max(0, Date.now() - startedAt),
      ratingChange: ratingChange,
    });
    try {
      if (navigator.sendBeacon && window.ChessRuntime) {
        const blob = new Blob([body], { type: 'application/json' });
        if (navigator.sendBeacon(window.ChessRuntime.apiUrl('/api/puzzle_stats'), blob)) return;
      }
    } catch (_) {}
    try {
      fetch(window.ChessRuntime.apiUrl('/api/puzzle_stats'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: body,
        keepalive: true,
      }).catch(function () {});
    } catch (_) {}
  }

  function finish(kind) {
    finished = true;
    locked = true;
    syncBoard();
    const score = kind === 'clean' ? 1 : kind === 'assisted' ? 0.5 : 0;
    const ratingBefore = record.rating;
    const result = applyResult(score);
    reportPuzzleStats(kind, ratingBefore, result.delta);
    const sign = result.delta >= 0 ? '+' : '−';
    const points = ' (' + sign + Math.abs(result.delta) + ')';

    if (record.seen.indexOf(puzzle.id) === -1) record.seen.push(puzzle.id);
    record.current = null;
    if (kind === 'clean') {
      sessionSolved += 1;
      run += 1;
      record.bestRun = Math.max(record.bestRun, run);
    } else {
      if (kind === 'assisted') sessionSolved += 1;
      run = 0;
    }
    saveRecord();

    let message = kind === 'clean' ? 'Solved first try!' : kind === 'assisted' ? 'Solved!' : 'Solution shown';
    if (result.promoted) message = 'Promoted to ' + RANKS[rankIndexFor(record.rating)].name + '!';
    setStatus(message + points, kind === 'failed' ? undefined : 'correct');

    const text = kind === 'failed' ? '' : themeText();
    els.theme.textContent = text;
    els.theme.classList.toggle('hidden', !text);
    els.hint.classList.add('hidden');
    els.solution.classList.add('hidden');
    els.nextBtn.classList.remove('hidden');
    renderRank();
    renderStats();
  }

  function showSolution() {
    if (finished || locked) return;
    finish('failed');
    locked = true;
    const play = () => {
      if (step >= moves.length) return;
      applyUci(moves[step]);
      step += 1;
      later(play, 900);
    };
    play();
  }

  // ---- loading a puzzle ----

  function startPuzzle(raw) {
    session += 1;
    puzzle = toPuzzle(raw);
    moves = puzzle.moves;
    step = 0;
    misses = 0;
    hinted = false;
    startedAt = Date.now();
    finished = false;
    locked = true;
    record.current = raw;
    saveRecord();

    els.theme.classList.add('hidden');
    els.nextBtn.classList.add('hidden');
    els.hint.classList.remove('hidden');
    els.solution.classList.remove('hidden');

    chess = new window.Chess(puzzle.fen);
    // The player solves as the side that moves after the opponent's setup move.
    playerColor = chess.turn() === 'w' ? 'black' : 'white';
    if (!cg) {
      cg = window.Chessground(els.board, {
        fen: chess.fen(),
        orientation: playerColor,
        turnColor: colorOf(chess.turn()),
        check: false,
        movable: { free: false, color: undefined, dests: new Map(), events: { after: onUserMove } },
      });
    } else {
      cg.cancelMove();
      cg.set({ orientation: playerColor });
      syncBoard();
    }

    setStatus('Get ready...');
    later(() => {
      applyUci(moves[0]);
      step = 1;
      locked = false;
      syncBoard([moves[0].slice(0, 2), moves[0].slice(2, 4)]);
      setStatus(sideToMoveText());
    }, 800);
  }

  async function nextPuzzle() {
    setStatus('Finding a puzzle...');
    try {
      startPuzzle(await chooseNext());
    } catch (e) {
      setStatus("Couldn't load a puzzle. Please try again later.");
    }
  }

  els.hint.addEventListener('click', () => {
    if (finished || locked || step >= moves.length) return;
    showHint();
    setStatus('Hint: try moving the highlighted piece');
  });
  els.solution.addEventListener('click', showSolution);
  els.nextBtn.addEventListener('click', nextPuzzle);
  els.home.addEventListener('click', () => {
    window.location.href = 'index.html';
  });

  record = loadRecord();
  renderRank();
  renderStats();
  if (record.current) {
    // Pick up the puzzle the player was in the middle of when they left.
    startPuzzle(record.current);
  } else {
    nextPuzzle();
  }
})();
