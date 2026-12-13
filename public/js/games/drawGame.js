// ============================================================================
// Game 3: 🎨 ارسم وخمّن (Real-Time Synced Draw & Guess — 220+ Spoiler-Free Words)
// ============================================================================

import { DRAW_PALETTE, DRAW_WORDS, BOT_DRAWINGS, normalizeArabic, shuffleArray } from '../data.js';
import { sfx, launchConfetti, spawnFloatingEmoji, showToast } from '../sound.js';

const ROUND_SECONDS = 75;

function editDistance(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const temp = prev[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + cost);
      diag = temp;
    }
  }
  return prev[b.length];
}

export function createDrawGame(ctx) {
  let roundNum = 1;
  let drawerRole = 'host'; // 'host' | 'guest'
  let phase = 'pick'; // 'pick' | 'drawing' | 'result'
  let secretWord = '';
  let secretCat = '';
  let revealedIndices = new Set();
  let usedWords = new Set();
  let timeLeft = ROUND_SECONDS;
  let timerId = null;
  let botTimers = [];

  // Canvas state
  const canvas = document.getElementById('draw-canvas');
  const c2d = canvas.getContext('2d');
  let strokes = [];
  let activeStroke = null;
  let brushColor = DRAW_PALETTE[0];
  let brushSize = 9;
  let eraserOn = false;

  // UI refs
  const elRoleBanner = document.getElementById('draw-role-banner');
  const elTimerPill = document.getElementById('draw-timer-pill');
  const elRoundPill = document.getElementById('draw-round-pill');
  const elWordPicker = document.getElementById('draw-word-picker');
  const elWordChoices = document.getElementById('draw-word-choices');
  const btnRerollWords = document.getElementById('btn-draw-reroll');
  const customWordForm = document.getElementById('draw-custom-word-form');
  const customWordInput = document.getElementById('draw-custom-word-input');
  const elWaitPicker = document.getElementById('draw-wait-picker');
  const elWaitText = document.getElementById('draw-wait-text');
  const elStatusStrip = document.getElementById('draw-status-strip');
  const elCatBadge = document.getElementById('draw-cat-badge');
  const elWordDisplay = document.getElementById('draw-word-display');
  const btnHint = document.getElementById('btn-draw-hint');
  const btnApprove = document.getElementById('btn-draw-approve');
  const btnSkip = document.getElementById('btn-draw-skip');
  const elToolbar = document.getElementById('draw-toolbar');
  const elColors = document.getElementById('draw-colors');
  const btnEraser = document.getElementById('btn-tool-eraser');
  const btnUndo = document.getElementById('btn-tool-undo');
  const btnClear = document.getElementById('btn-tool-clear');
  const guessForm = document.getElementById('draw-guess-form');
  const guessInput = document.getElementById('draw-guess-input');
  const elGuessesLog = document.getElementById('draw-guesses-log');
  const elResultOverlay = document.getElementById('draw-round-result');
  const elResultEmoji = document.getElementById('draw-result-emoji');
  const elResultTitle = document.getElementById('draw-result-title');
  const elResultWord = document.getElementById('draw-result-word');
  const btnNextRound = document.getElementById('btn-draw-next-round');

  // Build color palette swatches
  elColors.innerHTML = '';
  DRAW_PALETTE.forEach((hex, idx) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `swatch-btn${idx === 0 ? ' is-active' : ''}`;
    b.style.backgroundColor = hex;
    b.setAttribute('aria-label', `لون ${idx + 1}`);
    b.addEventListener('click', () => {
      sfx.pop();
      eraserOn = false;
      btnEraser.classList.remove('is-active');
      brushColor = hex;
      elColors.querySelectorAll('.swatch-btn').forEach((s) => s.classList.toggle('is-active', s === b));
    });
    elColors.appendChild(b);
  });

  document.querySelectorAll('[data-brush]').forEach((b) => {
    b.addEventListener('click', () => {
      sfx.pop();
      brushSize = Number(b.dataset.brush);
      document.querySelectorAll('[data-brush]').forEach((s) => s.classList.toggle('is-active', s === b));
    });
  });

  btnEraser.addEventListener('click', () => {
    sfx.pop();
    eraserOn = !eraserOn;
    btnEraser.classList.toggle('is-active', eraserOn);
  });

  btnUndo.addEventListener('click', () => {
    if (!isDrawer() || phase !== 'drawing' || strokes.length === 0) return;
    sfx.pop();
    strokes.pop();
    redrawAll();
    ctx.send({ type: 'draw_undo' });
  });

  btnClear.addEventListener('click', () => {
    if (!isDrawer() || phase !== 'drawing') return;
    sfx.pop();
    strokes = [];
    redrawAll();
    ctx.send({ type: 'draw_clear' });
  });

  btnRerollWords?.addEventListener('click', () => {
    if (!isDrawer() || phase !== 'pick') return;
    sfx.pop();
    renderWordChoices();
  });

  customWordForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const w = customWordInput.value.trim();
    if (w.length < 2) {
      showToast('اكتب كلمة من حرفين على الأقل ✏️');
      return;
    }
    customWordInput.value = '';
    startDrawingWithWord(w, 'كلمة خاصة', true);
  });

  btnHint.addEventListener('click', () => {
    if (!isDrawer() || phase !== 'drawing') return;
    revealOneLetter(true);
  });

  btnApprove.addEventListener('click', () => {
    if (!isDrawer() || phase !== 'drawing') return;
    finishRound(true, `${ctx.getPartner().name} خمنها بنجاح! 🎉`, true);
  });

  btnSkip.addEventListener('click', () => {
    if (!isDrawer() || phase !== 'drawing') return;
    finishRound(false, 'تم تخطي الكلمة ⏭️', true);
  });

  btnNextRound.addEventListener('click', () => {
    sfx.pop();
    const nextDrawer = drawerRole === 'host' ? 'guest' : 'host';
    beginRound(roundNum + 1, nextDrawer, true);
  });

  // IME-safe guess submit
  guessForm.addEventListener('submit', (e) => {
    e.preventDefault();
    if (isDrawer() || phase !== 'drawing') return;
    const raw = guessInput.value.trim();
    if (!raw) return;
    guessInput.value = '';
    submitGuess(raw);
  });

  guessInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      if (event.isComposing || event.keyCode === 229) return;
      guessForm.requestSubmit();
    }
  });

  // -------------------- Canvas Drawing Engine --------------------
  function isDrawer() {
    return drawerRole === ctx.getMyRole();
  }

  function getNormalizedPoint(e) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  }

  function drawSegment(p1, p2, color, size) {
    c2d.save();
    c2d.strokeStyle = color;
    c2d.lineWidth = size;
    c2d.lineCap = 'round';
    c2d.lineJoin = 'round';
    c2d.beginPath();
    c2d.moveTo(p1.x * canvas.width, p1.y * canvas.height);
    c2d.lineTo(p2.x * canvas.width, p2.y * canvas.height);
    c2d.stroke();
    c2d.restore();
  }

  function redrawAll() {
    c2d.fillStyle = '#FFFFFF';
    c2d.fillRect(0, 0, canvas.width, canvas.height);
    for (const s of strokes) {
      if (!s.points.length) continue;
      if (s.points.length === 1) {
        drawSegment(s.points[0], { x: s.points[0].x + 0.001, y: s.points[0].y + 0.001 }, s.color, s.size);
        continue;
      }
      for (let i = 1; i < s.points.length; i++) {
        drawSegment(s.points[i - 1], s.points[i], s.color, s.size);
      }
    }
  }

  let lastSendTs = 0;
  let pendingPts = [];

  canvas.addEventListener('pointerdown', (e) => {
    if (!isDrawer() || phase !== 'drawing') return;
    canvas.setPointerCapture(e.pointerId);
    const pt = getNormalizedPoint(e);
    const color = eraserOn ? '#FFFFFF' : brushColor;
    const size = eraserOn ? brushSize * 2.2 : brushSize;
    activeStroke = { color, size, points: [pt] };
    strokes.push(activeStroke);
    drawSegment(pt, { x: pt.x + 0.001, y: pt.y + 0.001 }, color, size);
    ctx.send({ type: 'draw_start', color, size, pt });
    pendingPts = [];
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!activeStroke || !isDrawer() || phase !== 'drawing') return;
    const pt = getNormalizedPoint(e);
    const prev = activeStroke.points[activeStroke.points.length - 1];
    const dist = Math.hypot(pt.x - prev.x, pt.y - prev.y);
    if (dist < 0.003) return;
    activeStroke.points.push(pt);
    drawSegment(prev, pt, activeStroke.color, activeStroke.size);

    pendingPts.push(pt);
    const now = performance.now();
    if (now - lastSendTs > 28) {
      ctx.send({ type: 'draw_pts', pts: pendingPts });
      pendingPts = [];
      lastSendTs = now;
    }
  });

  function endStroke() {
    if (!activeStroke) return;
    if (pendingPts.length) {
      ctx.send({ type: 'draw_pts', pts: pendingPts });
      pendingPts = [];
    }
    ctx.send({ type: 'draw_end' });
    activeStroke = null;
  }

  canvas.addEventListener('pointerup', endStroke);
  canvas.addEventListener('pointercancel', endStroke);

  // -------------------- Word Choices (No-Repeat, Diverse Categories) --------------------
  function renderWordChoices() {
    let available = DRAW_WORDS.filter((item) => !usedWords.has(item.word));
    if (available.length < 3) {
      usedWords.clear();
      available = [...DRAW_WORDS];
    }

    // Pick 3 words from distinct categories when possible for great variety!
    const shuffled = shuffleArray(available);
    const picked = [];
    const seenCats = new Set();
    for (const item of shuffled) {
      if (picked.length >= 3) break;
      if (!seenCats.has(item.cat) || shuffled.length < 6) {
        picked.push(item);
        seenCats.add(item.cat);
      }
    }
    while (picked.length < 3 && shuffled.length > picked.length) {
      const next = shuffled.find((x) => !picked.includes(x));
      if (!next) break;
      picked.push(next);
    }

    elWordChoices.innerHTML = '';
    picked.forEach((item) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'word-choice-btn';
      const strong = document.createElement('strong');
      strong.textContent = item.word;
      const catSpan = document.createElement('span');
      catSpan.textContent = `التصنيف: ${item.cat}`;
      b.append(strong, catSpan);
      b.addEventListener('click', () => startDrawingWithWord(item.word, item.cat, true));
      elWordChoices.appendChild(b);
    });
  }

  // -------------------- Round Flow --------------------
  function clearTimers() {
    if (timerId) {
      clearInterval(timerId);
      timerId = null;
    }
    botTimers.forEach((t) => clearTimeout(t));
    botTimers = [];
  }

  function beginRound(num, nextDrawerRole, broadcast = false) {
    clearTimers();
    roundNum = num;
    drawerRole = nextDrawerRole;
    phase = 'pick';
    secretWord = '';
    secretCat = '';
    revealedIndices = new Set();
    timeLeft = ROUND_SECONDS;
    strokes = [];
    activeStroke = null;
    redrawAll();

    elRoundPill.textContent = `جولة ${roundNum}`;
    elTimerPill.textContent = `⏱ ${ROUND_SECONDS}`;
    elResultOverlay.classList.add('hidden');
    elStatusStrip.classList.add('hidden');
    elToolbar.classList.add('hidden');
    guessForm.classList.add('hidden');
    elGuessesLog.classList.add('hidden');
    elGuessesLog.innerHTML = '';

    const drawerObj = isDrawer() ? ctx.getMe() : ctx.getPartner();
    elRoleBanner.textContent = isDrawer()
      ? '🎨 دورك الآن! اختر كلمة وارسمها'
      : `👀 دور ${drawerObj.avatar} ${drawerObj.name} يرسم وأنت تخمّن!`;
    canvas.classList.toggle('is-readonly', !isDrawer());

    if (isDrawer()) {
      elWaitPicker.classList.add('hidden');
      elWordPicker.classList.remove('hidden');
      renderWordChoices();
    } else {
      elWordPicker.classList.add('hidden');
      elWaitPicker.classList.remove('hidden');
      elWaitText.textContent = `${drawerObj.avatar} ${drawerObj.name} يختار كلمة ليرسمها لك الآن...`;

      if (ctx.isDemo()) {
        const sketch = BOT_DRAWINGS[(roundNum - 1) % BOT_DRAWINGS.length];
        botTimers.push(setTimeout(() => {
          startDrawingWithWord(sketch.word, sketch.cat, false);
          playBotDrawing(sketch);
        }, 1200));
      }
    }

    if (broadcast) {
      ctx.send({ type: 'draw_new_round', roundNum, drawerRole });
    }
  }

  function startDrawingWithWord(word, cat, broadcast = false) {
    sfx.pop();
    phase = 'drawing';
    secretWord = word;
    secretCat = cat;
    usedWords.add(word);
    revealedIndices = new Set();
    timeLeft = ROUND_SECONDS;
    strokes = [];
    redrawAll();

    elWordPicker.classList.add('hidden');
    elWaitPicker.classList.add('hidden');
    elStatusStrip.classList.remove('hidden');
    // Clean spoiler-free category text only — NO word emojis!
    elCatBadge.textContent = `التصنيف: ${cat}`;
    elGuessesLog.classList.remove('hidden');

    if (isDrawer()) {
      elToolbar.classList.remove('hidden');
      guessForm.classList.add('hidden');
      btnHint.classList.remove('hidden');
      btnApprove.classList.remove('hidden');
      btnSkip.classList.remove('hidden');
      elWordDisplay.textContent = `الكلمة: ${secretWord}`;

      if (ctx.isDemo()) {
        scheduleBotGuesses();
      }
    } else {
      elToolbar.classList.add('hidden');
      guessForm.classList.remove('hidden');
      btnHint.classList.add('hidden');
      btnApprove.classList.add('hidden');
      btnSkip.classList.add('hidden');
      updateMaskedHint();
      setTimeout(() => guessInput.focus(), 80);
    }

    if (broadcast) {
      ctx.send({ type: 'draw_word_ready', word: secretWord, cat: secretCat });
    }

    startCountdown();
  }

  function updateMaskedHint() {
    if (isDrawer()) return;
    const chars = [...secretWord];
    const masked = chars
      .map((ch, idx) => {
        if (ch === ' ') return '   ';
        return revealedIndices.has(idx) ? ch : 'ـ';
      })
      .join(' ');
    const letterCount = chars.filter((c) => c !== ' ').length;
    elWordDisplay.textContent = `${masked} (${letterCount} حروف)`;
  }

  function revealOneLetter(broadcast = false) {
    const candidates = [...secretWord]
      .map((ch, idx) => ({ ch, idx }))
      .filter((x) => x.ch !== ' ' && !revealedIndices.has(x.idx));
    if (candidates.length <= 1) {
      showToast('تم كشف معظم الحروف بالفعل! 💡');
      return;
    }
    const pick = candidates[Math.floor(Math.random() * candidates.length)];
    revealedIndices.add(pick.idx);
    sfx.soft();
    if (!isDrawer()) updateMaskedHint();
    else showToast(`تم كشف الحرف «${pick.ch}» لشريكك 💡`);

    if (broadcast) {
      ctx.send({ type: 'draw_hint', idx: pick.idx });
    }
  }

  function startCountdown() {
    if (timerId) clearInterval(timerId);
    elTimerPill.textContent = `⏱ ${timeLeft}`;
    timerId = setInterval(() => {
      if (phase !== 'drawing') {
        clearInterval(timerId);
        return;
      }
      timeLeft -= 1;
      elTimerPill.textContent = `⏱ ${Math.max(0, timeLeft)}`;
      if (timeLeft === 30 && isDrawer()) {
        revealOneLetter(true);
      }
      if (timeLeft <= 0) {
        clearInterval(timerId);
        if (isDrawer() || ctx.isDemo()) {
          finishRound(false, 'انتهى الوقت! ⏰', true);
        }
      }
    }, 1000);
  }

  function addGuessChip(authorName, text, cls = '') {
    const chip = document.createElement('span');
    chip.className = `guess-chip ${cls}`.trim();
    chip.textContent = cls === 'is-close'
      ? `${authorName}: ${text} (🔥 قريب جداً!)`
      : `${authorName}: ${text}`;
    elGuessesLog.appendChild(chip);
  }

  function submitGuess(rawGuess) {
    const normGuess = normalizeArabic(rawGuess);
    const normTarget = normalizeArabic(secretWord);
    const isCorrect = normGuess === normTarget;
    const isClose = !isCorrect && normTarget.length >= 4 && editDistance(normGuess, normTarget) === 1;

    const cls = isCorrect ? 'is-correct' : (isClose ? 'is-close' : '');
    addGuessChip(ctx.getMe().name, rawGuess, cls);
    ctx.send({ type: 'draw_guess', text: rawGuess, isCorrect, isClose });

    if (isCorrect) {
      finishRound(true, `أحسنت يا ${ctx.getMe().name}! تخمين عبقري 🎉`, true);
    } else if (isClose) {
      sfx.pop();
      showToast('🔥 قريب جداً جداً من الكلمة الصحيحة!');
    } else {
      sfx.soft();
    }
  }

  function finishRound(won, title, broadcast = false) {
    if (phase === 'result') return;
    clearTimers();
    phase = 'result';

    elResultOverlay.classList.remove('hidden');
    elResultEmoji.textContent = won ? '🎉' : '☁️';
    elResultTitle.textContent = title;
    elResultWord.textContent = `الكلمة كانت: «${secretWord}»`;

    if (won) {
      ctx.addScores(1, 1);
      sfx.win();
      launchConfetti(60);
      spawnFloatingEmoji('🎨', 4);
    } else {
      sfx.soft();
    }

    if (broadcast) {
      ctx.send({ type: 'draw_finish', won, title, word: secretWord });
    }
  }

  // -------------------- Mishmish Bot Helpers (Demo Mode) --------------------
  function playBotDrawing(sketch) {
    let delay = 500;
    sketch.strokes.forEach((s) => {
      const points = s.pts.map(([x, y]) => ({ x, y }));
      botTimers.push(setTimeout(() => {
        if (phase !== 'drawing') return;
        const st = { color: s.color, size: s.size, points: [points[0]] };
        strokes.push(st);
        drawSegment(points[0], { x: points[0].x + 0.001, y: points[0].y + 0.001 }, s.color, s.size);

        points.slice(1).forEach((pt, i) => {
          botTimers.push(setTimeout(() => {
            if (phase !== 'drawing') return;
            const prev = st.points[st.points.length - 1];
            st.points.push(pt);
            drawSegment(prev, pt, s.color, s.size);
          }, (i + 1) * 120));
        });
      }, delay));
      delay += points.length * 130 + 380;
    });
  }

  function scheduleBotGuesses() {
    const funnyWrong = ['سحابة؟', 'هممم... بطريق؟'];
    botTimers.push(setTimeout(() => {
      if (phase !== 'drawing') return;
      addGuessChip('مشمش', funnyWrong[0]);
      sfx.soft();
    }, 6500));
    botTimers.push(setTimeout(() => {
      if (phase !== 'drawing') return;
      addGuessChip('مشمش', funnyWrong[1]);
      sfx.soft();
    }, 13500));
    botTimers.push(setTimeout(() => {
      if (phase !== 'drawing') return;
      if (strokes.length >= 2) {
        addGuessChip('مشمش', secretWord, 'is-correct');
        finishRound(true, 'مشمش خمن رسمتك الرائعة! 🐱🎉', false);
      } else {
        addGuessChip('مشمش', 'ارسم لي أكثر شوي 🐱🎨');
      }
    }, 22000));
  }

  return {
    open() {
      beginRound(1, 'host', false);
    },
    close() {
      clearTimers();
    },
    onMessage(msg) {
      if (msg.type === 'draw_new_round') {
        if (msg.roundNum === roundNum && phase === 'pick') return;
        beginRound(msg.roundNum, msg.drawerRole, false);
      }
      if (msg.type === 'draw_word_ready') {
        startDrawingWithWord(msg.word, msg.cat, false);
      }
      if (msg.type === 'draw_start') {
        const st = { color: msg.color, size: msg.size, points: [msg.pt] };
        strokes.push(st);
        drawSegment(msg.pt, { x: msg.pt.x + 0.001, y: msg.pt.y + 0.001 }, msg.color, msg.size);
      }
      if (msg.type === 'draw_pts' && strokes.length) {
        const st = strokes[strokes.length - 1];
        for (const pt of msg.pts) {
          const prev = st.points[st.points.length - 1];
          st.points.push(pt);
          drawSegment(prev, pt, st.color, st.size);
        }
      }
      if (msg.type === 'draw_undo') {
        strokes.pop();
        redrawAll();
      }
      if (msg.type === 'draw_clear') {
        strokes = [];
        redrawAll();
      }
      if (msg.type === 'draw_hint') {
        revealedIndices.add(msg.idx);
        updateMaskedHint();
        sfx.soft();
      }
      if (msg.type === 'draw_guess') {
        const cls = msg.isCorrect ? 'is-correct' : (msg.isClose ? 'is-close' : '');
        addGuessChip(ctx.getPartner().name, msg.text, cls);
        if (!msg.isCorrect) sfx.soft();
      }
      if (msg.type === 'draw_finish') {
        secretWord = msg.word || secretWord;
        finishRound(msg.won, msg.title, false);
      }
    },
  };
}
