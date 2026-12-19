// Captured-pieces display for the rail. Shared by the multiplayer pages and Play vs Computer.
//
// The captured set is derived from the position being shown (a FEN, or chessground's piece map)
// rather than tracked move by move, so it stays right while browsing move history, after a
// takeback, and after a reconnect. Each row shows the pieces that side has captured, plus a
// "+N" material lead for the side that is ahead.
(function () {
  const START_COUNT = { pawn: 8, knight: 2, bishop: 2, rook: 2, queen: 1 };
  const VALUE = { pawn: 1, knight: 3, bishop: 3, rook: 5, queen: 9 };
  const ORDER = ['queen', 'rook', 'bishop', 'knight', 'pawn'];
  const CODE = { pawn: 'P', knight: 'N', bishop: 'B', rook: 'R', queen: 'Q' };
  const FEN_ROLE = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen' };
  const IMAGE_DIR = 'assets/images/pieces/merida/';

  function emptyCounts() {
    const side = () => ({ pawn: 0, knight: 0, bishop: 0, rook: 0, queen: 0 });
    return { white: side(), black: side() };
  }

  function countsFromFen(fen) {
    const counts = emptyCounts();
    const placement = String(fen || '').split(' ')[0];
    for (const ch of placement) {
      const role = FEN_ROLE[ch.toLowerCase()];
      if (!role) continue;
      counts[ch === ch.toLowerCase() ? 'black' : 'white'][role] += 1;
    }
    return counts;
  }

  function countsFromPieces(pieces) {
    const counts = emptyCounts();
    if (!pieces || typeof pieces.forEach !== 'function') return counts;
    pieces.forEach((piece) => {
      if (piece && counts[piece.color] && piece.role in counts[piece.color]) {
        counts[piece.color][piece.role] += 1;
      }
    });
    return counts;
  }

  // Pieces of `color` that are no longer on the board. A promoted pawn shows up as a missing
  // pawn plus an extra piece, so extras are credited back to the pawn count.
  function missingPieces(counts, color) {
    const side = counts[color];
    const missing = {};
    let promoted = 0;
    ORDER.forEach((role) => {
      if (role === 'pawn') return;
      missing[role] = Math.max(0, START_COUNT[role] - side[role]);
      promoted += Math.max(0, side[role] - START_COUNT[role]);
    });
    missing.pawn = Math.max(0, START_COUNT.pawn - side.pawn - promoted);
    return missing;
  }

  function material(counts, color) {
    return ORDER.reduce((sum, role) => sum + counts[color][role] * VALUE[role], 0);
  }

  function renderRow(el, capturedColor, missing, lead) {
    if (!el) return;
    const prefix = capturedColor === 'white' ? 'w' : 'b';
    let html = '';
    ORDER.forEach((role) => {
      const n = missing[role] || 0;
      if (!n) return;
      html += '<span class="captured-group">';
      for (let i = 0; i < n; i += 1) {
        html += `<img class="captured-piece" alt="" src="${IMAGE_DIR}${prefix}${CODE[role]}.svg" />`;
      }
      html += '</span>';
    });
    if (lead > 0) html += `<span class="captured-lead">+${lead}</span>`;
    el.innerHTML = html;
    el.classList.toggle('empty', !html);
  }

  // counts: from countsFromFen / countsFromPieces. myColor: 'white' | 'black' (the viewer's side).
  function render(counts, myColor) {
    const playerEl = document.getElementById('player-captured');
    const opponentEl = document.getElementById('opponent-captured');
    if (!counts || (myColor !== 'white' && myColor !== 'black')) {
      renderRow(playerEl, 'white', {}, 0);
      renderRow(opponentEl, 'white', {}, 0);
      return;
    }
    const opponentColor = myColor === 'white' ? 'black' : 'white';
    const diff = material(counts, myColor) - material(counts, opponentColor);
    // My row: opponent pieces I have taken. Opponent row: my pieces they have taken.
    renderRow(playerEl, opponentColor, missingPieces(counts, opponentColor), Math.max(0, diff));
    renderRow(opponentEl, myColor, missingPieces(counts, myColor), Math.max(0, -diff));
  }

  window.CapturedPieces = {
    countsFromFen,
    countsFromPieces,
    renderFromFen(fen, myColor) {
      render(fen ? countsFromFen(fen) : null, myColor);
    },
    renderFromPieces(pieces, myColor) {
      render(pieces ? countsFromPieces(pieces) : null, myColor);
    },
  };
})();
