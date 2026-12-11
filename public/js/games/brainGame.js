// ============================================================================
// Game 4: 🧩 تحدي الذكاء السريع (Connect 4 + Infinity X-O)
// ============================================================================

import { sfx, launchConfetti, spawnFloatingEmoji } from '../sound.js';

const C4_ROWS = 6;
const C4_COLS = 7;

const XO_LINES = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6],
];

export function createBrainGame(ctx) {
  let mode = 'connect4'; // 'connect4' | 'infxo'
  let turn = 'host'; // 'host' (P1) | 'guest' (P2)
  let winner = null; // null | 'host' | 'guest' | 'draw'
  let wins = { host: 0, guest: 0 };
  let botTimer = null;

  // Connect 4 state
  let c4Grid = [];
  let c4WinCells = [];

  // Infinity X-O state (max 3 marks per player!)
  let xoQueues = { host: [], guest: [] };
  let xoWinCells = [];

  // UI refs
  const elTurnText = document.getElementById('brain-turn-text');
  const elP1Tag = document.getElementById('brain-p1-tag');
  const elP2Tag = document.getElementById('brain-p2-tag');
  const elP1Label = document.getElementById('brain-p1-label');
  const elP2Label = document.getElementById('brain-p2-label');
  const elP1Wins = document.getElementById('brain-p1-wins');
  const elP2Wins = document.getElementById('brain-p2-wins');
  const elC4Wrap = document.getElementById('connect4-wrap');
  const elC4Hints = document.getElementById('connect4-col-hints');
  const elC4Board = document.getElementById('connect4-board');
  const elXoWrap = document.getElementById('infxo-wrap');
  const elXoBoard = document.getElementById('infxo-board');
  const elResultBar = document.getElementById('brain-result-bar');
  const elResultText = document.getElementById('brain-result-text');

  // Switch between Connect 4 & Infinity X-O
  document.querySelectorAll('[data-brain-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      sfx.pop();
      setMode(btn.dataset.brainMode, true);
    });
  });

  document.getElementById('btn-brain-rematch').addEventListener('click', () => {
    sfx.pop();
    const starter = winner === 'guest' ? 'host' : 'guest';
    resetBoard(starter, true);
  });

  function clearBot() {
    if (botTimer) {
      clearTimeout(botTimer);
      botTimer = null;
    }
  }

  function updateNames() {
    const me = ctx.getMe();
    const partner = ctx.getPartner();
    const hostPlayer = ctx.getMyRole() === 'host' ? me : partner;
    const guestPlayer = ctx.getMyRole() === 'host' ? partner : me;

    elP1Label.textContent = `${hostPlayer.avatar} ${hostPlayer.name}`;
    elP2Label.textContent = `${guestPlayer.avatar} ${guestPlayer.name}`;
    elP1Wins.textContent = String(wins.host);
    elP2Wins.textContent = String(wins.guest);
  }

  function setMode(nextMode, broadcast = false) {
    mode = nextMode;
    document.querySelectorAll('[data-brain-mode]').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.brainMode === mode);
    });
    elC4Wrap.classList.toggle('hidden', mode !== 'connect4');
    elXoWrap.classList.toggle('hidden', mode !== 'infxo');
    resetBoard('host', false);
    if (broadcast) {
      ctx.send({ type: 'brain_mode', mode });
    }
  }

  function resetBoard(starter = 'host', broadcast = false) {
    clearBot();
    turn = starter;
    winner = null;
    c4Grid = Array.from({ length: C4_ROWS }, () => Array(C4_COLS).fill(null));
    c4WinCells = [];
    xoQueues = { host: [], guest: [] };
    xoWinCells = [];
    elResultBar.classList.add('hidden');

    updateNames();
    renderBoard();
    updateTurnUI();

    if (broadcast) {
      ctx.send({ type: 'brain_reset', starter });
    }
    maybeTriggerBotTurn();
  }

  function updateTurnUI() {
    elP1Tag.classList.toggle('is-turn', !winner && turn === 'host');
    elP2Tag.classList.toggle('is-turn', !winner && turn === 'guest');

    if (winner) {
      if (winner === 'draw') {
        elTurnText.textContent = 'تعادل رائع! 🤝';
      } else {
        const winPlayer = winner === ctx.getMyRole() ? ctx.getMe() : ctx.getPartner();
        elTurnText.textContent = `🏆 الفائز هو ${winPlayer.avatar} ${winPlayer.name}!`;
      }
      return;
    }

    const isMine = turn === ctx.getMyRole();
    const active = isMine ? ctx.getMe() : ctx.getPartner();
    elTurnText.textContent = isMine
      ? '✨ دورك الآن! اختر حركتك الذكية'
      : `⏳ دور ${active.avatar} ${active.name}...`;
  }

  // ==================== Connect 4 ====================
  function dropInColumn(col, playerRole, broadcast = false) {
    if (winner || turn !== playerRole) return false;
    let targetRow = -1;
    for (let r = C4_ROWS - 1; r >= 0; r--) {
      if (!c4Grid[r][col]) {
        targetRow = r;
        break;
      }
    }
    if (targetRow === -1) return false;

    c4Grid[targetRow][col] = playerRole;
    sfx.drop();

    const winLine = checkC4Win(targetRow, col, playerRole);
    if (winLine) {
      c4WinCells = winLine;
      declareWinner(playerRole);
    } else if (c4Grid[0].every((cell) => cell !== null)) {
      declareWinner('draw');
    } else {
      turn = turn === 'host' ? 'guest' : 'host';
    }

    renderC4();
    updateTurnUI();

    if (broadcast) {
      ctx.send({ type: 'brain_c4_move', col, playerRole });
    }
    maybeTriggerBotTurn();
    return true;
  }

  function checkC4Win(row, col, role) {
    const dirs = [[0, 1], [1, 0], [1, 1], [1, -1]];
    for (const [dr, dc] of dirs) {
      const cells = [[row, col]];
      for (const sign of [1, -1]) {
        let r = row + dr * sign;
        let c = col + dc * sign;
        while (r >= 0 && r < C4_ROWS && c >= 0 && c < C4_COLS && c4Grid[r][c] === role) {
          cells.push([r, c]);
          r += dr * sign;
          c += dc * sign;
        }
      }
      if (cells.length >= 4) return cells;
    }
    return null;
  }

  function renderC4() {
    const canAct = !winner && turn === ctx.getMyRole();

    // Column drop hints
    elC4Hints.innerHTML = '';
    for (let c = 0; c < C4_COLS; c++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'c4-hint-btn';
      btn.textContent = '▼';
      btn.disabled = !canAct || c4Grid[0][c] !== null;
      btn.addEventListener('click', () => dropInColumn(c, ctx.getMyRole(), true));
      elC4Hints.appendChild(btn);
    }

    elC4Board.innerHTML = '';
    const winSet = new Set(c4WinCells.map(([r, c]) => `${r}-${c}`));
    for (let r = 0; r < C4_ROWS; r++) {
      for (let c = 0; c < C4_COLS; c++) {
        const cell = document.createElement('button');
        cell.type = 'button';
        cell.className = 'c4-cell';
        cell.setAttribute('aria-label', `عمود ${c + 1}`);
        cell.disabled = !canAct || c4Grid[0][c] !== null;
        cell.addEventListener('click', () => dropInColumn(c, ctx.getMyRole(), true));

        const val = c4Grid[r][c];
        if (val) {
          const disc = document.createElement('span');
          disc.className = `c4-disc ${val === 'host' ? 'p1' : 'p2'}${winSet.has(`${r}-${c}`) ? ' is-win' : ''}`;
          cell.appendChild(disc);
        }
        elC4Board.appendChild(cell);
      }
    }
  }

  // ==================== Infinity X-O ====================
  function getXoBoardMap() {
    const arr = Array(9).fill(null);
    xoQueues.host.forEach((idx) => { arr[idx] = 'host'; });
    xoQueues.guest.forEach((idx) => { arr[idx] = 'guest'; });
    return arr;
  }

  function playXoMove(cellIdx, playerRole, broadcast = false) {
    if (winner || turn !== playerRole) return false;
    const board = getXoBoardMap();
    if (board[cellIdx] !== null) return false;

    const q = xoQueues[playerRole];
    if (q.length >= 3) {
      q.shift(); // Vanish oldest mark!
    }
    q.push(cellIdx);
    sfx.pop();

    const updated = getXoBoardMap();
    const winLine = XO_LINES.find(([a, b, c]) => updated[a] === playerRole && updated[b] === playerRole && updated[c] === playerRole);
    if (winLine) {
      xoWinCells = winLine;
      declareWinner(playerRole);
    } else {
      turn = turn === 'host' ? 'guest' : 'host';
    }

    renderXo();
    updateTurnUI();

    if (broadcast) {
      ctx.send({ type: 'brain_xo_move', cellIdx, playerRole });
    }
    maybeTriggerBotTurn();
    return true;
  }

  function renderXo() {
    const board = getXoBoardMap();
    const canAct = !winner && turn === ctx.getMyRole();
    const expiringCell = !winner && xoQueues[turn].length === 3 ? xoQueues[turn][0] : -1;

    elXoBoard.innerHTML = '';
    for (let i = 0; i < 9; i++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'xo-cell';
      const owner = board[i];
      if (owner === 'host') {
        btn.textContent = '✕';
        btn.classList.add('is-p1');
      } else if (owner === 'guest') {
        btn.textContent = '◯';
        btn.classList.add('is-p2');
      }
      if (i === expiringCell) {
        btn.classList.add('is-expiring');
        btn.title = 'هذه القطعة ستختفي في الحركة القادمة!';
      }
      if (xoWinCells.includes(i)) {
        btn.classList.add('is-win');
      }
      btn.disabled = !canAct || owner !== null;
      btn.addEventListener('click', () => playXoMove(i, ctx.getMyRole(), true));
      elXoBoard.appendChild(btn);
    }
  }

  function renderBoard() {
    if (mode === 'connect4') renderC4();
    else renderXo();
  }

  function declareWinner(who) {
    winner = who;
    elResultBar.classList.remove('hidden');
    if (who === 'draw') {
      elResultText.textContent = '🤝 تعادل مثير! جولة أخرى؟';
      sfx.soft();
      return;
    }

    wins[who] += 1;
    updateNames();
    const winPlayer = who === ctx.getMyRole() ? ctx.getMe() : ctx.getPartner();
    elResultText.textContent = `🎉 فاز ${winPlayer.avatar} ${winPlayer.name}!`;

    if (who === ctx.getMyRole()) ctx.addScores(2, 0);
    else ctx.addScores(0, 2);

    sfx.win();
    launchConfetti(65);
    spawnFloatingEmoji('🏆', 4);
  }

  // ==================== Smart Friendly Bot (Mishmish) ====================
  function maybeTriggerBotTurn() {
    if (!ctx.isDemo() || winner || turn !== 'guest') return;
    clearBot();
    botTimer = setTimeout(() => {
      if (mode === 'connect4') {
        const col = pickBotC4Col();
        if (col !== -1) dropInColumn(col, 'guest', false);
      } else {
        const cell = pickBotXoCell();
        if (cell !== -1) playXoMove(cell, 'guest', false);
      }
    }, 650);
  }

  function pickBotC4Col() {
    const valid = [];
    for (let c = 0; c < C4_COLS; c++) {
      if (c4Grid[0][c] === null) valid.push(c);
    }
    if (!valid.length) return -1;

    // 1) Win if possible, 2) Block player win
    for (const checkRole of ['guest', 'host']) {
      for (const c of valid) {
        let r = C4_ROWS - 1;
        while (r >= 0 && c4Grid[r][c] !== null) r--;
        if (r < 0) continue;
        c4Grid[r][c] = checkRole;
        const isW = Boolean(checkC4Win(r, c, checkRole));
        c4Grid[r][c] = null;
        if (isW) return c;
      }
    }
    // Prefer center-ish columns for fun play
    const weighted = valid.sort((a, b) => Math.abs(a - 3) - Math.abs(b - 3));
    return Math.random() < 0.7 ? weighted[0] : valid[Math.floor(Math.random() * valid.length)];
  }

  function pickBotXoCell() {
    const board = getXoBoardMap();
    const empty = [];
    for (let i = 0; i < 9; i++) if (board[i] === null) empty.push(i);
    if (!empty.length) return -1;

    // Check winning move for guest (considering FIFO vanish)
    for (const role of ['guest', 'host']) {
      for (const idx of empty) {
        const simQ = [...xoQueues[role]];
        if (simQ.length >= 3) simQ.shift();
        simQ.push(idx);
        const set = new Set(simQ);
        if (XO_LINES.some(([a, b, c]) => set.has(a) && set.has(b) && set.has(c))) {
          return idx;
        }
      }
    }
    if (empty.includes(4) && Math.random() < 0.7) return 4;
    return empty[Math.floor(Math.random() * empty.length)];
  }

  return {
    open() {
      mode = 'connect4';
      updateNames();
      setMode(mode, false);
    },
    close() {
      clearBot();
    },
    onMessage(msg) {
      if (msg.type === 'brain_mode') setMode(msg.mode, false);
      if (msg.type === 'brain_reset') resetBoard(msg.starter, false);
      if (msg.type === 'brain_c4_move') dropInColumn(msg.col, msg.playerRole, false);
      if (msg.type === 'brain_xo_move') playXoMove(msg.cellIdx, msg.playerRole, false);
    },
  };
}
