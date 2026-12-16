// ============================================================================
// Game 6: 🧠🏆 تحدي المعلومات الكبرى (1,093+ Verified Arabic Trivia Duel!)
// Features:
//  - Lazy-loaded 1,093+ unique verified questions across 7 diverse categories
//  - Cross-session no-repeat memory (localStorage) so you never see repeats!
//  - Simultaneous Secret Pick + Speed Bonus + Streak Flame + Final 2x Question!
//  - 3 Strategic Lifelines per player: ✂️ 50:50, ⚡ ×2 Points, ⏱️ +10s Freeze
//  - Full 2-player WebSocket sync + Mishmish Demo Bot!
// ============================================================================

import { shuffleArray } from '../data.js';
import { sfx, launchConfetti, spawnFloatingEmoji, showToast } from '../sound.js';

const SEEN_STORAGE_KEY = 'meriem_trivia_seen_v1';
const BASE_SECONDS = 18;

const CAT_LABELS = {
  all: '✨ منوّع شامل',
  geo: '🌍 جغرافيا وعالم',
  sci: '🔬 علوم وفضاء وطبيعة',
  hist: '🕌 إسلاميات وتاريخ',
  sport: '⚽ رياضة وكرة قدم',
  cult: '🎬 ثقافة وأنمي وأدب',
  tech: '💻 تقنية وألعاب',
  fun: '🧩 ألغاز ومنوعات',
};

let cachedBank = null;
async function loadTriviaBank() {
  if (cachedBank) return cachedBank;
  const [m1, m2] = await Promise.all([
    import('../data/triviaBank1.js'),
    import('../data/triviaBank2.js'),
  ]);
  cachedBank = [...m1.TRIVIA_BANK_1, ...m2.TRIVIA_BANK_2];
  return cachedBank;
}

function loadSeenIds() {
  try {
    const arr = JSON.parse(localStorage.getItem(SEEN_STORAGE_KEY) || '[]');
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

function saveSeenIds(set) {
  try {
    localStorage.setItem(SEEN_STORAGE_KEY, JSON.stringify([...set]));
  } catch {}
}

export function createTriviaGame(ctx) {
  let bank = [];
  let bankMap = new Map();
  let seenIds = loadSeenIds();

  // Lobby settings
  let selectedCat = 'all';
  let roundCount = 10;

  // Match state
  let plan = []; // [{ item, options: string[] }]
  let qIdx = 0;
  let scores = { host: 0, guest: 0 };
  let correctCounts = { host: 0, guest: 0 };
  let streaks = { host: 0, guest: 0 };
  let maxStreaks = { host: 0, guest: 0 };

  // Per-question state
  let myAnswer = null;      // { choice, sec, doubled }
  let partnerAnswer = null; // { choice, sec, doubled }
  let revealed = false;
  let qStartTs = 0;
  let timeLeft = BASE_SECONDS;
  let timerId = null;
  let botTimer = null;

  // Lifelines (1 use each per match for local player)
  let lifelines = { fifty: 1, double: 1, time: 1 };
  let doubledThisQ = false;
  let usedFiftyThisQ = false;

  // DOM refs
  const elBankBadge = document.getElementById('trv-bank-badge');
  const elSeenText = document.getElementById('trv-seen-text');
  const elProgressPill = document.getElementById('trv-progress-pill');
  const elTimerPill = document.getElementById('trv-timer-pill');

  const elSetup = document.getElementById('trv-setup');
  const elPlay = document.getElementById('trv-play');
  const elSummary = document.getElementById('trv-summary');

  const elP1Label = document.getElementById('trv-p1-label');
  const elP2Label = document.getElementById('trv-p2-label');
  const elP1Score = document.getElementById('trv-p1-score');
  const elP2Score = document.getElementById('trv-p2-score');
  const elP1Streak = document.getElementById('trv-p1-streak');
  const elP2Streak = document.getElementById('trv-p2-streak');

  const btnFifty = document.getElementById('btn-trv-5050');
  const btnDouble = document.getElementById('btn-trv-double');
  const btnTime = document.getElementById('btn-trv-time');
  const elFiftyCnt = document.getElementById('trv-5050-cnt');
  const elDoubleCnt = document.getElementById('trv-double-cnt');
  const elTimeCnt = document.getElementById('trv-time-cnt');

  const elFinalBanner = document.getElementById('trv-final-q-banner');
  const elQCat = document.getElementById('trv-q-cat');
  const elQText = document.getElementById('trv-q-text');
  const elQStatus = document.getElementById('trv-q-status');
  const elOptions = document.getElementById('trv-options');
  const elReveal = document.getElementById('trv-reveal');
  const elRevealTitle = document.getElementById('trv-reveal-title');
  const elRevealDesc = document.getElementById('trv-reveal-desc');
  const btnNext = document.getElementById('btn-trv-next');

  const elSumEmoji = document.getElementById('trv-sum-emoji');
  const elSumTitle = document.getElementById('trv-sum-title');
  const elSumDesc = document.getElementById('trv-sum-desc');
  const elSumStats = document.getElementById('trv-sum-stats');

  function clearTimers() {
    if (timerId) { clearInterval(timerId); timerId = null; }
    if (botTimer) { clearTimeout(botTimer); botTimer = null; }
  }

  function playerByRole(role) {
    return role === ctx.getMyRole() ? ctx.getMe() : ctx.getPartner();
  }

  async function ensureBankLoaded() {
    if (bank.length) return bank;
    bank = await loadTriviaBank();
    bankMap = new Map(bank.map((item) => [item.id, item]));
    updateBankStatsUI();
    return bank;
  }

  function updateBankStatsUI() {
    const total = bank.length;
    elBankBadge.textContent = `📚 ${total.toLocaleString('en-US')} سؤال فريد`;
    const catPool = selectedCat === 'all' ? bank : bank.filter((x) => x.cat === selectedCat);
    const seenInCat = catPool.filter((x) => seenIds.has(x.id)).length;
    elSeenText.textContent = `في هذا التصنيف: ${catPool.length} سؤال • تم لعب ${seenInCat} منها (بدون تكرار!)`;
  }

  function updateScoreboard() {
    const h = playerByRole('host');
    const g = playerByRole('guest');
    elP1Label.textContent = `${h.avatar} ${h.name}`;
    elP2Label.textContent = `${g.avatar} ${g.name}`;
    elP1Score.textContent = String(scores.host);
    elP2Score.textContent = String(scores.guest);
    elP1Streak.textContent = streaks.host >= 2 ? `🔥${streaks.host}` : '';
    elP2Streak.textContent = streaks.guest >= 2 ? `🔥${streaks.guest}` : '';
  }

  function updateLifelinesUI() {
    elFiftyCnt.textContent = String(lifelines.fifty);
    elDoubleCnt.textContent = String(lifelines.double);
    elTimeCnt.textContent = String(lifelines.time);

    const canAct = !revealed && myAnswer === null;
    btnFifty.disabled = !canAct || lifelines.fifty <= 0 || usedFiftyThisQ;
    btnDouble.disabled = !canAct || lifelines.double <= 0 || doubledThisQ;
    btnTime.disabled = !canAct || lifelines.time <= 0;

    btnFifty.classList.toggle('is-ready', !btnFifty.disabled);
    btnDouble.classList.toggle('is-ready', !btnDouble.disabled);
    btnTime.classList.toggle('is-ready', !btnTime.disabled);
  }

  function showSetup(broadcast = false) {
    clearTimers();
    elSetup.classList.remove('hidden');
    elPlay.classList.add('hidden');
    elSummary.classList.add('hidden');
    elProgressPill.textContent = 'جاهز';
    elTimerPill.textContent = `⏱ ${BASE_SECONDS}`;
    updateBankStatsUI();
    if (broadcast) {
      ctx.send({ type: 'trv_setup' });
    }
  }

  async function startMatch(broadcast = false, remotePlan = null) {
    clearTimers();
    await ensureBankLoaded();

    scores = { host: 0, guest: 0 };
    correctCounts = { host: 0, guest: 0 };
    streaks = { host: 0, guest: 0 };
    maxStreaks = { host: 0, guest: 0 };
    lifelines = { fifty: 1, double: 1, time: 1 };
    qIdx = 0;

    if (remotePlan) {
      plan = remotePlan
        .map((entry) => {
          const item = bankMap.get(entry.id);
          return item ? { item, options: entry.options } : null;
        })
        .filter(Boolean);
    } else {
      const catPool = selectedCat === 'all' ? bank : bank.filter((x) => x.cat === selectedCat);
      let unseen = catPool.filter((x) => !seenIds.has(x.id));
      if (unseen.length < roundCount) {
        // Recycle only this category's seen pool cleanly once exhausted
        catPool.forEach((x) => seenIds.delete(x.id));
        unseen = [...catPool];
      }
      const chosen = shuffleArray(unseen).slice(0, Math.min(roundCount, unseen.length));
      plan = chosen.map((item) => ({
        item,
        options: shuffleArray([item.a, ...item.w]),
      }));
    }

    if (!plan.length) {
      showToast('⚠️ تعذر تحميل الأسئلة، حاول مجدداً.');
      return;
    }

    if (broadcast) {
      ctx.send({
        type: 'trv_start',
        plan: plan.map((p) => ({ id: p.item.id, options: p.options })),
      });
    }

    sfx.pop();
    elSetup.classList.add('hidden');
    elSummary.classList.add('hidden');
    elPlay.classList.remove('hidden');
    updateScoreboard();
    renderQuestion();
  }

  function renderQuestion() {
    clearTimers();
    if (qIdx >= plan.length) {
      showSummary();
      return;
    }

    const current = plan[qIdx];
    const isFinalQ = qIdx === plan.length - 1;
    seenIds.add(current.item.id);
    saveSeenIds(seenIds);

    myAnswer = null;
    partnerAnswer = null;
    revealed = false;
    doubledThisQ = false;
    usedFiftyThisQ = false;
    timeLeft = BASE_SECONDS;
    qStartTs = performance.now();

    elProgressPill.textContent = `سؤال ${qIdx + 1} / ${plan.length}`;
    elTimerPill.textContent = `⏱ ${timeLeft}`;
    elTimerPill.classList.remove('is-urgent');
    elFinalBanner.classList.toggle('hidden', !isFinalQ);
    elQCat.textContent = CAT_LABELS[current.item.cat] || '🧠 ثقافة عامة';
    elQText.textContent = current.item.q;
    elQStatus.textContent = isFinalQ
      ? '👑 سؤال الحسم! نقاط مضاعفة ×2 — اختر بسرعة وذكاء!'
      : 'اختر الإجابة الصحيحة بالسر... الأسرع يحصل على بونص سرعة! ⚡';
    elReveal.classList.add('hidden');

    elOptions.innerHTML = '';
    current.options.forEach((optText, i) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'trv-opt-btn';
      btn.dataset.optIdx = String(i);

      const labelSpan = document.createElement('span');
      labelSpan.className = 'trv-opt-text';
      labelSpan.textContent = optText;

      const badges = document.createElement('div');
      badges.className = 'sync-pick-badges';

      btn.append(labelSpan, badges);
      btn.addEventListener('click', () => lockMyAnswer(optText, btn));
      elOptions.appendChild(btn);
    });

    updateLifelinesUI();

    timerId = setInterval(() => {
      if (revealed) {
        clearInterval(timerId);
        return;
      }
      timeLeft -= 1;
      elTimerPill.textContent = `⏱ ${Math.max(0, timeLeft)}`;
      elTimerPill.classList.toggle('is-urgent', timeLeft <= 5);
      if (timeLeft <= 4 && timeLeft > 0) sfx.tick();

      if (timeLeft <= 0) {
        clearInterval(timerId);
        if (myAnswer === null) {
          myAnswer = { choice: null, sec: BASE_SECONDS, doubled: doubledThisQ };
          ctx.send({ type: 'trv_answer', qIdx, choice: null, sec: BASE_SECONDS, doubled: doubledThisQ });
        }
        if (partnerAnswer === null && (ctx.getMyRole() === 'host' || ctx.isDemo())) {
          partnerAnswer = { choice: null, sec: BASE_SECONDS, doubled: false };
        }
        revealQuestion();
      }
    }, 1000);

    // Demo Mode: Mishmish competes with ~72% accuracy and natural speed!
    if (ctx.isDemo()) {
      const thinkMs = 2400 + Math.random() * 5200;
      botTimer = setTimeout(() => {
        if (revealed) return;
        const willBeRight = Math.random() < 0.72;
        const pick = willBeRight
          ? current.item.a
          : current.item.w[Math.floor(Math.random() * current.item.w.length)];
        receivePartnerAnswer(qIdx, pick, Number((thinkMs / 1000).toFixed(1)), false);
      }, thinkMs);
    }
  }

  function lockMyAnswer(choiceText, btnEl) {
    if (revealed || myAnswer !== null) return;
    sfx.pop();
    const sec = Number(((performance.now() - qStartTs) / 1000).toFixed(1));
    myAnswer = { choice: choiceText, sec, doubled: doubledThisQ };

    elOptions.querySelectorAll('.trv-opt-btn').forEach((b) => {
      b.disabled = true;
      b.classList.toggle('is-picked', b === btnEl);
    });
    updateLifelinesUI();

    ctx.send({ type: 'trv_answer', qIdx, choice: choiceText, sec, doubled: doubledThisQ });

    if (partnerAnswer !== null) {
      revealQuestion();
    } else {
      elQStatus.textContent = `تم تثبيت إجابتك في ${sec}ث! بانتظار ${ctx.getPartner().avatar} ${ctx.getPartner().name}... 👀`;
    }
  }

  function receivePartnerAnswer(remoteQIdx, choice, sec, doubled) {
    if (remoteQIdx !== qIdx || revealed) return;
    partnerAnswer = { choice, sec, doubled };
    if (myAnswer !== null) {
      revealQuestion();
    } else {
      sfx.soft();
      elQStatus.textContent = `${ctx.getPartner().avatar} ${ctx.getPartner().name} ثبّت إجابته! أسرع الآن ⚡`;
    }
  }

  function calcPoints(ans, isCorrect, role, isFinalQ) {
    if (!isCorrect || !ans) return 0;
    let pts = 15;
    if (ans.sec <= 4.5) pts += 10;
    else if (ans.sec <= 9) pts += 5;
    if (streaks[role] >= 2) pts += 5;
    if (ans.doubled) pts *= 2;
    if (isFinalQ) pts *= 2;
    return pts;
  }

  function revealQuestion() {
    if (revealed) return;
    revealed = true;
    clearTimers();

    const current = plan[qIdx];
    const correctAns = current.item.a;
    const isFinalQ = qIdx === plan.length - 1;
    const myRole = ctx.getMyRole();
    const partnerRole = myRole === 'host' ? 'guest' : 'host';

    const myRight = Boolean(myAnswer && myAnswer.choice === correctAns);
    const partnerRight = Boolean(partnerAnswer && partnerAnswer.choice === correctAns);

    // Update streaks first
    if (myRight) {
      correctCounts[myRole] += 1;
      streaks[myRole] += 1;
      maxStreaks[myRole] = Math.max(maxStreaks[myRole], streaks[myRole]);
    } else {
      streaks[myRole] = 0;
    }

    if (partnerRight) {
      correctCounts[partnerRole] += 1;
      streaks[partnerRole] += 1;
      maxStreaks[partnerRole] = Math.max(maxStreaks[partnerRole], streaks[partnerRole]);
    } else {
      streaks[partnerRole] = 0;
    }

    const myPts = calcPoints(myAnswer, myRight, myRole, isFinalQ);
    const partnerPts = calcPoints(partnerAnswer, partnerRight, partnerRole, isFinalQ);
    scores[myRole] += myPts;
    scores[partnerRole] += partnerPts;

    updateScoreboard();
    updateLifelinesUI();

    const me = ctx.getMe();
    const partner = ctx.getPartner();

    elOptions.querySelectorAll('.trv-opt-btn').forEach((btn) => {
      btn.disabled = true;
      btn.classList.remove('is-eliminated');
      const txt = btn.querySelector('.trv-opt-text').textContent;
      const badges = btn.querySelector('.sync-pick-badges');
      badges.innerHTML = '';

      if (txt === correctAns) btn.classList.add('is-correct');
      if (myAnswer && myAnswer.choice === txt) {
        if (!myRight) btn.classList.add('is-wrong');
        const b = document.createElement('span');
        b.className = 'sync-voter-badge';
        b.textContent = `${me.avatar} ${me.name}`;
        badges.appendChild(b);
      }
      if (partnerAnswer && partnerAnswer.choice === txt) {
        if (!partnerRight) btn.classList.add('is-wrong');
        const b = document.createElement('span');
        b.className = 'sync-voter-badge';
        b.textContent = `${partner.avatar} ${partner.name}`;
        badges.appendChild(b);
      }
    });

    elReveal.classList.remove('hidden', 'is-diff');
    if (myRight && partnerRight) {
      const faster = myAnswer.sec <= partnerAnswer.sec
        ? `${me.name} أسرع (${myAnswer.sec}ث vs ${partnerAnswer.sec}ث) ⚡`
        : `${partner.name} أسرع (${partnerAnswer.sec}ث vs ${myAnswer.sec}ث) ⚡`;
      elRevealTitle.textContent = '🎉 عبقريّان! كلاكما أجاب بشكل صحيح!';
      elRevealDesc.textContent = `${faster} • +${myPts} لـ ${me.name} و +${partnerPts} لـ ${partner.name}`;
      sfx.match();
      launchConfetti(35);
    } else if (myRight) {
      elRevealTitle.textContent = `🌟 نقطة رائعة لك يا ${me.name}! (+${myPts} نقطة)`;
      elRevealDesc.textContent = `الإجابة الصحيحة: «${correctAns}»`;
      sfx.match();
      launchConfetti(30);
    } else if (partnerRight) {
      elReveal.classList.add('is-diff');
      elRevealTitle.textContent = `👏 ${partner.avatar} ${partner.name} خطف السؤال! (+${partnerPts} نقطة)`;
      elRevealDesc.textContent = `الإجابة الصحيحة كانت: «${correctAns}»`;
      sfx.soft();
    } else {
      elReveal.classList.add('is-diff');
      elRevealTitle.textContent = '😅 سؤال صعب! لم يُصبه أحد هذه المرة';
      elRevealDesc.textContent = `الإجابة الصحيحة هي: «${correctAns}»`;
      sfx.soft();
    }

    elQStatus.textContent = `الإجابة الصحيحة: ✅ ${correctAns}`;
    btnNext.querySelector('span').textContent =
      qIdx + 1 >= plan.length ? 'عرض التتويج والنتائج 🏆' : 'السؤال التالي ←';
  }

  function advanceQuestion(broadcast = false) {
    if (broadcast) {
      ctx.send({ type: 'trv_next', nextIdx: qIdx + 1 });
    }
    qIdx += 1;
    if (qIdx >= plan.length) showSummary();
    else renderQuestion();
  }

  function showSummary() {
    clearTimers();
    elSetup.classList.add('hidden');
    elPlay.classList.add('hidden');
    elSummary.classList.remove('hidden');

    const hostP = playerByRole('host');
    const guestP = playerByRole('guest');

    if (scores.host === scores.guest) {
      elSumEmoji.textContent = '🤝🧠';
      elSumTitle.textContent = 'تعادل عبقري بينكما!';
      elSumDesc.textContent = `كلاكما حصد ${scores.host} نقطة — ثقافة متقاربة ومذهلة!`;
      ctx.addScores(2, 2);
      sfx.match();
      launchConfetti(60);
    } else {
      const winnerRole = scores.host > scores.guest ? 'host' : 'guest';
      const winP = playerByRole(winnerRole);
      elSumEmoji.textContent = '🏆👑';
      elSumTitle.textContent = `عبقري الجولة: ${winP.avatar} ${winP.name}!`;
      elSumDesc.textContent = `النتيجة النهائية: ${scores.host} مقابل ${scores.guest} نقطة`;
      if (winnerRole === ctx.getMyRole()) ctx.addScores(3, 0);
      else ctx.addScores(0, 3);
      sfx.win();
      launchConfetti(90);
      spawnFloatingEmoji('🏆', 5);
    }

    elSumStats.innerHTML = '';
    [
      { p: hostP, role: 'host' },
      { p: guestP, role: 'guest' },
    ].forEach(({ p, role }) => {
      const box = document.createElement('div');
      box.className = 'trv-stat-card';
      const nameEl = document.createElement('strong');
      nameEl.textContent = `${p.avatar} ${p.name}`;
      const ptsEl = document.createElement('div');
      ptsEl.className = 'trv-stat-pts';
      ptsEl.textContent = `${scores[role]} نقطة`;
      const metaEl = document.createElement('small');
      metaEl.textContent = `✅ ${correctCounts[role]} / ${plan.length} صحيح • 🔥 أعلى سلسلة: ${maxStreaks[role]}`;
      box.append(nameEl, ptsEl, metaEl);
      elSumStats.appendChild(box);
    });
  }

  // ==================== Lifelines ====================
  btnFifty.addEventListener('click', () => {
    if (btnFifty.disabled) return;
    lifelines.fifty -= 1;
    usedFiftyThisQ = true;
    const correctAns = plan[qIdx].item.a;
    const wrongBtns = [...elOptions.querySelectorAll('.trv-opt-btn')]
      .filter((b) => b.querySelector('.trv-opt-text').textContent !== correctAns);
    shuffleArray(wrongBtns).slice(0, 2).forEach((b) => {
      b.disabled = true;
      b.classList.add('is-eliminated');
    });
    sfx.reverse();
    showToast('✂️ تم حذف إجابتين خاطئتين!');
    updateLifelinesUI();
  });

  btnDouble.addEventListener('click', () => {
    if (btnDouble.disabled) return;
    lifelines.double -= 1;
    doubledThisQ = true;
    sfx.levelUp();
    spawnFloatingEmoji('⚡', 3);
    showToast('⚡ تم تفعيل مضاعفة النقاط ×2 على هذا السؤال!');
    updateLifelinesUI();
  });

  btnTime.addEventListener('click', () => {
    if (btnTime.disabled) return;
    lifelines.time -= 1;
    timeLeft += 10;
    elTimerPill.textContent = `⏱ ${timeLeft}`;
    elTimerPill.classList.remove('is-urgent');
    sfx.pop();
    showToast('⏱️ تم إضافة +10 ثوانٍ إضافية للتفكير!');
    updateLifelinesUI();
  });

  // ==================== Setup Controls ====================
  document.querySelectorAll('[data-trv-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      sfx.pop();
      selectedCat = btn.dataset.trvCat;
      document.querySelectorAll('[data-trv-cat]').forEach((b) => b.classList.toggle('is-selected', b === btn));
      updateBankStatsUI();
    });
  });

  document.querySelectorAll('[data-trv-count]').forEach((btn) => {
    btn.addEventListener('click', () => {
      sfx.pop();
      roundCount = Number(btn.dataset.trvCount);
      document.querySelectorAll('[data-trv-count]').forEach((b) => b.classList.toggle('is-selected', b === btn));
    });
  });

  document.getElementById('btn-trv-reset-seen').addEventListener('click', () => {
    seenIds.clear();
    saveSeenIds(seenIds);
    sfx.pop();
    updateBankStatsUI();
    showToast('🔄 تم تصفير سجل الأسئلة المقروءة بنجاح!');
  });

  document.getElementById('btn-trv-start').addEventListener('click', () => {
    startMatch(true);
  });

  btnNext.addEventListener('click', () => {
    sfx.pop();
    advanceQuestion(true);
  });

  document.getElementById('btn-trv-replay').addEventListener('click', () => {
    sfx.pop();
    showSetup(true);
  });

  return {
    open() {
      ensureBankLoaded().then(() => showSetup(false));
    },
    close() {
      clearTimers();
    },
    onMessage(msg) {
      if (msg.type === 'trv_setup') showSetup(false);
      if (msg.type === 'trv_start') startMatch(false, msg.plan);
      if (msg.type === 'trv_answer') receivePartnerAnswer(msg.qIdx, msg.choice, msg.sec, msg.doubled);
      if (msg.type === 'trv_next') {
        if (msg.nextIdx <= qIdx) return;
        qIdx = msg.nextIdx;
        if (qIdx >= plan.length) showSummary();
        else renderQuestion();
      }
    },
  };
}
