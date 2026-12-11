// ============================================================================
// Game 1: 💞 اختبار التوافق (Sync & Vibe Quiz)
// ============================================================================

import { SYNC_QUESTIONS, shuffleArray } from '../data.js';
import { sfx, launchConfetti, spawnFloatingEmoji } from '../sound.js';

export function createSyncQuiz(ctx) {
  let pack = 'all';
  let count = 6;
  let questions = [];
  let index = 0;
  let myPick = null;
  let partnerPick = null;
  let revealed = false;
  let matches = 0;
  let streak = 0;
  let history = [];
  let botTimer = null;

  const elSetup = document.getElementById('sync-setup');
  const elPlay = document.getElementById('sync-play');
  const elSummary = document.getElementById('sync-summary');
  const elProgress = document.getElementById('sync-progress-badge');
  const elStreak = document.getElementById('sync-streak-badge');
  const elCat = document.getElementById('sync-q-cat');
  const elQText = document.getElementById('sync-q-text');
  const elWait = document.getElementById('sync-partner-status');
  const elOpts = document.getElementById('sync-options');
  const elReveal = document.getElementById('sync-reveal-banner');
  const elRevealTitle = document.getElementById('sync-reveal-title');
  const elRevealDesc = document.getElementById('sync-reveal-desc');
  const btnNext = document.getElementById('btn-sync-next');
  const elPercent = document.getElementById('sync-final-percent');
  const elFinalTitle = document.getElementById('sync-final-title');
  const elFinalMsg = document.getElementById('sync-final-msg');
  const elHistory = document.getElementById('sync-history-list');

  // Bind pack & count chips
  document.querySelectorAll('[data-sync-pack]').forEach((btn) => {
    btn.addEventListener('click', () => {
      sfx.pop();
      pack = btn.dataset.syncPack;
      document.querySelectorAll('[data-sync-pack]').forEach((b) => b.classList.toggle('is-selected', b === btn));
    });
  });

  document.querySelectorAll('[data-sync-count]').forEach((btn) => {
    btn.addEventListener('click', () => {
      sfx.pop();
      count = Number(btn.dataset.syncCount);
      document.querySelectorAll('[data-sync-count]').forEach((b) => b.classList.toggle('is-selected', b === btn));
    });
  });

  document.getElementById('btn-sync-start').addEventListener('click', () => {
    startNewRound(true);
  });

  document.getElementById('btn-sync-replay').addEventListener('click', () => {
    sfx.pop();
    showSetup(true);
  });

  btnNext.addEventListener('click', () => {
    sfx.pop();
    advanceQuestion(true);
  });

  function clearBotTimer() {
    if (botTimer) {
      clearTimeout(botTimer);
      botTimer = null;
    }
  }

  function showSetup(broadcast = false) {
    clearBotTimer();
    elSetup.classList.remove('hidden');
    elPlay.classList.add('hidden');
    elSummary.classList.add('hidden');
    elProgress.textContent = 'جاهز';
    elStreak.textContent = '🔥 0';
    if (broadcast) {
      ctx.send({ type: 'sync_setup' });
    }
  }

  function startNewRound(broadcast = false, remoteIds = null) {
    clearBotTimer();
    if (remoteIds) {
      questions = remoteIds
        .map((id) => SYNC_QUESTIONS.find((q) => q.id === id))
        .filter(Boolean);
    } else {
      const pool = pack === 'all' ? SYNC_QUESTIONS : SYNC_QUESTIONS.filter((q) => q.cat === pack);
      questions = shuffleArray(pool).slice(0, Math.min(count, pool.length));
    }
    index = 0;
    matches = 0;
    streak = 0;
    history = [];

    if (broadcast) {
      ctx.send({ type: 'sync_start', ids: questions.map((q) => q.id) });
    }
    sfx.pop();
    renderQuestion();
  }

  function renderQuestion() {
    clearBotTimer();
    const q = questions[index];
    if (!q) return showSummary();

    myPick = null;
    partnerPick = null;
    revealed = false;

    elSetup.classList.add('hidden');
    elSummary.classList.add('hidden');
    elPlay.classList.remove('hidden');
    elReveal.classList.add('hidden');

    elProgress.textContent = `سؤال ${index + 1} / ${questions.length}`;
    elStreak.textContent = `🔥 ${streak}`;
    elCat.textContent = q.catLabel;
    elQText.textContent = q.q;
    elWait.textContent = 'اختارا إجابتكما بالسر... 🤫';

    elOpts.innerHTML = '';
    q.opts.forEach((opt, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sync-opt-btn';
      btn.dataset.optIndex = String(idx);

      const emojiSpan = document.createElement('span');
      emojiSpan.className = 'sync-opt-emoji';
      emojiSpan.textContent = opt.emoji;

      const textSpan = document.createElement('span');
      textSpan.textContent = opt.text;

      const badges = document.createElement('div');
      badges.className = 'sync-pick-badges';

      btn.append(emojiSpan, textSpan, badges);
      btn.addEventListener('click', () => handleMyPick(idx));
      elOpts.appendChild(btn);
    });

    // In Demo Mode, Mishmish picks after a cute short thinking pause
    if (ctx.isDemo()) {
      const thinkMs = 950 + Math.random() * 1100;
      botTimer = setTimeout(() => {
        const pick = Math.floor(Math.random() * q.opts.length);
        receivePartnerPick(index, pick);
      }, thinkMs);
    }
  }

  function handleMyPick(optIdx) {
    if (revealed || myPick !== null) return;
    sfx.pop();
    myPick = optIdx;

    elOpts.querySelectorAll('.sync-opt-btn').forEach((btn, i) => {
      btn.classList.toggle('is-picked', i === optIdx);
      btn.disabled = true;
    });

    ctx.send({ type: 'sync_pick', qIndex: index, pick: optIdx });

    if (partnerPick !== null) {
      revealCurrent();
    } else {
      elWait.textContent = `تم حفظ إجابتك! بانتظار ${ctx.getPartner().name}... 👀`;
    }
  }

  function receivePartnerPick(qIndex, pick) {
    if (qIndex !== index || revealed) return;
    partnerPick = pick;
    if (myPick !== null) {
      revealCurrent();
    } else {
      sfx.soft();
      elWait.textContent = `${ctx.getPartner().avatar} ${ctx.getPartner().name} اختار إجابته! دورك الآن ✨`;
    }
  }

  function revealCurrent() {
    revealed = true;
    const q = questions[index];
    const isMatch = myPick === partnerPick;
    const me = ctx.getMe();
    const partner = ctx.getPartner();

    elOpts.querySelectorAll('.sync-opt-btn').forEach((btn, i) => {
      btn.disabled = true;
      const badges = btn.querySelector('.sync-pick-badges');
      badges.innerHTML = '';
      if (i === myPick) {
        const b = document.createElement('span');
        b.className = 'sync-voter-badge';
        b.textContent = `${me.avatar} ${me.name}`;
        badges.appendChild(b);
      }
      if (i === partnerPick) {
        const b = document.createElement('span');
        b.className = 'sync-voter-badge';
        b.textContent = `${partner.avatar} ${partner.name}`;
        badges.appendChild(b);
      }
      if (isMatch && i === myPick) {
        btn.classList.add('is-matched');
      }
    });

    history.push({
      q: q.q,
      myOpt: q.opts[myPick],
      partnerOpt: q.opts[partnerPick],
      isMatch,
    });

    elReveal.classList.remove('hidden', 'is-diff');
    if (isMatch) {
      matches += 1;
      streak += 1;
      elStreak.textContent = `🔥 ${streak}`;
      elWait.textContent = 'تطابقت إجابتكما! 💖✨';
      elRevealTitle.textContent = streak >= 3 ? `توافق خارق! سلسلة ${streak} 🔥💖` : 'توافق 100%! نفس الذوق ✨💖';
      elRevealDesc.textContent = `كلاكما اختار: ${q.opts[myPick].emoji} ${q.opts[myPick].text}`;
      ctx.addScores(1, 1);
      sfx.match();
      launchConfetti(42);
      spawnFloatingEmoji('💖', 4);
    } else {
      streak = 0;
      elStreak.textContent = '🔥 0';
      elWait.textContent = 'ذوقان مختلفان وممتعان! 🍓🍇';
      elReveal.classList.add('is-diff');
      elRevealTitle.textContent = 'أضداد متكاملة! 😄✨';
      elRevealDesc.textContent = `${me.name} اختار «${q.opts[myPick].text}» بينما ${partner.name} اختار «${q.opts[partnerPick].text}»`;
      sfx.soft();
    }

    btnNext.querySelector('span').textContent =
      index + 1 >= questions.length ? 'عرض نتيجة التوافق 💖' : 'السؤال التالي ←';
  }

  function advanceQuestion(broadcast = false) {
    if (broadcast) {
      ctx.send({ type: 'sync_next', nextIndex: index + 1 });
    }
    index += 1;
    if (index >= questions.length) {
      showSummary();
    } else {
      renderQuestion();
    }
  }

  function showSummary() {
    clearBotTimer();
    elSetup.classList.add('hidden');
    elPlay.classList.add('hidden');
    elSummary.classList.remove('hidden');

    const total = Math.max(1, questions.length);
    const pct = Math.round((matches / total) * 100);
    elPercent.textContent = `${pct}%`;

    let title = 'اختلاف يصنع الضحك 😂🎀';
    let msg = `تطابقتما في ${matches} من ${total} أسئلة — الاختلاف يعني دائماً سوالف جديدة ومغامرات!`;
    if (pct >= 80) {
      title = 'توأم سحابة! ☁️💖✨';
      msg = `واو! تطابق مذهل في ${matches} من ${total} أسئلة — وكأنكما تقرآن أفكار بعضكما!`;
      sfx.win();
      launchConfetti(80);
    } else if (pct >= 50) {
      title = 'ثنائي متناغم ولطيف 🌸✨';
      msg = `تطابقتما في ${matches} من ${total} أسئلة — توازن جميل بين التشابه والمفاجآت!`;
      sfx.match();
      launchConfetti(45);
    } else {
      sfx.pop();
    }

    elFinalTitle.textContent = title;
    elFinalMsg.textContent = msg;

    elHistory.innerHTML = '';
    history.forEach((item) => {
      const row = document.createElement('div');
      row.className = 'sync-history-item';

      const qSpan = document.createElement('span');
      qSpan.textContent = item.q;

      const statusSpan = document.createElement('strong');
      statusSpan.textContent = item.isMatch
        ? `💖 ${item.myOpt.emoji}`
        : `${item.myOpt.emoji} ≠ ${item.partnerOpt.emoji}`;

      row.append(qSpan, statusSpan);
      elHistory.appendChild(row);
    });
  }

  return {
    open() {
      showSetup(false);
    },
    close() {
      clearBotTimer();
    },
    onMessage(msg) {
      if (msg.type === 'sync_setup') showSetup(false);
      if (msg.type === 'sync_start') startNewRound(false, msg.ids);
      if (msg.type === 'sync_pick') receivePartnerPick(msg.qIndex, msg.pick);
      if (msg.type === 'sync_next') {
        if (msg.nextIndex <= index) return;
        index = msg.nextIndex;
        if (index >= questions.length) showSummary();
        else renderQuestion();
      }
    },
  };
}
