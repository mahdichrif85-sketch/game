// ============================================================================
// Game 5: 🧠 تحدي الذاكرة الباستيل (Memory Match Duel — Lazy Loaded!)
// ============================================================================

import { shuffleArray } from '../data.js';
import { sfx, launchConfetti, spawnFloatingEmoji } from '../sound.js';

const MEM_ICONS = ['🍓', '🦋', '🌸', '🐱', '🌙', '🧁', '🎀', '👑', '🦄', '💎', '🌈', '🍦'];

export function createMemoryGame(ctx) {
  let pairCount = 8; // 8 (4x4) or 10 (4x5)
  let deck = [];     // [{ id, icon, matchedBy: null | 'host' | 'guest' }]
  let flipped = [];  // active revealed indices (max 2)
  let turn = 'host';
  let scores = { host: 0, guest: 0 };
  let combo = 0;
  let locked = false;
  let finished = false;
  let botMemory = new Map(); // icon -> Set(indices) for realistic playful bot
  let timers = [];

  const elTurnText = document.getElementById('mem-turn-text');
  const elP1Label = document.getElementById('mem-p1-label');
  const elP2Label = document.getElementById('mem-p2-label');
  const elP1Score = document.getElementById('mem-p1-score');
  const elP2Score = document.getElementById('mem-p2-score');
  const elP1Tag = document.getElementById('mem-p1-tag');
  const elP2Tag = document.getElementById('mem-p2-tag');
  const elBoard = document.getElementById('mem-board');
  const elResultBar = document.getElementById('mem-result-bar');
  const elResultText = document.getElementById('mem-result-text');

  function clearTimers() {
    timers.forEach((t) => clearTimeout(t));
    timers = [];
  }

  function playerByRole(role) {
    return role === ctx.getMyRole() ? ctx.getMe() : ctx.getPartner();
  }

  function updateScoreboard() {
    const h = playerByRole('host');
    const g = playerByRole('guest');
    elP1Label.textContent = `${h.avatar} ${h.name}`;
    elP2Label.textContent = `${g.avatar} ${g.name}`;
    elP1Score.textContent = String(scores.host);
    elP2Score.textContent = String(scores.guest);
    elP1Tag.classList.toggle('is-turn', !finished && turn === 'host');
    elP2Tag.classList.toggle('is-turn', !finished && turn === 'guest');

    if (finished) return;
    const isMine = turn === ctx.getMyRole();
    const active = playerByRole(turn);
    const comboNote = combo >= 2 ? ` 🔥 كومبو ×${combo}!` : '';
    elTurnText.textContent = isMine
      ? `✨ دورك الآن! اكشف بطاقتين متطابقتين${comboNote}`
      : `⏳ دور ${active.avatar} ${active.name}...${comboNote}`;
  }

  function startNewGame(size = pairCount, broadcast = false, remoteIcons = null) {
    clearTimers();
    pairCount = size;
    flipped = [];
    turn = 'host';
    scores = { host: 0, guest: 0 };
    combo = 0;
    locked = false;
    finished = false;
    botMemory = new Map();
    elResultBar.classList.add('hidden');

    document.querySelectorAll('[data-mem-size]').forEach((b) => {
      b.classList.toggle('is-active', Number(b.dataset.memSize) === pairCount);
    });

    let icons;
    if (remoteIcons) {
      icons = remoteIcons;
    } else {
      const chosen = shuffleArray(MEM_ICONS).slice(0, pairCount);
      icons = shuffleArray([...chosen, ...chosen]);
    }

    deck = icons.map((icon, idx) => ({ id: idx, icon, matchedBy: null }));

    if (broadcast) {
      ctx.send({ type: 'mem_start', pairCount, icons });
    }

    updateScoreboard();
    renderBoard();
  }

  function renderBoard() {
    elBoard.classList.toggle('is-large', pairCount === 10);
    elBoard.innerHTML = '';
    const canClick = !locked && !finished && turn === ctx.getMyRole();

    deck.forEach((card, idx) => {
      const isUp = card.matchedBy !== null || flipped.includes(idx);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mem-tile';
      if (isUp) btn.classList.add('is-up');
      if (card.matchedBy === 'host') btn.classList.add('is-p1-match');
      if (card.matchedBy === 'guest') btn.classList.add('is-p2-match');
      btn.disabled = !canClick || isUp;
      btn.setAttribute('aria-label', isUp ? card.icon : `بطاقة ${idx + 1}`);

      const front = document.createElement('span');
      front.className = 'mem-face mem-back-face';
      front.textContent = '✨';

      const back = document.createElement('span');
      back.className = 'mem-face mem-icon-face';
      back.textContent = card.icon;

      btn.append(front, back);
      btn.addEventListener('click', () => flipCard(idx, ctx.getMyRole(), true));
      elBoard.appendChild(btn);
    });
  }

  function rememberForBot(idx) {
    if (!ctx.isDemo() || Math.random() > 0.68) return;
    const icon = deck[idx].icon;
    if (!botMemory.has(icon)) botMemory.set(icon, new Set());
    botMemory.get(icon).add(idx);
  }

  function flipCard(idx, actorRole, broadcast = false) {
    if (locked || finished || turn !== actorRole) return;
    const card = deck[idx];
    if (!card || card.matchedBy !== null || flipped.includes(idx)) return;

    flipped.push(idx);
    rememberForBot(idx);
    sfx.flip();
    renderBoard();

    if (broadcast) {
      ctx.send({ type: 'mem_flip', idx, actorRole });
    }

    if (flipped.length === 2) {
      locked = true;
      const [i1, i2] = flipped;
      const isMatch = deck[i1].icon === deck[i2].icon;

      if (isMatch) {
        timers.push(setTimeout(() => {
          deck[i1].matchedBy = actorRole;
          deck[i2].matchedBy = actorRole;
          scores[actorRole] += 1;
          combo += 1;
          flipped = [];
          locked = false;

          sfx.match();
          spawnFloatingEmoji(deck[i1].icon, 3);
          if (combo >= 2) launchConfetti(28);

          if (deck.every((c) => c.matchedBy !== null)) {
            finishMatch();
          } else {
            updateScoreboard();
            renderBoard();
            maybeBotPlay();
          }
        }, 420));
      } else {
        timers.push(setTimeout(() => {
          flipped = [];
          combo = 0;
          turn = turn === 'host' ? 'guest' : 'host';
          locked = false;
          sfx.soft();
          updateScoreboard();
          renderBoard();
          maybeBotPlay();
        }, 900));
      }
    }
  }

  function finishMatch() {
    finished = true;
    elResultBar.classList.remove('hidden');

    if (scores.host === scores.guest) {
      elTurnText.textContent = '🤝 تعادل متكافئ في الذاكرة!';
      elResultText.textContent = `🤝 تعادل رائع (${scores.host} - ${scores.guest})!`;
      ctx.addScores(1, 1);
      sfx.match();
      launchConfetti(45);
    } else {
      const winnerRole = scores.host > scores.guest ? 'host' : 'guest';
      const winP = playerByRole(winnerRole);
      elTurnText.textContent = `🏆 بطل الذاكرة: ${winP.avatar} ${winP.name}!`;
      elResultText.textContent = `🎉 فاز ${winP.avatar} ${winP.name} (${scores[winnerRole]} أزواج)!`;
      if (winnerRole === ctx.getMyRole()) ctx.addScores(2, 0);
      else ctx.addScores(0, 2);
      sfx.win();
      launchConfetti(70);
      spawnFloatingEmoji('🧠', 4);
    }
    updateScoreboard();
    renderBoard();
  }

  function maybeBotPlay() {
    if (!ctx.isDemo() || finished || turn !== 'guest') return;
    timers.push(setTimeout(() => {
      if (finished || turn !== 'guest' || locked) return;
      const hidden = deck.map((c, i) => (c.matchedBy === null ? i : -1)).filter((i) => i >= 0);
      if (hidden.length < 2) return;

      // Check if bot knows a matching pair
      let pair = null;
      for (const [, set] of botMemory.entries()) {
        const avail = [...set].filter((i) => deck[i].matchedBy === null);
        if (avail.length >= 2) {
          pair = [avail[0], avail[1]];
          break;
        }
      }

      const first = pair ? pair[0] : hidden[Math.floor(Math.random() * hidden.length)];
      flipCard(first, 'guest', false);

      timers.push(setTimeout(() => {
        if (finished || turn !== 'guest') return;
        let second = pair ? pair[1] : -1;
        if (second === -1) {
          const known = botMemory.get(deck[first].icon);
          if (known) {
            const matchIdx = [...known].find((i) => i !== first && deck[i].matchedBy === null);
            if (matchIdx !== undefined) second = matchIdx;
          }
        }
        if (second === -1) {
          const rem = hidden.filter((i) => i !== first);
          second = rem[Math.floor(Math.random() * rem.length)];
        }
        flipCard(second, 'guest', false);
      }, 650));
    }, 650));
  }

  // Bind UI buttons
  document.querySelectorAll('[data-mem-size]').forEach((btn) => {
    btn.addEventListener('click', () => {
      sfx.pop();
      startNewGame(Number(btn.dataset.memSize), true);
    });
  });

  document.getElementById('btn-mem-rematch').addEventListener('click', () => {
    sfx.pop();
    startNewGame(pairCount, true);
  });

  return {
    open() {
      // Only host deals automatically on open (guest receives mem_start)
      if (ctx.getMyRole() === 'host' || ctx.isDemo()) {
        startNewGame(8, true);
      } else {
        updateScoreboard();
        elTurnText.textContent = 'جاري خلط البطاقات... ✨';
      }
    },
    close() {
      clearTimers();
    },
    onMessage(msg) {
      if (msg.type === 'mem_start') {
        startNewGame(msg.pairCount, false, msg.icons);
      }
      if (msg.type === 'mem_flip') {
        flipCard(msg.idx, msg.actorRole, false);
      }
    },
  };
}
