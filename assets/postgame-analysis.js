(function () {
  const INF = 1000000;
  const MATE_CP = 20000;
  // Resolve relative to this script because CoolmathGames hosts the ZIP inside a
  // game-specific subdirectory rather than at the website root.
  const analysisScriptUrl = document.currentScript && document.currentScript.src;
  const STOCKFISH_WORKER_PATH = analysisScriptUrl
    ? new URL('lib/stockfish/stockfish-18-lite-single.js', analysisScriptUrl).href
    : 'assets/lib/stockfish/stockfish-18-lite-single.js';

  const PIECE_VALUES = {
    p: 100,
    n: 320,
    b: 330,
    r: 500,
    q: 900,
    k: 0,
  };

  function isCheckmate(chess) {
    return (
      (typeof chess.isCheckmate === 'function' && chess.isCheckmate()) ||
      (typeof chess.in_checkmate === 'function' && chess.in_checkmate())
    );
  }

  function isDraw(chess) {
    return (
      (typeof chess.isDraw === 'function' && chess.isDraw()) ||
      (typeof chess.in_draw === 'function' && chess.in_draw()) ||
      (typeof chess.isStalemate === 'function' && chess.isStalemate()) ||
      (typeof chess.in_stalemate === 'function' && chess.in_stalemate())
    );
  }

  function evaluateWhiteMaterial(chess) {
    const board = chess.board();
    let score = 0;
    for (let rank = 0; rank < board.length; rank += 1) {
      for (let file = 0; file < board[rank].length; file += 1) {
        const piece = board[rank][file];
        if (!piece) continue;
        const val = PIECE_VALUES[piece.type] || 0;
        score += piece.color === 'w' ? val : -val;
      }
    }
    return score;
  }

  function evaluateForTurnFallback(chess) {
    const whiteScore = evaluateWhiteMaterial(chess);
    return chess.turn() === 'w' ? whiteScore : -whiteScore;
  }

  function negamaxFallback(chess, depth, alpha, beta) {
    if (isCheckmate(chess)) return -MATE_CP - depth;
    if (isDraw(chess) || depth <= 0) return evaluateForTurnFallback(chess);

    const moves = chess.moves({ verbose: true });
    if (!moves.length) return evaluateForTurnFallback(chess);

    let best = -INF;
    for (let i = 0; i < moves.length; i += 1) {
      chess.move(moves[i]);
      const score = -negamaxFallback(chess, depth - 1, -beta, -alpha);
      chess.undo();

      if (score > best) best = score;
      if (score > alpha) alpha = score;
      if (alpha >= beta) break;
    }
    return best;
  }

  function classifyLoss(lossCp) {
    if (lossCp >= 250) return 'blunder';
    if (lossCp >= 120) return 'mistake';
    if (lossCp >= 60) return 'inaccuracy';
    return 'good';
  }

  function toMoveLabel(plyIndex, color) {
    const moveNumber = Math.floor(plyIndex / 2) + 1;
    return color === 'white' ? `${moveNumber}.` : `${moveNumber}...`;
  }

  function toUci(move) {
    if (!move || !move.from || !move.to) return '';
    return `${move.from}${move.to}${move.promotion || ''}`;
  }

  function findMoveFromUci(chess, uci) {
    if (!chess || !uci || uci === '(none)' || uci.length < 4) return null;
    const from = uci.slice(0, 2);
    const to = uci.slice(2, 4);
    const promotion = uci.slice(4) || '';
    const moves = chess.moves({ verbose: true });
    for (let i = 0; i < moves.length; i += 1) {
      const move = moves[i];
      if (
        move.from === from &&
        move.to === to &&
        (move.promotion || '') === promotion
      ) {
        return move;
      }
    }
    return null;
  }

  function uciToSan(chess, uci) {
    const move = findMoveFromUci(chess, uci);
    return move ? move.san : (uci || '(none)');
  }

  function scoreToCp(scoreObj) {
    if (!scoreObj) return 0;
    if (typeof scoreObj.cp === 'number' && Number.isFinite(scoreObj.cp)) return scoreObj.cp;
    if (typeof scoreObj.mate === 'number' && Number.isFinite(scoreObj.mate)) {
      const sign = scoreObj.mate >= 0 ? 1 : -1;
      return sign * (MATE_CP - Math.min(Math.abs(scoreObj.mate), 100));
    }
    return 0;
  }

  function parseMaxIssues(options) {
    const raw = options && options.maxIssues;
    if (raw === undefined || raw === null) return Number.POSITIVE_INFINITY;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < 1) return Number.POSITIVE_INFINITY;
    return Math.floor(parsed);
  }

  function getTerminalScoreForMover(chess) {
    if (isCheckmate(chess)) return MATE_CP;
    if (isDraw(chess)) return 0;
    return null;
  }

  function parseStockfishInfo(line) {
    if (!line || line.indexOf('info ') !== 0) return null;
    const tokens = line.trim().split(/\s+/);
    const depthIndex = tokens.indexOf('depth');
    const scoreIndex = tokens.indexOf('score');
    if (depthIndex < 0 || scoreIndex < 0 || scoreIndex + 2 >= tokens.length) return null;

    const depth = Number(tokens[depthIndex + 1]);
    const type = tokens[scoreIndex + 1];
    const raw = Number(tokens[scoreIndex + 2]);
    if (!Number.isFinite(depth) || !Number.isFinite(raw)) return null;

    if (type === 'cp') return { depth, cp: raw };
    if (type === 'mate') return { depth, mate: raw };
    return null;
  }

  function createStockfishWorker() {
    if (typeof Worker !== 'function') return null;
    try {
      return new Worker(STOCKFISH_WORKER_PATH);
    } catch (_) {
      return null;
    }
  }

  class StockfishClient {
    constructor() {
      this.worker = null;
      this.bestInfo = null;
      this.currentResolver = null;
      this.currentRejecter = null;
      this.readyResolver = null;
      this.readyRejecter = null;
      this.ready = false;
      this.isTerminated = false;
    }

    async init() {
      this.worker = createStockfishWorker();
      if (!this.worker) throw new Error('Stockfish worker unavailable');

      this.worker.addEventListener('message', (event) => {
        const text = String(event.data || '');
        if (!text) return;

        if (!this.ready && text === 'readyok' && this.readyResolver) {
          this.ready = true;
          this.readyResolver();
          this.readyResolver = null;
          this.readyRejecter = null;
          return;
        }

        if (text.indexOf('info ') === 0) {
          const parsed = parseStockfishInfo(text);
          if (parsed) {
            if (!this.bestInfo || parsed.depth >= this.bestInfo.depth) {
              this.bestInfo = parsed;
            }
          }
          return;
        }

        if (text.indexOf('bestmove ') === 0 && this.currentResolver) {
          const parts = text.split(/\s+/);
          const bestMove = parts[1] || '(none)';
          const result = { bestMove, score: this.bestInfo };
          const resolve = this.currentResolver;
          this.currentResolver = null;
          this.currentRejecter = null;
          this.bestInfo = null;
          resolve(result);
        }
      });

      this.worker.addEventListener('error', (error) => {
        if (this.readyRejecter) {
          this.readyRejecter(error);
          this.readyResolver = null;
          this.readyRejecter = null;
        }
        if (this.currentRejecter) {
          this.currentRejecter(error);
          this.currentResolver = null;
          this.currentRejecter = null;
        }
      });

      await new Promise((resolve, reject) => {
        this.readyResolver = resolve;
        this.readyRejecter = reject;
        this.worker.postMessage('uci');
        this.worker.postMessage('isready');
        setTimeout(() => {
          if (!this.ready) reject(new Error('Stockfish init timeout'));
        }, 8000);
      });
    }

    analyzeFen(fen, depth) {
      if (!this.worker || this.isTerminated) {
        return Promise.reject(new Error('Stockfish worker missing'));
      }
      if (this.currentResolver) {
        return Promise.reject(new Error('Stockfish is busy'));
      }

      this.bestInfo = null;
      return new Promise((resolve, reject) => {
        this.currentResolver = resolve;
        this.currentRejecter = reject;
        this.worker.postMessage('position fen ' + fen);
        this.worker.postMessage('go depth ' + depth);
      });
    }

    terminate() {
      if (!this.worker || this.isTerminated) return;
      this.isTerminated = true;
      try {
        this.worker.postMessage('quit');
      } catch (_) {}
      this.worker.terminate();
      this.worker = null;
    }
  }

  async function analyzeGameFallback(moveHistory, options) {
    const moves = Array.isArray(moveHistory) ? moveHistory.slice() : [];
    const depth = Math.max(1, Number((options && options.depth) || 2));
    const maxIssues = parseMaxIssues(options);
    const maxPlies = Math.max(1, Number((options && options.maxPlies) || 80));

    const chess = new Chess();
    const issues = [];
    let inaccuracies = 0;
    let mistakes = 0;
    let blunders = 0;
    let analyzedPlies = 0;
    const capped = moves.slice(0, maxPlies);

    for (let i = 0; i < capped.length; i += 1) {
      const san = capped[i];
      const playedMove = chess.move(san, { sloppy: true });
      if (!playedMove) break;
      chess.undo();

      const legalMoves = chess.moves({ verbose: true });
      if (!legalMoves.length) break;

      let bestScore = -INF;
      let bestSan = legalMoves[0].san;
      let bestMoveUci = toUci(legalMoves[0]);
      let playedScore = null;
      const playedPromotion = playedMove.promotion || '';

      for (let j = 0; j < legalMoves.length; j += 1) {
        const candidate = legalMoves[j];
        chess.move(candidate);
        const score = -negamaxFallback(chess, depth - 1, -INF, INF);
        chess.undo();

        if (score > bestScore) {
          bestScore = score;
          bestSan = candidate.san;
          bestMoveUci = toUci(candidate);
        }
        const sameMove =
          candidate.from === playedMove.from &&
          candidate.to === playedMove.to &&
          (candidate.promotion || '') === playedPromotion;
        if (sameMove) playedScore = score;
      }

      if (playedScore === null) playedScore = bestScore;
      const lossCp = Math.max(0, bestScore - playedScore);
      const quality = classifyLoss(lossCp);
      if (quality === 'inaccuracy') inaccuracies += 1;
      if (quality === 'mistake') mistakes += 1;
      if (quality === 'blunder') blunders += 1;
        if (quality !== 'good') {
          issues.push({
            ply: i + 1,
            moveLabel: toMoveLabel(i, playedMove.color === 'w' ? 'white' : 'black'),
            playedSan: playedMove.san,
            playedMoveUci: toUci(playedMove),
            bestSan,
            bestMoveUci,
            lossCp,
            quality,
            color: playedMove.color === 'w' ? 'white' : 'black',
          });
        }

      chess.move(playedMove);
      analyzedPlies += 1;
      if (i % 4 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
    }

    issues.sort((a, b) => b.lossCp - a.lossCp);
    return {
      analyzedPlies,
      inaccuracies,
      mistakes,
      blunders,
      issues: issues.slice(0, Number.isFinite(maxIssues) ? maxIssues : undefined),
      engine: 'fallback',
    };
  }

  async function analyzeGameWithStockfish(moveHistory, options) {
    const moves = Array.isArray(moveHistory) ? moveHistory.slice() : [];
    const depth = Math.max(4, Number((options && options.depth) || 10));
    const maxIssues = parseMaxIssues(options);
    const maxPlies = Math.max(1, Number((options && options.maxPlies) || 80));
    const capped = moves.slice(0, maxPlies);

    const chess = new Chess();
    const sf = new StockfishClient();
    await sf.init();

    const issues = [];
    let inaccuracies = 0;
    let mistakes = 0;
    let blunders = 0;
    let analyzedPlies = 0;

    try {
      for (let i = 0; i < capped.length; i += 1) {
        const san = capped[i];
        const playedMove = chess.move(san, { sloppy: true });
        if (!playedMove) break;
        chess.undo();

        const fenBefore = chess.fen();
        const best = await sf.analyzeFen(fenBefore, depth);
        const bestCp = scoreToCp(best.score);
        const bestMoveUci = best.bestMove && best.bestMove !== '(none)' ? best.bestMove : '';
        const bestSan = bestMoveUci ? uciToSan(chess, bestMoveUci) : '(none)';

        chess.move(playedMove);
        let playedCp = getTerminalScoreForMover(chess);
        if (playedCp === null) {
          const fenAfter = chess.fen();
          const after = await sf.analyzeFen(fenAfter, depth);
          playedCp = -scoreToCp(after.score);
        }

        const lossCp = Math.max(0, bestCp - playedCp);
        const quality = classifyLoss(lossCp);
        if (quality === 'inaccuracy') inaccuracies += 1;
        if (quality === 'mistake') mistakes += 1;
        if (quality === 'blunder') blunders += 1;
        if (quality !== 'good') {
          issues.push({
            ply: i + 1,
            moveLabel: toMoveLabel(i, playedMove.color === 'w' ? 'white' : 'black'),
            playedSan: playedMove.san,
            playedMoveUci: toUci(playedMove),
            bestSan,
            bestMoveUci,
            lossCp,
            quality,
            color: playedMove.color === 'w' ? 'white' : 'black',
          });
        }

        analyzedPlies += 1;
        if (i % 2 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
      }
    } finally {
      sf.terminate();
    }

    issues.sort((a, b) => b.lossCp - a.lossCp);
    return {
      analyzedPlies,
      inaccuracies,
      mistakes,
      blunders,
      issues: issues.slice(0, Number.isFinite(maxIssues) ? maxIssues : undefined),
      engine: 'stockfish',
    };
  }

  async function analyzeGame(moveHistory, options) {
    if (typeof Chess !== 'function') {
      throw new Error('Chess parser is unavailable');
    }
    const moves = Array.isArray(moveHistory) ? moveHistory.slice() : [];
    if (!moves.length) {
      return {
        analyzedPlies: 0,
        inaccuracies: 0,
        mistakes: 0,
        blunders: 0,
        issues: [],
        engine: 'none',
      };
    }

    try {
      return await analyzeGameWithStockfish(moves, options);
    } catch (error) {
      if (window.console && typeof window.console.warn === 'function') {
        window.console.warn('[analysis] Stockfish unavailable, using fallback analyzer', error);
      }
      return analyzeGameFallback(moves, options);
    }
  }

  window.CMGPostGameAnalysis = {
    analyzeGame,
  };
})();
