(function () {
  const scriptUrl = document.currentScript && document.currentScript.src;
  const WORKER_PATH = scriptUrl
    ? new URL('lib/stockfish/stockfish-18-lite-single.js', scriptUrl).href
    : 'assets/lib/stockfish/stockfish-18-lite-single.js';

  const COACH_DEPTH = 12;
  // Opponent strength per level: Stockfish "Skill Level" plus a search depth cap.
  const LEVELS = {
    1: { skill: 0, depth: 1 },
    2: { skill: 8, depth: 5 },
    3: { skill: 15, depth: 10 },
  };
  const PIECE_NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
  const QUALITY_LABELS = {
    best: 'Best move',
    great: 'Great move',
    good: 'Good move',
    inaccuracy: 'Inaccuracy',
    mistake: 'Mistake',
    blunder: 'Blunder',
  };

  // Per-coach wording for status lines; falls back to the default English text.
  function say(key, fallback) {
    return (coachInfo.ui && coachInfo.ui[key]) || fallback;
  }

  // Like fillTemplate, but lets a coach decorate piece names (Ava adds a picture).
  // A coach line can be a list of variants. Pick one at random, never the same one twice in a row.
  const lastVariant = new WeakMap();
  function pickVariant(list) {
    if (!Array.isArray(list)) return list;
    if (list.length === 1) return list[0];
    let i = Math.floor(Math.random() * list.length);
    if (i === lastVariant.get(list)) i = (i + 1 + Math.floor(Math.random() * (list.length - 1))) % list.length;
    lastVariant.set(list, i);
    return list[i];
  }

  function fillCoach(template, vars) {
    template = pickVariant(template);
    const out = Object.assign({}, vars);
    if (coachInfo.pieceText) {
      ['moved', 'piece', 'attacker', 'betterPiece'].forEach((key) => {
        if (out[key] && coachInfo.pieceText[out[key]]) out[key] = coachInfo.pieceText[out[key]];
      });
    }
    return fillTemplate(template, out);
  }

  function qualityLabel(q) {
    return (coachInfo.labels && coachInfo.labels[q]) || QUALITY_LABELS[q];
  }

  // Wording for hints and move feedback. Placeholders: {san} move, {moved} piece you moved,
  // {to} destination square, {piece} the piece involved, {attacker}, {sq}, {n} moves to mate.
  const DEFAULT_REASONS = {
    mate: 'It is checkmate!',
    capture: 'It captures a {piece}.',
    castle: 'It castles your king to safety.',
    promote: 'It promotes your pawn.',
    check: 'It gives check.',
    improve: 'It improves your {piece}.',
    center: 'It claims space in the centre.',
    develop: 'It brings your {moved} into the game.',
  };
  const COACHES = {
    // Ava: short, simple words (about a 1st-2nd grade reading level) for new readers and
    // people learning English. No chess jargon, no move notation.
    ava: {
      greeting: 'Hi! I am Ava \u{1F44B} Move a piece. I will help you! \u{1F60A}',
      hint: 'Move your {moved} to {to}.',
      ui: {
        yourMove: 'Your move',
        thinking: 'Thinking...',
        youWin: 'You win!',
        computerWins: 'The computer wins',
        draw: 'Draw',
        coachThinking: 'Thinking...',
        takenBack: 'Move taken back. Try a new move!',
      },
      // Piece names get a picture so new readers can match the word to the piece.
      pieceText: {
        pawn: 'pawn \u265F\uFE0F',
        knight: 'knight \u265E',
        bishop: 'bishop \u265D',
        rook: 'rook \u265C',
        queen: 'queen \u265B',
        king: 'king \u265A',
      },
      labels: {
        best: '\u2B50 Best!',
        great: '\u{1F44D} Great!',
        good: '\u{1F642} Good',
        inaccuracy: '\u{1F914} Not best',
        mistake: '\u{1F62E} Oops',
        blunder: '\u{1F631} Big oops',
      },
      // Only talk about checkmate when it is close enough to find.
      mateLimit: 2,
      explainMoves: true,
      reasons: {
        mate: '\u{1F3C6} This wins the game!',
        capture: [
          '\u{1F3AF} You take a {piece}.',
          '\u{1F3AF} Yum! You eat a {piece}.',
          '\u{1F3AF} You win a {piece}. That helps you!',
        ],
        castle: [
          '\u{1F3F0} Your king goes to a safe place.',
          '\u{1F3F0} Your king hides. Now it is safe!',
        ],
        promote: '\u{1F451} Your pawn turns into a queen.',
        check: [
          '\u26A1 You attack the king.',
          '\u26A1 The king must run!',
        ],
        center: [
          '\u{1F31F} It goes to the middle. The middle is a great place!',
          '\u{1F31F} The middle gives your pieces room to move.',
        ],
        develop: [
          '\u{1F680} Your {moved} comes out to play.',
          '\u{1F680} Now your {moved} can help you.',
          '\u{1F680} Pieces at home cannot help. Your {moved} is out now!',
        ],
        improve: [
          '\u{1F31F} It helps your {piece}.',
          '\u{1F31F} Your {piece} is in a better place now.',
        ],
      },
      lines: {
        best: [
          'Wow! Your {moved} to {to} is the best move! \u{1F389}',
          'Super! Your {moved} to {to} is the very best move! \u2B50',
          'You found the best move! Your {moved} to {to}! \u{1F389}',
        ],
        great: [
          'Great move! Your {moved} to {to} is very good! \u{1F44F}',
          'Nice! Your {moved} to {to} is a really good move! \u{1F44F}',
          'Well done! Your {moved} to {to} is very strong! \u{1F4AA}',
        ],
        good: [
          'Your {moved} to {to} is a good move. \u{1F44D}',
          'Good job! Your {moved} to {to} is a good move. \u{1F44D}',
          'That works! Your {moved} to {to} is fine. \u{1F642}',
        ],
        inaccuracy: [
          'Your {moved} to {to} is okay. A better move was your {betterPiece} from {betterFrom} to {betterTo}. \u{1F50E}',
          'Hmm, your {moved} to {to} is okay. Next time try your {betterPiece} from {betterFrom} to {betterTo}! \u{1F4A1}',
        ],
        mistake: [
          'Oops! This is not a good move. Press Take back \u21A9\uFE0F Try again!',
          'Oops! There was a better move. Press Take back \u21A9\uFE0F Try again!',
        ],
        blunder: [
          'Oh no! This is a big mistake. Press Take back \u21A9\uFE0F Try again!',
          'Uh oh! This move is a big oops. Press Take back \u21A9\uFE0F Try again!',
        ],
      },
      facts: {
        allowsMate: 'Oh no! The other side can win very soon. Press Take back \u21A9\uFE0F Try again!',
        missedMate: 'You can win very fast with a different move! \u{1F3C6} Press Take back \u21A9\uFE0F Try again!',
        hangs: 'Oh no! The other side can take your {piece} for free. Press Take back \u21A9\uFE0F Try again!',
        badTrade: 'Oh no! A {attacker} can take your {piece}. That is a bad trade. Press Take back \u21A9\uFE0F',
        missedCapture: 'You can take a {piece}! \u{1F440} Press Hint \u{1F4A1} to see how.',
      },
    },
    max: {
      greeting: 'Your move. I will grade it.',
      hint: 'Play {san}. ',
      lines: {
        best: '{san}. Correct.',
        great: '{san}. Strong.',
        good: '{san}. Fine.',
        inaccuracy: '{san}. Not the best. {better} was better.',
        mistake: '{san} is a mistake. Take it back.',
        blunder: '{san} is a blunder. Take it back.',
      },
      facts: {
        allowsMate: '{san} allows mate in {n}. Take it back.',
        missedMate: '{san} misses mate in {n}. Take it back.',
        hangs: '{san} hangs your {piece} on {sq}. Take it back.',
        badTrade: '{san} loses your {piece} on {sq} for a {attacker}. Bad trade.',
        missedCapture: '{san} misses a free {piece}. Look again.',
      },
    },
    sage: {
      greeting: 'Take your time. Think about what each piece wants to do.',
      hint: 'Consider {san}. ',
      explainMoves: true,
      reasons: {
        mate: 'It ends the game: the king has nowhere to go.',
        capture: 'It wins a {piece} and a material advantage.',
        castle: 'It tucks your king away and brings a rook into play.',
        promote: 'It turns your pawn into a queen, a big gain in power.',
        check: 'It forces your opponent to respond, so you keep control.',
        center: 'It claims central space, which gives your pieces room.',
        develop: 'It brings a new piece into the game, where it can do more.',
        improve: 'It puts your {piece} on a more useful square.',
      },
      lines: {
        best: '{san} is the best move here. It keeps your position at its strongest.',
        great: '{san} is a very strong choice. It keeps your advantage.',
        good: '{san} is reasonable. It does not lose anything, but a stronger idea existed.',
        inaccuracy: '{san} gives up a little. {better} was stronger. Ask what your opponent can do after {san}.',
        mistake: '{san} costs you ground. Look at what it leaves undefended, then try again.',
        blunder: '{san} loses material or the game. Check which pieces are attacked before moving.',
      },
      facts: {
        allowsMate: "{san} allows checkmate in {n}. Before you move, look at your opponent's checks and captures.",
        missedMate: 'There was checkmate in {n}. Before moving, look for checks that leave the king no escape.',
        hangs: '{san} leaves your {piece} on {sq} capturable for free. Before moving, ask what is attacked and who protects it.',
        badTrade: '{san} lets a {attacker} take your {piece} on {sq}. A {piece} is worth more than a {attacker}, so this trade loses material.',
        missedCapture: '{san} missed a chance to win a {piece}. Scan for enemy pieces you can safely capture.',
      },
    },
    // Knox: advanced coach. Uses full chess terminology, names openings, and points at
    // tactical themes.
    knox: {
      greeting: 'Knox here. Play your first move and I will name the opening and its ideas.',
      hint: '{san}! ',
      showOpening: true,
      explainMoves: true,
      reasons: {
        pawn: 'A pawn advance: gains space and restricts enemy pieces.',
        center: 'Stakes a claim in the centre and increases piece mobility.',
        develop: 'Develops the {moved} toward the centre.',
        mate: 'Delivers checkmate.',
        capture: 'Wins the {piece} by capture.',
        castle: 'Castles: king safety and a rook connected to the centre.',
        promote: 'Promotes the pawn with tempo.',
        check: 'A forcing check that gains a tempo.',
        improve: 'Improves the {piece}: better squares and more scope.',
      },
      lines: {
        best: '{san} is the engine choice. Accurate.',
        great: '{san} is near-best and keeps the initiative.',
        good: '{san} is playable. It holds the balance but concedes some initiative.',
        inaccuracy: '{san} is an inaccuracy. It cedes a tempo or a small positional edge. Preferable was {better}.',
        mistake: '{san} is a mistake. It surrenders a clear advantage. Check forcing moves first: checks, captures, threats.',
        blunder: '{san} is a blunder. It drops material or the game. Calculate forcing lines before you commit.',
      },
      facts: {
        allowsMate: '{san} permits a forced mate in {n}. Check every enemy check and capture before you play.',
        missedMate: 'You had a forced mate in {n}. {san} misses the mating net. Search the checks first.',
        hangs: '{san} leaves your {piece} en prise on {sq}. Run a blunder check: is every piece defended?',
        badTrade: '{san} allows {attacker}x{piece} on {sq}: an unfavourable exchange. Count attackers and defenders on {sq}.',
        missedCapture: '{san} overlooks a winning capture of the {piece}. Rescan for loose pieces and tactics: forks, pins, skewers, discovered attacks.',
      },
    },
  };

  // Short opening notes for Coach Knox. Each line is the moves played so far; the longest
  // line that matches the start of the game names the opening.
  const OPENINGS = [
    ['e4', "King's Pawn Opening", 'Claims the centre and opens lines for the queen and bishop.'],
    ['e4 e5', 'Open Game', 'Symmetrical centre. Develop knights before bishops and castle early.'],
    ['e4 e5 Nf3', "King's Knight Opening", 'Develops with a threat on e5 and prepares to castle.'],
    ['e4 e5 Nf3 Nc6', 'Open Game', 'Both sides defend e5. White now chooses a bishop plan.'],
    ['e4 e5 Nf3 Nc6 Bb5', 'Ruy Lopez', 'The bishop pressures the knight that defends e5. Long-term central pressure.'],
    ['e4 e5 Nf3 Nc6 Bb5 a6', 'Ruy Lopez, Morphy Defence', 'Black questions the bishop. Retreat to a4 keeps the pin idea alive.'],
    ['e4 e5 Nf3 Nc6 Bc4', 'Italian Game', 'The bishop eyes f7, the weakest square. Aim for c3 and d4.'],
    ['e4 e5 Nf3 Nc6 Bc4 Bc5', 'Giuoco Piano', 'Quiet, classical development. Fight for the centre with c3 and d4.'],
    ['e4 e5 Nf3 Nc6 Bc4 Nf6', 'Two Knights Defence', 'Black counterattacks e4. Watch the Ng5 tactic against f7.'],
    ['e4 e5 Nf3 Nc6 d4', 'Scotch Game', 'White opens the centre at once and gains space.'],
    ['e4 e5 Nf3 Nf6', 'Petrov Defence', 'Black mirrors and counterattacks e4. Solid and drawish.'],
    ['e4 e5 f4', "King's Gambit", 'A pawn sacrifice for the centre and an open f-file. Sharp and double-edged.'],
    ['e4 c5', 'Sicilian Defence', 'Asymmetrical fight. Black trades the c-pawn for a central pawn and plays for counterplay.'],
    ['e4 c5 Nf3', 'Open Sicilian', 'Prepares d4 to open the centre. Typical play: d6, then ...Nf6 and ...cxd4.'],
    ['e4 e6', 'French Defence', 'Solid pawn chain. Black strikes with ...d5 and attacks the centre from the side.'],
    ['e4 e6 d4 d5', 'French Defence', 'The centre is set. Watch the pawn break ...c5 and the bad bishop on c8.'],
    ['e4 e6 d4 d5 e5', 'French, Advance Variation', 'White gains space. Black targets d4 with ...c5.'],
    ['e4 c6', 'Caro-Kann Defence', 'Prepares ...d5 with a sound structure and a healthy bishop.'],
    ['e4 c6 d4 d5', 'Caro-Kann Defence', 'Black challenges the centre. The light bishop can develop outside the chain.'],
    ['e4 d5', 'Scandinavian Defence', 'Black hits e4 at once. Expect an early queen recapture.'],
    ['e4 d6', 'Pirc Defence', 'A hypermodern setup: let White build a centre, then undermine it.'],
    ['e4 g6', 'Modern Defence', 'Fianchetto the bishop and attack the centre later.'],
    ['d4', "Queen's Pawn Opening", 'A solid central pawn protected by the queen. Slower, more positional play.'],
    ['d4 d5', "Closed Game", 'Symmetrical centre. The c-pawn decides the character of the game.'],
    ['d4 d5 c4', "Queen's Gambit", 'White offers a wing pawn to deflect the d5 pawn and win the centre.'],
    ['d4 d5 c4 e6', "Queen's Gambit Declined", 'Black holds d5 and accepts a passive but solid bishop.'],
    ['d4 d5 c4 dxc4', "Queen's Gambit Accepted", 'Black takes the pawn. White regains it with development and central control.'],
    ['d4 d5 Bf4', 'London System', 'A flexible setup: Bf4, e3, Nf3, c3. Easy to learn, hard to crack.'],
    ['d4 Nf6', 'Indian Defence', 'Black controls e4 with a piece instead of a pawn.'],
    ['d4 Nf6 c4 g6', "King's Indian Setup", 'Black allows a big centre, then attacks it with ...e5 or ...c5.'],
    ['d4 Nf6 c4 e6', 'Nimzo / Queen\'s Indian Setup', 'Flexible. Black fights for e4 and the dark squares.'],
    ['d4 f5', 'Dutch Defence', 'Black takes e4 under control with an aggressive pawn. Watch the kingside.'],
    ['c4', 'English Opening', 'Flank opening. Controls d5 and often transposes to 1.d4 structures.'],
    ['Nf3', 'Reti Opening', 'Flexible development. White delays the central commitment.'],
    ['f4', "Bird's Opening", 'Takes e5 under control. Weakens the e1-h4 diagonal.'],
    ['g3', "King's Fianchetto", 'Prepares Bg2 to pressure the long diagonal.'],
    ['b3', 'Nimzo-Larsen Attack', 'Bb2 aims down the long diagonal at the black kingside.'],
  ].map((o) => ({ moves: o[0].split(' '), name: o[1], idea: o[2] }));

  // Names, taglines, colors, avatars and opponent level live in practice-setup.js so the
  // lobby overlay can share them.
  Object.keys(window.PracticeSetup.COACH_META).forEach((key) => {
    Object.assign(COACHES[key], window.PracticeSetup.COACH_META[key]);
  });

  function param(name) {
    const m = window.location.search.match(new RegExp('[?&]' + name + '=([^&]*)'));
    return m ? decodeURIComponent(m[1]) : '';
  }

  // Minimal UCI wrapper. Commands are serialized so callers can fire and forget.
  class Engine {
    constructor() {
      this.worker = new Worker(WORKER_PATH);
      this.listener = null;
      this.queue = Promise.resolve();
      this.worker.onmessage = (event) => {
        if (this.listener) this.listener(String(event.data || ''));
      };
      this.ready = this.exec(['uci'], (l) => l === 'uciok').then(() =>
        this.exec(['isready'], (l) => l === 'readyok')
      );
    }

    exec(commands, isDone, onLine) {
      const run = () =>
        new Promise((resolve) => {
          this.listener = (line) => {
            if (onLine) onLine(line);
            if (isDone(line)) {
              this.listener = null;
              resolve(line);
            }
          };
          commands.forEach((c) => this.worker.postMessage(c));
        });
      const p = this.queue.then(run);
      this.queue = p.catch(() => {});
      return p;
    }

    setSkill(skill) {
      return this.exec(
        ['setoption name Skill Level value ' + skill, 'isready'],
        (l) => l === 'readyok'
      );
    }

    // Resolves { best: 'e2e4' | null, cp: centipawns from side-to-move's view | null }.
    search(fen, depth) {
      let cp = null;
      let reached = 0;
      return this.exec(
        ['position fen ' + fen, 'go depth ' + depth],
        (l) => l.indexOf('bestmove ') === 0,
        (l) => {
          if (l.indexOf('info ') !== 0 || l.indexOf(' pv ') < 0) return;
          // A bound is only a partial result (the real score is higher or lower); never trust it.
          if (l.indexOf(' lowerbound') >= 0 || l.indexOf(' upperbound') >= 0) return;
          const d = l.match(/ depth (\d+)/);
          const s = l.match(/ score (cp|mate) (-?\d+)/);
          if (!d || !s) return;
          const depthNow = Number(d[1]);
          if (depthNow < reached) return;
          reached = depthNow;
          const raw = Number(s[2]);
          cp = s[1] === 'cp' ? raw : (raw >= 0 ? 1 : -1) * (10000 - Math.abs(raw) * 10);
        }
      ).then((line) => {
        const best = line.split(/\s+/)[1];
        return { best: best && best !== '(none)' ? best : null, cp };
      });
    }
  }

  const hasParams = !!(param('coach') || param('level'));
  const coachKey = window.PracticeSetup.resolveCoach(param('coach')) || 'ava';
  const coachInfo = COACHES[coachKey];
  // The coach sets the opponent's strength unless the link says otherwise.
  const level = LEVELS[Number(param('level'))] ? Number(param('level')) : coachInfo.level;
  let colorParam = param('color');
  if (colorParam === 'random') colorParam = Math.random() < 0.5 ? 'white' : 'black';
  const playerColor = colorParam === 'black' ? 'black' : 'white';
  const playerTurnChar = playerColor === 'white' ? 'w' : 'b';

  const statusEl = document.getElementById('game-status');
  const feedbackEl = document.getElementById('coach-feedback');
  const hintTextEl = document.getElementById('coach-hint-text');
  const openingEl = document.getElementById('coach-opening');
  const hintBtn = document.getElementById('hint-btn');
  const takebackBtn = document.getElementById('takeback-btn');
  const movesListEl = document.getElementById('moves-list');
  const coachTitleEl = document.getElementById('coach-title');
  const setupModal = document.getElementById('setup-modal');
  coachTitleEl.textContent = coachInfo.name;
  document.querySelector('.practice-rail').style.setProperty('--coach', coachInfo.color);
  document.getElementById('coach-head-avatar').appendChild(
    window.PracticeSetup.avatar(coachKey, 'coach-head-avatar-icon')
  );
  feedbackEl.textContent = coachInfo.greeting;

  const chess = new window.Chess();
  const history = []; // { san, uci, byPlayer, fenBefore, fenAfter, quality }
  let cg = null;
  let coach = null;
  let opponent = null;
  let turnToken = 0; // bumped whenever pending async work must be discarded
  let hintShown = false;
  let gameOver = false;
  const analysisCache = new Map(); // fen -> Promise<{ best, cp }>

  function analyze(fen) {
    if (!analysisCache.has(fen)) {
      analysisCache.set(fen, coach.ready.then(() => coach.search(fen, COACH_DEPTH)));
    }
    return analysisCache.get(fen);
  }

  function calc(fn) {
    return typeof chess[fn] === 'function' ? chess[fn]() : false;
  }
  const isCheckmate = () => calc('in_checkmate') || calc('isCheckmate');
  const isCheck = () => calc('in_check') || calc('isCheck') || calc('inCheck');
  const isOver = () => calc('game_over') || calc('isGameOver');

  function toDests() {
    const dests = new Map();
    chess.moves({ verbose: true }).forEach((m) => {
      if (!dests.has(m.from)) dests.set(m.from, []);
      dests.get(m.from).push(m.to);
    });
    return dests;
  }

  function turnColor() {
    return chess.turn() === 'w' ? 'white' : 'black';
  }

  function isPlayerTurn() {
    return chess.turn() === playerTurnChar;
  }

  function setStatus(text) {
    statusEl.textContent = text;
  }

  function clearHint() {
    hintShown = false;
    hintTextEl.textContent = '';
    if (cg) cg.setAutoShapes([]);
  }

  function refreshButtons() {
    const playerMoves = history.some((h) => h.byPlayer);
    hintBtn.disabled = gameOver || !isPlayerTurn() || !coach;
    takebackBtn.disabled = !playerMoves;
  }

  // ---- Coach Knox: opening theory while it lasts, then position analysis ----

  // Reads a FEN into { board: 8x8 of piece letters or '', side, castling, fullmove }.
  function readFen(fen) {
    const parts = fen.split(' ');
    const board = parts[0].split('/').map((row) => {
      const out = [];
      row.split('').forEach((ch) => {
        if (/\d/.test(ch)) for (let i = 0; i < Number(ch); i += 1) out.push('');
        else out.push(ch);
      });
      return out;
    });
    return { board, side: parts[1], castling: parts[2] || '-', fullmove: Number(parts[5]) || 1 };
  }

  // Short strategic observations about the position, most important first. "mine" is the player.
  function positionNotes(fen) {
    const { board, castling, fullmove } = readFen(fen);
    const mineIsWhite = playerColor === 'white';
    const isMine = (ch) => (ch === ch.toUpperCase()) === mineIsWhite;
    const notes = [];
    const files = 'abcdefgh';
    const count = (letter) => board.flat().filter((c) => c === letter).length;

    // Material.
    const value = { p: 1, n: 3, b: 3, r: 5, q: 9 };
    let diff = 0;
    board.flat().forEach((c) => {
      if (!c || c.toLowerCase() === 'k') return;
      diff += (isMine(c) ? 1 : -1) * value[c.toLowerCase()];
    });
    if (diff !== 0) {
      notes.push('Material: ' + (diff > 0 ? 'you are up ' : 'you are down ') + Math.abs(diff) + '. ' +
        (diff > 0 ? 'Trade pieces, not pawns.' : 'Look for activity and tactics to compensate.'));
    }

    // Bishop pair.
    const myBishops = mineIsWhite ? count('B') : count('b');
    const theirBishops = mineIsWhite ? count('b') : count('B');
    if (myBishops >= 2 && theirBishops < 2) notes.push('You have the bishop pair: open the position.');
    else if (theirBishops >= 2 && myBishops < 2) notes.push('Your opponent has the bishop pair: keep the position closed.');

    // Open and half-open files.
    for (let f = 0; f < 8 && notes.length < 6; f += 1) {
      const col = board.map((row) => row[f]);
      const myPawn = col.some((c) => c && c.toLowerCase() === 'p' && isMine(c));
      const theirPawn = col.some((c) => c && c.toLowerCase() === 'p' && !isMine(c));
      if (!myPawn && !theirPawn) {
        const rook = col.some((c) => c && c.toLowerCase() === 'r' && isMine(c));
        notes.push('The ' + files[f] + '-file is open' + (rook ? ': your rook is well placed on it.' : ': contest it with a rook.'));
        break;
      }
    }

    // Pawn structure.
    for (let f = 0; f < 8; f += 1) {
      const col = board.map((row) => row[f]);
      const mine = col.filter((c) => c && c.toLowerCase() === 'p' && isMine(c)).length;
      const theirs = col.filter((c) => c && c.toLowerCase() === 'p' && !isMine(c)).length;
      const neighbour = (mine, side) => {
        const n = f + side;
        return n >= 0 && n < 8 && board.some((row) => row[n] && row[n].toLowerCase() === 'p' && isMine(row[n]) === mine);
      };
      if (mine >= 2) { notes.push('Doubled pawns on the ' + files[f] + '-file are a structural weakness.'); break; }
      if (theirs >= 2) { notes.push('Your opponent has doubled ' + files[f] + '-pawns: a target.'); break; }
      if (mine === 1 && !neighbour(true, -1) && !neighbour(true, 1)) { notes.push('Your ' + files[f] + '-pawn is isolated: keep it protected.'); break; }
      if (theirs === 1 && !neighbour(false, -1) && !neighbour(false, 1)) { notes.push('Their ' + files[f] + '-pawn is isolated: aim pieces at it.'); break; }
    }

    // King safety and development.
    const myCastling = mineIsWhite ? /[KQ]/.test(castling) : /[kq]/.test(castling);
    if (myCastling && fullmove >= 5) notes.push('Your king is still uncastled. Castle before the centre opens.');
    const homeRank = mineIsWhite ? 7 : 0;
    const undeveloped = ['n', 'b'].reduce((sum, t) => {
      const letter = mineIsWhite ? t.toUpperCase() : t;
      return sum + board[homeRank].filter((c) => c === letter).length;
    }, 0);
    if (undeveloped >= 2 && fullmove >= 4) notes.push('You still have ' + undeveloped + ' minor pieces at home: finish development.');

    // Centre.
    const centre = [['d', 3], ['e', 3], ['d', 4], ['e', 4]];
    const mine = centre.filter(([file, r]) => {
      const c = board[r][files.indexOf(file)];
      return c && c.toLowerCase() === 'p' && isMine(c);
    }).length;
    if (mine >= 2) notes.push('You hold the centre with pawns: build on that space.');

    return notes;
  }

  // Plain-language evaluation from the player's side, e.g. "Evaluation: you are behind by about 1.1 pawns".
  function evalText(cp, sideChar) {
    const mine = sideChar === playerTurnChar ? cp : -cp;
    if (Math.abs(mine) >= MATE_CP_MIN) {
      return mine > 0 ? 'Evaluation: you have a forced checkmate.' : 'Evaluation: your opponent has a forced checkmate.';
    }
    const size = Math.abs(mine);
    const pawns = (size / 100).toFixed(1);
    if (size < 30) return 'Evaluation: equal (within ' + pawns + ' of a pawn).';
    const label = size < 100 ? 'slight edge' : size < 250 ? 'clear edge' : 'winning';
    return (
      'Evaluation: you are ' + (mine > 0 ? 'ahead' : 'behind') + ' by about ' + pawns + ' pawns (' + label +
      ' for ' + (mine > 0 ? 'you' : 'your opponent') + ').'
    );
  }

  function updateOpening() {
    if (!coachInfo.showOpening || !openingEl) return;
    const played = history.map((h) => h.san.replace(/[+#]/g, ''));
    if (!played.length) {
      openingEl.textContent = '';
      return;
    }
    let best = null;
    OPENINGS.forEach((o) => {
      const matches = o.moves.length <= played.length && o.moves.every((m, i) => played[i] === m);
      if (matches && (!best || o.moves.length > best.moves.length)) best = o;
    });
    const inBook = OPENINGS.some(
      (o) => o.moves.length >= played.length && played.every((m, i) => o.moves[i] === m)
    );
    openingEl.innerHTML = '';
    const line = (html) => {
      const div = document.createElement('div');
      div.className = 'coach-note';
      if (typeof html === 'string') div.textContent = html;
      else div.appendChild(html);
      openingEl.appendChild(div);
      return div;
    };
    const opening = (prefix) => {
      const wrap = document.createElement('span');
      wrap.appendChild(document.createTextNode(prefix));
      const name = document.createElement('strong');
      name.textContent = best.name;
      wrap.appendChild(name);
      return wrap;
    };

    if (inBook && best) {
      // Still in theory: name the opening and its idea.
      const div = line(opening('Opening: '));
      div.appendChild(document.createTextNode('. ' + best.idea));
      return;
    }
    // Out of theory: say where it ended, then analyse the actual position.
    if (best) line(opening('Left theory after move ' + Math.ceil(best.moves.length / 2) + ': '));
    else line('Offbeat opening. Principles still apply: develop, control the centre, castle.');
    const notes = positionNotes(chess.fen());
    notes.slice(0, 2).forEach((n) => line(n));
    // The engine evaluation (evalText) is switched off for now.
  }

  function renderMoves() {
    if (window.CapturedPieces) window.CapturedPieces.renderFromFen(chess.fen(), playerColor);
    movesListEl.innerHTML = '';
    for (let i = 0; i < history.length; i += 2) {
      const row = document.createElement('div');
      row.className = 'pm-row';
      const num = document.createElement('span');
      num.className = 'pm-num';
      num.textContent = i / 2 + 1 + '.';
      row.appendChild(num);
      [history[i], history[i + 1]].forEach((h) => {
        const cell = document.createElement('span');
        cell.className = 'pm-ply';
        if (h) {
          const dot = document.createElement('span');
          dot.className = 'pm-dot' + (h.quality ? ' q-' + h.quality : '');
          dot.title = h.quality ? qualityLabel(h.quality) : '';
          cell.appendChild(dot);
          cell.appendChild(document.createTextNode(h.san));
        }
        row.appendChild(cell);
      });
      movesListEl.appendChild(row);
    }
    movesListEl.scrollTop = movesListEl.scrollHeight;
    updateOpening();
  }

  function syncBoard(lastMove) {
    const playerTurn = isPlayerTurn() && !gameOver;
    cg.set({
      fen: chess.fen(),
      turnColor: turnColor(),
      check: isCheck() ? turnColor() : false,
      lastMove: lastMove || false,
      movable: {
        color: playerTurn ? playerColor : undefined,
        dests: playerTurn ? toDests() : new Map(),
      },
      viewOnly: gameOver,
    });
  }

  function finishIfOver() {
    if (!isOver()) return false;
    gameOver = true;
    if (isCheckmate()) {
      const loserIsPlayer = isPlayerTurn();
      setStatus(
        loserIsPlayer
          ? say('computerWins', 'Checkmate - the computer wins')
          : say('youWin', 'Checkmate - you win!')
      );
    } else {
      setStatus(say('draw', 'Draw'));
    }
    return true;
  }

  const PIECE_VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
  const MATE_CP_MIN = 9000; // search scores at or above this are forced mates

  // Facts about the position that only the live game can give us. They are gathered
  // synchronously when the move is played, because the shared Chess instance moves on.
  function snapshotMoves() {
    const info = new Map();
    chess.moves({ verbose: true }).forEach((mv) => {
      info.set(mv.from + mv.to + (mv.promotion || ''), mv);
    });
    return info;
  }

  function snapshotOpponentCaptures() {
    const info = new Map();
    chess.moves({ verbose: true }).forEach((mv) => {
      if (!mv.captured) return;
      chess.move({ from: mv.from, to: mv.to, promotion: mv.promotion || 'q' });
      const recapture = chess.moves({ verbose: true }).some((r) => r.captured && r.to === mv.to);
      chess.undo();
      info.set(mv.from + mv.to + (mv.promotion || ''), {
        captured: mv.captured,
        piece: mv.piece,
        to: mv.to,
        recapture,
      });
    });
    return info;
  }

  function mateIn(cp) {
    const n = Math.round((10000 - cp) / 10);
    return n >= 1 && n <= 6 ? n : null;
  }

  // Looks for a concrete reason a mistake or blunder went wrong, or null for the generic line.
  function findProblem(entry, before, after) {
    const mateLimit = coachInfo.mateLimit || 6;
    if (after.cp !== null && after.cp >= MATE_CP_MIN) {
      const n = mateIn(after.cp);
      if (n && n <= mateLimit) return { type: 'allowsMate', n };
    }
    if (before.cp !== null && before.cp >= MATE_CP_MIN && entry.uci !== before.best) {
      const n = mateIn(before.cp);
      if (n && n <= mateLimit) return { type: 'missedMate', n };
    }
    const reply = after.best && entry.oppInfo && entry.oppInfo.get(after.best);
    if (reply) {
      const gain = PIECE_VALUE[reply.captured] - (reply.recapture ? PIECE_VALUE[reply.piece] : 0);
      if (gain >= 2) {
        return {
          type: reply.recapture ? 'badTrade' : 'hangs',
          piece: PIECE_NAMES[reply.captured],
          attacker: PIECE_NAMES[reply.piece],
          sq: reply.to,
        };
      }
    }
    const bestMove = before.best && entry.legalInfo && entry.legalInfo.get(before.best);
    const played = entry.legalInfo && entry.legalInfo.get(entry.uci);
    if (bestMove && bestMove.captured) {
      const missed =
        PIECE_VALUE[bestMove.captured] - (played && played.captured ? PIECE_VALUE[played.captured] : 0);
      if (missed >= 1) return { type: 'missedCapture', piece: PIECE_NAMES[bestMove.captured] };
    }
    return null;
  }

  function fillTemplate(template, vars) {
    return template.replace(/\{(\w+)\}/g, (m, key) => (vars[key] === undefined ? m : vars[key]));
  }

  function classify(entry, before, after) {
    if (before.cp === null || after.cp === null) return null;
    const loss = before.cp - -after.cp;
    if (entry.uci === before.best) return 'best';
    if (loss <= 10) return 'great';
    if (loss <= 30) return 'good';
    if (loss <= 90) return 'inaccuracy';
    if (loss <= 250) return 'mistake';
    return 'blunder';
  }

  function showFeedback(entry) {
    const q = entry.quality;
    if (!q) return;
    feedbackEl.innerHTML = '';
    const tag = document.createElement('span');
    tag.className = 'tag q-' + q;
    tag.textContent = qualityLabel(q);
    feedbackEl.appendChild(tag);
    const problem = entry.problem;
    const template =
      problem && coachInfo.facts[problem.type] ? coachInfo.facts[problem.type] : coachInfo.lines[q];
    // The move the coach would have played, so "there was a better move" can say which one.
    const better = entry.legalInfo && entry.best && entry.legalInfo.get(entry.best);
    const betterVars = better
      ? { better: better.san, betterPiece: PIECE_NAMES[better.piece], betterFrom: better.from, betterTo: better.to }
      : {};
    let chosen = template;
    if (!better && Array.isArray(chosen)) chosen = chosen.filter((t) => t.indexOf('{better') < 0);
    if (!better && typeof chosen === 'string' && chosen.indexOf('{better') >= 0) {
      chosen = 'There was a better move. Try again with the Hint button.';
    }
    if (Array.isArray(chosen) && !chosen.length) chosen = 'There was a better move.';
    let text = fillCoach(
      chosen,
      Object.assign({ san: entry.san, moved: entry.moved, to: entry.to }, betterVars, problem)
    );
    // For good moves, also say why. (Mistakes already explain what went wrong.)
    const played = entry.legalInfo && entry.legalInfo.get(entry.uci);
    if (coachInfo.explainMoves && played && (q === 'best' || q === 'great' || q === 'good')) {
      const why = moveReason(played);
      text += ' ' + fillCoach(why.text, { san: entry.san, moved: entry.moved, to: entry.to, piece: why.piece });
    }
    feedbackEl.appendChild(document.createTextNode(text));
  }

  async function assess(entry) {
    try {
      if (/#$/.test(entry.san)) {
        entry.quality = 'best';
      } else {
        const before = await analyze(entry.fenBefore);
        const after = await analyze(entry.fenAfter);
        entry.quality = classify(entry, before, after);
        entry.best = before.best;
        if (entry.quality === 'mistake' || entry.quality === 'blunder') {
          entry.problem = findProblem(entry, before, after);
        }
      }
    } catch (_) {
      return;
    }
    if (!history.includes(entry)) return;
    renderMoves();
    showFeedback(entry);
  }

  function applyMove(from, to, promotion, byPlayer) {
    const fenBefore = chess.fen();
    const legalInfo = byPlayer ? snapshotMoves() : null;
    const move = chess.move({ from, to, promotion: promotion || 'q' });
    if (!move) return null;
    const entry = {
      san: move.san,
      moved: PIECE_NAMES[move.piece],
      to: move.to,
      uci: from + to + (move.promotion || ''),
      byPlayer,
      fenBefore,
      fenAfter: chess.fen(),
      quality: null,
      problem: null,
      legalInfo,
      oppInfo: byPlayer ? snapshotOpponentCaptures() : null,
    };
    history.push(entry);
    return entry;
  }

  function onPlayerMove(orig, dest) {
    if (gameOver || !isPlayerTurn()) return;
    clearHint();
    turnToken += 1;
    const entry = applyMove(orig, dest, 'q', true);
    if (!entry) {
      syncBoard();
      return;
    }
    syncBoard([orig, dest]);
    renderMoves();
    assess(entry);
    if (finishIfOver()) {
      syncBoard([orig, dest]);
      refreshButtons();
      return;
    }
    refreshButtons();
    opponentMove();
  }

  async function opponentMove() {
    const token = ++turnToken;
    setStatus(say('thinking', 'Computer is thinking...'));
    refreshButtons();
    const cfg = LEVELS[level];
    let result;
    try {
      await opponent.ready;
      result = await opponent.search(chess.fen(), cfg.depth);
    } catch (_) {
      return;
    }
    if (token !== turnToken || gameOver) return;
    await new Promise((r) => setTimeout(r, 250));
    if (token !== turnToken || gameOver || !result.best) return;
    const from = result.best.slice(0, 2);
    const to = result.best.slice(2, 4);
    const promo = result.best.slice(4, 5) || undefined;
    const entry = applyMove(from, to, promo, false);
    if (!entry) return;
    syncBoard([from, to]);
    renderMoves();
    if (finishIfOver()) {
      syncBoard([from, to]);
    } else {
      setStatus(say('yourMove', 'Your move'));
      analyze(chess.fen()); // prefetch so the hint is instant
    }
    refreshButtons();
  }

  // Why was this a good idea? Picks the most telling reason for a move (verbose chess.js move).
  function moveReason(move) {
    const reasons = Object.assign({}, DEFAULT_REASONS, coachInfo.reasons);
    const home = move.color === 'w' ? '1' : '8';
    let kind = 'improve';
    let piece = PIECE_NAMES[move.piece];
    if (/#$/.test(move.san)) kind = 'mate';
    else if (move.captured) {
      kind = 'capture';
      piece = PIECE_NAMES[move.captured];
    } else if (move.flags.indexOf('k') >= 0 || move.flags.indexOf('q') >= 0) kind = 'castle';
    else if (move.promotion) kind = 'promote';
    else if (/\+$/.test(move.san)) kind = 'check';
    else if ((move.piece === 'p' || move.piece === 'n') && ['d4', 'e4', 'd5', 'e5'].indexOf(move.to) >= 0) kind = 'center';
    else if ((move.piece === 'n' || move.piece === 'b') && move.from[1] === home && move.to[1] !== home) kind = 'develop';
    else if (move.piece === 'p' && reasons.pawn) kind = 'pawn';
    return { text: reasons[kind], piece };
  }

  // The bundled Chess keeps its state at module level, so a second instance would
  // overwrite the live game. Try the move on the real one and undo it.
  function describeMove(uci) {
    const move = chess.move({
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      promotion: uci.slice(4, 5) || 'q',
    });
    if (!move) return '';
    chess.undo();
    const why = moveReason(move);
    const vars = { san: move.san, moved: PIECE_NAMES[move.piece], to: move.to, piece: why.piece };
    return (fillCoach(coachInfo.hint, vars).trim() + ' ' + fillCoach(why.text, vars)).trim();
  }

  async function showHint() {
    if (gameOver || !isPlayerTurn()) return;
    const token = turnToken;
    const fen = chess.fen();
    hintBtn.disabled = true;
    hintTextEl.textContent = say('coachThinking', 'Coach is thinking...');
    let result;
    try {
      result = await analyze(fen);
    } catch (_) {
      hintTextEl.textContent = 'The coach is unavailable.';
      return;
    }
    if (token !== turnToken || fen !== chess.fen() || !result.best) return;
    hintShown = true;
    const from = result.best.slice(0, 2);
    const to = result.best.slice(2, 4);
    cg.setAutoShapes([{ orig: from, dest: to, brush: 'green' }]);
    hintTextEl.textContent = describeMove(result.best);
    refreshButtons();
  }

  function takeBack() {
    if (!history.some((h) => h.byPlayer)) return;
    turnToken += 1; // drop any pending opponent move or assessment
    gameOver = false;
    while (history.length) {
      const entry = history.pop();
      chess.undo();
      if (entry.byPlayer) break;
    }
    clearHint();
    feedbackEl.textContent = say('takenBack', 'Move taken back. Try a different one.');
    setStatus(say('yourMove', 'Your move'));
    syncBoard(lastMoveSquares());
    renderMoves();
    analyze(chess.fen());
    refreshButtons();
  }

  function lastMoveSquares() {
    const last = history[history.length - 1];
    return last ? [last.uci.slice(0, 2), last.uci.slice(2, 4)] : false;
  }

  function startGame() {
    cg = window.Chessground(document.getElementById('practice-board'), {
      fen: chess.fen(),
      orientation: playerColor,
      turnColor: 'white',
      check: false,
      movable: {
        free: false,
        color: playerColor === 'white' ? 'white' : undefined,
        dests: playerColor === 'white' ? toDests() : new Map(),
        events: { after: onPlayerMove },
      },
    });
    window.cg = cg;
    try {
      coach = new Engine();
      opponent = new Engine();
      opponent.setSkill(LEVELS[level].skill);
    } catch (_) {
      coach = null;
      feedbackEl.textContent = 'Coach is unavailable in this browser.';
    }
    renderMoves();
    refreshButtons();
    if (isPlayerTurn()) {
      setStatus(say('yourMove', 'Your move'));
      if (coach) analyze(chess.fen());
    } else {
      opponentMove();
    }
  }

  // ----- setup overlay -----
  const setup = window.PracticeSetup.mount(setupModal);

  hintBtn.addEventListener('click', showHint);
  takebackBtn.addEventListener('click', takeBack);
  document.getElementById('new-game-btn').addEventListener('click', () => setup.open(true));
  document.getElementById('back-to-chess-home').addEventListener('click', () => {
    // Relative, like the other pages: the game runs inside an iframe, so '/' would load the site root.
    window.location.href = 'index.html';
  });

  if (hasParams) {
    startGame();
  } else {
    // First visit: show the starting position behind the overlay until the user picks.
    cg = window.Chessground(document.getElementById('practice-board'), {
      fen: chess.fen(),
      viewOnly: true,
    });
    setStatus('Choose your coach');
    setup.open(false);
  }
})();
