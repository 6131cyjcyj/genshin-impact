/* ============================================================
   omok-engine.js
   15x15 오목 / 렌주(Renju) 금수 판정 엔진 + AI
   - 흑(1): 3-3(쌍삼), 4-4(쌍사), 장목(6목+) 금수
            단, 정확히 5목을 완성하는 수는 금수보다 우선하여 승리
   - 백(2): 금수 없음, 5목 이상(장목 포함) 승리
   ============================================================ */
(function (global) {
  'use strict';

  const N = 15;
  const BLACK = 1;
  const WHITE = 2;
  const DIRS = [[0, 1], [1, 0], [1, 1], [1, -1]];
  const MAX_DEPTH = 16;

  function inBounds(r, c) {
    return r >= 0 && r < N && c >= 0 && c < N;
  }

  function makeBoard() {
    const b = new Array(N);
    for (let r = 0; r < N; r++) b[r] = new Array(N).fill(0);
    return b;
  }

  function cloneBoard(b) {
    return b.map(function (row) { return row.slice(); });
  }

  /* ---------- line helpers ---------- */

  function getLine(board, r, c, dr, dc) {
    let sr = r, sc = c;
    while (inBounds(sr - dr, sc - dc)) { sr -= dr; sc -= dc; }
    const cells = [];
    const vals = [];
    let rr = sr, cc = sc, idx = -1;
    while (inBounds(rr, cc)) {
      if (rr === r && cc === c) idx = cells.length;
      cells.push({ r: rr, c: cc });
      vals.push(board[rr][cc]);
      rr += dr; cc += dc;
    }
    return { cells: cells, vals: vals, idx: idx };
  }

  function runAt(vals, idx, val) {
    let s = idx, e = idx;
    while (s - 1 >= 0 && vals[s - 1] === val) s--;
    while (e + 1 < vals.length && vals[e + 1] === val) e++;
    return { start: s, end: e, len: e - s + 1 };
  }

  /* ---------- black forbidden checks ---------- */

  // Count distinct "four" threats (four-stone sets) created by the black stone at (r,c).
  // board already has black at (r,c). A four = 4 stones that become an exact five
  // (contiguous 5) by adding one stone q; the five must include the new stone.
  // A straight open four (two winning points completing the same 4 stones) counts once.
  function countFoursPlaced(board, r, c) {
    const sets = new Set();
    for (let d = 0; d < 4; d++) {
      const dr = DIRS[d][0], dc = DIRS[d][1];
      const line = getLine(board, r, c, dr, dc);
      const vals = line.vals;
      const cells = line.cells;
      const idx = line.idx;
      const lo = Math.max(0, idx - 4);
      const hi = Math.min(vals.length - 1, idx + 4);
      for (let i = lo; i <= hi; i++) {
        if (i === idx || vals[i] !== 0) continue;
        vals[i] = BLACK;
        const run = runAt(vals, idx, BLACK);
        if (run.len === 5 && i >= run.start && i <= run.end) {
          let key = String(d);
          for (let k = run.start; k <= run.end; k++) {
            if (k === i) continue;
            key += '|' + cells[k].r + ',' + cells[k].c;
          }
          sets.add(key);
        }
        vals[i] = 0;
      }
    }
    return sets;
  }

  // Is the line through (r,c) in direction (dr,dc) a "three"?
  // board already has black at (r,c). A three is a row of 3 stones that can be
  // extended (by a legal black move r2 that makes no five) into a straight open four
  // (contiguous 4 with both ends empty, and placing at either end makes exact five).
  function isThreeDir(board, r, c, dr, dc, depth) {
    const line = getLine(board, r, c, dr, dc);
    const vals = line.vals;
    const cells = line.cells;
    const idx = line.idx;
    const lo = Math.max(0, idx - 3);
    const hi = Math.min(vals.length - 1, idx + 3);
    for (let i = lo; i <= hi; i++) {
      if (i === idx || vals[i] !== 0) continue;
      vals[i] = BLACK;
      const run = runAt(vals, idx, BLACK);
      let openFour = false;
      if (run.len === 4 && i >= run.start && i <= run.end) {
        const s = run.start, e = run.end;
        if (
          s - 1 >= 0 && e + 1 < vals.length &&
          vals[s - 1] === 0 && vals[e + 1] === 0 &&
          (s - 2 < 0 || vals[s - 2] !== BLACK) &&
          (e + 2 >= vals.length || vals[e + 2] !== BLACK)
        ) {
          openFour = true;
        }
      }
      vals[i] = 0;
      if (!openFour) continue;
      // The extension point itself must be a legal black move (no five, no forbidden shape)
      if (depth + 1 > MAX_DEPTH) continue;
      const ext = cells[i];
      const res = checkBlackAtDepth(board, ext.r, ext.c, depth + 1);
      if (res.status === 'ok') return true;
    }
    return false;
  }

  function checkBlackAtDepth(board, r, c, depth) {
    if (!inBounds(r, c)) return { status: 'forbidden', reason: 'out' };
    if (board[r][c] !== 0) return { status: 'forbidden', reason: 'occupied' };
    board[r][c] = BLACK;

    let hasFive = false;
    let hasOver = false;
    for (let d = 0; d < 4; d++) {
      const line = getLine(board, r, c, DIRS[d][0], DIRS[d][1]);
      const run = runAt(line.vals, line.idx, BLACK);
      if (run.len === 5) hasFive = true;
      else if (run.len >= 6) hasOver = true;
    }
    // Five takes priority over every forbidden shape (even overline)
    if (hasFive) { board[r][c] = 0; return { status: 'win', reason: 'five' }; }
    if (hasOver) { board[r][c] = 0; return { status: 'forbidden', reason: 'overline' }; }

    const fours = countFoursPlaced(board, r, c);
    if (fours.size >= 2) { board[r][c] = 0; return { status: 'forbidden', reason: 'double-four' }; }

    if (depth < MAX_DEPTH) {
      let threes = 0;
      for (let d = 0; d < 4; d++) {
        if (isThreeDir(board, r, c, DIRS[d][0], DIRS[d][1], depth)) {
          threes++;
          if (threes >= 2) break;
        }
      }
      if (threes >= 2) { board[r][c] = 0; return { status: 'forbidden', reason: 'double-three' }; }
    }
    board[r][c] = 0;
    return { status: 'ok' };
  }

  // Full evaluation of a candidate move by `color` at (r,c).
  // returns { status: 'ok' | 'win' | 'forbidden' | 'occupied', reason?, winCells? }
  function evaluateMove(board, r, c, color) {
    if (!inBounds(r, c) || board[r][c] !== 0) return { status: 'occupied' };

    if (color === WHITE) {
      board[r][c] = WHITE;
      let best = null;
      for (let d = 0; d < 4; d++) {
        const line = getLine(board, r, c, DIRS[d][0], DIRS[d][1]);
        const run = runAt(line.vals, line.idx, WHITE);
        if (run.len >= 5) {
          const winCells = [];
          for (let k = run.start; k <= run.end; k++) winCells.push(line.cells[k]);
          if (!best || run.len > best.len) best = { len: run.len, winCells: winCells };
        }
      }
      board[r][c] = 0;
      if (best) {
        return {
          status: 'win',
          reason: best.len === 5 ? 'five' : 'overline',
          winCells: best.winCells
        };
      }
      return { status: 'ok' };
    }

    // BLACK
    board[r][c] = BLACK;
    let fiveCells = null;
    let hasOver = false;
    for (let d = 0; d < 4; d++) {
      const line = getLine(board, r, c, DIRS[d][0], DIRS[d][1]);
      const run = runAt(line.vals, line.idx, BLACK);
      if (run.len === 5 && !fiveCells) {
        const wc = [];
        for (let k = run.start; k <= run.end; k++) wc.push(line.cells[k]);
        fiveCells = wc;
      } else if (run.len >= 6) {
        hasOver = true;
      }
    }
    if (fiveCells) { board[r][c] = 0; return { status: 'win', reason: 'five', winCells: fiveCells }; }
    if (hasOver) { board[r][c] = 0; return { status: 'forbidden', reason: 'overline' }; }

    const fours = countFoursPlaced(board, r, c);
    if (fours.size >= 2) { board[r][c] = 0; return { status: 'forbidden', reason: 'double-four' }; }

    let threes = 0;
    for (let d = 0; d < 4; d++) {
      if (isThreeDir(board, r, c, DIRS[d][0], DIRS[d][1], 0)) {
        threes++;
        if (threes >= 2) break;
      }
    }
    if (threes >= 2) { board[r][c] = 0; return { status: 'forbidden', reason: 'double-three' }; }

    board[r][c] = 0;
    return { status: 'ok' };
  }

  function getForbiddenList(board) {
    const out = [];
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        if (board[r][c] !== 0) continue;
        const res = evaluateMove(board, r, c, BLACK);
        if (res.status === 'forbidden') out.push({ r: r, c: c, reason: res.reason });
      }
    }
    return out;
  }

  // Fast win check (no forbidden analysis). Used for immediate-win scans and AI ordering.
  function isWinningMoveQuick(board, r, c, color) {
    if (!inBounds(r, c) || board[r][c] !== 0) return false;
    board[r][c] = color;
    let win = false;
    for (let d = 0; d < 4; d++) {
      const line = getLine(board, r, c, DIRS[d][0], DIRS[d][1]);
      const run = runAt(line.vals, line.idx, color);
      if (color === BLACK ? run.len === 5 : run.len >= 5) { win = true; break; }
    }
    board[r][c] = 0;
    return win;
  }

  /* ============================================================
     AI — 패턴 점수 + 후보 수 제한 + Alpha-Beta 탐색
     ============================================================ */

  const WIN_SCORE = 10000000;

  function dirWindow(board, r, c, dr, dc, color) {
    // 9 cells around center; center assumed own stone. Padded with blocked 'O'.
    let s = 'O';
    for (let k = -4; k <= 4; k++) {
      if (k === 0) { s += 'X'; continue; }
      const rr = r + dr * k, cc = c + dc * k;
      if (!inBounds(rr, cc)) { s += 'O'; continue; }
      const v = board[rr][cc];
      s += v === 0 ? '.' : (v === color ? 'X' : 'O');
    }
    s += 'O';
    return s;
  }

  function dirPatternScore(s) {
    if (/XXXXX/.test(s)) return WIN_SCORE;
    if (/(?:^|[^X])\.XXXX\.(?:[^X]|$)/.test(s)) return 120000; // open four
    if (/XXXX\.|\.XXXX|XXX\.X|XX\.XX|X\.XXX/.test(s)) return 20000; // four
    if (/\.XX\.X\.|\.X\.XX\.|\.XX\.\.X\.|\.X\.\.XX\./.test(s)) return 5000; // broken three
    if (/\.XXX\.\.|\.\.XXX\./.test(s)) return 6500; // open three with room
    if (/\.XXX\./.test(s)) return 2500;
    if (/XXX|XX\.X|X\.XX|X\.X\.X|XX\.\.X|X\.\.XX/.test(s)) return 900; // blocked three / weak
    if (/\.XX\./.test(s)) return 600; // open two
    if (/\.X\.X\.|\.X\.\.X\./.test(s)) return 350;
    if (/X/.test(s)) return 25;
    return 0;
  }

  function moveShapeScore(board, r, c, color) {
    let total = 0;
    for (let d = 0; d < 4; d++) {
      total += dirPatternScore(dirWindow(board, r, c, DIRS[d][0], DIRS[d][1], color));
    }
    return total;
  }

  // Precompute all lines of length >= 5 for board evaluation
  const LINES = (function () {
    const lines = [];
    for (let r = 0; r < N; r++) {
      const line = [];
      for (let c = 0; c < N; c++) line.push({ r: r, c: c });
      lines.push(line);
    }
    for (let c = 0; c < N; c++) {
      const line = [];
      for (let r = 0; r < N; r++) line.push({ r: r, c: c });
      lines.push(line);
    }
    for (let k = -(N - 1); k <= N - 1; k++) { // r - c = k
      const line = [];
      for (let r = 0; r < N; r++) {
        const c = r - k;
        if (inBounds(r, c)) line.push({ r: r, c: c });
      }
      if (line.length >= 5) lines.push(line);
    }
    for (let k = 0; k <= 2 * (N - 1); k++) { // r + c = k
      const line = [];
      for (let r = 0; r < N; r++) {
        const c = k - r;
        if (inBounds(r, c)) line.push({ r: r, c: c });
      }
      if (line.length >= 5) lines.push(line);
    }
    return lines;
  })();

  function countMatches(s, re) {
    const m = s.match(re);
    return m ? m.length : 0;
  }

  function scoreLineForEval(s) {
    if (/XXXXX/.test(s)) return WIN_SCORE;
    let sc = 0;
    if (/(?:^|[^X])\.XXXX\.(?:[^X]|$)/.test(s)) {
      sc += 90000;
    } else {
      sc += countMatches(s, /XXXX\.|\.XXXX|XXX\.X|XX\.XX|X\.XXX/g) * 15000;
    }
    const t3 = countMatches(s, /\.XXX\.|\.XX\.X\.|\.X\.XX\./g);
    sc += t3 * 3500;
    if (t3 === 0) sc += countMatches(s, /XXX|XX\.X|X\.XX|X\.X\.X/g) * 500;
    sc += countMatches(s, /\.XX\.|\.X\.X\./g) * 300;
    sc += countMatches(s, /X/g) * 5;
    return sc;
  }

  function evaluateBoard(board, aiColor) {
    const oppColor = 3 - aiColor;
    let mine = 0, theirs = 0;
    for (let li = 0; li < LINES.length; li++) {
      const line = LINES[li];
      let sMine = '', sOpp = '';
      for (let i = 0; i < line.length; i++) {
        const v = board[line[i].r][line[i].c];
        if (v === 0) { sMine += '.'; sOpp += '.'; }
        else if (v === aiColor) { sMine += 'X'; sOpp += 'O'; }
        else { sMine += 'O'; sOpp += 'X'; }
      }
      mine += scoreLineForEval('O' + sMine + 'O');
      theirs += scoreLineForEval('O' + sOpp + 'O');
    }
    return mine - theirs * 1.12;
  }

  function hasStoneNear(board, r, c, dist) {
    for (let dr = -dist; dr <= dist; dr++) {
      for (let dc = -dist; dc <= dist; dc++) {
        if (!dr && !dc) continue;
        const rr = r + dr, cc = c + dc;
        if (inBounds(rr, cc) && board[rr][cc] !== 0) return true;
      }
    }
    return false;
  }

  function getCandidates(board, color, limit, opts) {
    opts = opts || {};
    const defWeight = opts.defWeight != null ? opts.defWeight : 0.95;
    const dist = opts.dist != null ? opts.dist : 2;
    const opp = 3 - color;
    let stones = 0;
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (board[r][c] !== 0) stones++;
    if (stones === 0) return [{ r: 7, c: 7, score: 100, atk: 100, def: 0, win: false }];

    const list = [];
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        if (board[r][c] !== 0) continue;
        if (!hasStoneNear(board, r, c, dist)) continue;
        const atk = moveShapeScore(board, r, c, color);
        const def = moveShapeScore(board, r, c, opp);
        const center = 14 - Math.abs(r - 7) - Math.abs(c - 7);
        const score = atk + def * defWeight + center * 1.5;
        list.push({ r: r, c: c, score: score, atk: atk, def: def });
      }
    }
    list.sort(function (a, b) { return b.score - a.score; });

    const out = [];
    for (let i = 0; i < list.length && out.length < limit; i++) {
      const mv = list[i];
      if (isWinningMoveQuick(board, mv.r, mv.c, color)) {
        mv.win = true;
        out.push(mv);
        continue;
      }
      if (color === BLACK) {
        const res = evaluateMove(board, mv.r, mv.c, BLACK);
        if (res.status === 'forbidden') continue;
      }
      mv.win = false;
      out.push(mv);
    }
    return out;
  }

  function immediateWins(board, color, limit) {
    const wins = [];
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        if (board[r][c] !== 0) continue;
        if (!hasStoneNear(board, r, c, 2)) continue;
        if (isWinningMoveQuick(board, r, c, color)) {
          wins.push({ r: r, c: c });
          if (limit && wins.length >= limit) return wins;
        }
      }
    }
    return wins;
  }

  function anyFallback(board, color) {
    let best = null, bestScore = -Infinity;
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        if (board[r][c] !== 0) continue;
        if (color === BLACK) {
          const res = evaluateMove(board, r, c, BLACK);
          if (res.status === 'forbidden') continue;
          if (res.status === 'win') return { r: r, c: c };
        }
        const sc = 14 - Math.abs(r - 7) - Math.abs(c - 7);
        if (sc > bestScore) { bestScore = sc; best = { r: r, c: c }; }
      }
    }
    return best;
  }

  let searchAiColor = BLACK;
  const TIMEOUT_ERR = { timeout: true };

  function minimax(board, turnColor, depth, alpha, beta, deadline) {
    if (Date.now() > deadline) throw TIMEOUT_ERR;
    if (depth <= 0) return evaluateBoard(board, searchAiColor);
    const branch = depth >= 3 ? 8 : 8;
    const cands = getCandidates(board, turnColor, branch, {
      defWeight: 0.9,
      dist: depth >= 2 ? 2 : 1
    });
    if (!cands.length) return evaluateBoard(board, searchAiColor);
    const isMax = turnColor === searchAiColor;
    let best = isMax ? -Infinity : Infinity;
    for (let i = 0; i < cands.length; i++) {
      const mv = cands[i];
      let val;
      if (mv.win) {
        val = isMax
          ? WIN_SCORE - (10 - depth) * 1000
          : -WIN_SCORE + (10 - depth) * 1000;
      } else {
        board[mv.r][mv.c] = turnColor;
        try {
          val = minimax(board, 3 - turnColor, depth - 1, alpha, beta, deadline);
        } finally {
          board[mv.r][mv.c] = 0;
        }
      }
      if (isMax) {
        if (val > best) best = val;
        if (best > alpha) alpha = best;
      } else {
        if (val < best) best = val;
        if (best < beta) beta = best;
      }
      if (alpha >= beta) break;
    }
    if (best === Infinity || best === -Infinity) return evaluateBoard(board, searchAiColor);
    return best;
  }

  function sleep0() {
    return new Promise(function (res) { setTimeout(res, 0); });
  }

  async function chooseMoveAI(boardInput, color, level, options) {
    const opts = options || {};
    const shouldCancel = opts.shouldCancel || function () { return false; };
    const board = cloneBoard(boardInput);
    searchAiColor = color;
    const opp = 3 - color;

    let stones = 0;
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (board[r][c] !== 0) stones++;
    if (stones === 0) return { r: 7, c: 7 };

    // 1) 내가 바로 이기는 수
    const myWins = immediateWins(board, color, 1);
    if (myWins.length) return { r: myWins[0].r, c: myWins[0].c };

    // 2) 상대가 바로 이기는 수가 있으면 막는다
    const oppWins = immediateWins(board, opp, 5);
    if (oppWins.length) {
      const blocks = [];
      for (let i = 0; i < oppWins.length; i++) {
        const w = oppWins[i];
        let legal = true;
        if (color === BLACK) {
          const res = evaluateMove(board, w.r, w.c, BLACK);
          if (res.status === 'forbidden') legal = false;
        }
        if (!legal) continue;
        let sc = moveShapeScore(board, w.r, w.c, color);
        if (color !== BLACK) sc += moveShapeScore(board, w.r, w.c, opp) * 0.5;
        blocks.push({ r: w.r, c: w.c, score: sc });
      }
      if (blocks.length) {
        blocks.sort(function (a, b) { return b.score - a.score; });
        return { r: blocks[0].r, c: blocks[0].c };
      }
    }
    if (shouldCancel()) return null;

    // 1~2단계는 1수 휴리스틱
    if (level <= 1) {
      const cands = getCandidates(board, color, 7, { defWeight: 0.65, dist: 2 });
      if (!cands.length) return anyFallback(board, color);
      const top = cands.slice(0, Math.min(3, cands.length));
      const weights = [0.6, 0.25, 0.15];
      let rnd = Math.random();
      let pick = top[0];
      for (let i = 0; i < top.length; i++) {
        rnd -= weights[i];
        if (rnd <= 0) { pick = top[i]; break; }
      }
      return { r: pick.r, c: pick.c };
    }
    if (level === 2) {
      const cands = getCandidates(board, color, 10, { defWeight: 0.9, dist: 2 });
      if (!cands.length) return anyFallback(board, color);
      return { r: cands[0].r, c: cands[0].c };
    }

    // 3~5단계: 반복 심화 Alpha-Beta
    const rootLimit = level === 5 ? 12 : 10;
    const maxDepth = level === 3 ? 2 : (level === 4 ? 3 : 4);
    const budget = level === 3 ? 750 : (level === 4 ? 1400 : 2600);
    const deadline = Date.now() + budget;

    let rootCands = getCandidates(board, color, rootLimit, { defWeight: 0.95, dist: 2 });
    if (!rootCands.length) return anyFallback(board, color);

    let bestMove = { r: rootCands[0].r, c: rootCands[0].c };
    let bestScore = -Infinity;

    for (let depth = 1; depth <= maxDepth; depth++) {
      if (shouldCancel()) return null;
      if (depth > 1 && Date.now() > deadline) break;
      await sleep0();
      if (shouldCancel()) return null;

      const prevBest = bestMove;
      rootCands.sort(function (a, b) {
        const ap = (a.r === prevBest.r && a.c === prevBest.c) ? 1 : 0;
        const bp = (b.r === prevBest.r && b.c === prevBest.c) ? 1 : 0;
        if (ap !== bp) return bp - ap;
        return b.score - a.score;
      });

      let alpha = -Infinity;
      let depthBest = null;
      let depthBestScore = -Infinity;
      let timedOut = false;
      let foundWin = false;

      for (let i = 0; i < rootCands.length; i++) {
        if (shouldCancel()) return null;
        if (Date.now() > deadline) { timedOut = true; break; }
        const mv = rootCands[i];
        let val = null;
        if (mv.win) {
          depthBest = { r: mv.r, c: mv.c };
          depthBestScore = WIN_SCORE;
          foundWin = true;
          break;
        }
        board[mv.r][mv.c] = color;
        try {
          val = minimax(board, opp, depth - 1, alpha, Infinity, deadline);
        } catch (e) {
          if (e === TIMEOUT_ERR) { timedOut = true; }
          else throw e;
        } finally {
          board[mv.r][mv.c] = 0;
        }
        if (val === null) break;
        val += (14 - Math.abs(mv.r - 7) - Math.abs(mv.c - 7)) * 0.01;
        if (val > depthBestScore) {
          depthBestScore = val;
          depthBest = { r: mv.r, c: mv.c };
        }
        if (val > alpha) alpha = val;
        if (depth === maxDepth && depthBestScore >= WIN_SCORE - 50000) {
          foundWin = true;
          break;
        }
      }

      if (depthBest && (!timedOut || depth === 1)) {
        bestMove = depthBest;
        bestScore = depthBestScore;
      } else if (timedOut && depth > 1) {
        break;
      }
      if (foundWin && bestScore >= WIN_SCORE - 50000) break;
      if (timedOut) break;
    }
    return bestMove;
  }

  global.OmokEngine = {
    N: N,
    BLACK: BLACK,
    WHITE: WHITE,
    DIRS: DIRS,
    makeBoard: makeBoard,
    cloneBoard: cloneBoard,
    evaluateMove: evaluateMove,
    getForbiddenList: getForbiddenList,
    checkBlack: function (board, r, c) { return checkBlackAtDepth(board, r, c, 0); },
    isWinningMoveQuick: isWinningMoveQuick,
    _internal: {
      getLine: getLine,
      runAt: runAt,
      countFoursPlaced: countFoursPlaced,
      isThreeDir: isThreeDir,
      checkBlackAtDepth: checkBlackAtDepth,
      hasStoneNear: hasStoneNear
    }
  };

  global.OmokAI = {
    chooseMove: chooseMoveAI,
    moveShapeScore: moveShapeScore,
    evaluateBoard: evaluateBoard,
    getCandidates: getCandidates,
    immediateWins: immediateWins
  };
})(typeof window !== 'undefined' ? window : globalThis);
